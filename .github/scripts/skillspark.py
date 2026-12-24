"""Speichert die Auslastung des Skills Park Winterthur in 30-Minuten-Werten.

Quelle ist die öffentliche Anzeige auf https://skillspark.ch/auslastung/ (Grafana auf auslastungsanzeige.ch).
Die Anzeige liefert auch vergangene Werte. Jeder Lauf holt darum alles seit dem letzten gespeicherten Wert:
Ein verspäteter oder ausgefallener Lauf hinterlässt keine Lücke. Beim ersten Lauf werden MONATE_ZURUECK geladen.

Ablage: skillspark/data/auslastung-JJJJ.csv mit Beginn des Intervalls (UTC) und mittlerer Auslastung in Prozent.

Zusätzlich liest jeder Lauf die Sonderöffnungszeiten von skillspark.ch nach skillspark/data/oeffnungszeiten.json.
"""
import csv
import html
import json
import re
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

URL = "https://auslastungsanzeige.ch:3000/api/ds/query?ds_type=influxdb"
# Dieselbe Abfrage, die die Anzeige auf der Homepage stellt (500 = Maximalkapazität).
ABFRAGE = ('SELECT mean("Belegung")*100/500 FROM "SkillsPark" '
           'WHERE $timeFilter GROUP BY time($__interval) fill(null)')
SCHRITT = timedelta(minutes=30)
BLOCK = timedelta(days=30)
MONATE_ZURUECK = 24
MAX_ALTER = timedelta(hours=24)  # ältere letzte Messung = Anzeige defekt, Lauf schlägt fehl
ORDNER = Path(__file__).resolve().parents[2] / "skillspark" / "data"
FORMAT = "%Y-%m-%dT%H:%MZ"
URL_ZEITEN = "https://skillspark.ch/oeffnungszeiten/"
MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli",
          "August", "September", "Oktober", "November", "Dezember"]
ZEIT = r"(?:(\d{1,2})(?:[.:](\d{2}))?\s*(?:Uhr\s*)?[-–]\s*(\d{1,2})(?:[.:](\d{2}))?\s*Uhr|(geschlossen))"


def lies_zeiten(seite):
    """Liest Sonderöffnungszeiten aus dem HTML: jährliche Feiertage ("24. Dezember: 10 – 16 Uhr")
    und datierte Hinweise ("24.12.2026 von 10 -16 Uhr"). Wert: [auf, zu] oder None für geschlossen."""
    text = re.sub(r"<(script|style)\b.*?</\1>", " ", seite, flags=re.S | re.I)
    text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", text)))

    def zeiten(g):
        return None if g[4] else [f"{int(g[0]):02d}:{g[1] or '00'}", f"{int(g[2]):02d}:{g[3] or '00'}"]

    jaehrlich, datum = {}, {}
    for m in re.finditer(rf"\b(\d{{1,2}})\.\s*({'|'.join(MONATE)})\s*:\s*{ZEIT}", text):
        jaehrlich[f"{MONATE.index(m[2]) + 1:02d}-{int(m[1]):02d}"] = zeiten(m.groups()[2:])
    for m in re.finditer(rf"\b(\d{{1,2}})\.(\d{{1,2}})\.(20\d{{2}})\s*:?\s*(?:von\s*)?{ZEIT}", text):
        datum[f"{m[3]}-{int(m[2]):02d}-{int(m[1]):02d}"] = zeiten(m.groups()[3:])
    return jaehrlich, datum


def aktualisiere_zeiten():
    """Ein Fehler hier darf die Auslastung nicht stoppen: warnen und die gespeicherten Zeiten behalten."""
    datei = ORDNER / "oeffnungszeiten.json"
    try:
        with urllib.request.urlopen(urllib.request.Request(URL_ZEITEN, headers={"User-Agent": "Mozilla/5.0"}), timeout=60) as r:
            jaehrlich, datum = lies_zeiten(r.read().decode("utf-8", "replace"))
        if not jaehrlich:
            raise ValueError("keine Feiertage auf der Seite gefunden")
    except (OSError, ValueError) as e:
        print(f"::warning::Sonderöffnungszeiten nicht aktualisiert: {e}")
        return
    alt = json.loads(datei.read_text()) if datei.exists() else {}
    # Datierte Hinweise verschwinden später von der Homepage, bleiben hier aber für die Auswertung erhalten.
    neu = {"quelle": URL_ZEITEN, "jaehrlich": dict(sorted(jaehrlich.items())),
           "datum": dict(sorted({**alt.get("datum", {}), **datum}.items()))}
    if neu != alt:
        datei.write_text(json.dumps(neu, ensure_ascii=False, indent=1) + "\n")
    print(f"Sonderöffnungszeiten: {len(jaehrlich)} jährliche, {len(datum)} datierte auf der Homepage")


def hole(von, bis):
    """Gibt {Zeitpunkt: Prozent} für den Zeitraum zurück, leere Intervalle fehlen."""
    ms = int(SCHRITT.total_seconds() * 1000)
    body = {
        "queries": [{
            "refId": "A", "datasource": {"type": "influxdb", "uid": "ZCDtza0Mk"},
            "query": ABFRAGE, "rawQuery": True, "resultFormat": "time_series",
            "intervalMs": ms, "maxDataPoints": int(BLOCK / SCHRITT) + 10,
        }],
        "from": str(int(von.timestamp() * 1000)), "to": str(int(bis.timestamp() * 1000)),
    }
    anfrage = urllib.request.Request(URL, json.dumps(body).encode(), {"Content-Type": "application/json"})
    for versuch in range(3):
        try:
            with urllib.request.urlopen(anfrage, timeout=60) as r:
                antwort = json.load(r)
            break
        except OSError as e:
            if versuch == 2:
                raise
            print(f"Versuch {versuch + 1} fehlgeschlagen: {e}")
            time.sleep(10 * (versuch + 1))
    ergebnis = antwort["results"]["A"]
    if ergebnis.get("error"):
        raise RuntimeError(f"Anzeige meldet Fehler: {ergebnis['error']}")
    werte = {}
    for frame in ergebnis.get("frames", []):
        spalten = frame["data"]["values"]
        if len(spalten) < 2:
            continue
        for t, v in zip(spalten[0], spalten[1]):
            if v is not None:
                werte[datetime.fromtimestamp(t / 1000, timezone.utc)] = round(float(v), 1)
    return werte


def lade():
    werte = {}
    for datei in sorted(ORDNER.glob("auslastung-*.csv")):
        with datei.open(newline="") as f:
            for z in csv.DictReader(f):
                werte[datetime.strptime(z["zeit_utc"], FORMAT).replace(tzinfo=timezone.utc)] = float(z["prozent"])
    return werte


def speichere(werte):
    ORDNER.mkdir(parents=True, exist_ok=True)
    jahre = {}
    for t in sorted(werte):
        jahre.setdefault(t.year, []).append((t.strftime(FORMAT), werte[t]))
    for jahr, zeilen in jahre.items():
        with (ORDNER / f"auslastung-{jahr}.csv").open("w", newline="") as f:
            w = csv.writer(f, lineterminator="\n")
            w.writerow(["zeit_utc", "prozent"])
            w.writerows(zeilen)


def main():
    jetzt = datetime.now(timezone.utc)
    werte = lade()
    vorher = len(werte)
    von = max(werte) if werte else jetzt - timedelta(days=MONATE_ZURUECK * 30.5)
    # Auf ganze Intervalle abrunden, sonst wäre der erste Mittelwert unvollständig.
    von = datetime.fromtimestamp(von.timestamp() // SCHRITT.total_seconds() * SCHRITT.total_seconds(), timezone.utc)
    while von < jetzt:
        bis = min(von + BLOCK, jetzt)
        neu = {t: v for t, v in hole(von, bis).items() if t >= von and t + SCHRITT <= jetzt}
        print(f"{von:%d.%m.%Y} bis {bis:%d.%m.%Y}: {len(neu)} Werte")
        werte.update(neu)
        von = bis
        time.sleep(1)
    speichere(werte)
    aktualisiere_zeiten()
    print(f"{len(werte) - vorher} neue Werte, total {len(werte)}")
    if not werte or jetzt - max(werte) > MAX_ALTER:
        sys.exit(f"Keine aktuellen Werte, letzte Messung: {max(werte) if werte else 'keine'}")


if __name__ == "__main__":
    main()

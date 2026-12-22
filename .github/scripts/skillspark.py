"""Speichert die Auslastung des Skills Park Winterthur in 30-Minuten-Werten.

Quelle ist die öffentliche Anzeige auf https://skillspark.ch/auslastung/ (Grafana auf auslastungsanzeige.ch).
Die Anzeige liefert auch vergangene Werte. Jeder Lauf holt darum alles seit dem letzten gespeicherten Wert:
Ein verspäteter oder ausgefallener Lauf hinterlässt keine Lücke. Beim ersten Lauf werden MONATE_ZURUECK geladen.

Ablage: skillspark/data/auslastung-JJJJ.csv mit Beginn des Intervalls (UTC) und mittlerer Auslastung in Prozent.
"""
import csv
import json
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
    print(f"{len(werte) - vorher} neue Werte, total {len(werte)}")
    if not werte or jetzt - max(werte) > MAX_ALTER:
        sys.exit(f"Keine aktuellen Werte, letzte Messung: {max(werte) if werte else 'keine'}")


if __name__ == "__main__":
    main()

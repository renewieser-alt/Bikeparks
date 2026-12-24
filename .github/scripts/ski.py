"""Schreibt ski/data/status.json: Schneehöhe, offene Lifte und Pisten je Skigebiet.

Quellen je Gebiet stehen in ski/data/gebiete.json unter "quellen", die erste mit aktuellen Daten gewinnt:
  ms:<id>    Schneebericht von Schweiz Tourismus (snow.myswitzerland.com)
  sh:<slug>  schneehoehen.de
Steht bei einem Gebiet "km_web", kommen die Pisten-km von dessen eigener Website, sofern sie lesbar sind.
Fällt eine Abfrage aus, bleiben die letzten Werte stehen und "fehler" sagt warum.
Aufruf: python3 .github/scripts/ski.py [gebiet-id ...]
"""
import html, json, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

DATA = Path(__file__).resolve().parents[2] / "ski/data"
UA = "Mozilla/5.0 (compatible; Skikarte/1.0; private Nutzung)"
ZEIT = ZoneInfo("Europe/Zurich")
URL = {"ms": "https://snow.myswitzerland.com/detail?id=", "sh": "https://www.schneehoehen.de/skigebiete/schneebericht/"}


class KeineDaten(Exception):
    pass


def laden(url):
    for versuch in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=40) as r:
                return r.read().decode("utf-8", "replace")
        except OSError:
            if versuch == 2:
                raise
            time.sleep(3 * (versuch + 1))


def text(seite):
    """HTML zu 'Wert|Wert|Wert'."""
    s = re.sub(r"<(script|style|svg|head)\b.*?</\1>", "", seite, flags=re.S)
    return re.sub(r"[\s|]*\|[\s|]*", "|", html.unescape(re.sub(r"<[^>]+>", "|", s)))


def zahl(s):
    m = re.search(r"\d+(?:[.,]\d+)?", s or "")
    if not m:
        return None
    x = float(m[0].replace(",", "."))
    return int(x) if x == int(x) else x


def paar(s):
    """'16/17' oder '18 / 44 km' -> (16, 17)"""
    m = re.search(r"([\d.,]+)\s*/\s*([\d.,]+)", s or "")
    return (zahl(m[1]), zahl(m[2])) if m else (None, None)


def feld(s, label):
    """Wert hinter dem Label; eine Höhenangabe dazwischen ('auf 1220 m ü. M.' / '2096 m') wird übersprungen."""
    m = re.search(r"\|" + label + r"\|(?:auf [^|]*\||\d+ m\|)?([^|]+)", s)
    return m[1].strip() if m else None


def iso(s, fmt):
    try:
        return datetime.strptime(s, fmt).isoformat(timespec="minutes")
    except (TypeError, ValueError):
        return None


def pisten_summe(s):
    """Offene km laut Pistenliste von Schweiz Tourismus (ohne Loipen und Schlittelwege)."""
    return round(sum(float(x) for x in re.findall(r"\|Typ: [^|]*Piste[^|]*\|Zustand: [^|]*\|([\d.]+)/[\d.]+ km offen", s)), 1)


def lies_ms(s):
    if "Schneebericht " not in s:
        raise ValueError("Seite nicht erkannt")
    saison = [iso(feld(s, f"Saison {x}:"), "%d.%m.%Y") for x in ("Start", "Ende")]
    d = {"saison_von": saison[0] and saison[0][:10], "saison_bis": saison[1] and saison[1][:10]}
    if "keine aktuellen Daten" in s:
        return d
    lo, lt = paar(feld(s, r"Anlagen \(heute offen/total\)"))
    ko, kt = paar(feld(s, r"Pisten \(heute offen/total\)"))
    if ko == 0 and lo:                      # manche Gebiete melden total 0 km, obwohl einzelne Pisten offen sind
        ko = min(pisten_summe(s), kt or 0)
        ko = int(ko) if ko == int(ko) else ko
    m = re.search(r"Letzte Aktualisierung: ([\d.]+, [\d:]+)", s)
    return d | {
        "lifte_offen": lo, "lifte": lt, "km_offen": ko, "km": kt,
        "berg": zahl(feld(s, "Schneehöhe Pistengebiet oben")), "tal": zahl(feld(s, "Schneehöhe im Ort")),
        "neu": zahl(feld(s, r"Neuschnee im Pistengebiet \(letzte 24 h\)")), "zustand": feld(s, "Pistenzustand"),
        "gemeldet": iso(m and m[1], "%d.%m.%Y, %H:%M")}


def lies_sh(s):
    if "|Schneelage " not in s:
        raise ValueError("Seite nicht erkannt")
    lo, lt = paar(feld(s, "Geöffnete Lifte:"))
    ko, kt = paar(feld(s, "Geöffnete Pisten:"))
    m = re.search(r"zuletzt aktualisiert am ([\d.]+)", s)
    zustand = feld(s, "Pistenzustand:")
    return {
        "lifte_offen": lo, "lifte": lt, "km_offen": ko, "km": kt,
        "berg": zahl(feld(s, r"Schneehöhe \(Bergstation\):")), "tal": zahl(feld(s, r"Schneehöhe \(Talstation\):")),
        "neu": zahl(feld(s, "Neuschneemenge:")), "zustand": None if zustand == "k.A." else zustand,
        "gemeldet": (iso(m and m[1], "%d.%m.%Y") or "")[:10] or None}


def lies_km_web(seite):
    """Pisten-km von der Website des Gebiets, z.B. 'Pisten|(8,1/30,1km)' -> (8.1, 30.1)"""
    ko, kt = paar(feld(text(seite), "Pisten"))
    if ko is None or not kt or ko > kt:
        raise ValueError("Pisten-km nicht gefunden")
    return {"km_offen": ko, "km": kt, "km_quelle": "web"}


def km_web(gebiet):
    if "km_web" not in gebiet:
        return {}
    try:
        return lies_km_web(laden(gebiet["km_web"]))
    except (OSError, ValueError) as e:
        print(f"::warning::{gebiet['id']}: Pisten-km der Website nicht lesbar, nehme die Hauptquelle ({e})")
        return {}


def pruefe(gebiet, alt):
    jetzt = datetime.now(ZEIT).isoformat(timespec="minutes")
    rest, fehler = {}, []
    for q in gebiet["quellen"]:
        art, key = q.split(":", 1)
        try:
            d = {"ms": lies_ms, "sh": lies_sh}[art](text(laden(URL[art] + key)))
        except (OSError, ValueError) as e:
            fehler.append(f"{q}: {e}")
            continue
        d = {k: v for k, v in d.items() if v is not None}
        if "lifte_offen" in d or "km_offen" in d:
            return rest | d | km_web(gebiet) | {"quelle": q, "geprueft": jetzt}
        rest |= d
    if fehler:                              # Abfrage gescheitert: letzte Werte behalten
        return alt | {"geprueft": jetzt, "fehler": "; ".join(fehler)}
    return rest | {"geprueft": jetzt, "keine_daten": True}


def main():
    gebiete = json.loads((DATA / "gebiete.json").read_text())["gebiete"]
    ziel = DATA / "status.json"
    alt = json.loads(ziel.read_text())["gebiete"] if ziel.exists() else {}
    for a in alt.values():
        a.pop("fehler", None)
    nur = set(sys.argv[1:])
    wahl = [g for g in gebiete if not nur or g["id"] in nur]
    with ThreadPoolExecutor(4) as ex:
        neu = dict(zip([g["id"] for g in wahl], ex.map(lambda g: pruefe(g, alt.get(g["id"], {})), wahl)))
    out = {g["id"]: neu.get(g["id"]) or alt.get(g["id"]) for g in gebiete}
    out = {k: v for k, v in out.items() if v}
    ziel.write_text(json.dumps({"stand": datetime.now(ZEIT).isoformat(timespec="minutes"), "gebiete": out},
                               ensure_ascii=False, indent=1) + "\n")
    kaputt = [k for k, v in neu.items() if v.get("fehler")]
    print(f"{len(neu)} geprüft, {sum('lifte_offen' in v for v in neu.values())} mit Liftdaten, Fehler: {kaputt or 'keine'}")
    if len(kaputt) > len(neu) / 2:
        sys.exit("Mehr als die Hälfte der Abfragen gescheitert, vermutlich hat eine Quelle die Seite umgebaut.")


if __name__ == "__main__":
    main()

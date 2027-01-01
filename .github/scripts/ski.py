"""Schreibt ski/data/status.json: Schneehöhe, offene Lifte und Pisten je Skigebiet.

Quellen je Gebiet stehen in ski/data/gebiete.json unter "quellen", die erste mit aktuellen Daten gewinnt:
  ms:<id>    Schneebericht von Schweiz Tourismus (snow.myswitzerland.com)
  sh:<slug>  schneehoehen.de
Steht bei einem Gebiet "km_web", kommen die Pisten-km von dessen eigener Website, sofern sie lesbar sind.
Der Link zum Pistenplan ("plan") kommt ebenfalls von Schweiz Tourismus.
Offene Talabfahrten ("talabfahrt_offen", bei Schweiz Tourismus mit "talabfahrten" = total) nennen beide Quellen.
Anlässe der nächsten 30 Tage liest das Skript bei den Gebieten in ANLAESSE von deren Website.
Fällt eine Abfrage aus oder fehlen auf der Seite die erwarteten Felder, bleiben die letzten Werte stehen und "fehler"
sagt warum. Scheitert eine Quelle bei mehr als der Hälfte der Abfragen, steht sie in "gestoert" und das Skript endet
nach dem Schreiben mit Fehler.
Aufruf: python3 .github/scripts/ski.py [gebiet-id ...]
"""
import html, http.client, json, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

DATA = Path(__file__).resolve().parents[2] / "ski/data"
UA = "Mozilla/5.0 (compatible; Skikarte/1.0; private Nutzung)"
ZEIT = ZoneInfo("Europe/Zurich")
URL = {"ms": "https://snow.myswitzerland.com/detail?id=", "sh": "https://www.schneehoehen.de/skigebiete/schneebericht/"}


MAX_AUSFAELLE = 5   # so viele Seiten hintereinander, dann gilt die Quelle als tot und wird nicht mehr abgewartet
AUSFAELLE = {}      # Host -> gescheiterte Seiten seit der letzten Antwort
BILANZ = []         # (Art der Quelle, gelungen) je Abfrage dieses Laufs


def laden(url):
    host = url.split("/")[2]
    if AUSFAELLE.get(host, 0) >= MAX_AUSFAELLE:
        raise OSError(f"{host} antwortet nicht, übersprungen")
    for versuch in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30) as r:
                seite = r.read().decode("utf-8", "replace")
            AUSFAELLE[host] = 0
            return seite
        except (OSError, http.client.HTTPException) as e:
            if versuch == 2:
                AUSFAELLE[host] = AUSFAELLE.get(host, 0) + 1
                raise OSError(str(e) or repr(e)) from e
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


def pflicht(s, *labels):
    """Fehlt ein Feld ganz, hat die Quelle ihre Seite umgebaut. Ein leerer Wert ist dagegen erlaubt."""
    fehlt = [x for x in labels if not re.search(r"\|" + x + r"\|", s)]
    if fehlt:
        raise ValueError("Feld fehlt: " + ", ".join(x.replace("\\", "") for x in fehlt))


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
    pflicht(s, r"Anlagen \(heute offen/total\)")      # Pisten fehlen bei einzelnen Gebieten wirklich, z.B. Braunwald
    lo, lt = paar(feld(s, r"Anlagen \(heute offen/total\)"))
    ko, kt = paar(feld(s, r"Pisten \(heute offen/total\)"))
    if ko == 0 and lo:                      # manche Gebiete melden total 0 km, obwohl einzelne Pisten offen sind
        ko = min(pisten_summe(s), kt or 0)
        ko = int(ko) if ko == int(ko) else ko
    m = re.search(r"Letzte Aktualisierung: ([\d.]+, [\d:]+)", s)
    to, tt = paar(feld(s, r"Talabfahrten \(heute offen / total\)"))
    if tt:                                  # "0/0" heisst: das Gebiet hat keine oder meldet keine
        d |= {"talabfahrt_offen": to, "talabfahrten": tt}
    return d | {
        "lifte_offen": lo, "lifte": lt, "km_offen": ko, "km": kt,
        "berg": zahl(feld(s, "Schneehöhe Pistengebiet oben")), "tal": zahl(feld(s, "Schneehöhe im Ort")),
        "neu": zahl(feld(s, r"Neuschnee im Pistengebiet \(letzte 24 h\)")), "zustand": feld(s, "Pistenzustand"),
        "gemeldet": iso(m and m[1], "%d.%m.%Y, %H:%M")}


def lies_plan(seite):
    """Link hinter dem Knopf 'Pistenplan' bei Schweiz Tourismus: Karte des Gebiets oder Bild des Plans"""
    for a in re.findall(r"<a\b.*?</a>", seite, flags=re.S):
        url = re.search(r'href="https?://([^"]+)"', a)
        if url and 'data-picto="pistenplan"' in a:
            return "https://" + html.unescape(url[1])
    return None


def lies_sh(s):
    if "|Schneelage " not in s:
        raise ValueError("Seite nicht erkannt")
    pflicht(s, "Geöffnete Lifte:", "Geöffnete Pisten:")
    lo, lt = paar(feld(s, "Geöffnete Lifte:"))
    ko, kt = paar(feld(s, "Geöffnete Pisten:"))
    m = re.search(r"zuletzt aktualisiert am ([\d.]+)", s)
    zustand = feld(s, "Pistenzustand:")
    return {
        "lifte_offen": lo, "lifte": lt, "km_offen": ko, "km": kt,
        "berg": zahl(feld(s, r"Schneehöhe \(Bergstation\):")), "tal": zahl(feld(s, r"Schneehöhe \(Talstation\):")),
        "neu": zahl(feld(s, "Neuschneemenge:")), "talabfahrt_offen": {"geöffnet": 1, "geschlossen": 0}.get(feld(s, "Talabfahrt:")),
        "zustand": None if zustand == "k.A." else zustand,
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


VORAUS = 30         # Tage, für die Anlässe gelesen werden


def tag_iso(s):
    """'1.1.2027' -> '2027-01-01'"""
    return datetime.strptime(s, "%d.%m.%Y").date().isoformat()


def anlaesse_gruesch(heute, bis):
    """Übersicht mit Datum und Titel, Zeit und Ort stehen auf der Seite des Anlasses."""
    seite = laden("https://www.gruesch-danusa.ch/events")
    liste = re.findall(r'<h6>(\d+\.\d+\.\d{4})</h6>.*?href="(https://www\.gruesch-danusa\.ch/event/[^"]+)"[^>]*>\s*<h5>(.*?)</h5>', seite, flags=re.S)
    if not liste:
        raise ValueError("keine Anlässe gefunden")
    out = []
    for datum, link, titel in liste:
        von = tag_iso(datum)
        if not heute <= von <= bis:
            continue
        a = {"von": von, "titel": text(titel).strip(), "link": link}
        try:
            angaben = re.search(r"\|Datum\|(.*?)\|Pistenbericht\|", text(laden(urllib.parse.quote(link, safe=":/%"))), flags=re.S)
            felder = angaben[1].split("|") if angaben else []
            zeit = next((x for x in felder if re.search(r"\d Uhr", x) and len(x) <= 45), None)
            ort = felder[felder.index("Ort") + 1] if "Ort" in felder[:-1] else None
            a["wann"] = ", ".join(x for x in (zeit, ort) if x) or None
        except OSError as e:
            print(f"::warning::{link}: {e}")
        out.append({k: v for k, v in a.items() if v})
    return out


def anlaesse_flumserberg(heute, bis):
    """Nach Datum sortierte Übersicht, sechs Anlässe je Seite."""
    out, gefunden = [], False
    for nr in range(1, 11):
        seite = laden(f"https://www.flumserberg.ch/events?page={nr}")
        tage = []
        for block in seite.split('class="horizontal-teaser__date"')[1:]:
            t = re.search(r"<time[^>]*>(.*?)</time>", block, flags=re.S)
            a = re.search(r'<h3[^>]*>\s*<a href="(/[^"]+)"[^>]*>(.*?)</a>', block, flags=re.S)
            daten = re.findall(r"\d+\.\d+\.\d{4}", t[1]) if t else []
            if not a or not daten:
                continue
            von, ende = tag_iso(daten[0]), tag_iso(daten[-1])
            tage.append(von)
            if ende < heute or von > bis:
                continue
            zeit = re.search(r"\d+\.\d\d Uhr", t[1])
            out.append({"von": von} | ({"bis": ende} if ende > von else {}) | {"titel": " ".join(html.unescape(a[2]).split())}
                       | ({"wann": zeit[0]} if zeit else {}) | {"link": "https://www.flumserberg.ch" + a[1]})
        gefunden |= bool(tage)
        if not tage or min(tage) > bis:
            break
    if not gefunden:
        raise ValueError("keine Anlässe gefunden")
    return out


def anlaesse_pizol(heute, bis):
    """Alle Termine der Saison auf einer Seite, wiederkehrende je Datum, Absagen stehen im Titel."""
    out, gefunden = [], False
    for tag, link, info, titel in re.findall(r'<div class="cpt-item"([^>]*)><a href="(https://pizol\.com/[^"]+)".*?<div class="cpt-info">(.*?)</div>.*?<h3 class="cpt-title">(.*?)</h3>', laden("https://pizol.com/aktuell/events/"), flags=re.S):
        von, ende, zeit = (re.search(rf'{x}="([\d:-]+)"', tag) for x in ("date-start", "date-end", "time-start"))
        if not von:
            continue
        gefunden = True
        von, ende = von[1], ende[1] if ende else von[1]
        if ende < heute or von > bis:
            continue
        ort = " ".join(text(info).strip("|").split("|")[-1].split()) if info.count("<p>") > 1 else ""
        wann = ", ".join(x for x in (zeit and zeit[1].replace(":", ".") + " Uhr", ort) if x)
        out.append({"von": von} | ({"bis": ende} if ende > von else {}) | {"titel": " ".join(text(titel).replace("\u00ad", "").strip("| \n").split())}
                   | ({"wann": wann} if wann else {}) | {"link": html.unescape(link)})
    if not gefunden:
        raise ValueError("keine Anlässe gefunden")
    return out


def anlaesse_malbun(heute, bis):
    """Tabelle auf der Startseite: '30.01.27' oder '20.–21.02.27'"""
    seite = laden("https://www.bergbahnen.li/")
    if "sw-event-table" not in seite:       # eine leere Tabelle ist dagegen erlaubt
        raise ValueError("Veranstaltungskalender nicht gefunden")
    out = []
    for zeile in re.findall(r"<tr>(.*?)</tr>", seite, flags=re.S):
        f = {k: " ".join(html.unescape(re.sub(r"<[^>]+>", "", v)).split()) for k, v in
             re.findall(r'<td class="[^"]*sw-event-table__(date|title|place|time)">(.*?)</td>', zeile, flags=re.S)}
        teile = re.findall(r"(\d+)\.(?:(\d+)\.)?(?:(\d{2}))?(?!\d)", f.get("date", ""))
        if not teile or not f.get("title") or not all(teile[-1]):
            continue
        t, m, j = teile[-1]
        ende = tag_iso(f"{t}.{m}.20{j}")
        t, m, j = (teile[0][i] or teile[-1][i] for i in range(3))
        von = tag_iso(f"{t}.{m}.20{j}")
        if von > ende:                      # über Neujahr: '31.12.–02.01.27'
            von = f"{int(von[:4]) - 1}{von[4:]}"
        if ende < heute or von > bis:
            continue
        zeit = re.sub(r"\s*–\s*", " bis ", f.get("time", "")).replace(":", ".")
        wann = ", ".join(x for x in (zeit and zeit + " Uhr", f.get("place")) if x)
        link = re.search(r'href="(https://www\.bergbahnen\.li/[^"]+)"', zeile)
        out.append({"von": von} | ({"bis": ende} if ende > von else {}) | {"titel": f["title"]}
                   | ({"wann": wann} if wann else {}) | ({"link": link[1]} if link else {}))
    return out


ANLAESSE = {"gruesch-danusa": anlaesse_gruesch, "flumserberg": anlaesse_flumserberg, "pizol": anlaesse_pizol, "malbun": anlaesse_malbun}


def anlaesse(gebiet, alt):
    """Kommende Anlässe von der Website. Nicht lesbar: die letzten bleiben, die Seite blendet vergangene aus."""
    if gebiet["id"] not in ANLAESSE:
        return {}
    heute = datetime.now(ZEIT).date()
    try:
        liste = ANLAESSE[gebiet["id"]](heute.isoformat(), (heute + timedelta(days=VORAUS)).isoformat())
    except Exception as e:                  # Beigabe: darf Lifte und Pisten nie stören
        print(f"::warning::{gebiet['id']}: Anlässe nicht lesbar, behalte die letzten ({e})")
        liste = alt.get("anlaesse", [])
    return {"anlaesse": sorted(liste, key=lambda a: a["von"])} if liste else {}


def betriebsschluss(d):
    """Manche Gebiete (z.B. Laax) stellen abends die Lifte auf 0, lassen die Pisten aber stehen. Tagsüber heisst 0 wirklich zu."""
    zeit = (d.get("gemeldet") or "")[11:13]
    return d.get("lifte_offen") == 0 and d.get("km_offen", 0) > 0 and zeit != "" and not 8 <= int(zeit) < 16


def offen(d):
    """Wie laeuft() in ski/lage.js: Lifte laufen und Pisten sind offen, soweit gemeldet"""
    werte = [d[k] for k in ("lifte_offen", "km_offen") if k in d]
    return bool(werte) and all(werte)


def vorhin(d, alt, jetzt):
    """War ein Gebiet offen und meldet danach 0 Lifte (Sturm, Feierabend), bleibt die letzte offene Meldung erhalten, bis es
    am nächsten Morgen neu meldet. "zu" nennt die Zeit der ersten geschlossenen Meldung. Die Seite rechnet damit weiter.
    Nächtliche Meldungen mit 0 Liften sagen nichts über den neuen Tag. Offene Meldungen vor 7 Uhr und übernommene Lifte
    zeigen den Vortag und belegen darum nicht, dass das Gebiet am gleichen Tag offen war."""
    gemeldet = d.get("gemeldet") or ""
    if not gemeldet or offen(d) or "lifte_offen" not in d:
        return {}
    tag, stunde = gemeldet[:10], gemeldet[11:13]
    nachts = stunde != "" and (stunde < "07" or stunde < "08" and betriebsschluss(d))
    if not offen(alt):
        v = alt.get("vorhin")
        return {"vorhin": v} if v and (nachts or v["gemeldet"][:10] == tag) else {}
    zeit = alt.get("gemeldet") or ""
    if not nachts and (zeit[:10] != tag or zeit[11:13] and zeit[11:13] < "07" or alt.get("uebernommen")):
        return {}
    werte = {k: alt[k] for k in ("lifte_offen", "km_offen", "talabfahrt_offen", "gemeldet") if k in alt}
    return {"vorhin": werte | {"zu": gemeldet if stunde else tag + jetzt[10:16]}}


def pruefe(gebiet, alt):
    jetzt = datetime.now(ZEIT).isoformat(timespec="minutes")
    rest, fehler = {"plan": alt["plan"]} if "plan" in alt else {}, []      # Link zum Pistenplan gilt, bis ein neuer kommt
    for q in gebiet["quellen"]:
        art, key = q.split(":", 1)
        try:
            seite = laden(URL[art] + key)
            d = {"ms": lies_ms, "sh": lies_sh}[art](text(seite))
            if art == "ms":
                d["plan"] = lies_plan(seite)
        except Exception as e:              # auch Unerwartetes darf nur dieses Gebiet treffen, nicht den ganzen Lauf
            fehler.append(f"{q}: {e}")
            BILANZ.append((art, False))
            continue
        BILANZ.append((art, True))
        d = {k: v for k, v in d.items() if v is not None}
        if betriebsschluss(d) and "lifte_offen" in alt:
            d["lifte_offen"] = alt["lifte_offen"]        # letzte Tagesmeldung, bis das Gebiet am Morgen neu meldet
            if d["gemeldet"][11:13] < "08":
                d["uebernommen"] = True
        if "lifte_offen" in d or "km_offen" in d:
            d = rest | d | km_web(gebiet)
            return d | vorhin(d, alt, jetzt) | {"quelle": q, "geprueft": jetzt}
        rest |= d
    if fehler:                              # Abfrage gescheitert: letzte Werte behalten
        return alt | {"geprueft": jetzt, "fehler": "; ".join(fehler)}
    return rest | {"geprueft": jetzt, "keine_daten": True}


def neu_lesen(gebiet, alt):
    d = pruefe(gebiet, {k: v for k, v in alt.items() if k != "anlaesse"})
    return d | anlaesse(gebiet, alt)


def main():
    gebiete = json.loads((DATA / "gebiete.json").read_text())["gebiete"]
    ziel = DATA / "status.json"
    alt = json.loads(ziel.read_text())["gebiete"] if ziel.exists() else {}
    for a in alt.values():
        a.pop("fehler", None)
    nur = set(sys.argv[1:])
    BILANZ.clear()
    wahl = [g for g in gebiete if not nur or g["id"] in nur]
    with ThreadPoolExecutor(4) as ex:
        neu = dict(zip([g["id"] for g in wahl], ex.map(lambda g: neu_lesen(g, alt.get(g["id"], {})), wahl)))
    out = {g["id"]: neu.get(g["id"]) or alt.get(g["id"]) for g in gebiete}
    out = {k: v for k, v in out.items() if v}
    quote = {art: [ok for a, ok in BILANZ if a == art] for art in URL}
    gestoert = [art for art, oks in quote.items() if oks and oks.count(False) > len(oks) / 2]
    for feld_, name in (("lifte_offen", "Lifte"), ("km_offen", "Pisten-km")):
        vorher, nachher = (sum(feld_ in x.get(g, {}) for g in neu) for x in (alt, neu))
        if nachher < vorher / 2:
            gestoert.append(name)            # Angabe fällt bei vielen Gebieten zugleich weg: Feld umbenannt
    ziel.write_text(json.dumps({"stand": datetime.now(ZEIT).isoformat(timespec="minutes"), "gestoert": gestoert, "gebiete": out},
                               ensure_ascii=False, indent=1) + "\n")
    kaputt = [k for k, v in neu.items() if v.get("fehler")]
    print(f"{len(neu)} geprüft, {sum('lifte_offen' in v for v in neu.values())} mit Liftdaten, Fehler: {kaputt or 'keine'}")
    if gestoert:
        sys.exit(f"Gestört: {', '.join(gestoert)}. Die Quelle ist nicht erreichbar oder hat ihre Seite umgebaut.")


if __name__ == "__main__":
    main()

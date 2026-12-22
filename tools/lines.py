"""Baut data/lines/<park-id>.json: Verlauf der Lines aus OpenStreetMap, Farbe/Länge wenn möglich vom Park.

Aufruf: python3 tools/lines.py [park-id ...]      (ohne IDs: alle Parks aus data/lines/quellen.json)
Offizielle Angaben stehen in data/lines/quellen.json und gehen OSM-Angaben immer vor.
"""
import json, math, re, sys, unicodedata
from datetime import date

import numpy as np

from osmdaten import ROOT, Hoehe, Osm

ZIEL = ROOT / "data/lines"
QUELLEN = json.loads((ZIEL / "quellen.json").read_text())
IMBA = {"0": "gruen", "1": "blau", "2": "rot", "3": "schwarz", "4": "schwarz"}
STS = {"0": "blau", "1": "blau", "2": "rot", "3": "schwarz", "4": "schwarz", "5": "schwarz", "6": "schwarz"}   # Singletrail-Skala
OSMFARBE = {"green": "gruen", "blue": "blau", "red": "rot", "black": "schwarz"}
STUFE = {"sehr leicht": "gruen", "leicht": "blau", "mittel": "rot", "schwer": "schwarz"}
TOUR = re.compile(r"Etappe|Étape|Stage \d|Travers|Surenen|Biketicket", re.I)     # Fernrouten, keine Park-Lines
REF = re.compile(r"^\s*((?:ST|L|LR|LE|SH|MB)[- ]?\d+[a-z]?|\d{1,4}[a-z]?)\s*[-–•:.]?\s+(?=\D)", re.I)


def norm(s):
    s = unicodedata.normalize("NFKD", REF.sub("", s or "").lower().replace("ß", "ss"))
    return re.sub(r"[^a-z0-9]", "", "".join(c for c in s if not unicodedata.combining(c)))


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0])))


def laenge(g):
    return sum(dist(a, b) for a, b in zip(g, g[1:]))


def verketten(ways):
    """Wege mit gemeinsamen Endknoten zu möglichst langen Zügen verbinden."""
    teile = [list(w) for w in ways if len(w) > 1]
    weiter = True
    while weiter:
        weiter = False
        for i in range(len(teile)):
            for j in range(i + 1, len(teile)):
                a, b = teile[i], teile[j]
                n = a + b[1:] if a[-1] == b[0] else b + a[1:] if b[-1] == a[0] else a + b[-2::-1] if a[-1] == b[-1] else a[::-1] + b[1:] if a[0] == b[0] else None
                if n:
                    teile[i] = n
                    del teile[j]
                    weiter = True
                    break
            if weiter:
                break
    return teile


def osm_farbe(tags):
    for t in tags:
        if t.get("mtb:scale:imba", "")[:1] in IMBA:
            return IMBA[t["mtb:scale:imba"][0]]
    for t in tags:
        if t.get("colour") in OSMFARBE:
            return OSMFARBE[t["colour"]]
    s = [t["mtb:scale"][0] for t in tags if t.get("mtb:scale", "")[:1] in STS]
    return STS[max(s)] if s else None


def kandidaten(o, q):
    """Bike-Lines im Gebiet, gruppiert nach Name: {norm: {name, ref, tags, ways}}"""
    dazu, weg = re.compile(q["dazu"], re.I) if q.get("dazu") else None, re.compile(q["weg"], re.I) if q.get("weg") else None
    g = {}

    def add(name, ref, tags, ids):
        k = norm(name)
        if not k or TOUR.search(name) or (weg and weg.search(name)):
            return
        e = g.setdefault(k, {"name": REF.sub("", name).strip(), "ref": ref, "tags": [], "ways": set()})
        e["ref"] = e["ref"] or ref
        e["tags"].append(tags)
        e["ways"] |= set(ids)

    def drin(w):
        b, geo = q.get("box"), o.geo(w)
        return bool(geo) and (not b or (b[0] < geo[0][0] < b[1] and b[2] < geo[0][1] < b[3]))

    offiziell = {norm(x) for l in q.get("lines", []) for x in [l["name"], *l.get("alias", [])]}
    for r in o.rels.values():
        t = r.get("tags", {})
        if t.get("route") == "mtb" and t.get("name") and t.get("roundtrip") != "yes":
            if norm(t["name"]) in offiziell or (dazu and dazu.search(t["name"])) or (
                    not q.get("nur_offiziell") and (t.get("mtb:type") or t.get("mtb:scale:imba"))):
                o.ergaenze(r)
                add(t["name"], t.get("ref"), t, [m["ref"] for m in r["members"] if m["type"] == "way" and m["ref"] in o.ways and drin(o.ways[m["ref"]])])
    for w in o.ways.values():
        t = w.get("tags", {})
        name = t.get("name") or t.get("mtb:name")
        if not name or "highway" not in t or t.get("highway") in ("residential", "unclassified", "tertiary", "secondary", "primary", "service") or not drin(w):
            continue
        bike = t.get("mtb:scale:imba") or t.get("mtb:type") or t.get("mtb") == "designated" or (
            t.get("mtb:scale") and (t.get("bicycle") == "designated" or t.get("foot") == "no"))
        if norm(name) in offiziell or (bike and not q.get("nur_offiziell")) or (dazu and dazu.search(name)):
            m = REF.match(name)
            add(name, m.group(1) if m else None, t, [w["id"]])
    return g


def baue(pid, hoehe):
    q, o = QUELLEN[pid], Osm(pid)
    g, lines = kandidaten(o, q), []

    def fertig(l, e):
        if e:
            zuege = verketten([o.geo(o.ways[i]) for i in e["ways"]])
            zuege = [z for z in zuege if laenge(z) > 25]
            if zuege:
                out = []
                for z in zuege:                       # Start oben, Ziel unten
                    h = hoehe([z[0][0], z[-1][0]], [z[0][1], z[-1][1]])
                    out.append(z if h[0] >= h[1] else z[::-1])
                out.sort(key=lambda z: -float(hoehe([z[0][0]], [z[0][1]])[0]))
                l["geo"] = [[[round(a, 6), round(b, 6)] for a, b in z] for z in out]
                ist = sum(map(laenge, out)) / 1000
                if l.get("km") and ist < l["km"] * .7:
                    l["teil"] = round(ist / l["km"], 2)      # OSM kennt nur einen Teil der Line
                if l.get("km") is None:
                    l["km"], l["km_quelle"] = round(sum(map(laenge, out)) / 1000, 1) or .1, "osm"
            l["ref"] = l.get("ref") or e["ref"]
        if not l.get("farbe"):
            if l.get("stufe"):
                l["farbe"], l["farbe_quelle"] = STUFE[l["stufe"]], "region" if l.get("stufe_quelle") else "stufe"
            else:
                l["farbe"] = osm_farbe(e["tags"]) if e else None
                l["farbe_quelle"] = "osm" if l["farbe"] else None
                l["farbe"] = l["farbe"] or "unbekannt"
        else:
            l["farbe_quelle"] = "park"
        l["farbe_quelle"] = l["farbe_quelle"] or "keine"
        for k in ("stufe", "stufe_quelle", "alias", "wege"):
            l.pop(k, None)
        lines.append({k: v for k, v in l.items() if v is not None})

    for l in q.get("lines", []):
        e = None
        for n in [l["name"], *l.get("alias", [])]:
            f = g.pop(norm(n), None)
            if f and e:
                e["ways"] |= f["ways"]; e["tags"] += f["tags"]
            e = e or f
        if l.get("wege"):                                    # von Hand zugeordnete OSM-Wege ohne Namen
            e = e or {"name": l["name"], "ref": None, "tags": [], "ways": set()}
            e["ways"] |= {i for i in l["wege"] if i in o.ways}
            e["tags"] += [o.ways[i]["tags"] for i in l["wege"] if i in o.ways]
        fertig(dict(l), e)
    for e in (e for e in g.values() if e["ways"]):
        fertig({"name": e["name"]}, e)
    # Dieselbe Line kann in OSM unter zwei Schreibweisen stehen: gleiche Geometrie nur einmal
    weg, neu = set(), []
    for l in lines:
        k = json.dumps(l.get("geo"))
        if l.get("geo") is None or k not in weg:
            neu.append(l)
        weg.add(k)
    lines = neu
    lines.sort(key=lambda l: (not l.get("geo"), ["gruen", "blau", "rot", "schwarz", "unbekannt"].index(l["farbe"]), l.get("ref") or "~", l["name"]))
    pts = [p for l in lines for z in l.get("geo", []) for p in z]
    lifte = []
    if pts:
        la, lo = np.array(pts).T
        for w in o.ways.values():
            t = w.get("tags", {})
            if t.get("aerialway") in ("gondola", "chair_lift", "cable_car", "mixed_lift", "drag_lift", "t-bar", "platter", "magic_carpet", "j-bar", "rope_tow"):
                z = o.geo(w)
                # nur Lifte, deren Bergstation nahe bei einer Line liegt
                if len(z) > 1:
                    z = z if hoehe([z[0][0]], [z[0][1]])[0] < hoehe([z[-1][0]], [z[-1][1]])[0] else z[::-1]
                    if np.min(np.hypot((la - z[-1][0]) * 111320, (lo - z[-1][1]) * 111320 * math.cos(math.radians(z[-1][0])))) < 250:
                        lifte.append({"name": t.get("name"), "art": t["aerialway"], "geo": [[round(a, 6), round(b, 6)] for a, b in z]})
    # Schlepplifte sind meist reine Skilifte: nur zeigen, wenn es keine Bahn gibt
    bahn = [x for x in lifte if x["art"] in ("gondola", "chair_lift", "cable_car", "mixed_lift")]
    lifte = bahn or lifte
    d = {"park": pid, "stand": date.today().isoformat(), "quelle": q.get("quelle"), "plan_url": q.get("plan"), "hinweis": q.get("hinweis"), "lines": lines, "lifte": lifte}
    return d


def main():
    hoehe = Hoehe()
    for pid in sys.argv[1:] or QUELLEN:
        d = baue(pid, hoehe)
        (ZIEL / f"{pid}.json").write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")))
        print(f"\n## {pid}: {sum(1 for l in d['lines'] if l.get('geo'))}/{len(d['lines'])} mit Verlauf, {len(d['lifte'])} Lifte")
        for l in d["lines"]:
            print(f"  {l['farbe']:9}{str(l['farbe_quelle']):6}{l.get('ref') or '':7}{l['name'][:42]:43}{l.get('km', '')} km  Züge {len(l.get('geo', []))}{' TEIL %.0f%%' % (l['teil'] * 100) if l.get('teil') else ''}")


if __name__ == "__main__":
    main()

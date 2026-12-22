"""Zeichnet pro Park ein Bergpanorama (data/lines/<id>.webp) aus Höhenmodell und Landbedeckung und
ergänzt data/lines/<id>.json um die Bildkoordinaten der Lines ("bild"), Lifte und Orte.

Aufruf: python3 tools/panorama.py [park-id ...]     (nach tools/lines.py)
Schräge Parallelprojektion: Bildhöhe = Tiefe*A + Meereshöhe*B. Die Blickrichtung wird so gewählt,
dass möglichst viele Lines auf den sichtbaren Hängen liegen.
"""
import json, math, sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter, gaussian_filter1d, distance_transform_edt, zoom

from osmdaten import PARKS, ROOT, Hoehe, Osm, landbedeckung

ZIEL = ROOT / "data/lines"
BREITE = 2200
A, B = .55, 1.0
TINTE = np.array([38, 46, 44.])
PALETTE = {"wiese": (205, 216, 188), "wald": (150, 176, 146), "fels": (190, 188, 181), "schnee": (244, 247, 249),
           "wasser": (128, 178, 200), "ort": (214, 208, 194)}


class Sicht:
    def __init__(self, lat0, lon0, winkel):
        self.lat0, self.lon0, self.k = lat0, lon0, 111320 * math.cos(math.radians(lat0))
        self.c, self.s = math.cos(winkel), math.sin(winkel)      # winkel = Blickrichtung ab Nord im Uhrzeigersinn

    def uv(self, lat, lon):
        x, y = (np.asarray(lon) - self.lon0) * self.k, (np.asarray(lat) - self.lat0) * 111320
        return x * self.c - y * self.s, x * self.s + y * self.c

    def ll(self, u, v):
        return self.lat0 + (-u * self.s + v * self.c) / 111320, self.lon0 + (u * self.c + v * self.s) / self.k


def blickrichtung(pts, hoehe):
    """Winkel mit dem höchsten Anteil sichtbarer, zum Betrachter geneigter Hänge."""
    la, lo = pts.T
    d = 25
    gx = (hoehe(la, lo + d / (111320 * np.cos(np.radians(la)))) - hoehe(la, lo - d / (111320 * np.cos(np.radians(la))))) / (2 * d)
    gy = (hoehe(la + d / 111320, lo) - hoehe(la - d / 111320, lo)) / (2 * d)
    best = max(np.radians(np.arange(0, 360, 10)), key=lambda w: np.mean(
        np.clip(g := gx * np.sin(w) + gy * np.cos(w), -.6, .6)) - 1.5 * np.mean(g < -A / B * .8))
    return float(best)


def glatt(uv, schritt):
    """Linie gleichmässig abtasten und leicht glätten, damit sie wie von Hand gezogen wirkt."""
    uv = np.asarray(uv, float)
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(uv, axis=0).T))]
    k = np.r_[True, np.diff(s) > 0]
    s, uv = s[k], uv[k]
    if len(s) < 2:
        return uv
    t = np.linspace(0, s[-1], max(3, int(s[-1] / schritt)))
    out = np.c_[np.interp(t, s, uv[:, 0]), np.interp(t, s, uv[:, 1])]
    g = gaussian_filter1d(out, 1.7, axis=0, mode="nearest")
    g[0], g[-1] = out[0], out[-1]
    return g


def tanne(h, rng):
    """Kleiner Nadelbaum mit Tuschekontur."""
    f = 4
    w = int(h * .62)
    im = Image.new("RGBA", ((w + 6) * f, (h + 6) * f))
    d = ImageDraw.Draw(im)
    g = rng.integers(-9, 10)
    farb, hell, ink = (62 + g, 104 + g, 84 + g, 255), (92 + g, 136 + g, 108 + g, 255), (32, 48, 42, 255)
    cx, o = (w / 2 + 3) * f, 3 * f
    d.rectangle([cx - f, (h * .84) * f + o, cx + f, h * f + o], fill=(92, 72, 54, 255))
    kon = [(cx, o)]
    for i, (y, b) in enumerate([(.42, .27), (.36, .17), (.66, .4), (.6, .26), (.88, .5)]):
        kon.append((cx + b * w * f, y * h * f + o))
    kon += [(2 * cx - x, y) for x, y in kon[:0:-1]]
    d.polygon(kon, fill=farb)
    d.polygon([(x if x < cx else cx - .06 * w * f, y) for x, y in kon], fill=hell)
    d.line(kon + kon[:1], fill=ink, width=int(f * .9), joint="curve")
    return im.resize((w + 6, h + 6), Image.LANCZOS)


def haus(gr, rng):
    f = 4
    w, h = int(gr * 1.5), int(gr * 1.15)
    im = Image.new("RGBA", ((w + 4) * f, (h + 4) * f))
    d = ImageDraw.Draw(im)
    p = lambda x, y: ((x * w + 2) * f, (y * h + 2) * f)
    ink = (38, 46, 44, 255)
    wand = [(236, 226, 204), (222, 200, 168), (240, 236, 226)][rng.integers(3)] + (255,)
    dach = [(150, 86, 66), (120, 108, 100), (134, 100, 78)][rng.integers(3)] + (255,)
    d.polygon([p(.05, .5), p(.3, .15), p(.5, .5), p(.5, 1), p(.05, 1)], fill=wand, outline=ink, width=f)
    d.polygon([p(.5, .5), p(.95, .5), p(.95, 1), p(.5, 1)], fill=tuple(int(c * .86) for c in wand[:3]) + (255,), outline=ink, width=f)
    d.polygon([p(.27, .05), p(.8, .05), p(1, .56), p(.5, .56)], fill=dach, outline=ink, width=f)
    d.rectangle([*p(.6, .7), *p(.72, .86)], fill=(90, 110, 118, 255))
    return im.resize((w + 4, h + 4), Image.LANCZOS)


def zeichne(pid):
    f = ZIEL / f"{pid}.json"
    d = json.loads(f.read_text())
    pts = np.array([p for l in d["lines"] for z in l.get("geo", []) for p in z])
    if not len(pts):
        return print(pid, "ohne Verlauf, kein Panorama")
    hoehe, o, rng = Hoehe(), Osm(pid), np.random.default_rng(7)
    w = blickrichtung(pts, hoehe)
    S = Sicht(*pts.mean(0), w)
    u, v = S.uv(*pts.T)
    ub, vb = max(np.ptp(u), 500), max(np.ptp(v), 500)
    ub = max(ub, vb * .9)
    um = (u.min() + u.max()) / 2
    u0, u1 = um - ub * .64, um + ub * .64
    v0, v1 = v.min() - max(vb * .13, ub * .1), v.max() + max(vb * .3, ub * .3)
    mpp = (u1 - u0) / BREITE                                    # Meter pro Bildpunkt

    # Gelände in Bildspalten (u) und Tiefe (v)
    nv = int((v1 - v0) / mpp / 1.5)
    U, V = np.meshgrid(np.linspace(u0, u1, BREITE), np.linspace(v0, v1, nv))
    g = 3
    Zk = hoehe(*S.ll(U[::g, ::g], V[::g, ::g]))
    Zk = gaussian_filter(Zk, 1.5)
    Z = zoom(Zk, (nv / Zk.shape[0], BREITE / Zk.shape[1]), order=1, grid_mode=True, mode="nearest")
    du, dv = (u1 - u0) / BREITE, (v1 - v0) / nv
    LB = landbedeckung(*S.ll(U[::2, ::2], V[::2, ::2])).repeat(2, 0).repeat(2, 1)[:nv, :BREITE]

    # Insel: abgerundeter Rand statt Kartenausschnitt
    x, y = (U - (u0 + u1) / 2) / ((u1 - u0) / 2), (V - (v0 + v1) / 2) / ((v1 - v0) / 2)
    wob = .012 * np.sin(9 * np.arctan2(y, x)) + .008 * np.sin(17 * np.arctan2(y, x) + 1)
    innen = np.abs(x) ** 2.4 + np.abs(y) ** 2.4 < (.975 + wob) ** 2.4

    H = (V * A + Z * B) / mpp
    H = np.where(innen, H, -1e9)
    unten, oben = H[innen].min(), H.max()
    rand = 26
    hoch = int(oben - unten) + 2 * rand + 34
    basis = oben + rand                                         # Bildzeile = basis - H
    zeile = lambda u_, v_, z_: basis - (v_ * A + z_ * B) / mpp

    # Pro Bildpunkt die vorderste sichtbare Geländestelle suchen
    cm = np.maximum.accumulate(H, axis=0)
    VI = np.full((hoch, BREITE), -1, np.int32)
    ziel = basis - np.arange(hoch)
    for c in range(BREITE):
        i = np.searchsorted(cm[:, c], ziel)
        s = cm[:, c] > -1e8
        if s.any():
            erst = int(np.argmax(s))
            i = np.where((i < nv) & (ziel >= cm[erst, c]), i, -1)
            VI[:, c] = i
    da = VI >= 0
    vi, ci = np.where(da, VI, 0), np.broadcast_to(np.arange(BREITE), VI.shape)

    # Farben: Landbedeckung weich gemischt, Schattierung in wenigen Stufen
    gross = max(1.5, 60 / mpp / 3)
    masken = {"wald": LB == 10, "fels": np.isin(LB, (60, 100)), "schnee": LB == 70, "wasser": LB == 80, "ort": LB == 50}
    Zg = gaussian_filter(Z, 5)
    gu, gv = np.gradient(Zg, du, axis=1), np.gradient(Zg, dv, axis=0)
    steil = np.hypot(gu, gv)
    farbe = np.empty(Z.shape + (3,), np.float32)
    farbe[:] = PALETTE["wiese"]
    masken["fels"] = masken["fels"] | ((steil > 1.0) & (LB != 10))
    for k in ("ort", "fels", "wald", "schnee", "wasser"):
        m = gaussian_filter(masken[k].astype(np.float32), 1 if k == "wasser" else gross * .7)
        m = np.clip((m - .35) / .3, 0, 1)[..., None]
        farbe += m * (np.array(PALETTE[k], np.float32) - farbe)
    n = 1 / np.sqrt(1 + (gu * 1.5) ** 2 + (gv * 1.5) ** 2)
    licht = (gu * 1.5 * .62 - gv * 1.5 * -.12 + .78) * n            # Licht von links oben
    licht = np.clip((licht - .1) / 1.0, 0, 1)
    stufe = licht * 5
    stufe = (np.floor(stufe) + np.clip((stufe % 1 - .5) * 2.2 + .5, 0, 1)) / 5
    farbe *= (.70 + .42 * stufe)[..., None]

    bild = np.full((hoch, BREITE, 3), 255, np.float32)
    bild[da] = farbe[vi[da], ci[da]]

    # Wege, Strassen und Bäche als feine Striche in Geländelage
    lage = Image.new("RGBA", (BREITE, hoch))
    ld = ImageDraw.Draw(lage)

    def punkte(geo, schritt=10):
        la, lo = np.array(geo, float).T
        uv = glatt(np.c_[S.uv(la, lo)], schritt)
        z = hoehe(*S.ll(*uv.T))
        z = gaussian_filter1d(z, 1.5, mode="nearest") if len(z) > 6 else z
        return np.c_[(uv[:, 0] - u0) / mpp, zeile(uv[:, 0], uv[:, 1], z)], uv

    def sichtbar(px, uv):
        X, Y = np.clip(px[:, 0].astype(int), 0, BREITE - 1), np.clip(px[:, 1].astype(int) + 2, 0, hoch - 1)
        i = VI[Y, X]
        return (px[:, 0] >= 0) & (px[:, 0] < BREITE) & (i >= 0) & (np.abs(v0 + i * dv - uv[:, 1]) < 90)

    for way in o.ways.values():
        t = way.get("tags", {})
        hw = t.get("highway")
        stil = (((244, 240, 230, 255), 7) if hw in ("primary", "secondary", "tertiary", "trunk", "motorway") else
                ((240, 235, 222, 235), 4) if hw in ("residential", "unclassified") else
                ((233, 226, 208, 190), 3) if hw == "track" else
                ((120, 170, 194, 255), 5) if t.get("waterway") == "river" else
                ((132, 176, 196, 170), 2) if t.get("waterway") == "stream" else None)
        if not stil or t.get("tunnel"):
            continue
        geo = o.geo(way)
        if len(geo) < 2:
            continue
        px, uv = punkte(geo, 14)
        s = sichtbar(px, uv)
        for i in range(len(px) - 1):
            if s[i] and s[i + 1]:
                ld.line([tuple(px[i]), tuple(px[i + 1])], fill=stil[0], width=stil[1])
    al = np.asarray(lage).astype(np.float32)
    a = al[..., 3:] / 255
    bild = bild * (1 - a) + al[..., :3] * a

    # Tuschelinien an Geländekanten und am Inselrand
    tiefe = np.where(da, vi * dv, -9e3)
    sprung = np.zeros_like(tiefe)
    sprung[1:] = np.abs(np.diff(tiefe, axis=0))
    kante = np.clip((sprung - 70) / 260, 0, 1) * da
    kante = np.maximum(kante, np.roll(kante, 1, 0) * .7)
    aussen = da & (distance_transform_edt(da) < 3.2)
    ink = np.maximum(gaussian_filter(kante, .8) * 1.25, aussen).clip(0, .92)[..., None]
    bild = bild * (1 - ink) + TINTE * ink

    # Lines und Lifte in Bildkoordinaten; Bäume halten Abstand
    frei = Image.new("L", (BREITE, hoch))
    fd = ImageDraw.Draw(frei)
    r1 = lambda px: [[round(float(a), 1), round(float(b), 1)] for a, b in px]
    verdeckt = gesamt = 0
    for l in d["lines"]:
        l.pop("bild", None)
        if not l.get("geo"):
            continue
        l["bild"] = []
        hm = 0
        for z in l["geo"]:
            px, uv = punkte(z, max(6, mpp * 2.6))
            s = sichtbar(px, uv)
            verdeckt += int((~s).sum()); gesamt += len(s)
            l["bild"].append(r1(px))
            fd.line([tuple(p) for p in px], fill=255, width=20)
            hz = hoehe(*np.array([z[0], z[-1]]).T)
            hm += max(0, float(hz[0] - hz[1]))
        if l.get("hm") is None or l.get("hm_quelle") == "gelaende":
            l["hm"], l["hm_quelle"] = int(round(hm, -1)), "gelaende"
    for x in d["lifte"]:
        la, lo = np.array(x["geo"]).T
        uu, vv = S.uv(la, lo)
        x["bild"] = r1(np.c_[(uu - u0) / mpp, zeile(uu, vv, hoehe(la, lo) + 8)])
        if any(not (0 < a < BREITE and 0 < b < hoch) or VI[int(b) + 12 if b < hoch - 13 else int(b), int(a)] < 0 for a, b in (x["bild"][0], x["bild"][-1])):
            del x["bild"]                                       # reicht über den Bildrand hinaus
            continue
        fd.line([tuple(p) for p in x["bild"]], fill=255, width=9)
        for e in (x["bild"][0], x["bild"][-1]):
            fd.ellipse([e[0] - 26, e[1] - 34, e[0] + 26, e[1] + 14], fill=255)
    belegt = np.asarray(frei) > 0

    # Orte: Berghütten und Restaurants beschriftet, Dörfer als Häuschen
    dinge, orte = [], []
    def setze(la, lo):
        uu, vv = S.uv(la, lo)
        px = np.array([[(uu - u0) / mpp, zeile(uu, vv, float(hoehe([la], [lo])[0]))]])
        return px[0], bool(sichtbar(px, np.array([[uu, vv]]))[0])
    sperr = []
    def platz(p, r):
        if any(math.hypot(p[0] - q[0], p[1] - q[1]) < r for q in sperr):
            return False
        sperr.append(p)
        return True
    obj = [(e.get("tags", {}), [(e["lat"], e["lon"])]) for e in o.nodes.values() if e.get("tags")] + \
          [(e["tags"], o.geo(e)) for e in o.ways.values() if e.get("tags")]
    for t, geo in obj:
        if not geo or not t.get("name"):
            continue
        if t.get("tourism") == "alpine_hut" or t.get("amenity") == "restaurant":
            la, lo = np.mean(geo, axis=0)
            p, s = setze(la, lo)
            nah = min(np.min(np.hypot(p[0] - np.array(l)[:, 0], p[1] - np.array(l)[:, 1])) for y in [*d["lines"]] for l in y.get("bild", [])) if s else 9e9
            if s and nah < 170 and platz(p, 85):
                orte.append({"name": t["name"], "bild": [round(float(p[0]), 1), round(float(p[1]), 1)]})
                dinge.append((p[1], p, haus(26, rng)))
    haeuser = [geo for t, geo in obj if t.get("building") and len(geo) > 2]
    rng.shuffle(haeuser)
    for geo in haeuser[:4000]:
        p, s = setze(*np.mean(geo, axis=0))
        if s and not belegt[int(np.clip(p[1], 0, hoch - 1)), int(np.clip(p[0], 0, BREITE - 1))] and platz(p, 30):
            dinge.append((p[1], p, haus(int(rng.integers(12, 16)), rng)))

    # Wald: versetztes Raster im Bild, nur wo Wald steht und keine Line verläuft
    fern = distance_transform_edt(~belegt)
    sorten = {h: [tanne(h, rng) for _ in range(6)] for h in range(15, 27)}
    yy = 10
    while yy < hoch - 4:
        for xx in np.arange(8 + (yy // 11 % 2) * 9, BREITE - 8, 18):
            X, Y = int(xx + rng.normal(0, 4)), int(yy + rng.normal(0, 3))
            if not (0 <= X < BREITE and 0 <= Y < hoch) or VI[Y, X] < 0:
                continue
            if LB[VI[Y, X], X] != 10 or rng.random() < .22 or aussen[max(0, Y - 3):Y + 6, X].any():
                continue
            h = int(np.clip(rng.normal(21, 2.4) * (1.1 - .35 * VI[Y, X] / nv), 15, 26))
            # Der Baum ragt nach oben: auch dort darf keine Line verlaufen
            if fern[Y, X] < 3 or fern[max(0, Y - h), X] < 3 or fern[max(0, Y - h // 2), X] < 3 or any(abs(X - q[0]) < 16 and -20 < Y - q[1] < 12 for q in sperr):
                continue
            dinge.append((Y, (X, Y), sorten[h][rng.integers(6)]))
        yy += 11

    im = Image.fromarray(bild.clip(0, 255).astype(np.uint8)).convert("RGBA")
    for _, p, sp in sorted(dinge, key=lambda t: t[0]):
        im.alpha_composite(sp, (max(0, int(p[0] - sp.width / 2)), max(0, int(p[1] - sp.height + 4))))
    # Schlagschatten unter der Insel, transparenter Hintergrund
    al = np.maximum(da * 255, (np.asarray(im)[..., :3].min(2) < 250) * 255).astype(np.uint8)
    im.putalpha(Image.fromarray(al).filter(ImageFilter.GaussianBlur(.6)))
    sch = Image.new("RGBA", im.size)
    sch.putalpha(Image.fromarray((np.roll(da, 16, 0) * 90).astype(np.uint8)).filter(ImageFilter.GaussianBlur(9)))
    sch.alpha_composite(im)
    sch.save(ZIEL / f"{pid}.webp", quality=72, method=6)
    d["panorama"] = {"breite": BREITE, "hoehe": hoch, "nord": round(math.degrees(w)) % 360}
    d["orte"] = orte
    f.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")))
    print(f"{pid}: {BREITE}x{hoch}, Blick {d['panorama']['nord']}°, {(ZIEL / f'{pid}.webp').stat().st_size // 1024} KB, "
          f"{verdeckt / gesamt:.0%} der Punkte verdeckt, {len(orte)} Orte, {len(dinge)} Objekte", flush=True)


if __name__ == "__main__":
    for pid in sys.argv[1:] or [f.stem for f in sorted(ZIEL.glob("*.json")) if f.stem in PARKS]:
        zeichne(pid)

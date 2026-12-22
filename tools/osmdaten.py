"""Gemeinsame Helfer: OSM-Ausschnitte (API 0.6, gecacht), Höhenmodell (Terrarium-Kacheln), Landbedeckung (ESA WorldCover)."""
import io, json, math, os, subprocess, time
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
CACHE = Path(os.environ.get("BP_CACHE", "/tmp/osm"))
CACHE.mkdir(parents=True, exist_ok=True)
PARKS = {p["id"]: p for p in json.loads((ROOT / "data/parks.json").read_text())["parks"]}
M = 111320.0
# Halbe Kantenlänge des Suchgebiets in km (Standard 4), grössere Gebiete einzeln
RADIUS = {"portes-du-soleil-fr-chatel-les-gets-morz": 8, "bikecircus-saalbach-hinterglemm": 7, "bike-republic-solden": 6,
          "livigno-mottolino-bikepark-carosello-300": 5, "bikepark-serfaus-fiss-ladis": 5.5,
          "3-lander-enduro-trails-nauders": 6, "biketrails-flims-laax": 6.5, "verbier-bikepark": 5}


def hole(url, ziel):
    r = subprocess.run(["curl", "-s", "-m", "120", "-A", "trail-map-builder/1.0", "-w", "%{http_code}", "-o", f"{ziel}.t", url],
                       capture_output=True, text=True).stdout
    if r == "200":
        os.replace(f"{ziel}.t", ziel)
    return r


def osm_box(b, out, tiefe=0):
    """OSM-Karte für eine Box; bei zu vielen Objekten (HTTP 400) vierteln."""
    f = CACHE / ("raw_%.4f_%.4f_%.4f_%.4f.json" % b)
    if not f.exists():
        for _ in range(4):
            r = hole("https://api.openstreetmap.org/api/0.6/map.json?bbox=%f,%f,%f,%f" % b, f)
            time.sleep(1.2)
            if r == "200":
                break
            if r == "400" and tiefe < 4:
                mx, my = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
                for c in ((b[0], b[1], mx, my), (mx, b[1], b[2], my), (b[0], my, mx, b[3]), (mx, my, b[2], b[3])):
                    osm_box(c, out, tiefe + 1)
                return
            time.sleep(10)
        else:
            raise RuntimeError(f"OSM-Abruf fehlgeschlagen: {b}")
    out.append(f)


class Osm:
    def __init__(self, pid):
        p = PARKS[pid]
        dy = RADIUS.get(pid, 4) / 111.2
        dx = dy / math.cos(math.radians(p["lat"]))
        fs = []
        osm_box((p["lon"] - dx, p["lat"] - dy, p["lon"] + dx, p["lat"] + dy), fs)
        self.nodes, self.ways, self.rels = {}, {}, {}
        for f in fs:
            for e in json.loads(f.read_text())["elements"]:
                {"node": self.nodes, "way": self.ways, "relation": self.rels}[e["type"]][e["id"]] = e

    def ergaenze(self, rel):
        """Teile einer Route nachladen, die ausserhalb des Suchgebiets liegen. Sonst hört die Line mittendrin auf."""
        if all(m["ref"] in self.ways for m in rel["members"] if m["type"] == "way"):
            return
        f = CACHE / f"rel_{rel['id']}.json"
        if not f.exists():
            time.sleep(1.2)
            if hole(f"https://api.openstreetmap.org/api/0.6/relation/{rel['id']}/full.json", f) != "200":
                raise RuntimeError(f"OSM-Route {rel['id']} fehlt")
        for e in json.loads(f.read_text())["elements"]:
            if e["type"] != "relation":
                {"node": self.nodes, "way": self.ways}[e["type"]].setdefault(e["id"], e)

    def geo(self, way):
        return [(self.nodes[n]["lat"], self.nodes[n]["lon"]) for n in way["nodes"] if n in self.nodes]


class Hoehe:
    """Höhe in m ü. M. aus Terrarium-Kacheln (öffentlicher AWS-Datensatz), bilinear."""
    def __init__(self, z=13):
        self.z, self.k = z, {}

    def _kachel(self, x, y):
        if (x, y) not in self.k:
            f = CACHE / f"dem_{self.z}_{x}_{y}.png"
            if not f.exists() and hole(f"https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{self.z}/{x}/{y}.png", f) != "200":
                raise RuntimeError(f"Höhenkachel {x}/{y} fehlt")
            a = np.asarray(Image.open(io.BytesIO(f.read_bytes())).convert("RGB")).astype(np.float32)
            self.k[x, y] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        return self.k[x, y]

    def __call__(self, lat, lon):
        from scipy.ndimage import map_coordinates
        lat, lon = np.asarray(lat, float), np.asarray(lon, float)
        n = 256 * 2 ** self.z
        px = (lon + 180) / 360 * n - .5
        r = np.radians(lat)
        py = (1 - np.arcsinh(np.tan(r)) / np.pi) / 2 * n - .5
        x0, x1, y0, y1 = (int(v) for v in (px.min() // 256, (px.max() + 1) // 256, py.min() // 256, (py.max() + 1) // 256))
        g = np.block([[self._kachel(x, y) for x in range(x0, x1 + 1)] for y in range(y0, y1 + 1)])
        return map_coordinates(g, [py - y0 * 256, px - x0 * 256], order=1, mode="nearest")


def landbedeckung(lat, lon):
    """ESA WorldCover 2021 (10 m): 10 Wald, 30 Wiese, 50 bebaut, 60 Fels, 70 Schnee/Eis, 80 Wasser."""
    import rasterio
    from rasterio.windows import from_bounds
    os.environ["AWS_NO_SIGN_REQUEST"] = "YES"
    lat, lon = np.asarray(lat), np.asarray(lon)
    out = np.full(lat.shape, 30, np.uint8)
    for la in range(int(lat.min() // 3 * 3), int(lat.max()) + 1, 3):
        for lo in range(int(lon.min() // 3 * 3), int(lon.max()) + 1, 3):
            m = (lat >= la) & (lat < la + 3) & (lon >= lo) & (lon < lo + 3)
            if not m.any():
                continue
            u = f"/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N{la:02d}E{lo:03d}_Map.tif"
            with rasterio.open(u) as d:
                w = from_bounds(lon[m].min(), lat[m].min(), lon[m].max(), lat[m].max(), d.transform).round_offsets().round_lengths()
                a = d.read(1, window=w)
                t = d.window_transform(w)
            c = np.clip(((lon[m] - t.c) / t.a).astype(int), 0, a.shape[1] - 1)
            r = np.clip(((lat[m] - t.f) / t.e).astype(int), 0, a.shape[0] - 1)
            out[m] = a[r, c]
    return out

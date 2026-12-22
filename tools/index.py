"""Schreibt data/lines/index.json: Anzahl Lines je Farbe für die Parkliste."""
import json
from collections import Counter

from osmdaten import PARKS, ROOT

Z = ROOT / "data/lines"
idx = {}
for f in sorted(Z.glob("*.json")):
    if f.stem in PARKS:
        L = json.loads(f.read_text())["lines"]
        if any(l.get("geo") for l in L):               # ohne Verlauf kein Plan
            idx[f.stem] = {"n": len(L), "farben": dict(Counter(l["farbe"] for l in L))}
(Z / "index.json").write_text(json.dumps(idx, separators=(",", ":")))
print(len(idx), "Parks")

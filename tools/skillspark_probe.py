"""Temporär: zeigt, welche Abfragen das eingebettete Auslastungs-Panel macht. Zugangsdaten werden nie ausgegeben."""
import json, re
from playwright.sync_api import sync_playwright
B = "https://auslastungsanzeige.ch:3000"
def red(s):
    s = re.sub(r'([?&](?:u|p|user|password|token|apikey)=)[^&"\s]+', r'\1***', s, flags=re.I)
    return re.sub(r'("(?:password|basicAuth|username|token|apiKey|user)"\s*:\s*)"[^"]*"', r'\1"***"', s, flags=re.I)
with sync_playwright() as p:
    b = p.chromium.launch()
    for rng in ("now-3h", "now-7d"):
        pg = b.new_page()
        def on(r):
            if r.request.resource_type not in ("xhr", "fetch"): return
            try: body = r.text()
            except Exception as e: body = repr(e)
            print("##", rng, r.status, r.request.method, red(r.url)[:600])
            print("   POST:", red(r.request.post_data or "")[:1500])
            print("   BODY", len(body), red(body)[:3500])
        pg.on("response", on)
        try:
            pg.goto(f"{B}/d-solo/HN-xMaAMk/skills-park?orgId=1&from={rng}&to=now&panelId=8", timeout=45000)
            pg.wait_for_timeout(8000)
            print("TEXT", rng, repr(pg.inner_text("body")[:500]))
        except Exception as e:
            print("FEHLER", repr(e)[:500])
        pg.close()
    b.close()

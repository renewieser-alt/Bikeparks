"""Geplanter Lauf der Skikarte: aktualisiert zu festen Uhrzeiten, auch wenn GitHub den Lauf Stunden zu spät startet.

GitHub startet geplante Läufe oft 3 bis 8 Stunden verspätet. Darum plant ski.yml viele Läufe, und jeder
  1. holt eine verpasste Aktualisierung sofort nach,
  2. wartet danach auf die nächste Uhrzeit aus ZEITEN, solange sie in die maximale Laufzeit passt.
Ist nichts zu tun, endet er sofort. Pro Uhrzeit wird so höchstens einmal abgefragt.
"""
import json, subprocess, sys, time
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ZEITEN = ["07:30", "08:45", "17:40"]        # Schweizer Zeit; viele Gebiete melden erst zwischen 07:00 und 09:00
MAX_WARTEN = timedelta(hours=5, minutes=30)  # GitHub bricht Jobs nach 6 Stunden ab
ZEIT = ZoneInfo("Europe/Zurich")
WURZEL = Path(__file__).resolve().parents[2]
STATUS = "ski/data/status.json"


def jetzt():
    return datetime.now(ZEIT)


def termine(t):
    """Letzter und nächster Termin rund um t."""
    alle = [datetime.fromisoformat(f"{t.date() + timedelta(days=d)}T{z}").replace(tzinfo=ZEIT)
            for d in (-1, 0, 1) for z in ZEITEN]
    return max(x for x in alle if x <= t), min(x for x in alle if x > t)


def git(*args):
    subprocess.run(["git", *args], cwd=WURZEL, check=True)


def stand():
    git("pull", "--quiet", "--rebase")
    return datetime.fromisoformat(json.loads((WURZEL / STATUS).read_text())["stand"])


def aktualisieren():
    subprocess.run([sys.executable, ".github/scripts/ski.py"], cwd=WURZEL, check=True)
    git("add", STATUS)
    git("commit", "--quiet", "-m", "Skikarte aktualisiert")
    git("pull", "--quiet", "--rebase")
    git("push", "--quiet")


def main():
    ende = jetzt() + MAX_WARTEN
    while True:
        letzter, naechster = termine(jetzt())
        if stand() < letzter:
            print(f"Termin {letzter:%d.%m. %H:%M} fällig, aktualisiere um {jetzt():%H:%M}", flush=True)
            aktualisieren()
        if naechster > ende:
            print(f"Nächster Termin {naechster:%d.%m. %H:%M} liegt zu weit weg, ein späterer Lauf übernimmt")
            return
        print(f"Warte auf {naechster:%d.%m. %H:%M}", flush=True)
        while (rest := naechster.timestamp() - time.time()) > 0:
            time.sleep(min(rest + 1, 300))


if __name__ == "__main__":
    main()

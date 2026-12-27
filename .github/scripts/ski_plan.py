"""Reserve für die Skikarte. Den pünktlichen Start um 07:30, 08:45 und 17:40 macht das Google-Skript tools/waechter.gs.
Bleibt er aus, springt dieser geplante Lauf 20 Minuten später ein.

GitHub startet geplante Läufe Stunden verspätet und lässt viele aus. Darum plant ski.yml viele Läufe, und jeder
  1. holt eine verpasste Aktualisierung sofort nach,
  2. wartet danach auf die nächste Uhrzeit aus ZEITEN, solange sie in die maximale Laufzeit passt.
Ist nichts zu tun, endet er sofort. Pro Uhrzeit wird so höchstens einmal abgefragt.
Mit dem Argument "sofort" aktualisiert er einmal ohne Zeitplan, so startet ihn das Google-Skript.
"""
import json, subprocess, sys, time
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ZEITEN = ["07:50", "09:05", "18:00"]        # Schweizer Zeit; viele Gebiete melden erst zwischen 07:00 und 09:00
FRISCH = timedelta(minutes=40)               # so alt darf der Stand zum Termin sein, damit nichts zu tun ist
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
    """Fragt ab und sichert das Ergebnis. Auch bei gestörter Quelle, dann ist der Rückgabewert nicht 0."""
    code = subprocess.run([sys.executable, ".github/scripts/ski.py"], cwd=WURZEL).returncode
    git("add", STATUS)
    if subprocess.run(["git", "diff", "--cached", "--quiet"], cwd=WURZEL).returncode == 0:
        raise SystemExit(code or "status.json wurde nicht geschrieben")
    git("commit", "--quiet", "-m", "Skikarte aktualisiert")
    for versuch in range(4):                 # andere Actions können zwischen pull und push etwas hochladen
        try:
            git("pull", "--quiet", "--rebase")
            git("push", "--quiet")
            return code
        except subprocess.CalledProcessError:
            if versuch == 3:
                raise
            time.sleep(5 * (versuch + 1))


def main():
    if sys.argv[1:] == ["sofort"]:
        git("pull", "--quiet", "--rebase")   # ein Lauf in der Warteschlange startet auf altem Stand
        sys.exit(aktualisieren())
    ende, gestoert = jetzt() + MAX_WARTEN, 0
    while True:
        letzter, naechster = termine(jetzt())
        if stand() < letzter - FRISCH:
            print(f"Termin {letzter:%d.%m. %H:%M} fällig, aktualisiere um {jetzt():%H:%M}", flush=True)
            gestoert = aktualisieren() or gestoert
        if naechster > ende:
            print(f"Nächster Termin {naechster:%d.%m. %H:%M} liegt zu weit weg, ein späterer Lauf übernimmt")
            sys.exit(gestoert)
        print(f"Warte auf {naechster:%d.%m. %H:%M}", flush=True)
        while (rest := naechster.timestamp() - time.time()) > 0:
            time.sleep(min(rest + 1, 300))


if __name__ == "__main__":
    main()

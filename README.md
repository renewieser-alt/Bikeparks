# Bikeparks ab Wil

Web-App mit Bikeparks in CH/AT/DE (plus IT/FR): Preise, Saison, Strecken, Status.

- `data/parks.json` – Stammdaten (manuell recherchiert, Basis Excel Okt. 2026). Hier Parks/URLs ergänzen.
- `data/status.json` – wird täglich von der Action **Bikeparks prüfen** geschrieben: Prüfdatum, Fehler, letzter Erfolg, Hinweise.
- `data/snapshots/` – Textabbild der offiziellen Seiten (zum Nachvollziehen von Änderungen).

## KI-Auswertung (optional)
Secret `ANTHROPIC_API_KEY` unter *Settings → Secrets and variables → Actions* anlegen. Dann liest Claude
die Seitentexte und liefert Saison, Status, Tagespreise und Strecken. Nur bei geänderten Seiten und max. 1× pro Woche je Park.
Modell über Variable `CLAUDE_MODEL` wählbar (Standard `claude-opus-5-5`, günstiger: `claude-haiku-5-5`).

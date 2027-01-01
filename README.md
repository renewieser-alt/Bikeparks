# Bikeparks ab Wil

Web-App mit Bikeparks in CH/AT/DE (plus IT/FR): Preise, Saison, Strecken, Status.

- `data/parks.json` – Stammdaten (manuell recherchiert, Basis Excel Okt. 2026). Hier Parks/URLs ergänzen.
- `data/status.json` – wird täglich von der Action **Bikeparks prüfen** geschrieben: Prüfdatum, Fehler, letzter Erfolg, Hinweise.
- `data/snapshots/` – Textabbild der offiziellen Seiten (zum Nachvollziehen von Änderungen).

## Streckenpläne
Pro Park ein gezeichnetes Bergpanorama mit allen Lines, filterbar nach Farbe (`plan.js`).
Panorama und Karte zeigen den Berg oben (`panorama.nord` = Himmelsrichtung, die nach oben zeigt).

Die Karte daneben (`plan3d.js`) zeichnet MapLibre im Browser: 3D-Gelände, Höhenlinien, Pfeile in Fahrtrichtung, in CH/AT auch Luftbild. Alles ohne API-Key:
OpenFreeMap (Vektorkarte), Terrain Tiles (Höhen), swisstopo und basemap.at (Luftbild). MapLibre liegt in `vendor/maplibre` und lädt erst beim Öffnen der Karte.
Stile: Comic (Standard, `comic.js`, Gebäude und POIs aus der Karte ab Zoom 13, Bäume werden im Browser gestreut), Relief, Luftbild. Schrift «Patrick Hand» (OFL) in `vendor/patrick-hand`.

- `data/lines/quellen.json` – offizielle Angaben der Parks (Farbe/Stufe, Länge, Nummer, Schreibweisen). Von Hand gepflegt, geht OSM immer vor.
- `data/lines/<park-id>.json` und `.webp` – erzeugt, nicht von Hand ändern.
- Neu erzeugen: `pip install numpy scipy pillow rasterio`, dann in `tools/`:
  `python3 lines.py <park-id>` → `python3 panorama.py <park-id>` → `python3 index.py`

Quellen: Verläufe © OpenStreetMap-Mitwirkende (ODbL), Höhen Terrain Tiles (AWS/Tilezen), Landbedeckung © ESA WorldCover 2021 (CC BY 4.0).
Die Pläne der Parks sind nicht kopiert, nur verlinkt.

## KI-Auswertung (optional)
Secret `ANTHROPIC_API_KEY` unter *Settings → Secrets and variables → Actions* anlegen. Dann liest Claude
die Seitentexte und liefert Saison, Status, Tagespreise und Strecken. Nur bei geänderten Seiten und max. 1× pro Woche je Park.
Modell über Variable `CLAUDE_MODEL` wählbar (Standard `claude-opus-5-5`, günstiger: `claude-haiku-5-5`).

## Skikarte (`ski/`)
Skigebiete bis 110 km Luftlinie um Wil: Familienpreis (2 Erwachsene, 2 Kinder im Primarschulalter), Kindereignung, Schneehöhe, offene Lifte und Pisten.
Adresse: https://renewieser-alt.github.io/Bikeparks/ski/

- `ski/data/gebiete.json` – Stammdaten, von Hand gepflegt: Preise mit Quelle (`preise_stand`), Kinder, Lage, Abfragequellen. `preis.fam` nur setzen, wenn der Familientarif günstiger ist als die Einzelkarten.
- `ski/data/status.json` – schreibt die Action **Skikarte aktualisieren** (`.github/scripts/ski.py`) von November bis April dreimal täglich um 07:30, 08:45 und 17:40 (gestartet vom Google-Skript `tools/waechter.gs`, Reserve ist der Zeitplan auf GitHub mit `.github/scripts/ski_plan.py`). Quellen: Schweiz Tourismus (`ms:`), schneehoehen.de (`sh:`), ohne API-Key. Fällt eine Quelle aus oder baut sie ihre Seite um, bleiben die letzten Werte stehen, `gestoert` nennt die Quelle, der Lauf wird rot und der Wächter schreibt ein Mail.
- `fahrt` = Fahrzeit ab Wil in Minuten (OSRM, ohne Verkehr, bis zur letzten befahrbaren Strasse + 5 min, einmalig gerechnet). Für ein neues Gebiet nachtragen.
- `berg` = Bergstation des höchsten Lifts im Umkreis (OSM, Höhe aus Terrain Tiles). Das Wetter in der Liste gilt dort, in den Details zusätzlich für den Ort.
- `preis.mofr` / `preis.sasu` = optionale Preise nur für Montag bis Freitag bzw. Samstag/Sonntag. Sie überschreiben den Grundpreis am passenden Tag.
- Sonne, Wind und Neuschnee für heute plus 3 Tage lädt der Browser direkt von Open-Meteo (ohne Key, 3 h im Browser zwischengespeichert). Der Wind ist die stärkste Böe von 8 bis 17 Uhr aus den Stundenwerten, angezeigt ab 50 km/h.
- Tagesstatus (`ski/lage.js`): Eine heutige Meldung mit offenen Liften geht den Saisondaten vor. Meldet ein Gebiet zwischen 16 und 8 Uhr 0 Lifte bei offenen Pisten (z.B. Laax nach Betriebsschluss), behält `ski.py` die Lifte der letzten Tagesmeldung. Ab 18 h ohne neuen Stand warnt der Kopf.
- War ein Gebiet offen und meldet danach 0 Lifte (Sturm, Feierabend), legt `ski.py` die letzte offene Meldung unter `vorhin` ab, mit der Zeit der Schliessung in `zu`. Es gilt bis zur nächsten Morgenmeldung weiter als offen, auch für heute, mit dem Hinweis «am Nachmittag geschlossen». Nur wer schon am Vormittag schliesst, ist für heute zu. Skikarte und Startseite rechnen gleich (`fuerTag` in `ski/lage.js`).
- **Offline**: Nach einmaligem Öffnen mit Netz startet die Seite auch ohne (`ski/sw.js`, `ski/offline.js`). Mit Netz gelten immer die frischen Daten, der Speicher ist nur die Reserve, der Kopf zeigt dann «Offline, Stand …». Vom Kartenhintergrund bleiben nur angeschaute Ausschnitte (max. 600 Kacheln, OpenFreeMap erlaubt offline 3000 und 50 MB je Download). Neue Dateien der Seite in `HUELLE` in `offline.js` ergänzen. Gilt nur für `ski/`, die anderen Apps bleiben unberührt.
- **Zurück-Taste und Links** (`ski/verlauf.js`): Jedes offene Blatt hat einen Eintrag im Browserverlauf, «Zurück» schliesst das oberste. `ski/#gebiet=<id>` öffnet ein Gebiet direkt, der Knopf **Teilen** verschickt diesen Link. Eine `id` in `gebiete.json` darum nicht mehr ändern.
- Fällt Open-Meteo aus, steht unter den Filtern ein Hinweis, mit dem Alter der letzten Prognose, falls eine gespeichert ist.
- Knopf **Pistenplan**: `plan` in `gebiete.json` (von Hand) geht vor, sonst gilt `plan` in `status.json`, das `ski.py` bei Schweiz Tourismus mitliest. Fehlen beide, gibt es keinen Knopf. Die App verlinkt nur und zeigt keine Pläne an (Urheberrecht).
- **Talabfahrt**: `talabfahrt_offen` / `talabfahrten` in `status.json` aus beiden Quellen (schneehoehen.de nennt nur offen oder geschlossen, also 1 oder 0). Die Liste zeigt nur «Talabfahrt zu», die Details immer den Stand. Ohne Angabe steht nichts.
- **Anlässe**: Bei den Gebieten in `ANLAESSE` (`ski.py`, zurzeit Grüsch-Danusa, Flumserberg, Pizol und Malbun) liest die Action die nächsten 30 Tage von der Website. Lässt sich eine Seite nicht lesen, bleiben die letzten stehen und der Lauf warnt nur (kein Mail). Andere Gebiete von Hand in `gebiete.json`: `anlaesse` mit `von`, `titel` und optional `bis`, `wann` (Zeit und Ort), `link`. `anlaesse_web` = Link zur Übersicht. Vergangene blendet die Seite aus. Die Einträge von Hand (Migros Ski Days, Stand 31.12.2026) vor jeder Saison erneuern.
- Preise und die `plan`-Links von Hand vor jeder Saison prüfen, vor allem PDF-Adressen mit Saison im Namen (Damüls).

## Skills Park Auslastung (`skillspark/`)
Wann der Skills Park Winterthur leer oder voll ist: typische Woche, heutiger Verlauf, Monate, getrennt nach Schulzeit und Schulferien.
Adresse: https://renewieser-alt.github.io/Bikeparks/skillspark/

- `skillspark/data/auslastung-JJJJ.csv` – 30-Minuten-Mittelwerte in Prozent (Zeit in UTC, Rohwerte ohne Korrektur), schreibt die Action **Skills Park Auslastung** (`.github/scripts/skillspark.py`) tagsüber stündlich (GitHub lässt geplante Läufe teils aus). Quelle ist die öffentliche Anzeige auf skillspark.ch; sie liefert auch vergangene Werte, darum holt jeder Lauf Verpasstes nach.
- `skillspark/data/oeffnungszeiten.json` – Sonderöffnungszeiten, liest dieselbe Action von skillspark.ch: jährliche Feiertage und datierte Hinweise, `null` = geschlossen.
- `skillspark/data/ferien.json` – Schulferien Winterthur, von Hand gepflegt, reicht bis August 2029.
- Der Zähler verpasst Eintritte und steht abends oft unter null. Die Seite verteilt diese Abweichung gleichmässig über den Tag.

## Freizeitkarte (`freizeit/`)
Rund 190 Ausflugsziele für Kinder bis 110 km Luftlinie und 2 Stunden Fahrt ab Wil: Freestyle- und Trampolinhallen, Indoor-Bike, Bäder, Klettern, Lasertag, Indoorspielplätze, Museen, Freizeitparks, Rodelbahnen, Seilparks, Freibäder, Minigolf, Rund- und Kugelbahnwege, Wildparks und Zoos, im Winter Eisbahnen und Schlittelwege. Mit Familienpreis und Öffnungszeiten, bei Zielen im Freien mit Wetter (Open-Meteo, Code aus `pumptrack/daten.js`), wo vorhanden mit Auslastung.
Adresse: https://renewieser-alt.github.io/Bikeparks/freizeit/

- `freizeit/data/ziele.json` – alle Angaben, von Hand gepflegt. `stand` = Datum der Recherche, ab einem halben Jahr zeigt die Startseite «Veraltet».
- `kategorien`: Arten mit Name, Symbol und Gruppe im Filter. `kat` = Arten eines Ziels, die erste bestimmt das Symbol. `aussen: true` = im Freien, zeigt das Wetter. `ab` = Mindestalter und Grösse.
- `preis`: Einzelpreise `erw`, `kind1`, `kind2` (jüngeres und älteres Kind), `fam` nur, wenn der Familientarif günstiger ist oder nur er bekannt ist. `basis` = wofür der Preis gilt, `zuschauen` = Preis für Eltern, die nur zuschauen, `art: "ab"` = dynamischer Mindestpreis.
- `zeiten`: sieben Einträge ab Montag, `null` = geschlossen, `00:00-24:00` = immer offen. `ferien` = Zeiten in den Schulferien der Region (Daten oben in der Datei, `AG` = Kreisschule Entfelden, `pruefen: true` = Zeiten in den Ferien nicht genau bekannt, das Ziel erscheint grau), `sonder` = einzelne Tage (`JJJJ-MM-TT` oder jährlich `MM-TT`), `feiertag` = Zeiten an Feiertagen (`"normal"`, `"ferien"` oder ein Fenster). Fehlt eine Feiertagsangabe, zeigt die Seite «Zeiten prüfen».
- `saison`: `["MM-TT", "MM-TT"]`, ausserhalb steht «Saisonpause».
- `perioden`: `[{von, bis, zeiten, preis, …}]`, wenn Zeiten oder Preis je Saison wechseln (`MM-TT`). `winter`, `sommer` = Text zu saisonalen Zusatzangeboten in den Details. `wenn` = Bedingung wie «nur bei Schnee», das Ziel erscheint dann grau statt grün. Steht darin «Wetter», ist es bei einer Prognose unter 1 mm Regen grün.
- `live`: `skillspark` (typischer Wert und Tageskurve aus `skillspark/data`), `crowdmonitor` (öffentliche Besucherzähler, der Browser fragt sie direkt ab) oder nur ein Link.
- `weg` = Länge, Gehzeit, `rund` (Start = Ziel) und Kinderwagen. `parken` = Parkplätze (ohne `lat`/`lon` sucht die Navigation nach dem Namen). `halt` = Haltestelle mit Nummer, `zurueck` = andere Haltestelle für die Rückfahrt.
- `freizeit/data/wege.json` – Wegverlauf und Posten aus OpenStreetMap für Ziele, bei denen sie dort erfasst sind (ODbL). `posten` = `[lon, lat, Info, Name]` in Laufrichtung (Info und Name freiwillig), `extras` = `[lon, lat, Symbol, Name, Info]` für Grillstellen, WC und Haltestellen, `art` = Bezeichnung der Posten, `hinweis` = Text bei den Details. `ungefaehr: true` = Verlauf aus den beschriebenen Orten über Wanderwege zusammengesetzt, auf der Karte gestrichelt. `freizeit/weg.js` rechnet die Distanzen entlang des Wegs.
- `freizeit/anreise.js` – Verbindungen ab Wil SG oder dem gewählten Abfahrtsort (nur auf dem Gerät gespeichert), der Browser fragt transport.opendata.ch beim Öffnen eines Ziels (heute ab jetzt, sonst ab 08:30). `ablauf` liefert Umsteigeorte, Gleise und Umsteigezeit, sichtbar beim Antippen einer Verbindung.
- `fahrt` = Minuten ab Wil (OSRM, ohne Verkehr), `km` = Luftlinie. Für neue Ziele nachtragen.
- Eine wöchentliche Aufgabe prüft Zeiten und Preise reihum gegen die Quellen und schlägt Änderungen als Pull Request vor. `stand` bei einem Ziel = zuletzt geprüft.
- `node --test tests/*.mjs` prüft Aufbau und Widersprüche der Daten, auch automatisch bei jedem Pull Request (Action **Tests**).

## Pumptracks (`pumptrack/`)
Karte und Liste der Pumptracks (Schweiz und Umgebung) mit örtlichem Wetter für heute plus 3 Tage und einer Schätzung, ob die Bahn trocken ist.
Adresse: https://renewieser-alt.github.io/Bikeparks/pumptrack/

- Standorte: `/Sonnensuche/spots.json` aus dem Repo Sonnensuche (dort wöchentlich aktualisiert), damit es nur eine Liste gibt. Ohne die Sonnensuche auf GitHub Pages läuft diese Seite nicht.
- `pumptrack/eigene.json` – eigene Ergänzungen, von Hand gepflegt (Abgleich mit pumptrack.com am 26.12.2026). Sie ersetzen Einträge mit ungefährer Lage bis 3 km. `ca: true` = Lage ungefähr.
- `pumptrack/orte.json` – Ortsnamen aus OpenStreetMap (einmalig geholt), damit Tracks ohne Namen «Pumptrack bei …» heissen.
- `pumptrack/daten.js` – Standorte, Wetter und Trocken-Schätzung, auch von `start/` genutzt. Das Wetter lädt der Browser direkt von Open-Meteo (ohne Key, 1 h zwischengespeichert), automatisch bis 100 km, weiter weg beim Antippen.
- Trocken-Schätzung: Regen füllt einen Wasserfilm bis 1 mm, der mit Wärme und Sonne abtrocknet. Faustregel für Asphalt, nicht gemessen.

## Startseite (`start/`)
Ein Einstieg für Skikarte, Bikeparks, Freizeitkarte, Pumptracks, Skills Park und Sonnensuche, je mit dem aktuellen Stand in einer Zeile.
Adresse: https://renewieser-alt.github.io/Bikeparks/start/ (in Chrome über «Zum Startbildschirm hinzufügen» als App ablegen)

Die Zahlen rechnen dieselben Dateien wie in den Apps: `status.js` (Bikeparks), `ski/lage.js`, `freizeit/zeiten.js`, `pumptrack/daten.js`, `skillspark/auslastung.js`.

## Warnmail und Start der Skikarte (`tools/waechter.gs`)
Google Apps Script, das die Skikarte dreimal täglich startet (braucht einen GitHub-Token als Script-Eigenschaft) und gegen 09:15 prüft, ob die Daten aller vier Apps aktuell sind, und nur bei Problemen ein Mail schickt.
Läuft im eigenen Google-Konto statt auf GitHub, damit es nicht mit dem Zeitplan von GitHub ausfällt. Einrichtung steht oben in der Datei. Änderungen hier müssen von Hand ins Apps Script kopiert werden.

## Tests (`tests/`)
Laufen bei jedem Pull Request (Action **Tests**), ohne Installation auch lokal:

```
node --test tests/*.mjs
python3 -m unittest discover tests
```

## Updates
GitHub Pages lässt Dateien 10 Minuten im Zwischenspeicher des Browsers. Damit eine neue Seite nie auf alte Programmteile trifft, gleichen `freizeit/`, `start/`, `pumptrack/` und `skillspark/` ihre Module vor dem Start ab (Liste `TEILE`), die Skikarte im Service Worker. Die Bikepark-Seite trägt die Prüfsumme jedes Skripts in der Adresse: nach einer Änderung nennt `tests/module.test.mjs` den neuen Wert.

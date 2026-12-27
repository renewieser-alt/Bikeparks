/**
 * Freizeit-Wächter
 *  - startet die Aktualisierung der Skikarte um ca. 07:30, 08:45 und 17:40 Uhr (Google startet auf etwa 15 Minuten genau)
 *  - prüft jeden Morgen, ob die Daten der Freizeit-Apps aktuell sind, und schreibt nur bei Problemen ein Mail
 * Läuft als Google Apps Script im eigenen Konto, also unabhängig vom Zeitplan bei GitHub.
 *
 * Einrichtung (einmalig):
 *  1. script.google.com → Neues Projekt → diesen Text einfügen → Speichern
 *  2. Projekteinstellungen (Zahnrad) → Script-Eigenschaften → GITHUB_TOKEN = <Dein Token>
 *     Token: GitHub → Settings → Developer settings → Fine-grained tokens, nur Repository Bikeparks, nur Recht "Actions: Read and write"
 *  3. Oben Funktion "einrichten" wählen → Ausführen → Zugriff erlauben
 *  Danach kommt ein Testmail mit dem Ergebnis. Nach jeder Änderung an diesem Text "einrichten" nochmals ausführen.
 *
 * Mail gibt es, wenn ein Problem neu auftritt, wenn alles wieder läuft und montags als Erinnerung, solange etwas offen ist.
 */
const BASIS = 'https://renewieser-alt.github.io/';
const ZONE = 'Europe/Zurich';
const STUNDE = 36e5;
const START_URL = 'https://api.github.com/repos/renewieser-alt/Bikeparks/actions/workflows/ski.yml/dispatches';
const STARTZEITEN = [[7, 30], [8, 45], [17, 40]];

/** Pro App: liefert null (alles gut) oder einen Satz zum Problem. */
const PRUEFUNGEN = {
  'Start der Skikarte': jetzt => skisaison_(jetzt) ? PropertiesService.getScriptProperties().getProperty('startfehler') || null : null,
  'Skikarte': jetzt => {
    if (!skisaison_(jetzt)) return null;
    const s = JSON.parse(lade_('Bikeparks/ski/data/status.json')), stand = new Date(s.stand);
    const gebiete = Object.values(s.gebiete), kaputt = gebiete.filter(g => g.fehler).length;
    // Die Aktualisierung von 07:30 muss da sein
    if (tag_(stand) !== tag_(jetzt) || Utilities.formatDate(stand, ZONE, 'HH:mm') < '07:00') return 'Heute Morgen nicht aktualisiert, letzter Stand ' + zeit_(stand) + '.';
    if (s.gestoert && s.gestoert.length) return 'Quelle gestört oder umgebaut: ' + s.gestoert.map(q => ({ ms: 'Schweiz Tourismus', sh: 'schneehoehen.de' })[q] || q).join(', ') + '.';
    return kaputt > gebiete.length / 3 ? kaputt + ' von ' + gebiete.length + ' Gebieten konnten nicht abgefragt werden.' : null;
  },
  'Bikeparks': jetzt => {
    const s = JSON.parse(lade_('Bikeparks/data/status.json')), parks = Object.values(s.parks), kaputt = parks.filter(p => p.ok === false).length;
    return zuAlt_(new Date(s.geprueft), 48, jetzt) || (kaputt > parks.length / 2 ? kaputt + ' von ' + parks.length + ' Park-Websites waren nicht erreichbar.' : null);
  },
  'Skills Park': jetzt => {
    // Am Jahresanfang gibt es die neue Datei erst nach dem ersten Lauf, dann gilt die alte
    const jahr = Number(tag_(jetzt).slice(0, 4)), datei = j => 'Bikeparks/skillspark/data/auslastung-' + j + '.csv';
    const csv = lade_(datei(jahr), true) || lade_(datei(jahr - 1));
    return zuAlt_(new Date(csv.trim().split('\n').pop().split(',')[0].replace('Z', ':00Z')), 36, jetzt);
  },
  'Sonnensuche (Bike-Spots)': jetzt => zuAlt_(new Date(JSON.parse(lade_('Sonnensuche/spots.json')).updated), 10 * 24, jetzt),
};

function einrichten() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('pruefen').timeBased().everyDays(1).atHour(9).nearMinute(15).inTimezone(ZONE).create();
  STARTZEITEN.forEach(z => ScriptApp.newTrigger('starten').timeBased().everyDays(1).atHour(z[0]).nearMinute(z[1]).inTimezone(ZONE).create());
  starten();
  const probleme = sammle_(new Date());
  PropertiesService.getScriptProperties().setProperty('probleme', Object.keys(probleme).join('|'));
  mail_('Freizeit-Wächter ist eingerichtet', 'Der Wächter prüft ab jetzt jeden Morgen gegen 09:15 Uhr.\n\nStand jetzt: ' + (text_(probleme) || 'alles aktuell.') + '\n\nDie Skikarte wurde ' + (probleme['Start der Skikarte'] ? 'nicht gestartet.' : 'zum Test gestartet (nur in der Skisaison).'));
}

/** Startet die Aktualisierung der Skikarte auf GitHub. Ein Fehler wird gemerkt und steht im nächsten Mail. */
function starten() {
  if (!skisaison_(new Date())) return;
  const speicher = PropertiesService.getScriptProperties(), token = (speicher.getProperty('GITHUB_TOKEN') || '').trim();
  let fehler = '';
  if (!token) fehler = 'Script-Eigenschaft GITHUB_TOKEN fehlt.';
  else try {
    const r = UrlFetchApp.fetch(START_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ ref: 'main' }),
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' }, muteHttpExceptions: true }), code = r.getResponseCode();
    if (code === 401) fehler = 'GitHub lehnt den Token ab, er ist abgelaufen oder falsch kopiert.';
    else if (code === 403 || code === 404) fehler = 'Dem Token fehlt das Recht «Actions: Read and write» für das Repository Bikeparks (HTTP ' + code + ').';
    else if (code >= 300) fehler = 'GitHub antwortet mit HTTP ' + code + '.';
  } catch (e) { fehler = 'GitHub nicht erreichbar: ' + e.message; }
  speicher.setProperty('startfehler', fehler);
}

function pruefen() {
  const jetzt = new Date(), probleme = sammle_(jetzt), neu = Object.keys(probleme).join('|');
  const speicher = PropertiesService.getScriptProperties(), alt = speicher.getProperty('probleme') || '';
  const montag = Utilities.formatDate(jetzt, ZONE, 'u') === '1';
  if (neu && (neu !== alt || montag)) mail_('⚠ Freizeit-Apps: ' + Object.keys(probleme).join(', '), text_(probleme));
  if (!neu && alt) mail_('✓ Freizeit-Apps wieder aktuell', 'Behoben: ' + alt.split('|').join(', '));
  speicher.setProperty('probleme', neu);   // erst nach dem Versand, damit bei einem Mailfehler nichts verloren geht
}

function sammle_(jetzt) {
  const probleme = {};
  Object.keys(PRUEFUNGEN).forEach(name => {
    let p;
    try { p = PRUEFUNGEN[name](jetzt); } catch (e) { p = 'Daten nicht lesbar: ' + e.message; }
    if (p) probleme[name] = p;
  });
  return probleme;
}

/** Lädt eine Datei der veröffentlichten Website, mit zwei Wiederholungen. fehltErlaubt: bei 404 null statt Fehler. */
function lade_(pfad, fehltErlaubt) {
  let grund;
  for (let i = 0; i < 3; i++) {
    if (i) Utilities.sleep(10000);
    try {
      const r = UrlFetchApp.fetch(BASIS + pfad + '?t=' + Date.now(), { muteHttpExceptions: true }), code = r.getResponseCode();
      if (code === 200) return r.getContentText();
      if (code === 404 && fehltErlaubt) return null;
      grund = 'HTTP ' + code;
    } catch (e) { grund = e.message; }
  }
  throw new Error(pfad + ' (' + grund + ')');
}

function zuAlt_(stand, stunden, jetzt) {
  if (isNaN(stand)) return 'Zeitstempel fehlt.';
  return jetzt - stand > stunden * STUNDE ? 'Seit ' + Math.floor((jetzt - stand) / STUNDE) + ' Stunden nicht aktualisiert, letzter Stand ' + zeit_(stand) + '.' : null;
}
/** Die Abfrage läuft nur von November bis April. */
function skisaison_(d) { return ![5, 6, 7, 8, 9, 10].includes(Number(tag_(d).slice(5, 7))); }
function tag_(d) { return Utilities.formatDate(d, ZONE, 'yyyy-MM-dd'); }
function zeit_(d) { return Utilities.formatDate(d, ZONE, 'dd.MM.yyyy, HH:mm') + ' Uhr'; }
function text_(probleme) { return Object.keys(probleme).map(n => n + ': ' + probleme[n]).join('\n'); }
function mail_(betreff, text) {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), betreff,
    text + '\n\nApps: ' + BASIS + 'Bikeparks/start/\nLaufprotokoll: https://github.com/renewieser-alt/Bikeparks/actions');
}

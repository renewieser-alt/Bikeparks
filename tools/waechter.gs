/**
 * Freizeit-Wächter: prüft jeden Morgen, ob die Daten der Freizeit-Apps aktuell sind, und schreibt nur bei Problemen ein Mail.
 * Läuft als Google Apps Script im eigenen Konto, also unabhängig vom Zeitplan bei GitHub.
 *
 * Einrichtung (einmalig):
 *  1. script.google.com → Neues Projekt → diesen Text einfügen → Speichern
 *  2. Oben Funktion "einrichten" wählen → Ausführen → Zugriff erlauben
 *  Danach kommt ein Testmail, und "pruefen" läuft täglich gegen 09:15 Uhr.
 *
 * Mail gibt es, wenn ein Problem neu auftritt, wenn alles wieder läuft und montags als Erinnerung, solange etwas offen ist.
 */
const BASIS = 'https://renewieser-alt.github.io/';
const ZONE = 'Europe/Zurich';
const STUNDE = 36e5;

/** Pro App: liefert null (alles gut) oder einen Satz zum Problem. */
const PRUEFUNGEN = {
  'Skikarte': jetzt => {
    if ([5, 6, 7, 8, 9, 10].includes(Number(tag_(jetzt).slice(5, 7)))) return null;   // Abfrage läuft nur von November bis April
    const s = JSON.parse(lade_('Bikeparks/ski/data/status.json')), stand = new Date(s.stand);
    const gebiete = Object.values(s.gebiete), kaputt = gebiete.filter(g => g.fehler).length;
    // Die Aktualisierung von 07:30 muss da sein
    if (tag_(stand) !== tag_(jetzt) || Utilities.formatDate(stand, ZONE, 'HH:mm') < '07:00') return 'Heute Morgen nicht aktualisiert, letzter Stand ' + zeit_(stand) + '.';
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
  const probleme = sammle_(new Date());
  PropertiesService.getScriptProperties().setProperty('probleme', Object.keys(probleme).join('|'));
  mail_('Freizeit-Wächter ist eingerichtet', 'Der Wächter prüft ab jetzt jeden Morgen gegen 09:15 Uhr.\n\nStand jetzt: ' + (text_(probleme) || 'alles aktuell.'));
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
function tag_(d) { return Utilities.formatDate(d, ZONE, 'yyyy-MM-dd'); }
function zeit_(d) { return Utilities.formatDate(d, ZONE, 'dd.MM.yyyy, HH:mm') + ' Uhr'; }
function text_(probleme) { return Object.keys(probleme).map(n => n + ': ' + probleme[n]).join('\n'); }
function mail_(betreff, text) {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), betreff,
    text + '\n\nApps: ' + BASIS + 'Bikeparks/start/\nLaufprotokoll: https://github.com/renewieser-alt/Bikeparks/actions');
}

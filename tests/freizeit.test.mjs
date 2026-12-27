// Öffnungszeiten und Auslastung der Freizeitkarte
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lage, tageszeiten } from '../freizeit/zeiten.js';
import * as live from '../freizeit/live.js';

const D = JSON.parse(readFileSync(new URL('../freizeit/data/ziele.json', import.meta.url)));
const ziel = id => D.ziele.find(z => z.id === id);
/** Lage um hh:mm am selben Tag, w = Wetter */
const um = (z, tag, h, w) => lage(z, tag, { tag, minute: h * 60 }, D.ferien, w);
const woche = Array(7).fill('14:00-20:00');

test('WOW ist in den Zürcher Schulferien auch am Dienstag offen', () => {
  assert.equal(um(ziel('wow'), '2027-02-09', 10).k, 'offen');
  assert.equal(um(ziel('wow'), '2027-01-26', 10).k, 'zu');          // Dienstag in der Schulzeit
});
test('Ferienzeiten von Entfelden, Aarau, Fun World und Kids Arena', () => {
  assert.equal(um(ziel('entfelden'), '2026-12-29', 10).k, 'offen');
  assert.equal(um(ziel('trampolin-aarau'), '2026-12-29', 11).k, 'offen');
  assert.equal(um(ziel('funworld'), '2026-12-29', 11).k, 'offen');
  assert.equal(um(ziel('kidsarena'), '2026-12-29', 12.5).k, 'offen');
  assert.equal(um(ziel('funworld'), '2027-07-20', 15).k, 'zu');     // im Sommer gelten die normalen Zeiten
});
test('Unbekannte Ferienzeiten: normale Zeiten, aber grau mit Hinweis', () => {
  const z = { zeiten: [null, ...woche.slice(1)], ferien: { region: 'ZH', pruefen: true } };
  for (const [tag, h] of [['2027-02-09', 15], ['2027-02-08', 15]]) {        // Dienstag offen, Montag sonst zu
    const l = um(z, tag, h);
    assert.equal(l.k, 'leer'); assert.match(l.t, /Schulferien: Zeiten prüfen/);
  }
  assert.equal(um(z, '2027-01-26', 15).k, 'offen');
});
test('Ein Feiertag in den Ferien nennt den Feiertag', () => {
  assert.equal(tageszeiten({ zeiten: woche, ferien: { region: 'ZH', pruefen: true } }, '2027-01-01', D.ferien).unsicher, 'Neujahr');
});

test('Freibad: grün bei trockener Prognose, grau bei Regen oder ohne Prognose', () => {
  const z = ziel('weierwise'), tag = '2027-07-14';
  assert.equal(um(z, tag, 12, { regen: 0 }).k, 'offen');
  assert.equal(um(z, tag, 12, { regen: 10 }).k, 'leer');
  assert.match(um(z, tag, 12, { regen: 10 }).t, /Wetter/);
  assert.equal(um(z, tag, 12, null).k, 'leer');
});
test('Trockenes Wetter sagt nichts über Schnee', () => {
  assert.equal(um({ zeiten: woche, wenn: 'nur bei Schnee' }, '2027-01-26', 15, { regen: 0 }).k, 'leer');
});

test('Gezählte Auslastung gilt 10 Minuten und nur, solange offen ist', () => {
  const l = { kurz: 'Jetzt 40 % voll', lang: '40 von 100', t: 1e12 };
  assert.equal(live.gueltig(l, 'offen', 1e12 + 9 * 6e4).kurz, 'Jetzt 40 % voll');
  assert.equal(live.gueltig(l, 'offen', 1e12 + 11 * 6e4), undefined);
  assert.equal(live.gueltig(l, 'zu', 1e12), undefined);
});
test('Die typische Tageskurve bleibt auch nach Schliessung', () => {
  const kurve = () => 1;
  assert.deepEqual(live.gueltig({ kurz: 'Typisch 43 % voll', kurve }, 'zu', 1e12), { kurve });
});

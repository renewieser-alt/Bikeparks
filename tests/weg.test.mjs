// Punkte entlang eines Wegs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lageAmWeg, punkte, distanz } from '../freizeit/weg.js';

const W = JSON.parse(readFileSync(new URL('../freizeit/data/wege.json', import.meta.url))).wege;
test('Distanz ab Start folgt der Linie, auch über mehrere Teilstücke', () => {
  const linie = [[[9, 47], [9, 47.01]], [[9, 47.01], [9, 47.02]]], l = lageAmWeg(linie, [9.001, 47.015]);
  assert.ok(Math.abs(l.ab - 1.668) < .01, String(l.ab));
  assert.ok(Math.abs(l.neben - .0758) < .002, String(l.neben));
});
test('Rugelreise: 12 Kugelbahnen in Laufrichtung, Extras nahe am Weg', () => {
  const P = punkte(W.kugelbahnweg), b = P.filter(p => p.nr);
  assert.deepEqual(b.map(p => p.nr), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal(b[0].name, 'Kugelbahn 1');
  assert.ok(P.filter(p => p.icon).length >= 5);
  for (const p of P) { assert.ok(p.name); assert.ok(lageAmWeg(W.kugelbahnweg.linie, [p.lon, p.lat]).neben < .15, p.name); }
});
test('Wege ohne Posten haben keine Punkte, Distanz lesbar', () => {
  assert.deepEqual(punkte({ linie: W.schoggiweg.linie }), []); assert.deepEqual(punkte(undefined), []);
  assert.equal(distanz(.344), '340 m'); assert.equal(distanz(1.24), '1.2 km');
});
test('Posten mit eigenem Namen behalten Nummer und Bezeichnung', () => {
  const p = punkte(W.klangweg).find(x => x.nr === 3);
  assert.equal(p.name, 'Kuhlöckler'); assert.equal(p.art, 'Klangstation 3');
});
test('Alle Wege: Punkte benannt und nahe an der Linie, Posten in Laufrichtung, ungefähre Verläufe mit Hinweis', () => {
  for (const [id, w] of Object.entries(W)) {
    const P = punkte(w), nr = P.filter(p => p.nr).map(p => p.nr);
    assert.ok(P.length, id);
    assert.deepEqual(nr, [...nr].sort((a, b) => a - b), id);
    for (const p of P) { assert.ok(p.name && (p.nr || p.icon), `${id} ${p.lon}`); assert.ok(lageAmWeg(w.linie, [p.lon, p.lat]).neben < .18, `${id}: ${p.name}`); }
    if (w.ungefaehr) assert.ok(w.hinweis, id);
  }
});

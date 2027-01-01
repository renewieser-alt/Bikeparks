// Nach einem Update darf eine neue Seite nicht auf alte Programmteile aus dem Zwischenspeicher treffen
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const lies = pfad => readFileSync(new URL(pfad, import.meta.url), 'utf8');
for (const app of ['freizeit', 'start', 'pumptrack', 'skillspark']) test(`${app}/ gleicht alle Programmteile vor dem Start ab, auch die indirekt geladenen`, () => {
  const seite = new URL(`../${app}/index.html`, import.meta.url), html = readFileSync(seite, 'utf8');
  assert.doesNotMatch(html, /^\s*import\s*[{*'"]/m, 'feste Importe umgehen den Abgleich');
  assert.doesNotMatch(html, /<script[^>]*\ssrc=/, 'Skripte im HTML umgehen den Abgleich');
  const url = t => new URL(t, seite).href, teile = JSON.parse(html.match(/const TEILE=(\[.*?\]);/)[1].replaceAll("'", '"')).map(url);
  const offen = [...html.matchAll(/await teil\('(.+?)'\)|\bs\.src = '(.+?)'/g)].map(m => url(m[1] ?? m[2])), alle = new Set();
  assert.ok(offen.length);
  while (offen.length) {
    const u = offen.pop(); if (alle.has(u)) continue; alle.add(u);
    for (const m of readFileSync(new URL(u), 'utf8').matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s*['"](\..+?)['"]/gm)) offen.push(new URL(m[1], u).href);
  }
  assert.deepEqual([...teile].sort(), [...alle].sort());
});
test('Bikeparks: Skripte tragen die Prüfsumme ihres Inhalts in der Adresse', () => {
  const S = [...lies('../index.html').matchAll(/<script src="(?!vendor\/)([^"?]+)(?:\?v=(\w+))?"/g)];
  assert.ok(S.length >= 4);
  for (const [, datei, v] of S) {
    const soll = createHash('sha256').update(readFileSync(new URL('../' + datei, import.meta.url))).digest('hex').slice(0, 8);
    assert.equal(v, soll, `${datei} geändert: in index.html ${datei}?v=${soll} eintragen`);
  }
});
test('Skikarte: der Service Worker gleicht Seite und Programmteile mit dem Server ab', () => {
  const A = [...lies('../ski/sw.js').matchAll(/mitReserve\((?:START|url),\{.*?\}\)/g)].map(m => m[0]);
  assert.equal(A.length, 2);
  for (const a of A) assert.match(a, /cache:'no-cache'/);
});

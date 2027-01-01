// Nach einem Update darf die neue Seite nicht auf alte Programmteile aus dem Zwischenspeicher treffen
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Freizeitkarte gleicht alle Programmteile vor dem Start ab, auch die indirekt geladenen', () => {
  const seite = new URL('../freizeit/index.html', import.meta.url), html = readFileSync(seite, 'utf8');
  assert.doesNotMatch(html, /^\s*import\s*[{*'"]/m, 'feste Importe umgehen den Abgleich');
  const url = t => new URL(t, seite).href, teile = JSON.parse(html.match(/const TEILE=(\[.*?\]);/)[1].replaceAll("'", '"')).map(url);
  const offen = [...html.matchAll(/await teil\('(.+?)'\)/g)].map(m => url(m[1])), alle = new Set();
  assert.ok(offen.length);
  while (offen.length) {
    const u = offen.pop(); if (alle.has(u)) continue; alle.add(u);
    for (const m of readFileSync(new URL(u), 'utf8').matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s*['"](\..+?)['"]/gm)) offen.push(new URL(m[1], u).href);
  }
  assert.deepEqual([...teile].sort(), [...alle].sort());
});

// Offline-Speicher der Skikarte: mit Netz immer frisch, ohne Netz der gespeicherte Stand
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { HUELLE, KARTE, kachel, kachelKey, ladeDaten, mitReserve, raeumeAuf, wetterTage } from '../ski/offline.js';

const speicher = {};
globalThis.caches = { open: async n => {
  const m = speicher[n] ??= new Map();
  return { match: async k => m.get(k)?.clone(), put: async (k, r) => { m.delete(k); m.set(k, r); }, keys: async () => [...m.keys()].map(url => ({ url })), delete: async r => m.delete(r.url) };
} };
const netz = f => { globalThis.fetch = f; };
const liefert = x => netz(async () => new Response(JSON.stringify(x)));
const weg = () => netz(async () => { throw TypeError('offline'); });

test('Mit Netz kommen frische Daten, ohne Netz der letzte Stand', async () => {
  liefert({ v: 1 }); await ladeDaten('status');
  liefert({ v: 2 }); assert.deepEqual(await ladeDaten('status'), { json: { v: 2 }, offline: false });
  weg(); assert.deepEqual(await ladeDaten('status'), { json: { v: 2 }, offline: true });
});
test('Ohne Netz und ohne Speicher gibt es einen Fehler', async () => {
  weg(); await assert.rejects(ladeDaten('nie-geladen'));
});
test('Fehlerseiten überschreiben den Speicher nicht', async () => {
  liefert({ v: 1 }); await ladeDaten('a');
  netz(async () => new Response('kaputt', { status: 500 }));
  assert.deepEqual(await ladeDaten('a'), { json: { v: 1 }, offline: true });
});
test('Zu langsames Netz: gespeicherter Stand, die späte Antwort wird trotzdem abgelegt', async () => {
  liefert(1); await mitReserve('x', { speicher: 't' });
  let los; netz(() => new Promise(ok => { los = () => ok(new Response('2')); }));
  const r = await mitReserve('x', { speicher: 't', frist: 10 });
  assert.equal(r.offline, true); assert.equal(await r.antwort.text(), '1');
  los(); await new Promise(ok => setTimeout(ok, 10));
  weg(); assert.equal(await (await mitReserve('x', { speicher: 't' })).antwort.text(), '2');
});
test('Kacheln: gleiche Version aus dem Speicher, neue Version aus dem Netz, offline auch die alte', async () => {
  const u = v => `https://tiles.openfreemap.org/planet/${v}/8/134/89.pbf`;
  assert.equal(kachelKey(u('a')), kachelKey(u('b')));
  liefert('a'); await kachel(u('a'));
  weg(); assert.equal(await (await kachel(u('a'))).json(), 'a');
  assert.equal(await (await kachel(u('b'))).json(), 'a');
  liefert('b'); assert.equal(await (await kachel(u('b'))).json(), 'b');
});
test('Aufräumen behält die neusten Kacheln und alle Schriften', async () => {
  liefert(0); const s = 'https://tiles.openfreemap.org/fonts/Noto/0-255.pbf'; await kachel(s);
  for (let i = 0; i < 5; i++) await kachel(`https://x.ch/9/1/${i}.png`);
  await raeumeAuf(2);
  assert.deepEqual([...speicher[KARTE].keys()], [s, 'https://x.ch/9/1/3.png', 'https://x.ch/9/1/4.png']);
});
test('Wetter von gestern wird auf die richtigen Tage gelegt', () => {
  const time = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
  assert.deepEqual(wetterTage(time, ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']), [1, 2, 3]);
  assert.deepEqual(wetterTage(time, ['2027-01-05']), []);
});
test('Die Offline-Hülle enthält alle Dateien, die index.html lädt', () => {
  const ski = new URL('../ski/', import.meta.url), html = readFileSync(new URL('index.html', ski), 'utf8');
  for (const f of HUELLE) assert.ok(existsSync(new URL(f, ski)), f);
  const geladen = [...html.matchAll(/(?:from|import\(|<link[^>]*href=|<script[^>]*src=)\s*["']((?!https:)[^"']+)["']/g)].map(m => m[1].replace(/^\.\//, ''));
  assert.ok(geladen.length >= 5);
  for (const f of geladen) assert.ok(HUELLE.includes(f), f + ' fehlt in HUELLE');
});

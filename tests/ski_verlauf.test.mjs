// Zurück-Taste, geteilte Links und Wetterhinweis der Skikarte
import test from 'node:test';
import assert from 'node:assert/strict';
import { gebietAus, gebietLink, verlauf } from '../ski/verlauf.js';
import { wetterHinweis } from '../ski/offline.js';

/* App mit nachgebautem Browserverlauf. back() meldet sich wie im Browser erst später. */
function app(hash = '') {
  let hoeren, i = 1;
  const E = [{ url: 'vorher' }, { url: '/ski/' + hash, state: null }];
  const auf = u => u.startsWith('#') ? '/ski/' + u : u;
  const fenster = {
    location: { pathname: '/ski/', search: '', get hash() { return E[i].url.match(/#.*/)?.[0] ?? ''; } },
    history: {
      get state() { return E[i].state; },
      pushState(state, _, u) { E.splice(++i, 9, { state, url: auf(u) }); },
      replaceState(state, _, u) { E[i] = { state, url: auf(u) }; },
      back() { setTimeout(() => { i--; if (i) hoeren(); }); },
    },
    addEventListener: (_, f) => { hoeren = f; },
  };
  const z = { g: null, f: false };
  const v = verlauf({ lies: () => ({ ...z }), setze: n => { z.g = n.g === 'weg' ? null : n.g; z.f = n.f; }, fenster });
  v.einstieg();
  const ruhe = () => new Promise(ok => setTimeout(ok, 20));
  return { z, setze: async n => { Object.assign(z, n); v.melde(); await ruhe(); }, schnell: n => { Object.assign(z, n); v.melde(); },
    zurueck: async () => { fenster.history.back(); await ruhe(); }, ruhe, get url() { return E[i].url; } };
}

test('Zurück schliesst das Detailblatt, das nächste Zurück verlässt die App', async () => {
  const a = app();
  await a.setze({ g: 'laax' }); assert.equal(a.url, '/ski/#gebiet=laax');
  await a.setze({ g: 'pizol' }); assert.equal(a.url, '/ski/#gebiet=pizol');
  await a.zurueck(); assert.deepEqual(a.z, { g: null, f: false }); assert.equal(a.url, '/ski/');
  await a.zurueck(); assert.equal(a.url, 'vorher');
});
test('Mit ✕ geschlossen bleibt kein leerer Schritt zurück', async () => {
  const a = app();
  await a.setze({ g: 'laax' }); await a.setze({ g: null }); assert.equal(a.url, '/ski/');
  await a.zurueck(); assert.equal(a.url, 'vorher');
});
test('Filter über den Details: zuerst schliesst der Filter', async () => {
  const a = app();
  await a.setze({ g: 'laax' }); await a.setze({ f: true });
  await a.zurueck(); assert.deepEqual(a.z, { g: 'laax', f: false });
  await a.zurueck(); assert.deepEqual(a.z, { g: null, f: false });
});
test('Das untere Blatt zuerst geschlossen: Zurück öffnet es nicht wieder', async () => {
  const a = app();
  await a.setze({ g: 'laax' }); await a.setze({ f: true }); await a.setze({ g: null });
  assert.deepEqual(a.z, { g: null, f: true });
  await a.zurueck(); assert.deepEqual(a.z, { g: null, f: false }); assert.equal(a.url, '/ski/');
});
test('Beide schnell nacheinander geschlossen: die App bleibt offen', async () => {
  const a = app();
  await a.setze({ g: 'laax' }); await a.setze({ f: true });
  a.schnell({ f: false }); a.schnell({ g: null }); await a.ruhe();
  assert.deepEqual(a.z, { g: null, f: false }); assert.equal(a.url, '/ski/');
});
test('Geteilter Link öffnet das Gebiet, ✕ bleibt in der App, Zurück geht zum Absender', async () => {
  const a = app('#gebiet=laax'); assert.equal(a.z.g, 'laax');
  await a.setze({ g: null }); assert.equal(a.url, '/ski/');
  const b = app('#gebiet=laax');
  await b.setze({ f: true }); await b.zurueck(); assert.deepEqual(b.z, { g: 'laax', f: false });
  await b.zurueck(); assert.equal(b.url, 'vorher');
});
test('Link zu einem unbekannten Gebiet zeigt die normale Karte', () => {
  const a = app('#gebiet=weg'); assert.deepEqual(a.z, { g: null, f: false }); assert.equal(a.url, '/ski/');
});
test('Link zum Teilen enthält nur Seite und Gebiet', () => {
  const l = gebietLink(new URL('https://a.ch/ski/?x=1#gebiet=pizol'), 'laax');
  assert.equal(l, 'https://a.ch/ski/#gebiet=laax');
  assert.equal(gebietAus(new URL(l).hash), 'laax');
});

test('Wetterhinweis nur bei gescheiterter Abfrage und fehlender oder alter Prognose', () => {
  const von = '28.12.2026, 14:00';
  assert.equal(wetterHinweis({ fehler: false, von: '', fehlt: true }), '');      // lädt noch
  assert.equal(wetterHinweis({ fehler: true, von: '', fehlt: false }), '');
  assert.match(wetterHinweis({ fehler: true, von: '', fehlt: true }), /^Wetterdienst antwortet nicht\. Wetter und/);
  assert.match(wetterHinweis({ fehler: true, von, fehlt: false }), /antwortet nicht\. Prognose vom 28\.12\./);
});
test('Ohne Netz beschuldigt der Hinweis nicht den Wetterdienst', () => {
  for (const fehlt of [true, false]) assert.doesNotMatch(wetterHinweis({ fehler: true, offline: true, von: '28.12.2026', fehlt }), /Wetterdienst/);
});

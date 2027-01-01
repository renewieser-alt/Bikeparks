// Tagesstatus der Skikarte. Die Werte stammen aus echten Meldungen vom Dezember 2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { anlaesse, fuerTag, talabfahrt, lage, meldungAlt, offeneKm, pistenplan, standAlt } from '../ski/lage.js';

const laax = { saison_von: '2026-11-14', saison_bis: '2027-04-11', lifte_offen: 0, lifte: 26, km_offen: 114.3, km: 224, zustand: 'gut' };
const frutt = { saison_von: '2026-12-12', saison_bis: '2027-01-01', lifte_offen: 15, lifte: 16, km_offen: 30, km: 38, gemeldet: '2027-01-02T07:30' };

test('0 Lifte heisst geschlossen, auch wenn noch Pisten gemeldet sind', () => {
  for (const zeit of ['T08:40', 'T16:45', '']) assert.equal(lage({ ...laax, gemeldet: '2026-12-27' + zeit }, '2026-12-27').k, 'zu');
});

test('Ein geschlossenes Gebiet hat keine offenen Pisten, auch wenn es noch welche meldet', () => {
  assert.equal(offeneKm({ km_offen: 30.1 }, { k: 'zu' }), 0);
  assert.equal(offeneKm({ km_offen: 30.1 }, { k: 'teil' }), 30.1);
  assert.equal(offeneKm({}, { k: 'zu' }), undefined);
});
test('Am Nachmittag geschlossen: bis zur nächsten Morgenmeldung zählt die offene Meldung, auch für heute', () => {
  const v = { lifte_offen: 6, km_offen: 35.4, gemeldet: '2027-01-01T08:47', zu: '2027-01-01T14:47' };
  const elm = { lifte_offen: 0, lifte: 6, km_offen: 35.4, km: 40.4, gemeldet: '2027-01-01T14:47', vorhin: v };
  const am = (s, heute, tag) => lage(fuerTag(s, heute, tag), heute, tag);
  assert.deepEqual(am(elm, '2027-01-01'), { k: 'voll', t: 'Grösstenteils offen, am Nachmittag geschlossen' });
  assert.deepEqual(am(elm, '2027-01-01', '2027-01-02'), { k: 'voll', t: 'Zuletzt grösstenteils offen, am Nachmittag geschlossen' });
  assert.equal(am({ ...elm, gemeldet: '2027-01-02T04:01' }, '2027-01-02').k, 'voll');      // nachts nichts Neues
  assert.equal(am({ ...elm, saison_bis: '2027-01-01' }, '2027-01-01', '2027-01-02').k, 'leer');
  assert.equal(am({ ...elm, vorhin: undefined }, '2027-01-01').k, 'zu');
  assert.equal(am(elm, '2027-01-06').k, 'leer');      // seit Tagen keine Morgenmeldung
});
test('Schon am Vormittag geschlossen: heute zu, morgen zählt die offene Meldung', () => {
  const s = { lifte_offen: 0, lifte: 6, gemeldet: '2027-01-01T08:40', vorhin: { lifte_offen: 6, gemeldet: '2027-01-01T07:20', zu: '2027-01-01T08:40' } };
  assert.equal(lage(fuerTag(s, '2027-01-01'), '2027-01-01').k, 'zu');
  assert.equal(lage(fuerTag(s, '2027-01-01', '2027-01-02'), '2027-01-01', '2027-01-02').t, 'Zuletzt grösstenteils offen, am Vormittag geschlossen');
});

test('Eine heutige Meldung mit offenen Liften geht dem Saisonende vor', () => {
  assert.equal(lage(frutt, '2027-01-02').k, 'voll');
});
test('Eine Meldung von gestern hebt das Saisonende nicht auf', () => {
  assert.equal(lage({ ...frutt, gemeldet: '2027-01-01T16:00' }, '2027-01-02').k, 'zu');
});
test('Saisonende mitten im Winter ist für künftige Tage unsicher statt geschlossen', () => {
  const l = lage({ ...frutt, gemeldet: '2026-12-30T07:30' }, '2026-12-30', '2027-01-02');
  assert.equal(l.k, 'leer');
  assert.match(l.t, /1\.1\.2027/);
});
test('Saisonende im Frühling gilt', () => {
  assert.equal(lage({ ...laax, lifte_offen: 20, gemeldet: '2027-04-10T08:00' }, '2027-04-10', '2027-04-12').k, 'zu');
  assert.equal(lage(laax, '2027-05-20').k, 'zu');
});
test('Saisondaten vom letzten Winter zählen nicht', () => {
  const l = lage({ saison_von: '2025-12-06', saison_bis: '2026-03-22', keine_daten: true }, '2026-12-27');
  assert.equal(l.k, 'leer');
});
test('Vor dem Saisonstart geschlossen, ausser das Gebiet meldet heute offene Lifte und Pisten', () => {
  const s = { ...laax, lifte_offen: 5, gemeldet: '2026-11-08T08:30' };
  assert.equal(lage(s, '2026-11-08').k, 'teil');
  assert.equal(lage(s, '2026-11-08', '2026-11-09').k, 'zu');
  assert.equal(lage({ ...s, km_offen: 0 }, '2026-11-08').t, 'Saisonstart 14.11.2026');
});

test('Meldung ist alt, wenn sie nicht von heute ist', () => {
  assert.equal(meldungAlt({ gemeldet: '2026-12-26T16:45' }, '2026-12-27'), true);
  assert.equal(meldungAlt({ gemeldet: '2026-12-27' }, '2026-12-27'), false);
  assert.equal(meldungAlt({}, '2026-12-27'), false);
});
test('Stand ist nach 18 Stunden veraltet, im Sommer nie', () => {
  assert.equal(standAlt('2026-12-27T08:42+01:00', Date.parse('2026-12-28T02:41+01:00')), false);
  assert.equal(standAlt('2026-12-27T08:42+01:00', Date.parse('2026-12-28T02:43+01:00')), true);
  assert.equal(standAlt('2027-04-30T18:00+02:00', Date.parse('2027-07-01T12:00+02:00')), false);
});

test('Pistenplan: von Hand gepflegter Link vor dem automatischen, sonst keiner', () => {
  assert.equal(pistenplan({ plan: 'https://a.ch/', s: { plan: 'https://b.ch/' } }), 'https://a.ch/');
  assert.equal(pistenplan({ s: { plan: 'https://b.ch/' } }), 'https://b.ch/');
  assert.equal(pistenplan({ s: {} }), null);
});
test('Jedes Gebiet hat einen eigenen Link zum Pistenplan oder Schweiz Tourismus als Quelle', () => {
  const { gebiete } = JSON.parse(readFileSync(new URL('../ski/data/gebiete.json', import.meta.url)));
  for (const g of gebiete) if (g.plan) assert.match(g.plan, /^https:\/\/[^\s"]+$/, g.id);
  const ohne = gebiete.filter(g => !g.plan && !g.quellen.some(q => q.startsWith('ms:')));
  assert.deepEqual(ohne.map(g => g.id), ['menzenschwand']);      // kein Plan gefunden, 28.12.2026
});

test('Talabfahrt: zu, teilweise offen, offen oder keine Angabe', () => {
  assert.deepEqual(talabfahrt({ talabfahrt_offen: 0, talabfahrten: 2 }), { zu: true, t: 'Geschlossen' });
  assert.deepEqual(talabfahrt({ talabfahrt_offen: 4, talabfahrten: 5 }), { zu: false, t: '4 von 5 offen' });
  assert.deepEqual(talabfahrt({ talabfahrt_offen: 1 }), { zu: false, t: 'Offen' });
  assert.equal(talabfahrt({}), null);
});
test('Anlässe: nur im Zeitraum, mehrtägige an jedem Tag, doppelte einmal, nach Datum sortiert', () => {
  const g = {
    anlaesse: [{ von: '2027-01-09', bis: '2027-01-10', titel: 'Skitest' }, { von: '2027-01-01', titel: 'Empfang' }],
    s: { anlaesse: [{ von: '2027-01-01', titel: 'Empfang', wann: 'ab 11 Uhr' }] },
  };
  assert.deepEqual(anlaesse(g, '2027-01-01').map(a => a.wann), ['ab 11 Uhr']);
  assert.deepEqual(anlaesse(g, '2027-01-10').map(a => a.titel), ['Skitest']);
  assert.deepEqual(anlaesse(g, '2027-01-02'), []);
  assert.deepEqual(anlaesse(g, '2027-01-01', '2027-01-31').map(a => a.titel), ['Empfang', 'Skitest']);
  assert.deepEqual(anlaesse({ s: {} }, '2027-01-01'), []);
});
test('Von Hand gepflegte Anlässe haben gültige Tage, Titel und Links', () => {
  const { gebiete } = JSON.parse(readFileSync(new URL('../ski/data/gebiete.json', import.meta.url)));
  for (const g of gebiete) for (const a of g.anlaesse || []) {
    assert.ok(a.titel, g.id);
    for (const t of [a.von, a.bis ?? a.von]) assert.equal(new Date(t + 'T12:00:00Z').toISOString().slice(0, 10), t, g.id);
    assert.ok((a.bis ?? a.von) >= a.von, g.id);
    if (a.link) assert.match(a.link, /^https:\/\/[^\s"]+$/, g.id);
  }
});

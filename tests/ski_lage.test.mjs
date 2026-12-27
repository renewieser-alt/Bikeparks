// Tagesstatus der Skikarte. Die Werte stammen aus echten Meldungen vom Dezember 2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lage, meldungAlt, standAlt } from '../ski/lage.js';

const laax = { saison_von: '2026-11-14', saison_bis: '2027-04-11', lifte_offen: 0, lifte: 26, km_offen: 114.3, km: 224, zustand: 'gut' };
const frutt = { saison_von: '2026-12-12', saison_bis: '2027-01-01', lifte_offen: 15, lifte: 16, km_offen: 30, km: 38, gemeldet: '2027-01-02T07:30' };

test('Abends nach Betriebsschluss zählt die Pistenmeldung, für heute und morgen', () => {
  const s = { ...laax, gemeldet: '2026-12-26T16:45' };
  assert.equal(lage(s, '2026-12-26').k, 'teil');
  assert.equal(lage(s, '2026-12-26', '2026-12-27').k, 'teil');
});
test('Frühmorgens vor Betriebsbeginn zählt die Pistenmeldung', () => {
  assert.equal(lage({ ...laax, gemeldet: '2026-12-27T04:02' }, '2026-12-27').k, 'teil');
});
test('Tagsüber keine Lifte bleibt geschlossen, z.B. bei Sturm', () => {
  assert.equal(lage({ ...laax, gemeldet: '2026-12-27T08:40' }, '2026-12-27').k, 'zu');
  assert.equal(lage({ ...laax, gemeldet: '2026-12-27T13:00' }, '2026-12-27').k, 'zu');
});
test('Ohne Uhrzeit in der Meldung bleibt ein Gebiet ohne Lifte geschlossen', () => {
  assert.equal(lage({ ...laax, gemeldet: '2026-12-26' }, '2026-12-26').k, 'zu');
});
test('Abends ohne Lifte und ohne offene Pisten ist geschlossen', () => {
  assert.equal(lage({ ...laax, km_offen: 0, gemeldet: '2026-12-26T16:45' }, '2026-12-26').k, 'zu');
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

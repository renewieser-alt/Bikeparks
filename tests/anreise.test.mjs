// Anreise mit Bahn und Bus: Abfrage und Antwort des Fahrplans
import test from 'node:test';
import assert from 'node:assert/strict';
import { ablauf, adresse, lese, leseOrte } from '../freizeit/anreise.js';

test('Heute ab der aktuellen Minute, an anderen Tagen ab 08:30', () => {
  const u = new URL(adresse({ id: '8506173', name: 'Weberei Matzingen' }, '2027-05-01', 9 * 60 + 5));
  assert.equal(u.searchParams.get('time'), '09:05');
  assert.equal(u.searchParams.get('to'), '8506173');
  assert.equal(new URL(adresse({ name: 'Amden, Dorf' }, '2027-05-02')).searchParams.get('time'), '08:30');
});
test('Antwort: Zeiten, Dauer über Mitternacht, Linien und Verspätung', () => {
  const c = { from: { departure: '2027-05-01T23:50:00+0200', departureTimestamp: 1809208200, delay: 3 }, to: { arrival: '2027-05-02T00:14:00+0200', arrivalTimestamp: 1809209640 }, transfers: 1,
    sections: [{ journey: { category: 'S', number: '15' } }, { walk: {} }, { journey: { category: 'IC', number: '000712' } }] };
  const [v] = lese({ connections: [c, { from: {}, to: {} }] });
  assert.deepEqual({ ...v, t: undefined, ablauf: undefined }, { ablauf: undefined, ab: '23:50', an: '00:14', tag: '2027-05-01', t: undefined, dauer: 24, umsteigen: 1, linien: ['S15', 'IC'], spaet: 3 });
  assert.equal(new Date(v.t).toISOString(), '2027-05-01T21:50:00.000Z');
  assert.deepEqual(lese(null), []);
});
test('Abfahrtsort: ohne Wahl Wil SG, sonst die gewählte Haltestelle', () => {
  const h = { id: '8506173', name: 'Weberei Matzingen' };
  assert.equal(new URL(adresse(h, '2027-05-01')).searchParams.get('from'), '8506206');
  assert.equal(new URL(adresse(h, '2027-05-01', null, { id: '8506000', name: 'Winterthur' })).searchParams.get('from'), '8506000');
});
test('Haltestellensuche: nur Einträge mit Nummer', () => {
  assert.deepEqual(leseOrte({ stations: [{ id: null, name: 'Irgendwo 1' }, { id: '8506000', name: 'Winterthur', icon: 'train' }] }), [{ id: '8506000', name: 'Winterthur' }]);
  assert.deepEqual(leseOrte(null), []);
});
test('Ablauf: Fussweg am Anfang und Ende, Umsteigezeit mit Fussweg dazwischen', () => {
  const o = (name, z, platform = null, delay = null) => ({ station: { name }, departure: z && `2027-05-01T${z}:00+0200`, arrival: z && `2027-05-01T${z}:00+0200`, platform, delay });
  const s = (von, nach, journey = null) => ({ journey, walk: journey ? null : {}, departure: von, arrival: nach });
  const A = ablauf([s(o('A', '10:49'), o('A, Dorf', '10:52')), s(o('A, Dorf', '10:52', 'B'), o('B, Bahnhof', '10:58', 'G'), { category: 'B', number: '706', to: 'B, Bahnhof' }),
    s(o('B, Bahnhof', '10:58'), o('B', '11:01')), s(o('B', '11:11', '11', 2), o('C', '11:30', '3!'), { category: 'S', number: '15', to: 'D' }), s(o('C', '11:30'), o('C, Dorf', '11:34'))]);
  assert.deepEqual(A.map(a => a.art), ['fuss', 'fahrt', 'umsteigen', 'fahrt', 'fuss']);
  assert.deepEqual(A[0], { art: 'fuss', ab: '10:49', an: '10:52', von: 'A', nach: 'A, Dorf', min: 3 });
  assert.deepEqual(A[2], { art: 'umsteigen', min: 13, fuss: 3 });
  assert.deepEqual(A[3], { art: 'fahrt', ab: '11:11', an: '11:30', von: 'B', nach: 'C', gleisAb: 'Gleis 11', gleisAn: 'Gleis 3 (geändert)', linie: 'S15', richtung: 'D', spaet: 2 });
  assert.equal(A[1].gleisAn, 'Kante G'); assert.equal(A[4].min, 4);
  assert.deepEqual(ablauf(undefined), []);
});

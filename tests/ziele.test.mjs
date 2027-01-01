// Prüft freizeit/data/ziele.json: Aufbau, Formate und Widersprüche zwischen Text und Feldern
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plusTage, tageszeiten } from '../freizeit/zeiten.js';

const D = JSON.parse(readFileSync(new URL('../freizeit/data/ziele.json', import.meta.url)));
/** Sammelt alle Verstösse, damit ein Lauf alles auf einmal zeigt */
const pruefe = (name, f) => test(name, () => { const L = []; for (const z of D.ziele) f(z, m => L.push(`${z.id}: ${m}`)); assert.deepEqual(L, []); });

const WEGE = JSON.parse(readFileSync(new URL('../freizeit/data/wege.json', import.meta.url))).wege;
const FELDER = 'id name ort land lat lon kat text preis zeiten web quelle feiertag sonder zeiten_info live innen aussen fahrt km ferien ab saison perioden winter sommer wenn hinweis anmeldung festtage stand weg parken halt'.split(' ');
const PERIODE = 'von bis zeiten preis feiertag ferien festtage'.split(' ');
const PREIS = 'erw kind1 kind2 fam cur basis info zuschauen art'.split(' ');
const PFLICHT = 'id name ort land lat lon kat text web quelle fahrt km'.split(' ');
const MT = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, FENSTER = /^([01]\d|2[0-3]):[0-5]\d-(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
const zeitOk = s => s === null || typeof s === 'string' && s.split(',').every(f => FENSTER.test(f.trim()));
const wocheOk = w => Array.isArray(w) && w.length === 7 && w.every(zeitOk);
const teile = z => [z, ...(z.perioden ?? [])];
const km = (a, b) => { const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };

test('ids sind eindeutig', () => assert.equal(new Set(D.ziele.map(z => z.id)).size, D.ziele.length));
pruefe('nur bekannte Felder, Pflichtfelder vorhanden', (z, m) => {
  for (const k in z) if (!FELDER.includes(k)) m(`unbekanntes Feld ${k}`);
  for (const k of PFLICHT) if (z[k] == null) m(`${k} fehlt`);
  for (const p of z.perioden ?? []) for (const k in p) if (!PERIODE.includes(k)) m(`unbekanntes Feld ${k} in perioden`);
});
pruefe('Lage, Art und Link', (z, m) => {
  if (Math.abs(km(D.home, z) - z.km) > 1.5) m(`km ${z.km}, gerechnet ${km(D.home, z).toFixed(1)}`);
  if (z.km > D.radius_km || z.fahrt > D.max_fahrt_min) m('zu weit weg');
  for (const k of z.kat) if (!D.kategorien[k]) m(`Art ${k} unbekannt`);
  if (!['CH', 'LI', 'AT', 'DE'].includes(z.land)) m(`Land ${z.land}`);
  if (!z.innen && !z.aussen) m('weder innen noch aussen');
  if (!/^https?:\/\//.test(z.web)) m(`Link ${z.web}`);
});
pruefe('Zeiten', (z, m) => {
  for (const t of teile(z)) {
    if (t.zeiten != null && !wocheOk(t.zeiten)) m(`zeiten ${JSON.stringify(t.zeiten)}`);
    if (t.ferien) {
      if (!D.ferien[t.ferien.region]) m(`Ferienregion ${t.ferien.region}`);
      if (!t.ferien.pruefen && !wocheOk(t.ferien.zeiten)) m('ferien.zeiten');
    }
    if (t.feiertag && !['normal', 'ferien'].includes(t.feiertag) && !zeitOk(t.feiertag)) m(`feiertag ${t.feiertag}`);
    if (t.feiertag === 'ferien' && !(t.ferien ?? z.ferien)?.zeiten) m('feiertag "ferien" ohne Ferienzeiten');
  }
  for (const [k, v] of Object.entries(z.sonder ?? {})) if (!/^(\d{4}-)?\d\d-\d\d$/.test(k) || !MT.test(k.slice(-5)) || !zeitOk(v)) m(`sonder ${k}: ${v}`);
  if (z.saison && !(z.saison.length === 2 && z.saison.every(s => MT.test(s)))) m(`saison ${z.saison}`);
  for (const p of z.perioden ?? []) if (!MT.test(p.von) || !MT.test(p.bis)) m(`periode ${p.von} bis ${p.bis}`);
  for (let i = 0; i < 366; i++) {
    const mt = plusTage('2028-01-01', i).slice(5);
    if ((z.perioden ?? []).filter(p => p.von <= p.bis ? mt >= p.von && mt <= p.bis : mt >= p.von || mt <= p.bis).length > 1) { m(`Perioden überlappen am ${mt}`); break; }
  }
  for (let i = 0; i < 400; i++) tageszeiten(z, plusTage(D.stand, i), D.ferien);     // darf nie abstürzen
});
pruefe('Preise', (z, m) => {
  for (const { preis: p } of teile(z)) if (p) {
    for (const k in p) if (!PREIS.includes(k)) m(`unbekanntes Feld ${k} im Preis`);
    if (p.cur !== (['CH', 'LI'].includes(z.land) ? 'CHF' : 'EUR')) m(`Währung ${p.cur}`);
    const einzeln = [p.erw, p.kind1, p.kind2].every(x => typeof x === 'number');
    if (!einzeln && typeof p.fam !== 'number') m('Preis unvollständig');
    if (einzeln && p.fam > 2 * p.erw + p.kind1 + p.kind2) m('Familientarif teurer als Einzelpreise');
  }
});
// Steht eine Bedingung nur im Text, zeigt der farbige Status sie nicht
const FERIEN_OK = ['hallenbad-weinfelden'];                                  // Sommerferien stecken in den Perioden
const WETTER_OK = ['eis-rapperswil', 'eis-dolder', 'gampluet', 'kerenzerberg', 'kanu-wallhausen'];   // nur Teile betroffen oder ohnehin grau
pruefe('Ferien und Wetter im Text stehen auch als Feld', (z, m) => {
  const t = z.zeiten_info ?? '';
  if (/ferien/i.test(t) && !teile(z).some(x => x.ferien) && !FERIEN_OK.includes(z.id)) m('Ferienzeiten nur im Text, Feld ferien fehlt');
  if (/wetter/i.test(t) && !z.wenn && !WETTER_OK.includes(z.id)) m('Wetter nur im Text, Feld wenn fehlt');
});
pruefe('Wege und Anreise', (z, m) => {
  if (z.weg && !(z.weg.km > 0 && z.weg.dauer && typeof z.weg.rund === 'boolean')) m('weg unvollständig');
  if (z.halt && !(z.halt.name && /^85\d{5}$/.test(z.halt.id))) m('Haltestelle ohne Namen oder Nummer');
  if (z.kat[0] === 'weg' && !(z.weg && z.halt)) m('Weg ohne Länge oder Haltestelle');
  // Bei Wegen mit verschiedenem Start und Ziel darf der Parkplatz auch am Ziel liegen
  const ende = z.halt?.zurueck && WEGE[z.id]?.linie.at(-1).at(-1);
  for (const p of z.parken ?? []) if (!p.name || p.lat && km(p, z) > 1.5 && !(ende && km(p, { lat: ende[1], lon: ende[0] }) < 1)) m(`Parkplatz ${p.name} zu weit weg`);
});
test('Wegverläufe gehören zu einem Ziel, beginnen in der Nähe und sind so lang wie angegeben', () => {
  const W = JSON.parse(readFileSync(new URL('../freizeit/data/wege.json', import.meta.url))).wege, P = ([lon, lat]) => ({ lat, lon });
  for (const [id, w] of Object.entries(W)) {
    const z = D.ziele.find(x => x.id === id); assert.ok(z?.weg, id);
    const l = w.linie.reduce((s, t) => s + t.slice(1).reduce((a, p, i) => a + km(P(t[i]), P(p)), 0), 0);
    assert.ok(Math.abs(l - z.weg.km) < z.weg.km * .2, `${id}: ${l.toFixed(1)} km statt ${z.weg.km}`);
    assert.ok(Math.min(...w.linie.flat().map(p => km(P(p), z))) < 2.5, `${id}: Start zu weit weg`);
    for (const p of w.posten ?? []) assert.ok(Math.min(...w.linie.flat().map(q => km(P(p), P(q)))) < .18, `${id}: Posten ${p} neben dem Weg`);
  }
});
test('Ferienkalender: gültig und sortiert', t => {
  for (const [r, L] of Object.entries(D.ferien)) {
    L.forEach(([a, b], i) => assert.ok(a <= b && (!i || L[i - 1][1] < a), `${r} ${a}`));
    const ende = L.at(-1)[1];
    if (Date.parse(ende) - Date.now() < 90 * 864e5) t.diagnostic(`Ferien ${r} reichen nur bis ${ende}, bitte ergänzen`);
  }
});

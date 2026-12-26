// Pumptracks und örtliches Wetter. Genutzt von pumptrack/, freizeit/ (nur Wetter) und start/.
const BASIS = new URL('.', import.meta.url);
const json = u => fetch(u, { cache: 'no-cache' }).then(r => { if (!r.ok) throw Error(`${u}: ${r.status}`); return r.json(); });
export const WIL = { lat: 47.4615, lon: 9.0469 };
export const heute = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Zurich' });
/* Aktuelle Stunde als "JJJJ-MM-TTTHH" in Schweizer Zeit */
const stundeJetzt = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Zurich' }).slice(0, 13).replace(' ', 'T');

export function km(a, b) {
  const r = Math.PI / 180;
  const x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

/* ---------- Pumptracks ----------
   Die Liste pflegt die Sonnensuche (wöchentlich aus OpenStreetMap plus Ergänzungen), eigene.json ergänzt, was dort fehlt. */
const istPump = t => t.cycling === 'pump_track' || /pump/i.test(t.sport ?? '') || /pump ?track/i.test(t.name ?? '');
const web = u => /^https?:\/\//i.test(u ?? '') ? u : u && /^www\./i.test(u) ? 'https://' + u : null;
/* «Pumptrack», «pump_track (bike)» usw. sagen nichts über den Ort */
const nichtssagend = n => !n || /^\W*(asphalt\W*)?pump[ _-]?(track|park)s?(\W+(bike|bmx|mtb))?\W*$/i.test(n);

export async function ladeTracks() {
  const [s, eigene, orte] = await Promise.all([json('/Sonnensuche/spots.json'), json(new URL('eigene.json', BASIS)), json(new URL('orte.json', BASIS))]);
  const roh = eigene.map(e => ({ ...e, web: web(e.web), genau: !e.ca }));
  for (const { lat, lon, t } of s.spots) if (istPump(t)) {
    const ca = /\(Lage ca\.\)/.test(t.name ?? '');
    roh.push({ name: (t.name ?? '').replace(/\s*\(Lage ca\.\)/, ''), lat, lon, ca, web: web(t.website) ?? web(t.cw) });
  }
  // Mehrere Bahnen derselben Anlage zusammenfassen (150 m). Eine ungefähre Lage (Ortsmitte) weicht einem genauen Eintrag bis 3 km.
  roh.sort((a, b) => !!a.ca - !!b.ca || nichtssagend(a.name) - nichtssagend(b.name));
  const T = [];
  for (const x of roh) {
    const da = T.find(y => Math.abs(y.lat - x.lat) < .03 && Math.abs(y.lon - x.lon) < .05 && km(x, y) < (x.ca && y.genau ? 3 : .15));
    if (da) { da.web ??= x.web; continue; }
    T.push(x);
  }
  for (const x of T) {
    let ort = null, d = Infinity;
    for (const [name, lat, lon] of orte) { if (Math.abs(lat - x.lat) > .06) continue; const e = km(x, { lat, lon }); if (e < d) { d = e; ort = name; }
      if (e < 6 && x.name.replace(/St\.? /, 'Sankt ').includes(name.replace(/ (\(.*\)|[A-Z]{2})$/, ''))) x.ortImNamen = true; }
    x.ort = d <= 5 ? ort : null;
    if (nichtssagend(x.name)) x.name = x.ort ? `Pumptrack bei ${x.ort}` : 'Pumptrack ohne Namen';
    x.id = `${x.lat},${x.lon}`;
  }
  return { tracks: T, stand: s.updated };
}

/* ---------- Wetter (Open-Meteo, ohne Schlüssel) ----------
   Abfrage pro Zelle von ca. 5 km, 1 h im Browser zwischengespeichert. Die Stundenwerte gelten für die Stunde davor. */
const SP = 'pump_wetter1', FELDER = ['precipitation', 'snow_depth', 'temperature_2m', 'weather_code', 'sunshine_duration', 'is_day'];
export const zelle = x => `${(Math.round(x.lat / .05) * .05).toFixed(2)},${(Math.round(x.lon / .07) * .07).toFixed(2)}`;
let W = {};
try { W = JSON.parse(localStorage.getItem(SP)) ?? {}; } catch { /* leer */ }

export async function ladeWetter(tracks) {
  const frisch = c => W[c] && Date.now() - W[c].t < 36e5 && W[c].tag === heute();
  const fehlt = new Map();
  for (const x of tracks) if (!frisch(zelle(x)) && !fehlt.has(zelle(x))) fehlt.set(zelle(x), x);
  const L = [...fehlt];
  for (let i = 0; i < L.length; i += 100) {
    const teil = L.slice(i, i + 100);
    let r = await json(`https://api.open-meteo.com/v1/forecast?latitude=${teil.map(p => p[1].lat.toFixed(3))}&longitude=${teil.map(p => p[1].lon.toFixed(3))}` +
      `&hourly=${FELDER}&past_days=1&forecast_days=5&timezone=Europe%2FZurich`);
    if (!Array.isArray(r)) r = [r];
    r.forEach((o, k) => { W[teil[k][0]] = { t: Date.now(), tag: heute(), hoehe: o.elevation, zeit0: o.hourly.time[0], h: FELDER.map(f => o.hourly[f]) }; });
  }
  if (!L.length) return;
  for (const c in W) if (!frisch(c)) delete W[c];
  try { localStorage.setItem(SP, JSON.stringify(W)); } catch { /* Speicher voll: nächstes Mal neu laden */ }
}

/* Zustand der Bahn pro Stunde. Faustregel, keine Messung: Regen füllt einen Wasserfilm von höchstens 1 mm,
   Wärme und Sonne trocknen ihn, unter 0 °C trocknet nichts. Ab 1 cm Schnee im Modell gilt «Schnee». */
const gerechnet = new WeakMap();
export function stunden(x) {
  const w = W[zelle(x)];
  if (!w) return null;
  if (gerechnet.has(w)) return gerechnet.get(w);
  const [regen, schnee, temp, code, sonne, tagl] = w.h, start = Date.parse(w.zeit0 + 'Z');
  let film = 0;
  const S = regen.map((r, i) => {
    const T = temp[i] ?? 0, so = (sonne[i] ?? 0) / 3600;
    film = Math.min(1, film + (r ?? 0));
    if (!(r >= .1) && T > 0) film = Math.max(0, film - .05 - .01 * T - .3 * so);
    const z = schnee[i] >= .01 ? 'schnee' : film < .1 ? 'trocken' : T <= 0 ? 'eis' : 'nass';
    const von = new Date(start + (i - 1) * 36e5).toISOString().slice(0, 13);   // Beginn der Stunde
    return { von, h: +von.slice(11), tag: von.slice(0, 10), z, regen: r ?? 0, temp: Math.round(T), code: code[i], sonne: so, hell: !!tagl[i] || !!tagl[i - 1] };
  });
  gerechnet.set(w, S);
  return S;
}
export const hoehe = x => W[zelle(x)]?.hoehe;
export const jetzt = x => stunden(x)?.find(s => s.von === stundeJetzt()) ?? null;

/* Ein Tag von 8 Uhr bis Sonnenuntergang, heute ab der laufenden Stunde (abends: nur noch die laufende Stunde).
   k: trocken (mind. 80 % der Stunden) | teils (mind. 2 Stunden) | nass | schnee */
export function tag(x, iso) {
  const alle = stunden(x)?.filter(s => s.tag === iso);
  if (!alle?.length) return null;
  const nun = stundeJetzt(), taglang = alle.filter(s => s.hell && s.h >= 8);
  let L = taglang.filter(s => s.von >= nun);
  const abend = !L.length;
  if (abend) L = alle.filter(s => s.von === nun);
  if (!L.length) return null;
  const tr = L.filter(s => s.z === 'trocken'), anteil = tr.length / L.length;
  const k = anteil >= .8 ? 'trocken' : tr.length >= 2 ? 'teils' : L.filter(s => s.z === 'schnee').length > L.length / 2 ? 'schnee' : 'nass';
  // Zusammenhängende trockene Stunden, die längste zählt
  let best = [], lauf = [];
  for (const s of L) { lauf = s.z === 'trocken' ? [...lauf, s] : []; if (lauf.length > best.length) best = lauf; }
  const von = best[0]?.h, bis = best.length && best.at(-1).h + 1;
  const text = { trocken: 'trocken', nass: L.some(s => s.z === 'eis') ? 'nass, Eis möglich' : 'nass', schnee: 'Schnee',
    teils: best.at(-1) === L.at(-1) ? `trocken ab ${von} Uhr` : best[0] === L[0] ? `trocken bis ${bis} Uhr` : `trocken ${von}–${bis} Uhr` }[k];
  const mitte = taglang.length ? taglang : alle;
  // Schlechtestes Wetter mit Regen, sonst nach Sonnenanteil
  const regen = mitte.reduce((s, y) => s + y.regen, 0), sonne = mitte.reduce((s, y) => s + y.sonne, 0);
  const schlimm = Math.max(...mitte.map(y => y.code ?? 0));
  const code = schlimm >= 51 && regen >= .3 ? schlimm : sonne / mitte.length > .65 ? 0 : sonne / mitte.length > .25 ? 2 : mitte.filter(y => y.code >= 45 && y.code <= 48).length > mitte.length / 2 ? 45 : 3;
  return { k, text, abend, regen, sonne, tmax: Math.max(...mitte.map(y => y.temp)), code };
}
export const icon = c => c == null ? '' : c <= 1 ? '☀️' : c === 2 ? '🌤️' : c === 3 ? '☁️' : c <= 48 ? '🌫️' : c <= 67 || c >= 80 && c <= 82 ? '🌧️' : c <= 77 || c >= 85 && c <= 86 ? '🌨️' : '⛈️';

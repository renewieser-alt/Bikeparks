// Auslastung Skills Park: Daten laden und auswerten. Genutzt von skillspark/ und start/.
export const AUF = 600, zu = wt => wt === 6 ? 1260 : 1320;            // Öffnung in Minuten seit Mitternacht
export const SONDER = new Set(['12-24','12-25','12-31','01-01','08-01']);
export const mittel = a => a.reduce((s, x) => s + x, 0) / a.length;

// Sommerzeit: letzter Sonntag im März bis letzter Sonntag im Oktober, je 01:00 UTC.
const letzterSo = (j, m) => { const d = new Date(Date.UTC(j, m + 1, 0, 1)); return d.setUTCDate(d.getUTCDate() - d.getUTCDay()); };
const grenzen = {};
export function lokal(ms) {
  const j = new Date(ms).getUTCFullYear(), g = grenzen[j] ??= [letzterSo(j, 2), letzterSo(j, 9)];
  return new Date(ms + (ms >= g[0] && ms < g[1] ? 2 : 1) * 36e5);   // UTC-Felder = Schweizer Zeit
}

export function baueTage(zeilen, ferien) {
  const map = new Map();
  for (const [ms, v] of zeilen) {
    const d = lokal(ms), tag = d.toISOString().slice(0, 10);
    if (!map.has(tag)) map.set(tag, { tag, wt: (d.getUTCDay() + 6) % 7, roh: new Map() });
    map.get(tag).roh.set(d.getUTCHours() * 60 + d.getUTCMinutes(), v);
  }
  for (const t of map.values()) {
    const nacht = [1380, 1410].filter(m => t.roh.has(m)).map(m => t.roh.get(m));
    const rest = nacht.length ? mittel(nacht) : 0, ende = zu(t.wt);
    t.fertig = nacht.length > 0;
    t.werte = new Map();
    for (let m = AUF; m < ende; m += 30) if (t.roh.has(m)) t.werte.set(m, Math.max(0, t.roh.get(m) - rest * (m + 15 - AUF) / (ende - AUF)));
    t.ferien = ferien.some(([a, b]) => t.tag >= a && t.tag <= b);
    t.sonder = SONDER.has(t.tag.slice(5));
  }
  return [...map.values()];
}

export async function ladeAuslastung(cache) {
  const datei = f => new URL('data/' + f, import.meta.url);
  const jahre = []; for (let j = 2024; j <= new Date().getFullYear(); j++) jahre.push(j);
  const [ferien, ...csv] = await Promise.all([
    fetch(datei('ferien.json')).then(r => r.json()),
    ...jahre.map(j => fetch(datei(`auslastung-${j}.csv`), { cache }).then(r => r.ok ? r.text() : ''))]);
  const zeilen = csv.flatMap(t => t.trim().split('\n').slice(1)).map(z => { const [a, b] = z.split(','); return [Date.parse(a), +b]; }).filter(z => z[0] && !isNaN(z[1]));
  return { zeilen, ferien: ferien.ferien };
}

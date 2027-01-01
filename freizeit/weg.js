// Punkte entlang eines Wegs: Kugelbahnen und Nützliches wie Grillstellen, mit Distanz ab Start
const KM_LAT = 111.2;
/** Lage eines Punkts auf dem Weg: {ab: km ab Start der Linie, neben: km Abstand zur Linie}. linie = Teilstücke mit [lon, lat] */
export function lageAmWeg(linie, [lon, lat]) {
  const kx = KM_LAT * Math.cos(lat * Math.PI / 180);
  let weit = 0, best = { ab: 0, neben: Infinity };
  for (const teil of linie) for (let i = 1; i < teil.length; i++) {
    const [ax, ay] = teil[i - 1], bx = (teil[i][0] - ax) * kx, by = (teil[i][1] - ay) * KM_LAT, px = (lon - ax) * kx, py = (lat - ay) * KM_LAT;
    const l = Math.hypot(bx, by), t = l ? Math.max(0, Math.min(1, (bx * px + by * py) / (l * l))) : 0, neben = Math.hypot(px - t * bx, py - t * by);
    if (neben < best.neben) best = { ab: weit + t * l, neben };
    weit += l;
  }
  return best;
}

/** Alle Punkte eines Wegs in Laufrichtung: [{lon, lat, nr, name, info, icon, ab}]. nr nur bei Posten, icon nur bei Extras, art nur bei Posten mit eigenem Namen */
export function punkte(w) {
  if (!w) return [];
  const posten = (w.posten ?? []).map(([lon, lat, info, name], i) => ({ lon, lat, nr: i + 1, name: name ?? `${w.art ?? 'Posten'} ${i + 1}`, art: name && `${w.art ?? 'Posten'} ${i + 1}`, info }));
  const extras = (w.extras ?? []).map(([lon, lat, icon, name, info]) => ({ lon, lat, icon, name, info }));
  return [...posten, ...extras].map(p => ({ ...p, ab: lageAmWeg(w.linie, [p.lon, p.lat]).ab })).sort((a, b) => a.ab - b.ab);
}

/** Distanz für die Anzeige: 340 m, 1,2 km */
export const distanz = km => km < .95 ? `${Math.max(10, Math.round(km * 100) * 10)} m` : `${km.toLocaleString('de-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;

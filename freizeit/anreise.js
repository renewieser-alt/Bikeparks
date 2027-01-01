// Anreise mit Bahn und Bus ab Wil SG oder einem gewählten Abfahrtsort. Fahrplan: transport.opendata.ch (öffentliche Schnittstelle, ohne Schlüssel).
const API = 'https://transport.opendata.ch/v1/';
export const WIL = { id: '8506206', name: 'Wil SG' };
const ABFAHRT = '08:30'; // Startzeit für alle Tage ausser heute

/** Adresse der Abfrage: heute ab jetzt, sonst ab 08:30. minute = Minute seit Mitternacht, nur für heute */
export function adresse(halt, tag, minute = null, von = WIL) {
  const um = minute == null ? ABFAHRT : `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  return API + 'connections?' + new URLSearchParams({ from: von.id, to: halt.id ?? halt.name, date: tag, time: um, limit: 4 });
}

const linie = j => `${j.category ?? ''}${/^\d{1,3}$/.test(j.number ?? '') ? j.number : ''}`;
const zeit = s => s?.slice(11, 16) ?? '', ms = s => Date.parse(s.replace(/([+-]\d\d)(\d\d)$/, '$1:$2')), minuten = (a, b) => Math.round((ms(b) - ms(a)) / 6e4);
/** Gleis oder Kante, z.B. «Gleis 5». Ein «!» der Schnittstelle bedeutet Gleisänderung */
const gleis = p => !p ? '' : /^\d/.test(p) ? `Gleis ${p.replace('!', '')}${p.includes('!') ? ' (geändert)' : ''}` : `Kante ${p.replace('!', '')}`;

/** Ablauf einer Verbindung: {art:'fahrt', ab, an, von, nach, gleisAb, gleisAn, linie, richtung, spaet}, {art:'umsteigen', min, fuss} zwischen zwei Fahrten, {art:'fuss', ab, von, nach, min} am Anfang oder Ende */
export function ablauf(sections) {
  const S = (sections ?? []).filter(s => s.departure?.station && s.arrival?.station), A = [];
  let letzte = null, fuss = 0;
  S.forEach((s, i) => {
    const von = s.departure.station.name, nach = s.arrival.station.name, ab = s.departure.departure, an = s.arrival.arrival;
    if (!s.journey) {
      const min = minuten(ab, an) || 0;
      if (letzte && S.slice(i + 1).some(x => x.journey)) fuss += min;
      else A.push({ art: 'fuss', ab: zeit(ab), an: zeit(an), von, nach, min });
      return;
    }
    if (letzte) A.push({ art: 'umsteigen', min: minuten(letzte, ab), fuss });
    A.push({ art: 'fahrt', ab: zeit(ab), an: zeit(an), von, nach, gleisAb: gleis(s.departure.platform), gleisAn: gleis(s.arrival.platform), linie: linie(s.journey), richtung: s.journey.to ?? '', spaet: s.departure.delay || 0 });
    letzte = an; fuss = 0;
  });
  return A;
}

/** Antwort der Schnittstelle als [{ab, an, dauer (Min.), umsteigen, linien, spaet (Min.), ablauf}] in Schweizer Zeit */
export function lese(antwort) {
  return (antwort?.connections ?? []).filter(c => c.from?.departure && c.to?.arrival).map(c => ({
    ab: c.from.departure.slice(11, 16), an: c.to.arrival.slice(11, 16), tag: c.from.departure.slice(0, 10), t: ms(c.from.departure),
    dauer: Math.round((c.to.arrivalTimestamp - c.from.departureTimestamp) / 60), umsteigen: c.transfers ?? 0,
    linien: (c.sections ?? []).filter(s => s.journey).map(s => linie(s.journey)).filter(Boolean),
    spaet: c.from.delay || 0, ablauf: ablauf(c.sections),
  }));
}

/** Antwort der Haltestellensuche als [{id, name}], ohne Adressen und Orte ohne Haltestellennummer */
export const leseOrte = antwort => (antwort?.stations ?? []).filter(s => s.id && s.name).slice(0, 8).map(s => ({ id: String(s.id), name: s.name }));
/** Haltestellen zu einem Suchtext */
export const sucheOrte = (text, signal) => fetch(API + 'locations?' + new URLSearchParams({ query: text, type: 'station' }), { signal }).then(r => { if (!r.ok) throw Error(`Haltestellen ${r.status}`); return r.json(); }).then(leseOrte);

const speicher = new Map();
/** Verbindungen für einen Tag, 5 Minuten zwischengespeichert. Schlägt die Abfrage fehl, wird der Fehler weitergereicht. */
export function verbindungen(halt, tag, minute = null, von = WIL) {
  const k = `${von.id}|${halt.id ?? halt.name}|${tag}`, da = speicher.get(k);
  if (da && Date.now() - da.t < 5 * 6e4) return da.p;
  const p = fetch(adresse(halt, tag, minute, von), { signal: AbortSignal.timeout(12000) }).then(r => { if (!r.ok) throw Error(`Fahrplan ${r.status}`); return r.json(); }).then(lese);
  speicher.set(k, { t: Date.now(), p });
  p.catch(() => speicher.delete(k));
  return p;
}

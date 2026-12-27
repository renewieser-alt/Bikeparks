// Öffnungszeiten und Familienpreis der Freizeitkarte. Genutzt von freizeit/ und start/.
// Woche = 7 Einträge ab Montag, je "10:00-18:00", mehrere Fenster mit Komma, null = geschlossen.
const min = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
export const uhr = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const wochentag = tag => (new Date(tag + 'T00:00Z').getUTCDay() + 6) % 7;
export const plusTage = (tag, n) => new Date(Date.parse(tag + 'T00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Datum und Minute seit Mitternacht in Schweizer Zeit */
export function jetztCH(d = new Date()) {
  const [tag, zeit] = d.toLocaleString('sv-SE', { timeZone: 'Europe/Zurich' }).split(' ');
  return { tag, minute: min(zeit) };
}

/** Schliesszeit nach Mitternacht ("14:00-02:00") zählt zum Tag, an dem geöffnet wurde. */
export const fenster = s => s ? s.split(',').map(f => { const [a, b] = f.trim().split('-').map(min); return [a, b <= a ? b + 1440 : b]; }) : [];

function ostern(j) {
  const a = j % 19, b = Math.floor(j / 100), c = j % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${j}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String(n % 31 + 1).padStart(2, '0')}`;
}
/** Tage, an denen die normalen Zeiten oft nicht gelten: gesetzliche Feiertage plus 24. und 31. Dezember */
export function feiertag(tag) {
  const fest = { '01-01': 'Neujahr', '08-01': '1. August', '12-24': 'Heiligabend', '12-25': 'Weihnachten', '12-26': 'Stephanstag', '12-31': 'Silvester' }[tag.slice(5)];
  if (fest) return fest;
  const o = ostern(+tag.slice(0, 4));
  return { [plusTage(o, -2)]: 'Karfreitag', [o]: 'Ostern', [plusTage(o, 1)]: 'Ostermontag', [plusTage(o, 39)]: 'Auffahrt', [plusTage(o, 49)]: 'Pfingsten', [plusTage(o, 50)]: 'Pfingstmontag' }[tag] ?? null;
}

const inSaison = (saison, tag) => { const t = tag.slice(5), [a, b] = saison; return a <= b ? t >= a && t <= b : t >= a || t <= b; };

/** Angaben eines Ziels, wie sie an diesem Tag gelten (perioden eingerechnet) */
export const saisonal = (z, tag) => ({ ...z, ...z.perioden?.find(p => inSaison([p.von, p.bis], tag)) });

const FESTTAGE = ['12-24', '12-25', '12-31', '01-01'];
/**
 * Zeiten eines Ziels an einem Tag: {f: Fenster[], unsicher: Name des Feiertags oder «Schulferien»} oder null = unbekannt.
 * Reihenfolge: Saison, sonder (JJJJ-MM-TT vor jährlich MM-TT), Feiertag, Schulferien, normale Woche.
 * perioden: [{von, bis (MM-TT), zeiten, preis, feiertag, …}] ersetzt die Angaben des Ziels in diesem Zeitraum,
 * ausserhalb gelten seine eigenen zeiten. Hat es keine, ist dann Saisonpause.
 * ferien.pruefen: true = in den Schulferien gelten andere, nicht genau bekannte Zeiten.
 * Eine Feiertagsregel gilt an Heiligabend, Weihnachten, Silvester und Neujahr nur mit festtage: true.
 */
export function tageszeiten(z, tag, ferien = {}) {
  if (z.saison && !inSaison(z.saison, tag)) return { f: [], saison: true };
  z = saisonal(z, tag);
  if (z.perioden && !z.zeiten) return { f: [], saison: true };
  for (const s of [tag, tag.slice(5)]) if (z.sonder && s in z.sonder) return { f: fenster(z.sonder[s]) };
  if (!z.zeiten) return null;
  const fest = feiertag(tag), wt = wochentag(tag), frei = z.ferien && (ferien[z.ferien.region] ?? []).some(([a, b]) => tag >= a && tag <= b);
  const woche = fenster((frei && z.ferien.zeiten || z.zeiten)[wt]);
  if (!fest) return frei && z.ferien.pruefen ? { f: woche, unsicher: 'Schulferien' } : { f: woche };
  if (!z.feiertag || FESTTAGE.includes(tag.slice(5)) && !z.festtage) return { f: woche, unsicher: fest };
  return { f: z.feiertag === 'normal' ? woche : z.feiertag === 'ferien' ? fenster(z.ferien.zeiten[wt]) : fenster(z.feiertag) };
}

/** Rund um die Uhr zugänglich: "00:00-24:00" */
export const immer = ([a, b]) => b - a >= 1440;
const spanne = f => f.map(([a, b]) => `${uhr(a)} bis ${uhr(b)}`).join(', ');
/** Hängt der Betrieb vom Wetter ab, gilt er bis 1 mm Regen am Tag als sicher genug. Ob Schnee liegt, sagt die Prognose nicht. */
const wetterPasst = (z, w) => /wetter/i.test(z.wenn) && w?.regen < 1;
/** Lage an einem Tag. jetzt = {tag, minute}; für andere Tage als heute zählt nur, ob geöffnet ist. w = Wetter am Tag, falls bekannt. */
export function lage(z, tag, jetzt, ferien, w) {
  const t = tageszeiten(z, tag, ferien), heute = tag === jetzt.tag;
  if (!t) return { k: 'leer', t: z.anmeldung ? 'Nur auf Anmeldung' : 'Zeiten auf der Website' };
  if (t.saison) return { k: 'pause', t: 'Saisonpause' };
  if (t.f.some(immer)) return { k: 'offen', t: 'Immer offen' };
  // wenn = Bedingung wie «nur bei Schnee»: ob wirklich offen ist, weiss nur die Website
  const offen = t.unsicher || z.wenn && !wetterPasst(z, w) ? 'leer' : 'offen', zu = t.unsicher ? 'leer' : 'zu';
  const vorbehalt = t.f.length && z.wenn && !t.unsicher ? `, ${z.wenn}` : t.unsicher ? `, ${t.unsicher}: Zeiten prüfen` : '';
  if (heute) {
    // Nach Mitternacht kann noch das Fenster von gestern laufen
    const g = tageszeiten(z, plusTage(tag, -1), ferien), rest = g?.f.find(([, b]) => b - 1440 > jetzt.minute);
    if (rest) return { k: 'offen', t: `Offen bis ${uhr(rest[1])}` };
    const an = t.f.find(([a, b]) => a <= jetzt.minute && jetzt.minute < b), naechstes = t.f.find(([a]) => a > jetzt.minute);
    if (an) return { k: offen, t: `Offen bis ${uhr(an[1])}` + vorbehalt };
    if (naechstes) return { k: offen === 'leer' ? 'leer' : 'spaeter', t: `Öffnet ${uhr(naechstes[0])}, bis ${uhr(naechstes[1])}` + vorbehalt };
    return t.f.length ? { k: 'zu', t: `Seit ${uhr(t.f.at(-1)[1])} geschlossen` } : { k: zu, t: 'Heute geschlossen' + vorbehalt };
  }
  return t.f.length ? { k: offen, t: spanne(t.f) + vorbehalt } : { k: zu, t: 'Geschlossen' + vorbehalt };
}

/** Familienpreis in CHF: 2 Erwachsene, 2 Kinder. null = kein Preis bekannt */
export function familie(p, kurs) {
  if (!p) return null;
  return Math.round((p.fam ?? 2 * p.erw + p.kind1 + p.kind2) * (p.cur === 'EUR' ? kurs : 1));
}

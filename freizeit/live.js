// Auslastung für Ziele mit Feld live. Jede Quelle meldet ihren Wert, sobald er da ist; fällt eine aus, bleibt das Feld leer.
import { AUF, uhr, mittel, offen, istSonder, lokal, wochentag, baueTage, ladeAuslastung } from '../skillspark/auslastung.js';

const CROWD = 'wss://badi-public.crowdmonitor.ch:9591/api';   // öffentliche Besucherzähler, auch auf der Website der Stadt Zürich

/** Skills Park: typische Werte je Wochentag, getrennt nach Schulzeit und Schulferien, dieselbe Auswahl wie auf skillspark/ */
async function skillspark(z, melde) {
  const { zeilen, ferien } = await ladeAuslastung('no-cache'), tage = baueTage(zeilen, ferien);
  const hier = lokal(Date.now()), heute = hier.toISOString().slice(0, 10), minute = hier.getUTCHours() * 60 + hier.getUTCMinutes();
  const frei = tag => ferien.some(([a, b]) => tag >= a && tag <= b);
  // An Sondertagen (z.B. 31.12.) zählt nur dasselbe Datum der Vorjahre
  const vergleich = tag => istSonder(tag)
    ? tage.filter(t => t.fertig && t.tag < tag && t.tag.slice(5) === tag.slice(5))
    : tage.filter(t => t.fertig && !t.sonder && t.tag !== tag && t.wt === wochentag(tag) && t.ferien === frei(tag));
  const grundlage = (tag, n) => istSonder(tag) ? `${+tag.slice(8)}.${+tag.slice(5, 7)}. der Vorjahre` : `Mittel aus ${n} vergleichbaren Tagen (${frei(tag) ? 'Schulferien' : 'Schulzeit'}, gleicher Wochentag)`;
  const stunde = (t, h) => { const v = [h, h + 30].filter(m => t.werte.has(m)).map(m => t.werte.get(m)); return v.length ? mittel(v) : null; };
  /** Stundenwerte in Prozent für einen Tag: typ = typisch, ist = heute gemessen (nur ganze Stunden) */
  const kurve = tag => {
    const zeit = offen(tag), tg = zeit ? vergleich(tag) : [], da = tag === heute && tage.find(t => t.tag === tag), typ = [], ist = [];
    if (zeit) for (let h = Math.floor(zeit[0] / 60) * 60; h < zeit[1]; h += 60) {
      const a = tg.map(t => stunde(t, h)).filter(v => v != null);
      if (a.length) typ.push([h, mittel(a)]);
      if (da && da.werte.has(h) && da.werte.has(h + 30)) ist.push([h, stunde(da, h)]);
    }
    return typ.length ? { typ, ist, jetzt: tag === heute ? Math.floor(minute / 60) * 60 : null, text: grundlage(tag, tg.length) } : null;
  };
  const zeit = offen(heute), wert = { kurve };
  if (zeit && minute < zeit[1]) {
    const m = Math.max(AUF, Math.floor(minute / 30) * 30), werte = vergleich(heute).filter(t => t.werte.has(m)).map(t => t.werte.get(m));
    if (werte.length) wert.kurz = `Typisch ${Math.round(mittel(werte))} % voll um ${uhr(m)}`;
  }
  melde(z.id, wert);
}

/** Was jetzt noch stimmt: gezählte Werte (Feld t) 10 Minuten lang, die Kurzangabe nur, solange nicht geschlossen ist. */
export function gueltig(l, lage, ms) {
  if (!l || l.t && ms - l.t > 10 * 6e4) return undefined;
  if (lage !== 'zu' && lage !== 'pause') return l;
  return l.kurve ? { kurve: l.kurve } : undefined;
}

let ws = null;
/** Besucherzähler: schickt laufend Listen mit {uid, name, currentfill, maxspace}. Nach 1 Minute Schluss, das spart Akku. */
function crowdmonitor(ziele, melde) {
  ws?.close();
  ws = new WebSocket(CROWD);
  const dieser = ws, schluss = setTimeout(() => dieser.close(), 60000);
  ws.onopen = () => dieser.send('all');
  ws.onmessage = e => {
    let liste; try { liste = JSON.parse(e.data); } catch { return; }
    if (!Array.isArray(liste)) return;
    for (const z of ziele) {
      const b = liste.find(x => new RegExp(z.live.name, 'i').test(x.name ?? '')), da = Number(b?.currentfill), max = Number(b?.maxspace);
      if (!b || !(max > 0) || isNaN(da)) continue;
      const p = Math.min(100, Math.max(0, Math.round(da / max * 100)));
      melde(z.id, { kurz: `Jetzt ${p} % voll`, lang: `${Math.max(0, da)} von ${max} Plätzen belegt, live gezählt.`, t: Date.now() });
    }
  };
  ws.onclose = () => clearTimeout(schluss);
  ws.onerror = () => console.warn('Besucherzähler nicht erreichbar');
}

export function ladeLive(ziele, melde) {
  const von = art => ziele.filter(z => z.live?.art === art);
  for (const z of von('skillspark')) skillspark(z, melde).catch(console.warn);
  if (von('crowdmonitor').length) try { crowdmonitor(von('crowdmonitor'), melde); } catch (e) { console.warn(e); }
}

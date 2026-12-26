// Auslastung für Ziele mit Feld live. Jede Quelle meldet ihren Wert, sobald er da ist; fällt eine aus, bleibt das Feld leer.
import { AUF, uhr, mittel, offen, lokal, baueTage, ladeAuslastung } from '../skillspark/auslastung.js';

const CROWD = 'wss://badi-public.crowdmonitor.ch:9591/api';   // öffentliche Besucherzähler, auch auf der Website der Stadt Zürich

/** Skills Park: typischer Wert für Wochentag und Uhrzeit, dieselbe Rechnung wie auf der Startseite */
async function skillspark(z, melde) {
  const { zeilen, ferien } = await ladeAuslastung('no-cache'), tage = baueTage(zeilen, ferien);
  const hier = lokal(Date.now()), heute = hier.toISOString().slice(0, 10), minute = hier.getUTCHours() * 60 + hier.getUTCMinutes();
  const zeit = offen(heute), wt = (hier.getUTCDay() + 6) % 7, frei = ferien.some(([a, b]) => heute >= a && heute <= b);
  if (!zeit || minute >= zeit[1]) return;
  const m = Math.max(AUF, Math.floor(minute / 30) * 30);
  const werte = tage.filter(t => t.fertig && !t.sonder && t.wt === wt && t.ferien === frei && t.werte.has(m)).map(t => t.werte.get(m));
  if (!werte.length) return;
  melde(z.id, { kurz: `Typisch ${Math.round(mittel(werte))} % voll um ${uhr(m)}`, lang: `Mittel aus ${werte.length} vergleichbaren Tagen (${frei ? 'Schulferien' : 'Schulzeit'}, gleicher Wochentag). Verlauf unter «Auslastung».` });
}

/** Besucherzähler: schickt laufend Listen mit {uid, name, currentfill, maxspace} */
function crowdmonitor(ziele, melde) {
  const ws = new WebSocket(CROWD), schluss = setTimeout(() => ws.close(), 60000);
  ws.onopen = () => ws.send('all');
  ws.onmessage = e => {
    let liste; try { liste = JSON.parse(e.data); } catch { return; }
    if (!Array.isArray(liste)) return;
    for (const z of ziele) {
      const b = liste.find(x => new RegExp(z.live.name, 'i').test(x.name ?? '')), da = Number(b?.currentfill), max = Number(b?.maxspace);
      if (!b || !(max > 0) || isNaN(da)) continue;
      const p = Math.min(100, Math.max(0, Math.round(da / max * 100)));
      melde(z.id, { kurz: `Jetzt ${p} % voll`, lang: `${Math.max(0, da)} von ${max} Plätzen belegt, live gezählt.` });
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

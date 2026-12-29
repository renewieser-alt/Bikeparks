/* Offline-Speicher der Skikarte: gemeinsamer Teil für Seite und Service Worker (sw.js).
   Regel: Mit Netz gilt immer die frische Antwort, der Speicher ist nur die Reserve.
   Die Namen beginnen mit «skikarte-», weil sich alle Apps unter derselben Adresse den Speicher teilen. */
export const APP='skikarte-app',DATEN='skikarte-daten',KARTE='skikarte-karte';
/* Alles, was die Seite zum Starten braucht. Neue Dateien hier ergänzen (ein Test vergleicht mit index.html). */
export const HUELLE=['./','lage.js','offline.js','verlauf.js','karte-worker.js','icon.png','../vendor/maplibre/maplibre-gl.css','../vendor/maplibre/maplibre-gl.mjs','../vendor/maplibre/maplibre-gl-worker.mjs'];
const MAX_KACHELN=600; // rund 40 MB, OpenFreeMap erlaubt für Offline-Karten 3000 Kacheln und 50 MB

const oeffne=async name=>{try{return await caches.open(name)}catch{return null}};
const warte=ms=>new Promise((_,nein)=>setTimeout(()=>nein(Error('Netz zu langsam')),ms));

/** Holt url aus dem Netz und legt sie ab. Ohne Netz, oder wenn es länger als `frist` ms dauert, kommt der gespeicherte Stand.
    Kommt die Antwort erst danach, landet sie trotzdem im Speicher. */
export async function mitReserve(url,{speicher,key=url,frist=8000,init,ablegen=true}={}){
  const c=await oeffne(speicher),alt=await c?.match(key);
  const netz=fetch(url,init).then(async r=>{
    if(!r.ok)throw Error(`HTTP ${r.status}`);
    const antwort=new Response(await r.arrayBuffer(),{headers:{'content-type':r.headers.get('content-type')||'','x-url':String(url)}});
    if(ablegen)await c?.put(key,antwort.clone()).catch(()=>{});      // voller Speicher darf die Anzeige nicht stören
    return antwort;
  });
  netz.catch(()=>{});
  try{return{antwort:await(alt?Promise.race([netz,warte(frist)]):netz),offline:false}}
  catch(e){if(!alt)throw e;return{antwort:alt,offline:true}}
}

/** Datei aus data/: {json, offline} */
export async function ladeDaten(name,frist){
  const{antwort,offline}=await mitReserve(`data/${name}.json`,{speicher:DATEN,frist,init:{cache:'no-cache'}});
  return{json:await antwort.json(),offline};
}

/* Kartenkacheln. OpenFreeMap wechselt wöchentlich die Version in der Adresse, der Speicher führt sie ohne Version,
   damit alte Ausschnitte offline auch nach einem Wechsel erscheinen. */
export const kachelKey=url=>url.replace(/(openfreemap\.org\/planet\/)[^/]+\//,'$1');
const istKachel=url=>/\/\d+\/\d+\/\d+\.\w+$/.test(url);
export async function kachel(url,signal){
  const key=kachelKey(url);
  if(istKachel(url)){const alt=await(await oeffne(KARTE))?.match(key);if(alt?.headers.get('x-url')===url)return alt}
  return(await mitReserve(url,{speicher:KARTE,key,frist:5000,init:{signal}})).antwort;
}
/** Nur die zuletzt geladenen Kacheln behalten. Schriften und Kartenbeschreibung bleiben immer. */
export async function raeumeAuf(max=MAX_KACHELN){
  const c=await oeffne(KARTE);if(!c)return;
  const k=(await c.keys()).filter(r=>istKachel(r.url));
  for(const r of k.slice(0,Math.max(0,k.length-max)))await c.delete(r);
}

/** Gespeichertes Wetter auf die angezeigten Tage legen: Position jedes Tages in der Prognose, fehlende Tage am Ende fallen weg */
export const wetterTage=(time,tage)=>{const P=[];for(const t of tage){const i=time.indexOf(t);if(i<0)break;P.push(i)}return P};

/** Hinweis, wenn das Wetter fehlt oder alt ist, sonst ''. `von` = Text zum Alter einer veralteten Prognose, `fehlt` = keine Prognose für den gewählten Tag.
    Ohne Netz steht die Ursache schon im Kopf, darum ist dann nicht vom Wetterdienst die Rede. */
export function wetterHinweis({fehler,offline,von,fehlt}){
  if(!fehler||!von&&!fehlt)return'';
  if(offline)return fehlt?'Keine Wetterprognose gespeichert, auch Windwarnungen fehlen.':`Wetterprognose vom ${von}.`;
  return'Wetterdienst antwortet nicht. '+(fehlt?'Wetter und Windwarnungen fehlen.':`Prognose vom ${von}.`);
}

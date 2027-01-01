/* Service Worker der Skikarte: startet die Seite ohne Netz. Gilt nur für ski/, die anderen Apps im Repo laufen ohne ihn.
   Daten (data/) und Kartenkacheln speichert die Seite selbst, siehe offline.js. */
import{APP,HUELLE,mitReserve}from'./offline.js';
const URLS=HUELLE.map(u=>new URL(u,self.registration.scope).href),START=URLS[0];

/* Alle Dateien zusammen erneuern, damit im Speicher nie Teile verschiedener Versionen liegen */
async function erneuere(){
  const R=await Promise.all(URLS.map(async u=>{const r=await fetch(u,{cache:'no-cache'});if(!r.ok)throw Error(`${u}: ${r.status}`);return new Response(await r.arrayBuffer(),{headers:{'content-type':r.headers.get('content-type')||''}})}));
  const c=await caches.open(APP);
  await Promise.all(R.map((r,i)=>c.put(URLS[i],r)));
}
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(erneuere())});
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));

/* Startet die Seite aus dem Speicher, kommen auch die übrigen Dateien direkt von dort: schneller und aus derselben Version */
let ohneNetzBis=0;
async function seite(e){
  const{antwort,offline}=await mitReserve(START,{speicher:APP,frist:3000,init:{cache:'no-cache'},ablegen:false});
  ohneNetzBis=offline?Date.now()+30e3:0;
  if(!offline)e.waitUntil(erneuere().catch(()=>{}));
  return antwort;
}
/* no-cache: sonst träfe nach einem Update die neue Seite bis zu 10 Minuten auf alte Dateien aus dem Zwischenspeicher */
async function datei(url){
  if(Date.now()<ohneNetzBis){const alt=await caches.match(url,{cacheName:APP});if(alt)return alt}
  return(await mitReserve(url,{speicher:APP,frist:4000,init:{cache:'no-cache'},ablegen:false})).antwort;
}
/* Schrift: ändert sich nie, darum zuerst aus dem Speicher. Sonst hält sie bei schlechtem Netz den Start auf. */
async function schrift(req){
  const c=await caches.open(APP),alt=await c.match(req.url);if(alt)return alt;
  const r=await fetch(req,{signal:AbortSignal.timeout(4000)});
  if(r.ok)await c.put(req.url,r.clone());
  return r;
}
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url),url=u.origin+u.pathname;
  if(u.host==='fonts.googleapis.com'||u.host==='fonts.gstatic.com')return e.respondWith(schrift(e.request));
  if(url===START||url===START+'index.html')return e.respondWith(seite(e));
  if(URLS.includes(url))e.respondWith(datei(url));
});

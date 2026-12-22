/* Streckenplan pro Park: Lines auf der Karte, filterbar nach Farbe.
   Daten: data/lines/index.json (Übersicht) und data/lines/<park-id>.json (erzeugt von .github/scripts/lines.py). */
const FARBEN={gruen:{t:'Grün',c:'#1f9d55'},blau:{t:'Blau',c:'#2563eb'},rot:{t:'Rot',c:'#dc2626'},schwarz:{t:'Schwarz',c:'#111827'},unbekannt:{t:'Ohne Farbe',c:'#8b5cf6'}};
const PLAN={idx:{},cache:{},id:null,map:null,layer:null,lines:[],sel:null,me:null,
  lifte:[],biker:null,modus:'panorama',winkel:0,
  an:new Set(store.get('farben',['gruen','blau','rot']))};

function planKnopf(p){
  const x=PLAN.idx[p.id];if(!x)return'';
  const z=Object.keys(FARBEN).filter(f=>x.farben[f]).map(f=>`<span class="fz"><i style="background:${FARBEN[f].c}"></i>${x.farben[f]}</span>`).join('');
  return `<button class="btn planbtn" data-plan="${p.id}">🚵 Streckenplan <span class="fzs">${z}</span></button>`;
}
const kmTxt=l=>[l.km!=null?l.km.toLocaleString('de-CH',{maximumFractionDigits:1})+' km':'',l.hm?num(l.hm)+' Hm':''].filter(Boolean).join(' · ');
const farbTxt=l=>l.farbe_text||FARBEN[l.farbe].t;
const herkunft=l=>l.farbe_quelle==='park'?'Farbe laut Park':l.farbe_quelle==='stufe'?'Farbe aus Schwierigkeitsangabe des Parks abgeleitet':l.farbe_quelle==='region'?'Farbe aus Schwierigkeitsangabe der Tourismusregion abgeleitet':l.farbe_quelle==='osm'?'Farbe aus OpenStreetMap, nicht vom Park':'keine Schwierigkeitsangabe gefunden';

// Bildkoordinaten (y nach unten) bzw. Geokoordinaten in Leaflet-Punkte übersetzen
const bildLL=([x,y])=>[-y,x];
const verlauf=l=>PLAN.modus==='panorama'?l.bild?.map(z=>z.map(bildLL)):l.geo;
const ruhig=matchMedia('(prefers-reduced-motion:reduce)');

async function planOeffnen(id){
  const p=P.find(x=>x.id===id);if(!p||!PLAN.idx[id])return;
  planKarteWeg();PLAN.id=id;PLAN.sel=null;
  $('#plan').hidden=false;document.body.classList.add('planauf');
  $('#plan-titel').textContent=p.name;$('#plan-farben').innerHTML='';$('#plan-info').textContent='';$('#plan-detail').hidden=true;
  $('#plan-liste').innerHTML='<div class="empty">lädt …</div>';
  if(location.hash!=='#plan='+id)history.pushState({plan:id},'','#plan='+id);
  $('#plan-zu').focus();
  try{PLAN.cache[id]??=await (async()=>{const r=await fetch(`data/lines/${id}.json`,{cache:'no-cache'});if(!r.ok)throw new Error(r.status);return r.json()})()}
  catch{if(PLAN.id===id)$('#plan-liste').innerHTML='<div class="empty">Streckenplan konnte nicht geladen werden.</div>';return}
  if(PLAN.id!==id)return;
  let n=0;PLAN.cache[id].lines.forEach(l=>{if(l.geo)l.nr=l.ref||String(++n)});
  planModus(store.get('modus','panorama'));
}
function planKarteWeg(){cancelAnimationFrame(PLAN.raf);if(PLAN.map){PLAN.map._animatingZoom=false;PLAN.map.remove()}/* sonst stolpert Leaflet über eine laufende Zoom-Animation */PLAN.map=null;PLAN.lines=[];PLAN.lifte=[];PLAN.me=null}
// x/y um a Grad drehen (y nach unten, im Uhrzeigersinn)
const dreh=(p,a)=>{const c=Math.cos(a*Math.PI/180),s=Math.sin(a*Math.PI/180);return L.point(p.x*c-p.y*s,p.x*s+p.y*c)};
/* Leaflet kann keine Drehung. Darum liegt die Kartenebene in einem gedrehten Element («rotor»), und Leaflet rechnet
   mit einer grösseren Fläche, die den sichtbaren Ausschnitt auch gedreht füllt. Himmelsrichtung a zeigt danach nach oben. */
function planDrehen(map,a){
  const c=map.getContainer(),rotor=L.DomUtil.create('div','rotor',c);rotor.append(map.getPane('mapPane'));
  const mitte=()=>L.point(c.clientWidth,c.clientHeight).divideBy(2);
  map.getSize=()=>{const w=c.clientWidth,h=c.clientHeight,co=Math.abs(Math.cos(a*Math.PI/180)),si=Math.abs(Math.sin(a*Math.PI/180));
    return L.point(w*co+h*si,w*si+h*co).ceil()};
  const lage=()=>{const g=map.getSize(),m=mitte();rotor.style.cssText=`left:${m.x}px;top:${m.y}px;transform:rotate(${-a}deg) translate(${-g.x/2}px,${-g.y/2}px);--auf:${a}deg`};
  lage();map.on('resize',lage);map.on('unload',()=>rotor.remove());
  map.mouseEventToContainerPoint=e=>{const k=c.getBoundingClientRect();
    return dreh(L.point(e.clientX-k.left-c.clientLeft,e.clientY-k.top-c.clientTop).subtract(mitte()),a).add(map.getSize().divideBy(2))};
  const zug=map.dragging._draggable;
  zug.on('predrag',()=>{zug._newPos=zug._startPos.add(dreh(zug._newPos.subtract(zug._startPos),a))});
  const tasten=map.keyboard._panKeys;for(const k in tasten){const p=dreh(L.point(tasten[k]),a);tasten[k]=[p.x,p.y]}
}
// Ausschnitt auf Punkte legen; bei gedrehter Karte zählt die Ausdehnung auf dem Bildschirm, nicht die nach Norden
function planPassen(punkte,o){
  const m=PLAN.map,a=PLAN.winkel;if(!a)return m.fitBounds(L.latLngBounds(punkte),o);
  const b=L.bounds(punkte.map(p=>dreh(m.project(p,0),-a))),g=b.getSize(),c=m.getContainer(),[px,py]=o.padding;
  const z=Math.log2(Math.min((c.clientWidth-2*px)/g.x,(c.clientHeight-2*py)/g.y));
  m.setView(m.unproject(dreh(b.getCenter(),a),0),Math.min(Math.floor(z*2)/2,o.maxZoom??17),{animate:o.animate});
}
const tipp=t=>PLAN.winkel?[`<span>${t}</span>`,{direction:'center'}]:[t,{sticky:true}];
function planModus(m){
  const d=PLAN.cache[PLAN.id],p=P.find(x=>x.id===PLAN.id);
  if(m==='panorama'&&!d.panorama)m='karte';
  planKarteWeg();PLAN.modus=m;PLAN.winkel=m==='karte'&&!store.get('norden',false)?d.panorama?.nord||0:0;
  document.querySelectorAll('#plan-modus button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.modus===m));
  $('#plan-modus').hidden=!d.panorama;$('#plan-ort').hidden=m==='panorama';$('#planmap').classList.toggle('pano',m==='panorama');
  if(m==='panorama'){
    const {breite:b,hoehe:h}=d.panorama,rand=[[-h,0],[0,b]];
    PLAN.map=L.map('planmap',{crs:L.CRS.Simple,zoomSnap:.25,zoomDelta:.5,minZoom:-4,maxZoom:1.5,maxBounds:L.latLngBounds(rand).pad(.15),attributionControl:false});
    L.imageOverlay(`data/lines/${PLAN.id}.webp?${d.stand}`,rand,{alt:'Gezeichnetes Bergpanorama '+p.name}).addTo(PLAN.map);
    PLAN.map.fitBounds(rand,{padding:[4,4],animate:false});PLAN.map.setMinZoom(PLAN.map.getZoom()-.25);
    // Start auf die Lines zoomen, ganze Insel per Herauszoomen
    const z=d.lines.filter(l=>l.bild),an=z.filter(l=>PLAN.an.has(l.farbe));
    PLAN.map.fitBounds(L.latLngBounds((an.length?an:z).flatMap(l=>l.bild.flat().map(bildLL))).pad(.12),{padding:[14,14],animate:false});
    for(const o of d.orte||[])L.marker(bildLL(o.bild),{keyboard:false,icon:L.divIcon({className:'port',iconSize:[24,24],iconAnchor:[12,40],html:'🍴'})}).bindTooltip(esc(o.name),{direction:'top',offset:[0,-34]}).addTo(PLAN.map);
  }else{
    PLAN.map=L.map('planmap',{zoomSnap:.5,boxZoom:false});
    if(PLAN.winkel)planDrehen(PLAN.map,PLAN.winkel);
    PLAN.map.setView([p.lat,p.lon],13);
    if(d.panorama){const k=L.control({position:'topleft'});k.onAdd=()=>{const e=L.DomUtil.create('div','leaflet-bar'),t=PLAN.winkel?'Karte nach Norden ausrichten':'Karte drehen, Berg nach oben';
      e.innerHTML=`<button id="plan-nord" title="${t}" aria-label="${t}"><svg viewBox="0 0 30 30" style="transform:rotate(${-PLAN.winkel}deg)" aria-hidden="true"><path d="M15 2l5 11H10z" fill="#dc2626"/><path d="M15 28l5-11H10z" fill="#9ca3af"/></svg></button>`;
      L.DomEvent.disableClickPropagation(e);e.firstChild.onclick=()=>{store.set('norden',!!PLAN.winkel);planModus('karte');$('#plan-nord').focus()};return e};k.addTo(PLAN.map)}
    const osm=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap-Mitwirkende'}).addTo(PLAN.map);
    const topo=L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',{maxZoom:17,attribution:'© OpenStreetMap-Mitwirkende, SRTM · © OpenTopoMap (CC-BY-SA)'});
    L.control.layers({'Karte':osm,'Relief':topo},null,{position:'topright'}).addTo(PLAN.map);
    PLAN.map.on('locationfound',e=>{PLAN.me?.remove();PLAN.me=L.circleMarker(e.latlng,{radius:8,color:'#fff',weight:3,fillColor:'#2563eb',fillOpacity:1}).addTo(PLAN.map).bindTooltip(...tipp('Du bist hier'));PLAN.map.setView(e.latlng,Math.max(PLAN.map.getZoom(),15))});
    PLAN.map.on('locationerror',()=>{$('#plan-info').textContent='Standort nicht verfügbar. Bitte Freigabe im Browser prüfen.'});
  }
  PLAN.layer=L.layerGroup().addTo(PLAN.map);PLAN.schilder=L.layerGroup().addTo(PLAN.map);
  PLAN.map.on('click',()=>planWahl(null));
  PLAN.map.on('zoomend',()=>{planStaerke();planSchilder()});
  planZeichnen(m==='karte');planBewegung();
}
function planZeichnen(einpassen){
  const d=PLAN.cache[PLAN.id];if(!d||!PLAN.map)return;
  PLAN.layer.clearLayers();PLAN.lines=[];PLAN.lifte=[];
  const zahl={};d.lines.forEach(l=>zahl[l.farbe]=(zahl[l.farbe]||0)+1);
  $('#plan-farben').innerHTML=Object.keys(FARBEN).filter(f=>zahl[f]).map(f=>
    `<button class="chip fchip" data-farbe="${f}" aria-pressed="${PLAN.an.has(f)}" style="--f:${FARBEN[f].c}"><i></i>${FARBEN[f].t} ${zahl[f]}</button>`).join('');
  d.lines.forEach((l,i)=>{
    const g=verlauf(l);if(!g||!PLAN.an.has(l.farbe))return;
    const strich=(o,w)=>L.polyline(g,{lineCap:'round',lineJoin:'round',interactive:false,smoothFactor:.6,...o}).addTo(PLAN.layer);
    const x={i,g,rand:strich({color:PLAN.modus==='panorama'?'#14201c':'#fff'}),strich:strich({color:FARBEN[l.farbe].c})};
    // Breite unsichtbare Fläche, damit sich die Linie mit dem Finger treffen lässt
    L.polyline(g,{color:'#000',weight:26,opacity:0}).addTo(PLAN.layer).on('click',e=>{L.DomEvent.stop(e);planWahl(PLAN.sel===i?null:i,true)});
    PLAN.lines.push(x);
  });
  for(const x of d.lifte||[]){
    const g=PLAN.modus==='panorama'?x.bild?.map(bildLL):x.geo;if(!g)continue;
    L.polyline(g,{color:'#1c2622',weight:1.8,opacity:.95}).bindTooltip(...tipp('🚡 '+esc(x.name||'Lift'))).addTo(PLAN.layer);
    for(const e of [g[0],g[g.length-1]])L.circleMarker(e,{radius:4.5,color:'#1c2622',weight:2,fillColor:'#fff',fillOpacity:1,interactive:false}).addTo(PLAN.layer);
    if(!/drag|bar|platter|carpet|tow/.test(x.art))PLAN.lifte.push({g,k:[0,.5].map(()=>L.marker(g[0],{interactive:false,keyboard:false,icon:L.divIcon({className:'kabine',iconSize:[13,15],iconAnchor:[6,-1],html:'<i></i>'})}).addTo(PLAN.layer))});
  }
  if(einpassen){
    const b=(PLAN.lines.length?PLAN.lines.map(x=>x.g):d.lines.filter(l=>l.geo).map(verlauf)).flat(2);
    if(b.length)planPassen(b,{padding:[24,24],animate:false});
  }
  const sicht=d.lines.map((l,i)=>[l,i]).filter(([l])=>PLAN.an.has(l.farbe));
  const zeile=([l,i])=>`<button class="lz" data-line="${i}"><span class="schild" style="--f:${FARBEN[l.farbe].c}">${esc(l.nr||'–')}</span><span class="ln"><b>${esc(l.name)}</b><span class="small">${[farbTxt(l),kmTxt(l)].filter(Boolean).map(esc).join(' · ')}</span></span></button>`;
  const mit=sicht.filter(([l])=>l.geo),ohne=sicht.filter(([l])=>!l.geo),weg=d.lines.length-sicht.length;
  $('#plan-info').textContent=`${sicht.length} von ${d.lines.length} Lines`+(weg?` · ${weg} ausgeblendet`:'');
  $('#plan-liste').innerHTML=(sicht.length?mit.map(zeile).join('')+(ohne.length?`<div class="group">Lage nicht bekannt, siehe Plan des Parks</div>${ohne.map(zeile).join('')}`:''):'<div class="empty">Keine Line in diesen Farben. Oben weitere Farben antippen.</div>')
    +(d.hinweis?`<div class="note">${esc(d.hinweis)}</div>`:'')+`<div class="planfuss">${d.plan_url?`<a class="btn" style="width:100%" href="${esc(d.plan_url)}" target="_blank" rel="noopener">🌐 Lines auf der Website des Parks</a>`:''}
     <p>Verlauf: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a> (ODbL), Stand ${dfmt(d.stand)}. Panorama aus Höhendaten (<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Terrain Tiles</a>) und © ESA WorldCover 2021 (CC BY 4.0). Vor Ort gilt immer die Beschilderung.</p></div>`;
  if(PLAN.sel!=null&&!PLAN.an.has(d.lines[PLAN.sel]?.farbe))PLAN.sel=null;
  planWahl(PLAN.sel);planSchilder();
}
// Strichstärke folgt dem Zoom, damit sich Kehren auf dem Handy nicht zuschmieren
function planStaerke(){
  if(!PLAN.map)return;const z=PLAN.map.getZoom();$('#planmap').classList.toggle('fern',PLAN.modus==='panorama'&&z<-1.3);
  const w=PLAN.modus==='panorama'?Math.max(2.6,Math.min(7,5.6+z*1.3)):4.5;
  for(const x of PLAN.lines){const an=PLAN.sel==null||x.i===PLAN.sel,s=x.i===PLAN.sel;
    x.strich.setStyle({opacity:an?1:.3,weight:s?w+2.5:w});x.rand.setStyle({opacity:an?.95:.15,weight:(s?w+2.5:w)+Math.max(2,w*.6)});
    if(s){x.rand.bringToFront();x.strich.bringToFront()}}
}
// Nummernschilder entlang der Lines, ohne Überlappung im aktuellen Zoom; die gewählte Line hat Vorrang
function planSchilder(){
  if(!PLAN.map)return;const d=PLAN.cache[PLAN.id],belegt=[];PLAN.schilder.clearLayers();
  for(const x of [...PLAN.lines].sort((a,b)=>(b.i===PLAN.sel)-(a.i===PLAN.sel))){
    const l=d.lines[x.i],z=x.g.reduce((a,b)=>b.length>a.length?b:a),b=l.nr.length*7.2+14;
    for(const t of [.35,.5,.2,.65,.8,.08,.93]){
      const ll=z[Math.floor((z.length-1)*t)],q=dreh(PLAN.map.latLngToLayerPoint(ll),-PLAN.winkel);
      if(belegt.some(r=>Math.abs(r.x-q.x)<(r.b+b)/2+3&&Math.abs(r.y-q.y)<23))continue;
      belegt.push({x:q.x,y:q.y,b});
      L.marker(ll,{keyboard:false,icon:L.divIcon({className:'',iconSize:[b,20],html:`<span class="schild" style="--f:${FARBEN[l.farbe].c}">${esc(l.nr)}</span>`})}).on('click',()=>planWahl(PLAN.sel===x.i?null:x.i,true)).addTo(PLAN.schilder);
      break;
    }
  }
}
// Punkt bei Anteil t (0–1) der Streckenlänge
function amWeg(z,t){
  if(!z.s){z.s=[0];for(let i=1;i<z.length;i++)z.s.push(z.s[i-1]+Math.hypot(z[i][0]-z[i-1][0],z[i][1]-z[i-1][1]))}
  const s=t*z.s[z.length-1];let i=1;while(i<z.length-1&&z.s[i]<s)i++;
  const f=(s-z.s[i-1])/((z.s[i]-z.s[i-1])||1);return[z[i-1][0]+(z[i][0]-z[i-1][0])*f,z[i-1][1]+(z[i][1]-z[i-1][1])*f];
}
// Fahrende Kabinen, und ein Biker fährt die gewählte Line von oben nach unten ab
function planBewegung(){
  if(ruhig.matches){PLAN.lifte.forEach(x=>x.k.forEach((k,j)=>k.setLatLng(amWeg(x.g,.3+j*.4))));return}
  let letzte=0;const id=PLAN.map;
  const tick=t=>{if(PLAN.map!==id)return;PLAN.raf=requestAnimationFrame(tick);if(t-letzte<40||document.hidden)return;letzte=t;
    for(const x of PLAN.lifte)x.k.forEach((k,j)=>{const a=(t/26000+j)%2;k.setLatLng(amWeg(x.g,a<1?a:2-a))});
    if(PLAN.biker){const z=PLAN.biker.z,a=((t-PLAN.biker.t0)/PLAN.biker.dauer)%1.12;PLAN.biker.m.setLatLng(amWeg(z,Math.min(1,a)))}};
  PLAN.raf=requestAnimationFrame(tick);
}
function planWahl(i,ausKarte){
  const d=PLAN.cache[PLAN.id];if(!d||!PLAN.map)return;const neu=PLAN.sel!==i;PLAN.sel=i;planStaerke();if(neu)planSchilder();
  PLAN.biker?.m.remove();PLAN.biker=null;
  const x=PLAN.lines.find(x=>x.i===i);
  if(x&&!ruhig.matches){const z=x.g.reduce((a,b)=>b.length>a.length?b:a);
    PLAN.biker={z,t0:performance.now(),dauer:Math.max(6000,Math.min(18000,z.length*45)),m:L.marker(z[0],{interactive:false,keyboard:false,zIndexOffset:1000,icon:L.divIcon({className:'biker',iconSize:[32,32],html:'<span>🚵</span>'})}).addTo(PLAN.map)}}
  document.querySelectorAll('#plan-liste .lz').forEach(b=>{const an=+b.dataset.line===i;b.classList.toggle('an',an);b.setAttribute('aria-pressed',an);if(an&&ausKarte)b.scrollIntoView({block:'nearest'})});
  const l=i==null?null:d.lines[i],k=$('#plan-detail');k.hidden=!l;
  if(l)k.innerHTML=`<b><span class="schild" style="--f:${FARBEN[l.farbe].c}">${esc(l.nr||'–')}</span> ${esc(l.name)}</b><div>${[farbTxt(l),kmTxt(l)].filter(Boolean).map(esc).join(' · ')}</div>${l.text?`<div>${esc(l.text)}</div>`:''}${l.teil?'<div>⚠️ Auf dem Plan ist nur ein Teil der Line eingezeichnet.</div>':''}<div class="small">${herkunft(l)}${l.km_quelle||l.hm_quelle?'. '+[l.km_quelle&&'Länge',l.hm_quelle&&'Höhenmeter'].filter(Boolean).join(' und ')+' aus Kartendaten berechnet':''}</div>`;
}
function planSchliessen(){
  planKarteWeg();PLAN.id=null;$('#plan').hidden=true;document.body.classList.remove('planauf');
}
function planAusHash(){
  const id=location.hash.match(/^#plan=([\w-]+)$/)?.[1];
  if(id&&PLAN.idx[id]){if(PLAN.id!==id)planOeffnen(id)}else if(PLAN.id)planSchliessen();
}
$('#plan-zu').onclick=()=>{if(history.state?.plan)history.back();else{history.replaceState(null,'',location.pathname+location.search);planSchliessen()}};
$('#plan-ort').onclick=()=>PLAN.map?.locate({enableHighAccuracy:true,timeout:15000});
$('#plan-farben').addEventListener('click',e=>{const b=e.target.closest('[data-farbe]');if(!b)return;const f=b.dataset.farbe;
  PLAN.an.has(f)?PLAN.an.delete(f):PLAN.an.add(f);store.set('farben',[...PLAN.an]);planZeichnen(false);
  $(`#plan-farben [data-farbe="${f}"]`)?.focus()});
$('#plan-liste').addEventListener('click',e=>{const b=e.target.closest('[data-line]');if(!b)return;const i=+b.dataset.line;
  if(PLAN.sel===i)return planWahl(null);planWahl(i);
  const x=PLAN.lines.find(x=>x.i===i);if(x)planPassen(x.g.flat(),{padding:[40,40],maxZoom:PLAN.modus==='panorama'?-.4:16})});
$('#plan-modus').addEventListener('click',e=>{const m=e.target.closest('[data-modus]')?.dataset.modus;if(m&&m!==PLAN.modus){store.set('modus',m);planModus(m)}});
addEventListener('popstate',planAusHash);addEventListener('hashchange',planAusHash);
addEventListener('keydown',e=>{if(e.key==='Escape'&&PLAN.id)$('#plan-zu').click()});

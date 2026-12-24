/* Kartenansicht des Streckenplans mit MapLibre: Gelände in 3D, Berg oben, Schrift immer aufrecht.
   Vektorkarte: OpenFreeMap (ohne Schlüssel). Höhen: Terrain Tiles (AWS). Luftbild: swisstopo (CH), basemap.at (AT). */
const LUFTBILD={
  CH:{tiles:['https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg'],attribution:'Luftbild © <a href="https://www.swisstopo.admin.ch" target="_blank">swisstopo</a>'},
  AT:{tiles:['https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg'],attribution:'Luftbild: <a href="https://basemap.at" target="_blank">basemap.at</a>'},
};
const HOEHEN='https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const K3={map:null,ml:null,lauf:0};

// Bibliothek erst laden, wenn jemand die Karte öffnet
K3.laden=()=>K3.ladung??=(async()=>{
  const css=document.createElement('link');css.rel='stylesheet';css.href='vendor/maplibre/maplibre-gl.css';document.head.append(css);
  const skript=new Promise((ok,nein)=>{const s=document.createElement('script');s.src='vendor/maplibre/contour.min.js';s.onload=ok;s.onerror=nein;document.head.append(s)});
  [K3.ml]=await Promise.all([import('./vendor/maplibre/maplibre-gl.mjs'),skript]);
  K3.dem=new mlcontour.DemSource({url:HOEHEN,encoding:'terrarium',maxzoom:13,worker:true});K3.dem.setupMaplibre(K3.ml);
})().catch(e=>{K3.ladung=null;throw e});

const STILE={comic:'Comic',relief:'Relief',luftbild:'Luftbild'};
function k3Stil(land,stil){
  const sat=stil==='luftbild',comic=stil==='comic';
  const t=(id,layer,filter,paint,mehr={})=>({id,type:paint['fill-color']?'fill':'line',source:'omt','source-layer':layer,...(filter?{filter}:{}),paint,...mehr});
  const k=(...w)=>['in',['get','class'],['literal',w]],rund={layout:{'line-cap':'round','line-join':'round'}};
  const breite=(...z)=>['interpolate',['exponential',1.5],['zoom'],...z];
  const schrift=(farbe=sat?'#fff':'#33443d',rand=sat?'#10201acc':'#fffd')=>({'text-color':farbe,'text-halo-color':rand,'text-halo-width':1.5});
  const name=['coalesce',['get','name:de'],['get','name']];
  const text=(id,layer,filter,groesse,mehr={},paint=schrift())=>({id,type:'symbol',source:'omt','source-layer':layer,...(filter?{filter}:{}),layout:{'text-field':name,'text-font':['Noto Sans Regular'],'text-size':groesse,'text-max-width':8,...mehr},paint});
  const leer={type:'geojson',data:{type:'FeatureCollection',features:[]}};
  const flaechen=comic?[]:sat?[{id:'luftbild',type:'raster',source:'luft',paint:{'raster-saturation':-.12,'raster-brightness-max':.94}}]:[
    t('wiese','landcover',k('grass','farmland'),{'fill-color':'#eaf0d2'}),
    t('siedlung','landuse',k('residential','commercial','industrial','retail'),{'fill-color':'#ebe6dc'}),
    t('wald','landcover',k('wood'),{'fill-color':'#a3c78e'}),
    t('fels','landcover',k('rock','sand'),{'fill-color':'#dedbd2'}),
    t('eis','landcover',k('ice'),{'fill-color':'#eaf5fa'}),
    {id:'schatten',type:'hillshade',source:'relief',paint:{'hillshade-exaggeration':.36,'hillshade-shadow-color':'#4d6258','hillshade-highlight-color':'#fffdf2','hillshade-accent-color':'#6f8579'}},
    {id:'hoehenlinien',type:'line',source:'linien','source-layer':'contours',minzoom:12,paint:{'line-color':'#8a7a55','line-opacity':['match',['get','level'],1,.42,.2],'line-width':['match',['get','level'],1,1.1,.6]}},
    t('bach','waterway',null,{'line-color':'#84bcd9','line-width':breite(11,.5,16,3)},rund),
    t('wasser','water',null,{'fill-color':'#9ccbe3'}),
    t('haeuser','building',null,{'fill-color':'#d5cabb','fill-outline-color':'#b9ab99'},{minzoom:14}),
    t('weg','transportation',k('path'),{'line-color':'#a08a63','line-width':breite(12,.5,16,1.6),'line-dasharray':[2,1.6],'line-opacity':.7},{minzoom:12.5}),
    t('fahrweg','transportation',k('track','service'),{'line-color':'#fffaf0','line-width':breite(12,.6,16,3),'line-opacity':.9},{minzoom:12,...rund}),
    t('strasse-rand','transportation',k('motorway','trunk','primary','secondary','tertiary','minor'),{'line-color':'#c3b59d','line-width':breite(9,.8,16,10)},rund),
    t('strasse','transportation',k('motorway','trunk','primary','secondary','tertiary','minor'),{'line-color':['match',['get','class'],['motorway','trunk','primary'],'#ffe3a0','#fff'],'line-width':breite(9,.4,16,7.5)},rund),
  ];
  return{version:8,
    ...(comic?{'font-faces':{'Patrick Hand':[{url:new URL('vendor/patrick-hand/patrick-hand-latin-400-normal.woff2',document.baseURI).href},{url:new URL('vendor/patrick-hand/patrick-hand-latin-ext-400-normal.woff2',document.baseURI).href,'unicode-range':['U+0100-024F']}]}}:{}),
    glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources:{
      ...(comic?{baeume:leer,nah:{type:'vector',url:'https://tiles.openfreemap.org/planet'}}:{}),
      omt:{type:'vector',url:'https://tiles.openfreemap.org/planet'},
      gelaende:{type:'raster-dem',tiles:[HOEHEN],encoding:'terrarium',tileSize:256,maxzoom:13,attribution:'Höhen: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank">Terrain Tiles</a>'},
      ...(sat?{luft:{type:'raster',tileSize:256,maxzoom:19,...LUFTBILD[land]}}:{
        relief:{type:'raster-dem',tiles:[HOEHEN],encoding:'terrarium',tileSize:256,maxzoom:13},
        linien:{type:'vector',tiles:[K3.dem.contourProtocolUrl({thresholds:{12:[100,500],13:[50,250],14:[20,100]},elevationKey:'hoehe',levelKey:'level',contourLayer:'contours'})],maxzoom:15}}),
    },
    sky:comic?{'sky-color':'#45b4f0','horizon-color':'#dff5ff','fog-color':'#dff3e6','sky-horizon-blend':.5,'horizon-fog-blend':.5,'fog-ground-blend':.85}:{'sky-color':'#a9d0e6','horizon-color':'#eef5f4','fog-color':'#e9f1ee','sky-horizon-blend':.6,'horizon-fog-blend':.6,'fog-ground-blend':.75},
    layers:comic?[{id:'grund',type:'background',paint:{'background-color':'#c3e07a'}},...comicEbenen({t,k,rund,breite,text,name})]:[{id:'grund',type:'background',paint:{'background-color':sat?'#5c6b58':'#eceddd'}},...flaechen,
      ...(sat?[]:[{id:'hoehenzahl',type:'symbol',source:'linien','source-layer':'contours',minzoom:13.5,filter:['==',['get','level'],1],layout:{'symbol-placement':'line','symbol-spacing':380,'text-field':['concat',['get','hoehe'],' m'],'text-font':['Noto Sans Regular'],'text-size':10},paint:schrift('#7c6c48','#f4f3e6cc')}]),
      text('bachname','waterway',null,10.5,{'symbol-placement':'line','symbol-spacing':420},schrift(sat?'#d8f1ff':'#3f7fa3')),
      text('huette','poi',k('alpine_hut','restaurant','lodging'),10.5,{'text-field':['concat','⌂ ',name],'text-font':['Noto Sans Regular']},schrift(sat?'#fff':'#7a4b2a')),
      text('gipfel','mountain_peak',['has','name'],11.5,{'text-field':['concat','▲ ',name,['case',['has','ele'],['concat','\n',['get','ele'],' m'],'']]}),
      text('ort','place',k('village','hamlet','suburb','town','city'),['match',['get','class'],['town','city'],16,'village',14,11.5],{'text-font':['Noto Sans Bold']}),
    ]};
}

// Kleine Bilder für Nummernschilder und Fahrtrichtung, passend zu den Farben der Lines
function k3Bilder(map){
  const comic=PLAN.stil==='comic';
  const mal=(w,h,f)=>{const c=document.createElement('canvas');c.width=w*2;c.height=h*2;const x=c.getContext('2d');x.scale(2,2);f(x);return x.getImageData(0,0,w*2,h*2)};
  if(comic)comicBilder(map,mal);
  for(const[f,{c}]of Object.entries(FARBEN))map.addImage('schild-'+f,mal(26,22,x=>{x.beginPath();x.roundRect(1,1,24,20,10);x.fillStyle=c;x.fill();x.lineWidth=comic?2.2:1.8;x.strokeStyle=comic&&f!=='schwarz'?TUSCHE:'#fff';x.stroke()}),{pixelRatio:2,stretchX:[[22,30]],stretchY:[[21,23]],content:[14,6,38,38]});
  map.addImage('pfeil',mal(10,10,x=>{x.beginPath();x.moveTo(3,1.5);x.lineTo(7.5,5);x.lineTo(3,8.5);x.lineWidth=2;x.lineCap=x.lineJoin='round';x.strokeStyle='#fff';x.stroke()}),{pixelRatio:2});
}
const k3Text=(geo)=>geo.reduce((a,b)=>b.length>a.length?b:a);
const dreheLL=([a,b])=>[b,a];
const k3Sammlung=features=>({type:'FeatureCollection',features});
function k3Daten(d){
  const l=[],n=[];
  d.lines.forEach((x,i)=>{if(!x.geo||!PLAN.an.has(x.farbe))return;
    const properties={i,farbe:x.farbe,nr:x.nr};
    l.push({type:'Feature',properties,geometry:{type:'MultiLineString',coordinates:x.geo.map(z=>z.map(dreheLL))}});
    n.push({type:'Feature',properties,geometry:{type:'Point',coordinates:dreheLL(amWeg(k3Text(x.geo),.35))}})});
  const lift=(d.lifte||[]).filter(x=>x.geo).map(x=>({type:'Feature',properties:{name:x.name||''},geometry:{type:'LineString',coordinates:x.geo.map(dreheLL)}}));
  const stat=(d.lifte||[]).filter(x=>x.geo).flatMap(x=>[x.geo[0],x.geo[x.geo.length-1]].map(p=>({type:'Feature',properties:{},geometry:{type:'Point',coordinates:dreheLL(p)}})));
  return{lines:k3Sammlung(l),nummern:k3Sammlung(n),lifte:k3Sammlung(lift),stationen:k3Sammlung(stat)};
}
function k3Ebenen(map,d){
  const sat=PLAN.stil==='luftbild',comic=PLAN.stil==='comic',strichFarbe=sat?'#fff':comic?TUSCHE:'#33403b';
  // Tuscherand im Comic; schwarze Lines brauchen einen hellen
  const rand=comic?['match',['get','farbe'],'schwarz','#fff',TUSCHE]:'#fff',fett=comic?['Patrick Hand']:['Noto Sans Bold'],normal=comic?['Patrick Hand']:['Noto Sans Regular'];
  const daten=k3Daten(d),farbe=['match',['get','farbe'],...Object.entries(FARBEN).flatMap(([f,{c}])=>[f,c]),'#888'];
  for(const k in daten)map.addSource(k,{type:'geojson',data:daten[k]});
  const rund={'line-cap':'round','line-join':'round'},vor=map.getStyle().layers.find(l=>l.type==='symbol')?.id;
  // Strichstärke folgt dem Zoom, damit sich Kehren nicht zuschmieren
  const dick=m=>['interpolate',['linear'],['zoom'],11,2.4+m,14,4+m,17,6.5+m];
  const e=(x,v=vor)=>map.addLayer(x,v);
  e({id:'lift',type:'line',source:'lifte',paint:{'line-color':strichFarbe,'line-width':comic?2.4:1.6,'line-opacity':.85}});
  e({id:'line-rand',type:'line',source:'lines',layout:rund,paint:{'line-color':rand,'line-width':dick(comic?3.4:2.2)}});
  e({id:'line',type:'line',source:'lines',layout:rund,paint:{'line-color':farbe,'line-width':dick(comic?.6:0)}});
  e({id:'line-wahl-rand',type:'line',source:'lines',layout:rund,filter:['==',['get','i'],-1],paint:{'line-color':comic?'#ffe14d':'#fff','line-width':dick(comic?8.5:6.5)}});
  e({id:'line-wahl',type:'line',source:'lines',layout:rund,filter:['==',['get','i'],-1],paint:{'line-color':farbe,'line-width':dick(3)}});
  e({id:'richtung',type:'symbol',source:'lines',minzoom:13.5,layout:{'symbol-placement':'line','symbol-spacing':70,'icon-image':'pfeil','icon-size':.8,'icon-allow-overlap':true,'icon-ignore-placement':true}});
  e({id:'station',type:'circle',source:'stationen',paint:{'circle-radius':comic?5:4,'circle-color':comic?'#ffe14d':'#fff','circle-stroke-color':comic?TUSCHE:'#33403b','circle-stroke-width':comic?2.4:1.8}});
  if(comic)e({id:'gondel',type:'symbol',source:'lifte',layout:{'symbol-placement':'line','symbol-spacing':130,'icon-image':'gondel','icon-size':['interpolate',['linear'],['zoom'],10,.5,14,.95,17,1.4],'icon-rotation-alignment':'viewport','icon-pitch-alignment':'viewport','icon-anchor':'top','icon-allow-overlap':true,'icon-ignore-placement':true}},undefined);
  e({id:'liftname',type:'symbol',source:'lifte',minzoom:13,layout:{'symbol-placement':'line-center','text-field':['get','name'],'text-font':normal,'text-size':comic?14:11,'text-offset':[0,-.9]},paint:{'text-color':strichFarbe,'text-halo-color':sat?'#10201a':'#fff','text-halo-width':1.4}});
  // Zuoberst: bei Platzmangel gehen die Schilder der Lines allem anderen vor
  e({id:'nummer',type:'symbol',source:'nummern',layout:{'icon-image':['concat','schild-',['get','farbe']],'icon-text-fit':'both','text-field':['get','nr'],'text-font':fett,'text-size':comic?15:12,'symbol-sort-key':['get','i'],'icon-padding':1,'text-padding':1},paint:{'text-color':'#fff'}},null);
  // Breite unsichtbare Fläche, damit sich die Linie mit dem Finger treffen lässt
  e({id:'treffer',type:'line',source:'lines',paint:{'line-color':'#000','line-width':26,'line-opacity':0}});
}

async function k3Start(d,p){
  const lauf=++K3.lauf,box=$('#planmap3');box.hidden=false;$('#plan-knoepfe').hidden=false;
  PLAN.stil=store.get('kartenstil','comic');if(!STILE[PLAN.stil]||PLAN.stil==='luftbild'&&!LUFTBILD[p.land])PLAN.stil='comic';
  await K3.laden();if(lauf!==K3.lauf)return;
  const ml=K3.ml,flach=store.get('flach',false);
  const map=K3.map=new ml.Map({container:box,style:k3Stil(p.land,PLAN.stil),center:[p.lon,p.lat],zoom:12,minZoom:8,maxZoom:18,maxPitch:75,bearing:store.get('norden',false)?0:d.panorama?.nord||0,pitch:flach?0:55,attributionControl:false,
    locale:{'AttributionControl.ToggleAttribution':'Quellen anzeigen'}});
  map.addControl(new ml.AttributionControl({compact:true}),'bottom-right');
  map.on('style.load',()=>{box.classList.toggle('comic',PLAN.stil==='comic');K3.gestreut='';
    // Gebäude und POIs stehen erst in den feinsten Kacheln: eine Stufe früher laden
    // (wirkt in der 3D-Ansicht, flach erscheinen sie ab Zoom 14)
    const nah=map.getSource('nah');if(nah)nah.calculateTileZoom=(zoom,weit,hoch,mitte)=>zoom+1.6+Math.min(0,Math.log2(mitte/Math.hypot(weit,hoch)));
    k3Bilder(map);k3Ebenen(map,d);k3Gelaende();k3Wahl(PLAN.sel)});
  map.on('click',e=>{const f=map.queryRenderedFeatures(e.point,{layers:['nummer','treffer'].filter(l=>map.getLayer(l))});
    // Bei mehreren Lines unter dem Finger gewinnt das Schild, sonst die nächste
    const i=(f.find(x=>x.layer.id==='nummer')??f[0])?.properties.i;planWahl(i==null||PLAN.sel===i?null:i,true)});
  map.on('mousemove','treffer',()=>map.getCanvas().style.cursor='pointer');map.on('mouseleave','treffer',()=>map.getCanvas().style.cursor='');
  map.on('rotate',k3Kompass);
  // Bäume nach jeder Bewegung neu streuen, aber nur einmal pro Ausschnitt
  map.on('idle',()=>{if(PLAN.stil!=='comic'||map.isMoving())return;const c=map.getCenter(),k=[c.lng.toFixed(4),c.lat.toFixed(4),map.getZoom().toFixed(2),map.getBearing().toFixed(0),map.getPitch().toFixed(0),[...PLAN.an]].join();
    if(k===K3.gestreut)return;K3.gestreut=k;comicStreuen(map,d.lines.filter(l=>l.geo&&PLAN.an.has(l.farbe)).map(l=>l.geo))});
  // Auf dem Handy die Quellen einklappen, ein Tipp auf ⓘ zeigt sie
  if(box.clientWidth<600)map.once('load',()=>{const q=box.querySelector('.maplibregl-ctrl-attrib');q?.classList.remove('maplibregl-compact-show');q?.removeAttribute('open')});
  k3Passen(k3Alle(d),{dauer:0});k3Kompass();k3Knoepfe(p,d);
}
function k3Gelaende(){const flach=store.get('flach',false);K3.map.setTerrain(flach?null:{source:'gelaende',exaggeration:PLAN.stil==='comic'?1.45:1.25})}
const k3Alle=d=>{const z=d.lines.filter(l=>l.geo),an=z.filter(l=>PLAN.an.has(l.farbe));return(an.length?an:z).flatMap(l=>l.geo.flat())};
/* Ausschnitt für gedrehte und gekippte Ansicht. fitBounds rechnet mit dem Rechteck nach Norden und lässt darum viel Rand. */
function k3Passen(punkte,{dauer=900,max=16}={}){
  const map=K3.map,box=map.getContainer(),a=map.getBearing()*Math.PI/180,kipp=Math.cos(map.getPitch()*Math.PI/180);
  const welt=512,mx=([la,lo])=>{const s=Math.sin(la*Math.PI/180);return[(lo+180)/360*welt,(.5-Math.log((1+s)/(1-s))/(4*Math.PI))*welt]};
  const c=Math.cos(-a),s=Math.sin(-a),q=punkte.map(mx).map(([x,y])=>[x*c-y*s,x*s+y*c]);
  const X=q.map(v=>v[0]),Y=q.map(v=>v[1]),x0=Math.min(...X),x1=Math.max(...X),y0=Math.min(...Y),y1=Math.max(...Y);
  // Perspektive macht den Vordergrund breiter, das Gelände ragt nach oben: dafür Reserve
  const eng=map.getPitch()>10?.8:.94,z=Math.log2(eng*Math.min((box.clientWidth-50)/(x1-x0||1e-9),(box.clientHeight-70)/((y1-y0)*kipp||1e-9)));
  const m=[(x0+x1)/2,(y0+y1)/2],g=[m[0]*c+m[1]*s,-m[0]*s+m[1]*c];
  const lng=g[0]/welt*360-180,lat=Math.atan(Math.sinh(Math.PI*(1-2*g[1]/welt)))*180/Math.PI;
  map.easeTo({center:[lng,lat],zoom:Math.min(z,max),duration:ruhig.matches?0:dauer});
  // Hohe Berge ragen oben aus dem Bild. Sobald das Gelände da ist, einmal nachmessen, ausser jemand hat inzwischen verschoben.
  const lauf=K3.passt={},halt=e=>{if(e.originalEvent)K3.passt=null};
  map.on('movestart',halt);
  const messen=n=>map.once('idle',()=>{
    if(K3.map!==map||K3.passt!==lauf||!n){map.off('movestart',halt);return}
    const r=punkte.map(p=>map.project([p[1],p[0]])),mm=k=>[Math.min(...r.map(v=>v[k])),Math.max(...r.map(v=>v[k]))],[a0,a1]=mm('x'),[b0,b1]=mm('y');
    const w=box.clientWidth,h=box.clientHeight,rand={l:20,r:20,o:h>450?60:26,u:$('#plan-detail').hidden?(h>450?40:26):Math.min(h*.45,$('#plan-detail').offsetHeight+34)};
    const f=Math.min((w-rand.l-rand.r)/(a1-a0||1),(h-rand.o-rand.u)/(b1-b0||1)),zoom=Math.min(max,map.getZoom()+Math.log2(f)*.9);
    const dx=(a0+a1)/2-(w+rand.l-rand.r)/2,dy=(b0+b1)/2-(h+rand.o-rand.u)/2;
    if(Math.abs(zoom-map.getZoom())<.08&&Math.hypot(dx,dy)<12){map.off('movestart',halt);return}
    map.easeTo({center:map.unproject([w/2+dx,h/2+dy]),zoom,duration:ruhig.matches?0:350});messen(n-1)});
  messen(3);
}
function k3Zeichnen(d){
  const map=K3.map;if(!map?.getSource('lines'))return;const x=k3Daten(d);for(const k in x)map.getSource(k).setData(x[k]);
}
function k3Wahl(i){
  const map=K3.map;if(!map?.getLayer('line-wahl'))return;
  K3.biker?.remove();K3.biker=null;cancelAnimationFrame(K3.raf);
  for(const l of ['line-wahl','line-wahl-rand'])map.setFilter(l,['==',['get','i'],i??-1]);
  for(const l of ['line','line-rand'])map.setPaintProperty(l,'line-opacity',i==null?1:.35);
  const x=i==null?null:PLAN.cache[PLAN.id].lines[i];if(!x?.geo||ruhig.matches)return;
  const z=k3Text(x.geo),el=document.createElement('div');el.className='biker biker3';el.textContent='🚵';
  const m=K3.biker=new K3.ml.Marker({element:el}).setLngLat(dreheLL(z[0])).addTo(map),t0=performance.now(),dauer=Math.max(6000,Math.min(18000,z.length*45));let letzte=0;
  const tick=t=>{if(K3.biker!==m)return;K3.raf=requestAnimationFrame(tick);if(t-letzte<33||document.hidden)return;letzte=t;m.setLngLat(dreheLL(amWeg(z,Math.min(1,Math.max(0,(t-t0)/dauer)%1.12))))};
  K3.raf=requestAnimationFrame(tick);
}
function k3Kompass(){if(K3.map)$('#k3-nord svg').style.transform=`rotate(${-K3.map.getBearing()}deg)`}
function k3Knoepfe(p,d){
  const an=(id,x)=>$(id).setAttribute('aria-pressed',x);an('#k3-3d',!store.get('flach',false));
const wahl=$('#k3-stile'),zeigen=x=>{wahl.hidden=!x;$('#k3-stil').setAttribute('aria-expanded',x)};zeigen(false);
  wahl.innerHTML=Object.entries(STILE).filter(([k])=>k!=='luftbild'||LUFTBILD[p.land]).map(([k,t])=>`<button data-stil="${k}" aria-pressed="${k===PLAN.stil}">${t}</button>`).join('');
  $('#k3-stil').onclick=()=>zeigen(wahl.hidden);
  wahl.onclick=e=>{const k=e.target.dataset.stil;if(!k)return;zeigen(false);if(k===PLAN.stil)return;PLAN.stil=k;store.set('kartenstil',k);
    wahl.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.stil===k));K3.map.setStyle(k3Stil(p.land,k),{diff:false})};
  $('#k3-3d').onclick=()=>{K3.passt=null;const flach=!store.get('flach',false);store.set('flach',flach);an('#k3-3d',!flach);k3Gelaende();K3.map.easeTo({pitch:flach?0:55,duration:600})};
  // Kompass: zwischen «Berg oben» und «Norden oben» wechseln
  $('#k3-nord').onclick=()=>{K3.passt=null;const berg=d.panorama?.nord||0,nord=Math.abs(K3.map.getBearing())>1;store.set('norden',nord);K3.map.easeTo({bearing:nord?0:berg,duration:600})};
  $('#k3-plus').onclick=()=>K3.map.zoomIn();$('#k3-minus').onclick=()=>K3.map.zoomOut();
}
function k3Ort(){
  const fehler=()=>{$('#plan-info').textContent='Standort nicht verfügbar. Bitte Freigabe im Browser prüfen.'};
  if(!navigator.geolocation)return fehler();
  navigator.geolocation.getCurrentPosition(o=>{const map=K3.map;if(!map)return;const ll=[o.coords.longitude,o.coords.latitude];
    if(!K3.ich){const el=document.createElement('div');el.className='ich';el.title='Du bist hier';K3.ich=new K3.ml.Marker({element:el})}
    K3.ich.setLngLat(ll).addTo(map);map.easeTo({center:ll,zoom:Math.max(map.getZoom(),15)})},fehler,{enableHighAccuracy:true,timeout:15000});
}
function k3Weg(){K3.lauf++;cancelAnimationFrame(K3.raf);K3.biker=K3.ich=null;K3.map?.remove();K3.map=null;$('#planmap3').hidden=true;$('#plan-knoepfe').hidden=true}

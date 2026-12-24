/* Comic-Stil der Karte: flache Farben, Tuschelinien, gezeichnete Bäume, Gondeln und POIs.
   Häuser sind echte Gebäude aus der Karte, mit Grundriss und Höhe. Bäume sind kein Abbild einzelner Objekte, sie füllen die Waldflächen. */
const TUSCHE='#1f1d2b';
const COMIC_SCHRIFT=['Patrick Hand'];
// Grösse der Bäume bei Zoom 10, 12, 14 und 17. Der Abstand beim Streuen richtet sich danach.
const BAUM=[.34,.5,.75,1.1];
function baumMass(zoom){const z=[10,12,14,17],g=BAUM;if(zoom<=z[0])return g[0];for(let i=1;i<4;i++)if(zoom<=z[i])return g[i-1]+(g[i]-g[i-1])*(zoom-z[i-1])/(z[i]-z[i-1]);return g[3]}

// Ab diesem Zoom erscheinen Gebäude und POIs, darunter bleibt die Siedlungsfläche
const NAH=13;
/* POIs, wichtigste zuerst: Schlüssel, Klassen der Karte, Zeichen, Farbe des Rings, ab Zoom.
   Bei Platzmangel gewinnt der frühere Eintrag. Klassen mit «/» meinen die Unterklasse. */
const POIS=[
  ['bahn',['aerialway'],'🚡','#e2553d',13],
  ['velo',['bicycle','/mtb','/cycling'],'🚲','#7a3fc4',13],
  ['huette',['alpine_hut'],'🏠','#a3562a',13],
  ['parkplatz',['parking'],'P','#1f6fd1',13],
  ['essen',['restaurant','cafe','fast_food'],'🍴','#d9771f',13],
  ['spielplatz',['playground'],'🛝','#d23f8c',14],
  ['wc',['toilets'],'WC','#40607a',14],
  ['wasser',['drinking_water'],'🚰','#1d95c9',14],
  ['zug',['railway'],'🚆','#40607a',13],
  ['aussicht',['/viewpoint'],'🔭','#2f8249',14],
  ['grill',['/bbq','/picnic_site'],'🔥','#c9432f',14.3],
  ['baden',['swimming','water_park'],'🏊','#1d95c9',13.5],
  ['camping',['campsite'],'⛺','#2f8249',13.5],
  ['arzt',['hospital','doctors'],'➕','#d92b2b',14.3],
  ['bus',['bus'],'🚌','#40607a',14.7],
  ['hotel',['lodging'],'🛏️','#8a5a35',14.7],
];
// Stationen ohne Namen sind meist Skilifte, die im Sommer stehen
const poiFilter=([id,kl])=>['all',id==='bahn'?['has','name']:true,['any',['in',['get','class'],['literal',kl.filter(c=>c[0]!=='/')]],['in',['get','subclass'],['literal',kl.filter(c=>c[0]==='/').map(c=>c.slice(1))]]]];

function comicEbenen({t,k,rund,breite,text,name}){
  const schrift=(farbe=TUSCHE,rand='#fffbe8')=>({'text-color':farbe,'text-halo-color':rand,'text-halo-width':2});
  const hand={'text-font':COMIC_SCHRIFT};
  // Farbstufen nach Höhe, mit harten Kanten wie ausgemalt
  const stufen=[['#c3e07a',0],['#b3dc68',700],['#bfdc73',1300],['#d6df86',1750],['#eadb98',2150],['#d8cfbf',2500],['#ffffff',2950]];
  const relief=['interpolate',['linear'],['elevation']];stufen.forEach(([c,h],i)=>{if(i)relief.push(h-1,stufen[i-1][0]);relief.push(h,c)});
  const g=n=>['*',['get','g'],n],mass=(a,b,c,d)=>['interpolate',['linear'],['zoom'],10,g(a),12,g(b),14,g(c),17,g(d)];
  const strassen=k('motorway','trunk','primary','secondary','tertiary','minor');
  return[
    {id:'stufen',type:'color-relief',source:'relief',paint:{'color-relief-color':relief}},
    t('siedlung','landuse',k('residential','commercial','industrial','retail'),{'fill-color':'#f6dfae'}),
    t('wald','landcover',k('wood'),{'fill-color':'#6dbb52'}),
    t('waldrand','landcover',k('wood'),{'line-color':'#2f6d3a','line-width':breite(10,.6,15,2.2)},rund),
    t('eis','landcover',k('ice'),{'fill-color':'#eefaff'}),
    {id:'schatten',type:'hillshade',source:'relief',paint:{'hillshade-exaggeration':.34,'hillshade-shadow-color':'#4a5590','hillshade-highlight-color':'#fffbd6','hillshade-accent-color':'#7a80a8'}},
    {id:'hoehenlinien',type:'line',source:'linien','source-layer':'contours',minzoom:12,filter:['==',['get','level'],1],paint:{'line-color':TUSCHE,'line-opacity':.28,'line-width':1.3}},
    t('bach','waterway',null,{'line-color':'#2f8fc4','line-width':breite(11,.8,16,5)},rund),
    t('wasser','water',null,{'fill-color':'#57bdf0'}),
    t('wasserrand','water',null,{'line-color':'#185a86','line-width':2},rund),
    t('weg','transportation',k('path'),{'line-color':'#7a5a33','line-width':breite(12,.6,16,2),'line-dasharray':[1.5,2],'line-opacity':.7},{minzoom:13}),
    t('fahrweg','transportation',k('track','service'),{'line-color':'#f7e3b0','line-width':breite(12,.8,16,4)},{minzoom:12,...rund}),
    t('strasse-rand','transportation',strassen,{'line-color':'#4a3f4a','line-width':breite(9,1.3,16,13)},rund),
    t('strasse','transportation',strassen,{'line-color':['match',['get','class'],['motorway','trunk','primary'],'#ffd35c','#fff6d8'],'line-width':breite(9,.5,16,8.5)},rund),
    {id:'baum',type:'symbol',source:'baeume',layout:{'icon-image':['concat','baum-',['get','v']],'icon-size':mass(...BAUM),'icon-anchor':'bottom','icon-allow-overlap':true,'icon-ignore-placement':true}},
    t('grundriss','building',null,{'line-color':TUSCHE,'line-width':breite(13,.7,17,4)},{source:'nah',minzoom:NAH,...rund}),
    {id:'wand',type:'fill-extrusion',source:'nah','source-layer':'building',minzoom:NAH,paint:{'fill-extrusion-color':'#fff1d6','fill-extrusion-height':['*',1.3,['coalesce',['get','render_height'],5]],'fill-extrusion-base':0}},
    {id:'dach',type:'fill-extrusion',source:'nah','source-layer':'building',minzoom:NAH,paint:{'fill-extrusion-color':['interpolate',['linear'],['coalesce',['get','render_height'],5],3,'#b8623a',6,'#e2553d',14,'#c9432f'],'fill-extrusion-height':['+',2.2,['*',1.3,['coalesce',['get','render_height'],5]]],'fill-extrusion-base':['*',1.3,['coalesce',['get','render_height'],5]]}},
    text('bachname','waterway',null,13,{...hand,'symbol-placement':'line','symbol-spacing':420},schrift('#185a86','#e8f8ff')),
    // Unwichtigste zuerst: MapLibre vergibt den Platz von der obersten Ebene abwärts
    ...[...POIS].reverse().map(p=>({...text('poi-'+p[0],'poi',poiFilter(p),14,{...hand,'icon-image':'poi-'+p[0],'icon-size':['interpolate',['linear'],['zoom'],13,.8,14,.95,15.5,1.1,17,1.3],'icon-padding':3,'text-anchor':'top','text-offset':[0,1.15],'text-optional':true},schrift()),source:'nah',minzoom:p[4]})),
    text('gipfel','mountain_peak',['has','name'],14,{...hand,'icon-image':'gipfel','icon-size':.85,'icon-anchor':'bottom','text-anchor':'top','text-offset':[0,.1],'text-field':['concat',name,['case',['has','ele'],['concat','\n',['get','ele'],' m'],'']]},schrift()),
    text('ort','place',k('village','hamlet','suburb','town','city'),['match',['get','class'],['town','city'],23,'village',20,15],hand,schrift()),
  ];
}

// Zeichnungen: alles mit dicker Tuschelinie
function comicBilder(map,mal){
  const stift=(x,b=2)=>{x.lineWidth=b;x.lineJoin=x.lineCap='round';x.strokeStyle=TUSCHE};
  const form=(x,punkte,farbe)=>{x.beginPath();punkte.forEach(([a,b],i)=>i?x.lineTo(a,b):x.moveTo(a,b));x.closePath();x.fillStyle=farbe;x.fill();x.stroke()};
  const bild=(n,w,h,f)=>map.addImage(n,mal(w,h,x=>{stift(x);f(x)}),{pixelRatio:2});
  const tanne=(hell,dunkel)=>x=>{form(x,[[13,32],[13,39],[18,39],[18,32]],'#8a5a35');
    form(x,[[15.5,14],[3,33],[28,33]],dunkel);form(x,[[15.5,7],[5.5,23],[25.5,23]],hell);form(x,[[15.5,2],[8.5,13],[22.5,13]],hell)};
  bild('baum-0',31,41,tanne('#4fae4a','#3b9440'));bild('baum-1',31,41,tanne('#3f9d55','#2f8249'));bild('baum-2',31,41,tanne('#63b84c','#4a9f41'));
  bild('baum-3',31,41,x=>{form(x,[[13.5,27],[13.5,39],[17.5,39],[17.5,27]],'#8a5a35');x.beginPath();x.arc(10,21,7.5,Math.PI*.5,Math.PI*1.4);x.arc(15.5,12,8.5,Math.PI*1.1,Math.PI*1.9);x.arc(21,21,7.5,Math.PI*1.6,Math.PI*.5);x.closePath();x.fillStyle='#8ccf4d';x.fill();x.stroke()});
  for(const[id,,zeichen,farbe]of POIS)bild('poi-'+id,32,32,x=>{const schild=/^[A-Z]/.test(zeichen),flaeche=(r,f)=>{x.beginPath();schild?x.roundRect(16-r,16-r,2*r,2*r,r/2.4):x.arc(16,16,r,0,7);x.fillStyle=f;x.fill()};
    flaeche(15,'#fff');flaeche(14,TUSCHE);flaeche(12.4,farbe);if(!schild)flaeche(10.4,'#fffdf2');
    x.textAlign='center';x.textBaseline='middle';x.fillStyle=schild?'#fff':TUSCHE;x.font=schild?`800 ${zeichen.length>1?13:20}px Outfit,sans-serif`:'14px sans-serif';x.fillText(zeichen,16,17)});
  bild('gipfel',34,24,x=>{form(x,[[2,22],[14,3],[20,12],[23,8],[32,22]],'#a9a4b5');form(x,[[14,3],[9.5,10.5],[13,9.5],[15,12],[18,9]],'#fff')});
  bild('gondel',22,26,x=>{x.beginPath();x.moveTo(11,1);x.lineTo(11,8);x.stroke();x.beginPath();x.roundRect(2,8,18,16,4);x.fillStyle='#ff6b4a';x.fill();x.stroke();x.beginPath();x.roundRect(4.5,11,13,6,1.5);x.fillStyle='#d5f1ff';x.fill();x.lineWidth=1.4;x.stroke()});
}

/* Bäume streuen: Flächen klein auf eine Leinwand malen, dann auf einem Raster nachsehen, was dort liegt.
   Das Raster hängt an der Weltkugel, damit beim Verschieben nichts springt. Lines bleiben frei. */
function comicStreuen(map,geos){
  if(!map.getSource('baeume'))return;
  const welt=512*2**map.getZoom(),mx=(lo,la)=>{const s=Math.sin(la*Math.PI/180);return[(lo+180)/360,.5-Math.log((1+s)/(1-s))/(4*Math.PI)]};
  const box=map.getContainer(),m=map.getCenter(),[cx,cy]=mx(m.lng,m.lat),R=1.25*Math.max(box.clientWidth,box.clientHeight)/welt;
  const N=1024,c=document.createElement('canvas');c.width=c.height=N;const x=c.getContext('2d',{willReadFrequently:true}),px=(lo,la)=>{const[a,b]=mx(lo,la);return[(a-cx+R)/(2*R)*N,(b-cy+R)/(2*R)*N]};
  const pfad=(ringe,zu)=>{x.beginPath();for(const r of ringe){r.forEach(([lo,la],i)=>{const p=px(lo,la);i?x.lineTo(...p):x.moveTo(...p)});if(zu)x.closePath()}};
  const flaeche=(layer,klassen,farbe)=>{x.fillStyle=farbe;for(const f of map.querySourceFeatures('omt',{sourceLayer:layer,...(klassen?{filter:['in',['get','class'],['literal',klassen]]}:{})})){
    const g=f.geometry,p=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];for(const r of p){pfad(r,true);x.fill('evenodd')}}};
  // Rot = Wald, Blau = Line oder Strasse, Schwarz = übrige Fläche
  x.fillStyle='#000';x.fillRect(0,0,N,N);
  flaeche('landcover',['wood'],'#f00');flaeche('water',null,'#000');
  const jePx=N/(2*R*welt);x.lineJoin=x.lineCap='round';
  x.strokeStyle='#00f';x.lineWidth=22*jePx;for(const g of geos)for(const z of g){pfad([z.map(([la,lo])=>[lo,la])]);x.stroke()}
  x.lineWidth=Math.max(1.5,Math.min(14,(map.getZoom()-11)*3.5))*jePx;for(const f of map.querySourceFeatures('omt',{sourceLayer:'transportation',filter:['in',['get','class'],['literal',['motorway','trunk','primary','secondary','tertiary','minor']]]})){const g=f.geometry;pfad(g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[]);x.stroke()}
  const bild=x.getImageData(0,0,N,N).data,was=(a,b)=>{const i=Math.floor((a-cx+R)/(2*R)*N),j=Math.floor((b-cy+R)/(2*R)*N);if(i<0||j<0||i>=N||j>=N)return'';const o=(j*N+i)*4;return bild[o]>127?'w':bild[o+2]>127?'s':''};
  const zufall=(i,j,s)=>{const v=Math.sin(i*127.1+j*311.7+s*74.7)*43758.5453;return v-Math.floor(v)};
  const stufe=Math.round(map.getZoom()*2)/2,w=map.getBearing()*Math.PI/180,kipp=Math.max(.45,Math.cos(map.getPitch()*Math.PI/180));
  const ll=(a,b)=>[a*360-180,Math.atan(Math.sinh(Math.PI*(1-2*b)))*180/Math.PI];
  // Auf dem Bildschirm nach oben und zur Seite: ein Baum darf dort weder Line noch Strasse verdecken
  const freiFuer=(g,breite,hoehe)=>{const h=hoehe*g/welt/kipp,s=breite*g*.45/welt,ob=[Math.sin(w)*h,-Math.cos(w)*h],re=[Math.cos(w)*s,Math.sin(w)*s];
    return(a,b)=>[0,.35,.7,1].every(t=>[-1,0,1].every(q=>was(a+ob[0]*t+re[0]*q,b+ob[1]*t+re[1]*q)!=='s'))};
  const punkt=(a,b,v,g)=>({type:'Feature',properties:{v,g},geometry:{type:'Point',coordinates:ll(a,b)}});
  const baeume=[],gb=baumMass(stufe),schritt=Math.max(box.clientWidth<600?22:28,31*gb*1.5)/(512*2**stufe),freiB=freiFuer(gb,31,41);
  for(let i=Math.floor((cx-R)/schritt);i<=(cx+R)/schritt;i++)for(let j=Math.floor((cy-R)/schritt);j<=(cy+R)/schritt;j++){
    if(zufall(i,j,5)>.75)continue;
    const a=(i+.5+(zufall(i,j,1)-.5)*.7)*schritt,b=(j+.5+(zufall(i,j,2)-.5)*.7)*schritt;if(was(a,b)!=='w'||!freiB(a,b))continue;
    const r=zufall(i,j,3);baeume.push(punkt(a,b,r<.12?3:Math.floor(r*3),.8+zufall(i,j,4)*.4));
  }
  map.getSource('baeume').setData({type:'FeatureCollection',features:baeume});
}

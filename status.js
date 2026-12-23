// Status eines Bikeparks. Genutzt von der Bikepark-App und von start/.
// rec = Eintrag aus data/status.json, today = heutiges Datum um 00:00
const dshort=iso=>{if(!iso)return'';const d=new Date(iso);return d.toLocaleDateString('de-CH',{day:'numeric',month:'numeric'})+'.'};
// Status: KI-Aussage (< 3 Tage alt) > Saisondaten > Typ
function parkStatus(p,rec,today){
  if(p.zu)return{cls:'p-closed',txt:'dauerhaft zu',open:false}; // zu = Datum, an dem die Schliessung festgestellt wurde
  const k=rec?.ki,d=k?.daten;
  if(d&&d.status&&d.status!=='unklar'&&(Date.now()-new Date(k.am))<3*864e5){
    const m={offen:['p-open','offen'],geschlossen:['p-closed','geschlossen'],saisonpause:['p-pause','Saisonpause']}[d.status];
    if(m)return{cls:m[0],txt:m[1],open:d.status==='offen'};
  }
  const von=(d&&d.saison_von)||p.saison_von, bis=(d&&d.saison_bis)||p.saison_bis;
  // Liftparks ohne Enddatum: Saisonende spätestens 31.10. desselben Jahres annehmen
  if(von){const a=new Date(von),b=bis?new Date(bis):(p.typ==='lift'?new Date(a.getFullYear(),9,31):null);
    if(today<a)return{cls:'p-soon',txt:'ab '+dshort(von),open:false};
    if(!b||today<=b){const w=rec?.warnung||/⚠/.test(p.hinweis||'');return{cls:w?'p-soon':'p-open',txt:w?'offen?':'offen',open:true};}
    return{cls:'p-pause',txt:'Winterpause',open:false};}
  if(p.typ!=='lift')return{cls:'p-open',txt:'ganzjährig',open:true};
  return{cls:'p-pause',txt:'Saison unklar',open:false};
}

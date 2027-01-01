// Tagesstatus eines Skigebiets. Genutzt von der Skikarte und von start/. Tage als JJJJ-MM-TT
export const datum=s=>{const[j,m,t]=s.slice(0,10).split('-');return`${+t}.${+m}.${j}`};

/* Erster Tag des laufenden Winters. Ältere Saisondaten stammen vom Vorjahr. Von Mai bis Oktober gilt noch der letzte Winter. */
const winterAb=heute=>`${+heute.slice(0,4)-(+heute.slice(5,7)<11)}-08-01`;
const imWinter=tag=>[11,12,1,2].includes(+tag.slice(5,7));

const laeuft=s=>(s.lifte_offen??1)>0&&(s.km_offen??1)>0&&(s.lifte_offen!=null||s.km_offen!=null);

/** Meldung vorhanden, aber nicht von heute */
export const meldungAlt=(s,heute)=>!!s.gemeldet&&s.gemeldet.slice(0,10)<heute;
/** Die Abfrage läuft von November bis April dreimal täglich, nach 18 h ohne neuen Stand stimmt etwas nicht. */
export const standAlt=(stand,ms)=>![5,6,7,8,9,10].includes(new Date(ms).getMonth()+1)&&ms-Date.parse(stand)>18*36e5;

/** Offene Pisten-km fürs Anzeigen und Sortieren. Ein geschlossenes Gebiet hat keine, auch wenn es die Pisten noch als offen führt. */
export const offeneKm=(s,l)=>l.k==='zu'&&s.km_offen!=null?0:s.km_offen;

/** Meldung, die für den gewählten Tag zählt. War ein Gebiet offen und meldet danach 0 Lifte (Sturm, Feierabend), gilt bis zur
    nächsten Morgenmeldung die letzte offene (`vorhin`), `nachher` nennt die Schliessung.
    Ausnahme: Schliesst es schon am Vormittag, ist es an diesem Tag wirklich zu. */
export function fuerTag(s,heute,tag=heute){
  const v=s.vorhin;if(!v)return s;
  const zu=v.zu??s.gemeldet,h=+zu.slice(11,13);
  if(tag===heute&&zu.slice(0,10)===heute&&h>=7&&h<12)return s;
  return{...s,...v,nachher:h>=12?'am Nachmittag geschlossen':h>=7?'am Vormittag geschlossen':''};
}

/* Tagesstatus: Anteil offener Pisten-km, ohne km-Angabe Anteil offener Lifte.
   Die Gebiete melden nur den heutigen Tag. Für einen späteren tag gilt die letzte Meldung, geprüft gegen die Saisondaten.
   Eine heutige Meldung mit offenen Liften und Pisten geht den Saisondaten vor. */
export function lage(s,heute,tag=heute){
  const gilt=s.saison_bis&&s.saison_bis<winterAb(heute)?{}:s,offenHeute=tag===heute&&s.gemeldet?.slice(0,10)===heute&&laeuft(s);
  if(!offenHeute){
    if(gilt.saison_von&&tag<gilt.saison_von)return{k:'zu',t:'Saisonstart '+datum(gilt.saison_von)};
    if(gilt.saison_bis&&tag>gilt.saison_bis)return tag>heute&&imWinter(gilt.saison_bis)?{k:'leer',t:`Saisonende ${datum(gilt.saison_bis)} gemeldet, bitte prüfen`}:{k:'zu',t:'Saison beendet'};
    if(gilt.saison_von&&heute<gilt.saison_von)return{k:'leer',t:`Saisonstart ${datum(gilt.saison_von)}, noch keine Meldung`};
  }
  const alt=!s.gemeldet||(new Date(heute)-new Date(s.gemeldet.slice(0,10)))/864e5>3;
  if(s.keine_daten||(s.lifte_offen==null&&s.km_offen==null))return{k:'leer',t:'Keine aktuelle Meldung'};
  if(alt)return{k:'leer',t:'Letzte Meldung '+(s.gemeldet?datum(s.gemeldet):'unbekannt')};
  const mit=(k,t)=>({k,t:(tag>heute?'Zuletzt '+t[0].toLowerCase()+t.slice(1):t)+(s.nachher?`, ${s.nachher}`:'')});
  if(s.lifte_offen===0||(!s.km_offen&&/geschlossen/.test(s.zustand||'')))return mit('zu','Geschlossen');
  if(s.km&&s.km_offen===0)return mit('zu','Keine Pisten offen');      // einzelne Lifte laufen, z.B. für Fussgänger
  const teil=s.km?s.km_offen/s.km:s.lifte?s.lifte_offen/s.lifte:0;
  return teil>=.6?mit('voll','Grösstenteils offen'):mit('teil','Teilweise offen');
}
/* Link zum Pistenplan: von Hand gepflegt (gebiete.json) vor automatisch gelesen (status.json) */
export const pistenplan=g=>g.plan||g.s.plan||null;

/** Talabfahrt laut letzter Meldung: {zu, t} oder null, wenn das Gebiet nichts dazu meldet */
export function talabfahrt(s){
  const n=s.talabfahrt_offen,von=s.talabfahrten;
  if(n==null)return null;
  return{zu:n===0,t:n===0?'Geschlossen':von>1?`${n} von ${von} offen`:'Offen'};
}
/** Anlässe vom ersten bis zum letzten Tag (JJJJ-MM-TT), von Hand gepflegte (gebiete.json) und gelesene (status.json) */
export function anlaesse(g,von,bis=von){
  const da=new Set();
  return[...(g.s.anlaesse||[]),...(g.anlaesse||[])].filter(a=>{
    const key=a.von+a.titel;
    return a.von<=bis&&(a.bis||a.von)>=von&&!da.has(key)&&da.add(key);
  }).sort((a,b)=>a.von.localeCompare(b.von));
}

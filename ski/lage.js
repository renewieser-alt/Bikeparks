// Tagesstatus eines Skigebiets. Genutzt von der Skikarte und von start/. heute = JJJJ-MM-TT
export const datum=s=>{const[j,m,t]=s.slice(0,10).split('-');return`${+t}.${+m}.${j}`};

/* Tagesstatus: Anteil offener Pisten-km, ohne km-Angabe Anteil offener Lifte */
export function lage(s,heute){
  if(s.saison_von&&heute<s.saison_von)return{k:'zu',t:'Saisonstart '+datum(s.saison_von)};
  if(s.saison_bis&&heute>s.saison_bis)return{k:'zu',t:'Saison beendet'};
  const alt=!s.gemeldet||(new Date(heute)-new Date(s.gemeldet.slice(0,10)))/864e5>3;
  if(s.keine_daten||(s.lifte_offen==null&&s.km_offen==null))return{k:'leer',t:'Keine aktuelle Meldung'};
  if(alt)return{k:'leer',t:'Letzte Meldung '+(s.gemeldet?datum(s.gemeldet):'unbekannt')};
  if(s.lifte_offen===0||(!s.km_offen&&/geschlossen/.test(s.zustand||'')))return{k:'zu',t:'Skibetrieb geschlossen'};
  const teil=s.km?s.km_offen/s.km:s.lifte?s.lifte_offen/s.lifte:0;
  return teil>=.6?{k:'voll',t:'Grösstenteils offen'}:{k:'teil',t:'Teilweise offen'};
}

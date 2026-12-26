// Tagesstatus eines Skigebiets. Genutzt von der Skikarte und von start/. Tage als JJJJ-MM-TT
export const datum=s=>{const[j,m,t]=s.slice(0,10).split('-');return`${+t}.${+m}.${j}`};

/* Tagesstatus: Anteil offener Pisten-km, ohne km-Angabe Anteil offener Lifte.
   Die Gebiete melden nur den heutigen Tag. Für einen späteren tag gilt die letzte Meldung, geprüft gegen die Saisondaten. */
export function lage(s,heute,tag=heute){
  if(s.saison_von&&tag<s.saison_von)return{k:'zu',t:'Saisonstart '+datum(s.saison_von)};
  if(s.saison_bis&&tag>s.saison_bis)return{k:'zu',t:'Saison beendet'};
  if(s.saison_von&&heute<s.saison_von)return{k:'leer',t:`Saisonstart ${datum(s.saison_von)}, noch keine Meldung`};
  const alt=!s.gemeldet||(new Date(heute)-new Date(s.gemeldet.slice(0,10)))/864e5>3;
  if(s.keine_daten||(s.lifte_offen==null&&s.km_offen==null))return{k:'leer',t:'Keine aktuelle Meldung'};
  if(alt)return{k:'leer',t:'Letzte Meldung '+(s.gemeldet?datum(s.gemeldet):'unbekannt')};
  const mit=(k,t)=>({k,t:tag>heute?'Zuletzt '+t[0].toLowerCase()+t.slice(1):t});
  if(s.lifte_offen===0||(!s.km_offen&&/geschlossen/.test(s.zustand||'')))return mit('zu','Geschlossen');
  if(s.km&&s.km_offen===0)return mit('zu','Keine Pisten offen');      // einzelne Lifte laufen, z.B. für Fussgänger
  const teil=s.km?s.km_offen/s.km:s.lifte?s.lifte_offen/s.lifte:0;
  return teil>=.6?mit('voll','Grösstenteils offen'):mit('teil','Teilweise offen');
}

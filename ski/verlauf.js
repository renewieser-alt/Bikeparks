/* Zurück-Taste und Links zu einem Gebiet (#gebiet=…).
   Jedes offene Blatt (Details, Filter) hat einen eigenen Eintrag im Browserverlauf, «Zurück» schliesst also das oberste.
   Zustand z = {g: Gebiet oder null, f: Filterblatt offen}. Im Eintrag steht zusätzlich t = Anzahl offener Blätter
   und b = so viele waren beim Einstieg über einen Link schon offen, tiefer geht es in der App nicht zurück. */
const PRAEFIX='#gebiet=';
const anzahl=z=>(z.g?1:0)+(z.f?1:0);
export const gebietAus=hash=>hash.startsWith(PRAEFIX)?hash.slice(PRAEFIX.length):null;
export const gebietLink=(ort,id)=>ort.origin+ort.pathname+PRAEFIX+id;

/** lies() gibt den angezeigten Zustand, setze(z) stellt ihn her. melde() nach jedem Öffnen und Schliessen aufrufen, einstieg() einmal beim Start. */
export function verlauf({lies,setze,fenster=window}){
  const h=fenster.history,ort=fenster.location;
  let wartet=false,setzt=false;
  const adresse=z=>z.g?PRAEFIX+z.g:ort.pathname+ort.search;
  function melde(){
    if(wartet||setzt)return;
    const z=lies(),n=anzahl(z),{t=0,b=0}=h.state??{};
    if(n>t)h.pushState({...z,t:n,b},'',adresse(z));
    else if(n<t&&n>=b){wartet=true;h.back()}      // Rest erledigt popstate
    else h.replaceState({...z,t:n,b:Math.min(b,n)},'',adresse(z));
  }
  function einstieg(){
    const s=h.state,bekannt=s?.t!=null;
    setzt=true;try{setze(bekannt?{g:s.g,f:s.f}:{g:gebietAus(ort.hash),f:false})}finally{setzt=false}
    if(bekannt)return melde();
    const z=lies(),n=anzahl(z);h.replaceState({...z,t:n,b:n},'',adresse(z));
  }
  fenster.addEventListener('popstate',()=>{if(wartet){wartet=false;melde()}else einstieg()});
  return{melde,einstieg};
}

/* PDM — mensurations : zones, séries, et proportions du mannequin
   Ce qui n'est pas mesuré est estimé à partir de la taille et du poids (tours proportionnels à √(poids/taille)). */
window.PDMMes = (function(){
  const P = window.PDM;
  const ZONES = [
    { key:"bras", name:"Bras contracté", how:"Biceps contracté à fond, au plus gros du bras.", ph:"grain de beauté sur le biceps", color:"#FF8A1F" },
    { key:"brasf", name:"Bras relâché", how:"Bras le long du corps, à froid, même hauteur que l'autre mesure.", ph:"même repère que contracté", color:"#FFD08A" },
    { key:"epaules", name:"Épaules", how:"Autour des deux épaules, au plus large, bras relâchés. À deux, c'est plus fiable.", ph:"au plus large des deltoïdes", color:"#F0605A", opt:true },
    { key:"poitrine", name:"Poitrine", how:"Au niveau des tétons, bras baissés, fin d'une expiration normale.", ph:"niveau des tétons", color:"#6FA8FF" },
    { key:"ventre", name:"Ventre", how:"Au niveau du nombril, relâché, sans rentrer le ventre.", ph:"nombril", color:"#C79BFF" },
    { key:"cuisse", name:"Cuisse", how:"Debout, poids sur les deux jambes, à mi-cuisse.", ph:"20 cm au-dessus de la rotule", color:"#4DBA74" },
    { key:"mollet", name:"Mollet", how:"Debout, au plus gros du mollet.", ph:"au plus gros", color:"#6FD6D0", opt:true }
  ];
  const HEIGHT = 184;
  /* homme de référence 176 cm, 78 kg (valeurs moyennes arrondies) */
  const REF = { brasf:32, epaules:118, poitrine:100, ventre:88, cuisse:56, mollet:38, avantbras:28, hanches:99, cou:38 };
  /* les anciennes mesures n'ont pas de clé : on les reconnaît à leur nom et leur note */
  function zoneOf(m){
    if(m.key) return m.key;
    const n = (m.name||"").toLowerCase(), t = n + " " + (m.note||"").toLowerCase();
    if(/bras/.test(n)) return /contract/.test(t) ? "bras" : /froid|rel[aâ]ch/.test(t) ? "brasf" : null;
    if(/ventre|taille/.test(n)) return "ventre";
    if(/poitrine|pec/.test(n)) return "poitrine";
    if(/cuisse/.test(n)) return "cuisse";
    if(/[ée]paule/.test(n)) return "epaules";
    if(/mollet/.test(n)) return "mollet";
    return null;
  }
  const seriesOf = key => (P.data.measurements||[]).filter(m => m.date && zoneOf(m) === key).sort((a,b) => a.date.localeCompare(b.date));
  function weightAt(date){
    const a = P.weightsAsc(); if(!a.length) return 72;
    let best = a[0]; for(const w of a) if(w.date <= date) best = w; return best.kg;
  }
  /* proportions pour un poids donné : dernière mesure connue, ramenée à ce poids */
  function at(kg){
    const out = {}, f = Math.sqrt((kg / HEIGHT) / (78 / 176));
    for(const k of Object.keys(REF)){
      const s = seriesOf(k), l = s[s.length-1];
      if(l) out[k] = { cm: l.value * Math.sqrt(kg / weightAt(l.date)), real: Math.abs(kg - weightAt(P.todayISO())) < .05, raw: l.value };
      else out[k] = { cm: REF[k] * f, real: false };
      if(out[k].real) out[k].cm = out[k].raw;
    }
    if(!seriesOf("brasf").length){ const s = seriesOf("bras"), l = s[s.length-1]; if(l) out.brasf = { cm: l.value * .9 * Math.sqrt(kg / weightAt(l.date)), real:false }; }
    return { height: HEIGHT, kg, v: out };
  }
  return { ZONES, HEIGHT, zoneOf, seriesOf, weightAt, at };
})();

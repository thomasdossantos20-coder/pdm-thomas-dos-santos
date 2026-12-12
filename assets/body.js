/* PDM — corps : muscles, versions par paliers de charge, rangs vers Hokage */
(function(){
"use strict";

/* side : f = visible de face, b = de dos */
const MUSCLES = [
  { id:"pecs",       name:"Pectoraux",  side:"f", tips:["Omoplates serrées et basses pendant tout le mouvement, sinon les épaules prennent le relais.","Descente en 2-3 s, pause d'une demi-seconde en bas."], idea:"Pompes lestées en finisher si tu stagnes" },
  { id:"epaules",    name:"Épaules",    side:"f", tips:["Élévations : monte jusqu'à l'horizontale, pas plus, coudes légèrement fléchis.","Le deltoïde arrière est souvent oublié : il fait la largeur vue de dos."], idea:"Oiseau / reverse pec deck pour l'arrière d'épaule" },
  { id:"biceps",     name:"Biceps",     side:"f", tips:["Coudes fixes, pas d'élan avec le dos.","Le curl incliné étire le biceps : charge plus légère, amplitude complète."], idea:"Curl araignée pour la contraction en haut" },
  { id:"triceps",    name:"Triceps",    side:"b", tips:["C'est les 2/3 du volume du bras : c'est lui qui fait le tour de bras.","Extension au-dessus de la tête pour travailler la longue portion étirée."], idea:"Extension nuque à la poulie" },
  { id:"avantbras",  name:"Avant-bras", side:"f", tips:["Le curl marteau les travaille déjà avec le brachial.","Serrer fort la poignée sur chaque tirage, sans sangles quand c'est possible."], idea:"Farmer walk en fin de séance D" },
  { id:"abdos",      name:"Abdos",      side:"f", tips:["Enrouler la colonne, pas juste plier les hanches.","Expire à fond en haut de chaque rep."], idea:"Relevés de jambes suspendu" },
  { id:"obliques",   name:"Obliques",   side:"f", tips:["Mouvement lent, sans balancer l'haltère.","Ne pas surcharger : des obliques trop épais élargissent la taille."], idea:"Pallof press à la poulie (anti-rotation)" },
  { id:"dorsaux",    name:"Dorsaux",    side:"b", tips:["Tire avec les coudes, pas avec les mains.","Poitrine sortie, garde l'étirement en haut du tirage vertical."], idea:"Pull-over poulie haute bras tendus" },
  { id:"trapezes",   name:"Haut du dos", side:"b", tips:["Upper back : serre les omoplates 1 s à chaque rep.","Épaules basses, loin des oreilles."], idea:"Face pull corde" },
  { id:"lombaires",  name:"Lombaires",  side:"b", tips:["Amplitude contrôlée, pas d'hyperextension violente en haut.","Fessiers serrés pour protéger le bas du dos."], idea:"Hip hinge léger au banc 45°" },
  { id:"fessiers",   name:"Fessiers",   side:"b", tips:["Presse : pieds plus hauts sur la plateforme = plus de fessiers.","Pousse dans les talons."], idea:"Hip thrust machine" },
  { id:"quadriceps", name:"Quadriceps", side:"f", tips:["Presse : descends jusqu'à 90° de genou minimum, sans décoller le bassin.","Leg extension : pause 1 s en haut, jambes tendues."], idea:"Fentes bulgares haltères" },
  { id:"ischios",    name:"Ischios",    side:"b", tips:["Leg curl : remontée lente, ne laisse pas le poids retomber.","Bassin collé au banc."], idea:"Leg curl assis en complément du couché" },
  { id:"adducteurs", name:"Adducteurs", side:"f", tips:["Amplitude complète, retour contrôlé.","Ils stabilisent la presse : ne les néglige pas."], idea:"Fente latérale légère" },
  { id:"mollets",    name:"Mollets",    side:"b", tips:["Pause 1-2 s étiré en bas, puis monte le plus haut possible.","Muscle têtu : il aime les séries longues (12-20)."], idea:"Mollets assis (soléaire)" }
];
const BY_ID = Object.fromEntries(MUSCLES.map(m => [m.id, m]));

/* premier motif qui correspond gagne : l'ordre compte */
const RULES = [
  [/reverse pec|oiseau|face pull/, ["epaules"], ["trapezes"]],
  [/butterfly|pec deck|ecarte/, ["pecs"], ["epaules"]],
  [/dips/, ["triceps"], ["pecs","epaules"]],
  [/developpe couche|developpe incline|chest press|pectora|pompe/, ["pecs"], ["epaules","triceps"]],
  [/shoulder press|militaire|developpe epaule|developpe assis/, ["epaules"], ["triceps"]],
  [/elevation|lateral/, ["epaules"], []],
  [/tirage vertical|lat pull|traction|pulldown/, ["dorsaux"], ["biceps","avantbras"]],
  [/tirage horizontal|low row|rowing|\brow\b/, ["dorsaux"], ["trapezes","biceps"]],
  [/upper back|shrug|trapeze/, ["trapezes"], ["epaules"]],
  [/leg curl|ischio/, ["ischios"], []],
  [/marteau/, ["biceps","avantbras"], []],
  [/curl/, ["biceps"], ["avantbras"]],
  [/triceps|barre au front/, ["triceps"], []],
  [/leg extension/, ["quadriceps"], []],
  [/presse|hack|fente|squat/, ["quadriceps","fessiers"], ["ischios","adducteurs"]],
  [/adducteur/, ["adducteurs"], []],
  [/abducteur|fessier|hip thrust/, ["fessiers"], []],
  [/mollet/, ["mollets"], []],
  [/oblique/, ["obliques"], ["abdos"]],
  [/lombaire|extension dos/, ["lombaires"], ["fessiers"]],
  [/abdo|crunch|gainage|leg raise|releve/, ["abdos"], ["obliques"]],
  [/poignet|avant-bras|farmer/, ["avantbras"], []]
];
const norm = s => String(s||"").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"");
function musclesOf(name){
  const n = norm(name);
  for(const [re,p,s] of RULES) if(re.test(n)) return { p, s };
  return { p:[], s:[] };
}

/* paliers : chaque charge validée plus lourde que la précédente, même salle et même machine = +1.
   On garde le meilleur groupe (les deux Fitness Park n'ont pas le même calibrage). */
function stepsOf(ex, sinceISO){
  const groups = {};
  for(const l of ex.loads || []){
    if(typeof l.v !== "number") continue;
    const k = (l.gym || "-") + "|" + (l.label || "");
    (groups[k] = groups[k] || []).push(l);
  }
  let best = 0, recent = 0;
  for(const ls of Object.values(groups)){
    let n = 0, r = 0;
    for(let i = 1; i < ls.length; i++) if(ls[i].v > ls[i-1].v){ n++; if(sinceISO && ls[i].date && ls[i].date >= sinceISO) r++; }
    if(n > best){ best = n; recent = r; }
  }
  return { steps: best, recent };
}
function lastLoadOf(ex){ const ls = (ex.loads||[]).filter(l => typeof l.v === "number"); return ls.length ? ls[ls.length-1] : null; }
function firstLoadOf(ex){ const ls = (ex.loads||[]).filter(l => typeof l.v === "number"); return ls.length ? ls[0] : null; }
const setsNum = s => typeof s === "number" ? s : (parseInt(s,10) || 0);
const fmtV = v => "V" + v.toFixed(1);

function isoMinusDays(n){ const d = new Date(); d.setDate(d.getDate()-n); d.setMinutes(d.getMinutes()-d.getTimezoneOffset()); return d.toISOString().slice(0,10); }

/* état de chaque muscle à partir du programme en cours */
function analyze(D){
  const prog = (D.programs || []).find(p => p.current) || (D.programs || [])[0];
  const since = isoMinusDays(30);
  const out = {};
  MUSCLES.forEach(m => out[m.id] = { ...m, primary:[], secondary:[], sessions:new Set(), sets:0, setsInd:0 });
  if(prog) for(const s of prog.sessions){
    if(s.kind === "stretch") continue;
    for(const ex of s.exercises){
      if(ex.kind === "stretch") continue;
      const { p, s:sec } = musclesOf(ex.name);
      const st = stepsOf(ex, since);
      const item = { ex, session:s.key, steps:st.steps, recent:st.recent, last:lastLoadOf(ex), first:firstLoadOf(ex) };
      p.forEach(id => { const o = out[id]; o.primary.push(item); o.sessions.add(s.key); o.sets += setsNum(ex.sets) || 3; });
      sec.forEach(id => { const o = out[id]; o.secondary.push(item); o.setsInd += setsNum(ex.sets) || 3; });
    }
  }
  for(const o of Object.values(out)){
    const withLoads = o.primary.filter(i => i.ex.loads && i.ex.loads.length > 1);
    const avg = a => a.length ? a.reduce((s,x)=>s+x,0)/a.length : 0;
    const steps = avg(withLoads.map(i => i.steps));
    const recent = avg(withLoads.map(i => i.recent));
    o.trained = o.primary.length > 0;
    o.version = 1 + Math.round(steps) / 10;
    o.delta = Math.round(recent) / 10;
    o.sessions = [...o.sessions];
    o.totalSteps = o.primary.reduce((s,i)=>s+i.steps,0);
    o.volume = !o.trained ? "none" : o.sets < 6 ? "low" : o.sets < 10 ? "ok" : "high";
  }
  const list = Object.values(out);
  const trained = list.filter(o => o.trained);
  const global = trained.length ? 1 + Math.round(trained.reduce((s,o)=>s+(o.version-1),0)/trained.length*10)/10 : 1;
  return { muscles: out, list, global, prog };
}

/* rangs : Genin → Chûnin → Jônin calés sur l'objectif court (même logique que l'accueil), puis Sannin à l'objectif, Hokage à l'objectif long */
function ranks(D){
  const asc = [...(D.weights||[])].sort((a,b)=>a.date.localeCompare(b.date));
  const start = asc.length ? asc[0].kg : 65;
  const goal = D.profile.goalKg || 75, long = D.profile.longGoalKg || 80;
  const r1 = x => Math.round(x*10)/10;
  return [
    { id:"genin",  kanji:"下忍", name:"Genin",  kg:r1(start), sub:"Le départ" },
    { id:"chunin", kanji:"中忍", name:"Chûnin", kg:r1(start + (goal-start)*.34), sub:"Premier tiers" },
    { id:"jonin",  kanji:"上忍", name:"Jônin",  kg:r1(start + (goal-start)*.67), sub:"Deux tiers" },
    { id:"sannin", kanji:"三忍", name:"Sannin", kg:goal, sub:D.profile.goalLabel || `Objectif ${goal} kg` },
    { id:"hokage", kanji:"火影", name:"Hokage", kg:long, sub:`Objectif long ${long} kg` }
  ];
}
function rankAt(D, kg){ const R = ranks(D); let cur = R[0]; for(const r of R) if(kg >= r.kg) cur = r; return cur; }

window.PDMBody = { MUSCLES, BY_ID, musclesOf, stepsOf, analyze, ranks, rankAt, fmtV, norm };
})();

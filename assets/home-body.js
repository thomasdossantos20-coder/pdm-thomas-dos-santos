/* PDM — accueil : section « Ton corps » (3D + fiche muscle) */
import { mountBody } from "./body3d.js?v=42";

const P = window.PDM, B = window.PDMBody, { $, esc, fmtLoad } = P;
let started = false;

function colorOf(o){
  if(!o.trained) return "#3A2E33";
  const t = Math.max(0, Math.min(1, o.version - 1));
  const mix = (a, b, k) => a.map((x,i) => Math.round(x + (b[i]-x)*k));
  const c = t < .5 ? mix([92,54,52],[162,48,42],t*2) : mix([162,48,42],[240,88,42],(t-.5)*2);
  return `rgb(${c.join(",")})`;
}
const VOL = { none:["Pas travaillé","low"], low:["Volume léger","low"], ok:["Volume correct","ok"], high:["Gros volume","high"] };

function overview(A){
  const tr = A.list.filter(o => o.trained);
  const top = [...tr].sort((a,b) => b.version - a.version).slice(0,3);
  const weak = [...A.list].sort((a,b) => (a.trained - b.trained) || (a.version - b.version) || (a.sets - b.sets)).slice(0,3);
  const row = o => `<button class="bc-row" data-pick="${o.id}"><span>${esc(o.name)}<small>${o.trained ? `${o.totalSteps} palier${o.totalSteps>1?"s":""} · ${o.sets} séries/sem` : "Aucun exercice direct"}</small></span><b>${o.trained ? B.fmtV(o.version) : "—"}</b></button>`;
  const w0 = weak[0];
  return `<h3>Vue d'ensemble</h3>
    <p class="muted" style="margin:4px 0 0;font-size:14px">${tr.length} muscles travaillés directement sur ${A.list.length}. Les versions viennent de tes charges du programme en cours.</p>
    <div class="bc-h">Tes points forts</div>${top.map(row).join("")}
    <div class="bc-h">À upgrader en priorité</div>${weak.map(row).join("")}
    ${w0 ? `<p class="bc-warn">${esc(w0.name)} : ${w0.trained ? `${w0.totalSteps} palier${w0.totalSteps>1?"s":""} validé${w0.totalSteps>1?"s":""} et ${w0.sets} séries par semaine.` : "aucun exercice direct."} C'est là que ton physique prend du retard sur le reste.</p>` : ""}`;
}

function detail(o){
  const vol = VOL[o.volume];
  const dates = o.primary.flatMap(i => (i.ex.loads||[]).map(l => l.date).filter(Boolean)).sort();
  const lastD = dates[dates.length-1];
  const ago = lastD ? P.daysBetween(lastD, P.todayISO()) : null;
  const items = o.primary.map(i => {
    const f = i.first, l = i.last, unit = "kg";
    const prog = f && l && i.ex.loads.length > 1 ? `${fmtLoad(f.v)} → ${fmtLoad(l.v)} ${unit}` : l ? `${fmtLoad(l.v)} ${unit}` : "Sans charge";
    return `<li><span class="k">${esc(i.session)}</span><span><b>${esc(i.ex.name)}</b><small>${esc(String(i.ex.sets))} × ${esc(String(i.ex.reps))} · ${prog}</small></span>
      <span class="st">+${i.steps}<small>palier${i.steps>1?"s":""}</small></span></li>`;
  }).join("");
  const sec = o.secondary.map(i => i.ex.name).filter((n,k,a) => a.indexOf(n) === k);
  const warn = !o.trained ? `Aucun exercice de ton programme ne le cible directement.`
    : o.volume === "low" ? `${o.sets} séries directes par semaine, une seule séance. Repère général pour grossir un muscle : autour de 10 séries par semaine, réparties sur 2 séances.`
    : o.totalSteps <= 1 ? `Un seul palier validé depuis le début du programme : la charge n'avance pas. Vérifie l'exécution ou change d'exercice.`
    : "";
  return `<div class="bc-top"><div><h3>${esc(o.name)}</h3>
      <div class="bc-meta">${o.sessions.length ? `<span class="bc-tag">Séance${o.sessions.length>1?"s":""} ${o.sessions.join(" · ")}</span>` : ""}
      <span class="bc-tag">${o.sets} séries/sem</span>${ago != null ? `<span class="bc-tag">Dernier palier : ${ago === 0 ? "aujourd'hui" : `il y a ${ago} j`}</span>` : ""}<span class="bc-tag ${vol[1]}">${vol[0]}</span></div></div>
      <div class="bc-v">${o.trained ? B.fmtV(o.version) : "—"}<small class="${o.delta > 0 ? "up" : "flat"}">${o.delta > 0 ? `▲${o.delta.toFixed(1)} sur 30 jours` : "stable sur 30 jours"}</small></div></div>
    ${items ? `<ul class="bc-ex">${items}</ul>` : ""}
    ${sec.length ? `<div class="bc-h">Aussi sollicité par</div><p style="margin:0;font-size:14px">${sec.map(esc).join(", ")}</p>` : ""}
    ${warn ? `<p class="bc-warn">${warn}</p>` : ""}
    <div class="bc-h">Comment le travailler</div>
    <ul class="bc-tips">${o.tips.map(t => `<li>${esc(t)}</li>`).join("")}</ul>
    <p class="bc-idea">Si ça stagne : ${esc(o.idea)}</p>
    <p style="margin:14px 0 0;display:flex;gap:8px;flex-wrap:wrap">
      ${o.sessions[0] ? `<a class="btn sm ghost" href="programme.html#${encodeURIComponent(o.sessions[0])}">Ouvrir la séance ${esc(o.sessions[0])}</a>` : ""}
      <button class="btn sm ghost" data-clear>Vue d'ensemble</button></p>`;
}

/* ---------- mode Mesures : mannequin aux vraies proportions ---------- */
const M = window.PDMMes, cmF = v => String(Math.round(v*10)/10).replace(".", ",");
const LEFT = { brasf:1, cuisse:1, mollet:1 }, SHORT = { brasf:"Bras" };
const RINGS = ["epaules","poitrine","brasf","ventre","cuisse","mollet"].map(k => ({ ...M.ZONES.find(z => z.key === k), left:!!LEFT[k], short:SHORT[k] }));
function stages(){
  const asc = P.weightsAsc(), out = [], first = asc[0], last = asc[asc.length-1]; if(!last) return [{ id:"now", kg:72, t:"Aujourd'hui" }];
  if(first && last.kg - first.kg > 1) out.push({ id:"start", kg:first.kg, t:P.fmtDate(first.date).replace(/^\S*\s*(?=\d)/, "") });
  out.push({ id:"now", kg:last.kg, t:"Aujourd'hui" });
  for(const [kg, t] of [[P.data.profile.goalKg || 75, "Objectif"], [P.data.profile.longGoalKg || 80, "Hokage"]]) if(kg > last.kg + .3) out.push({ id:"g"+kg, kg, t });
  return out;
}
function measures(st){
  const now = M.at(M.weightAt(P.todayISO())), cur = M.at(st.kg), isNow = st.id === "now";
  const rows = M.ZONES.map(z => {
    const s = M.seriesOf(z.key), l = s[s.length-1], p = s[s.length-2];
    let v, sub;
    if(isNow){ v = l ? cmF(l.value) + " cm" : cur.v[z.key] ? "≈ " + Math.round(cur.v[z.key].cm) + " cm" : "—";
      sub = l ? `mesuré le ${P.fmtDate(l.date)}${p ? ` · ${l.value >= p.value ? "+" : "−"}${cmF(Math.abs(l.value-p.value))} cm` : ""}` : "estimé, à mesurer"; }
    else { const c = cur.v[z.key]; if(!c) return ""; const d = c.cm - now.v[z.key].cm; v = "≈ " + cmF(Math.round(c.cm*2)/2) + " cm"; sub = `${d >= 0 ? "+" : "−"}${cmF(Math.abs(d))} cm par rapport à aujourd'hui`; }
    return `<div class="bc-row mm-row"><span>${esc(z.name)}<small>${sub}</small></span><b class="${isNow && l ? "" : "est"}">${v}</b></div>`;
  }).join("");
  const miss = M.ZONES.filter(z => !M.seriesOf(z.key).length && !z.opt).length;
  return `<h3>${isNow ? "Toi, aujourd'hui" : esc(st.t)} · ${P.fmtKg(st.kg)} kg</h3>
    <p class="muted" style="margin:4px 0 8px;font-size:14px">${isNow ? "1m84. Orange : ta vraie mesure. Gris : estimé d'après ta taille et ton poids." : "Projection : tes proportions actuelles ramenées à ce poids. Ce ne sont pas des mesures."}</p>
    ${rows}
    ${isNow && miss ? `<p class="bc-warn">Il manque ${miss} mesure${miss>1?"s":""} pour que le mannequin soit vraiment toi.</p>` : ""}
    <p style="margin:14px 0 0"><a class="btn sm" href="poids.html#h-mes">Noter mes mesures</a></p>`;
}

function start(){
  if(started) return; started = true;
  const A = B.analyze(P.data);
  const card = $("#body-card"), chips = $("#muscle-chips"), stage = $("#body-stage");
  $("#body-ver").innerHTML = `Thomas ${B.fmtV(A.global)}<small>moyenne des muscles</small>`;
  const asc = P.weightsAsc(), last = asc[asc.length-1];
  if(last){ const r = B.rankAt(P.data, last.kg), R = B.ranks(P.data), h = R[R.length-1];
    $("#pc-cta-sub").textContent = `Rang ${r.name} · encore ${P.fmtKg(Math.max(0, h.kg - last.kg))} kg avant Hokage`; }

  const order = [...A.list].sort((a,b) => (a.side > b.side ? -1 : a.side < b.side ? 1 : 0));
  chips.innerHTML = order.map(o => `<button data-id="${o.id}" aria-pressed="false"><i style="background:${colorOf(o)}"></i>${esc(o.name)} <small>${o.trained ? B.fmtV(o.version) : "—"}</small></button>`).join("");

  let viewer = null, cur = null;
  function show(id){
    cur = id;
    card.innerHTML = id ? detail(A.muscles[id]) : overview(A);
    chips.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.id === id)));
    if(id){ const b = chips.querySelector(`[data-id="${id}"]`); b && b.scrollIntoView({ block:"nearest", inline:"center", behavior:"smooth" }); }
  }
  function choose(id, fromCanvas){
    if(viewer && !fromCanvas) viewer.select(id, true);
    show(id);
    if(id && matchMedia("(max-width:879px)").matches && !fromCanvas) card.scrollIntoView({ block:"nearest", behavior:"smooth" });
  }
  chips.addEventListener("click", e => { const b = e.target.closest("button[data-id]"); if(b) choose(b.dataset.id === cur ? null : b.dataset.id); if(b && b.dataset.id === cur) return; });
  card.addEventListener("click", e => {
    const p = e.target.closest("[data-pick]"); if(p) return choose(p.dataset.pick);
    if(e.target.closest("[data-clear]")){ viewer && viewer.clear(); show(null); }
  });
  stage.querySelector(".body-ctrl").addEventListener("click", e => {
    const b = e.target.closest("button[data-side]"); if(!b || !viewer) return;
    stage.querySelectorAll(".body-ctrl button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    viewer.showSide(b.dataset.side === "b");
  });
  stage.querySelector(".body-reset").addEventListener("click", () => viewer && viewer.reset());
  /* bascule Muscles / Mesures */
  const S = stages(); let stg = S.find(x => x.id === "now"), mes = false;
  const row = $("#mes-stages"), sub = $(".body-sub"), subTxt = sub.textContent;
  row.innerHTML = S.map(x => `<button type="button" data-st="${x.id}" aria-pressed="${x === stg}">${esc(x.t)} <small>${P.fmtKg(x.kg)} kg</small></button>`).join("");
  function setStage(x){ stg = x; row.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.st === x.id))); viewer && viewer.setProportions(M.at(x.kg)); if(mes) card.innerHTML = measures(x); }
  $("#body-mode").addEventListener("click", e => {
    const b = e.target.closest("button[data-m]"); if(!b) return; mes = b.dataset.m === "mesures";
    $("#body-mode").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    stage.classList.toggle("mesures", mes); row.hidden = !mes; chips.hidden = mes;
    sub.textContent = mes ? "Le mannequin fait ta taille et tes tours réels. Il change à chaque nouvelle prise de mesures." : subTxt;
    if(!mes && stg.id !== "now") setStage(S.find(x => x.id === "now"));
    viewer && viewer.setMode(b.dataset.m);
    if(mes) card.innerHTML = measures(stg); else show(null);
  });
  row.addEventListener("click", e => { const b = e.target.closest("button[data-st]"); if(b) setStage(S.find(x => x.id === b.dataset.st)); });
  try { viewer = mountBody(stage, A, { onSelect: id => show(id), proportions: M.at(stg.kg), zones: RINGS }); } catch(e){ console.error(e); }
  if(!viewer) stage.style.display = "none";
  window.__body = viewer;
  show(null);
}

if(window.PDM_READY) start(); else window.addEventListener("pdm:ready", start, { once:true });

/* PDM — accueil : section « Ton corps » (3D + fiche muscle) */
import { mountBody } from "./body3d.js?v=39";

const P = window.PDM, B = window.PDMBody, { $, esc, fmtLoad } = P;
let started = false;

function colorOf(o){
  if(!o.trained) return "#4A5068";
  const t = Math.max(0, Math.min(1, o.version - 1));
  const mix = (a, b, k) => a.map((x,i) => Math.round(x + (b[i]-x)*k));
  const c = t < .5 ? mix([127,147,190],[233,238,248],t*2) : mix([233,238,248],[255,122,42],(t-.5)*2);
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
  try { viewer = mountBody(stage, A, { onSelect: id => show(id) }); } catch(e){ console.error(e); }
  if(!viewer) stage.style.display = "none";
  window.__body = viewer;
  show(null);
}

if(window.PDM_READY) start(); else window.addEventListener("pdm:ready", start, { once:true });

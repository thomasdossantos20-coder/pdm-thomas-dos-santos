/* PDM — corps 3D anatomique (modèle Z-Anatomy préparé dans Blender, chargé en glTF)
   Rendu « scanner » : muscles en rayons X (shader fresnel + lignes de niveau + balayage),
   squelette visible au travers, apparition pixelisée, sol brillant avec reflet, muscle choisi en plein. */
import * as THREE from "./vendor/three.module.min.js";
import { GLTFLoader } from "./vendor/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "./vendor/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "./vendor/environments/RoomEnvironment.js";
import { makeMorph } from "./morph.js?v=42";

const MODEL = "assets/models/corps.glb?v=40";
/* rouge musculaire : terne quand le muscle n'a pas progressé, vif et chaud quand il monte */
const LOW = new THREE.Color("#5C3634"), MID = new THREE.Color("#A2302A"), HIGH = new THREE.Color("#F0582A"), OFF = new THREE.Color("#3A2E33");
function levelColor(o){
  if(!o.trained) return OFF.clone();
  const t = Math.max(0, Math.min(1, o.version - 1));
  return t < .5 ? LOW.clone().lerp(MID, t*2) : MID.clone().lerp(HIGH, (t-.5)*2);
}

export function mountBody(host, analysis, opts = {}){
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canvas = document.createElement("canvas");
  canvas.className = "body-canvas";
  canvas.setAttribute("aria-hidden", "true");
  host.prepend(canvas);
  const labelsEl = host.querySelector(".body-labels");
  const loadEl = document.createElement("div");
  loadEl.className = "body-loading"; loadEl.innerHTML = `<span>Chargement du corps</span><i><b></b></i>`;
  host.appendChild(loadEl);

  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:true, powerPreference:"high-performance" }); }
  catch(e){ canvas.remove(); loadEl.remove(); host.classList.add("no-gl"); return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
  scene.environmentIntensity = .7;
  const camera = new THREE.PerspectiveCamera(26, 1, .05, 50);
  const target = new THREE.Vector3(0, .9, 0);

  const key = new THREE.DirectionalLight(0xFFFFFF, 2.6); key.position.set(1.2, 2.4, 2.8); scene.add(key);
  const rim = new THREE.DirectionalLight(0xFFE0C0, 2.2); rim.position.set(-1.6, 2, -2.6); scene.add(rim);

  /* ---------- shaders ---------- */
  const U = { uTime:{ value:0 }, uReveal:{ value:-.2 }, uScan:{ value:-1 } };
  const XRAY_V = `
    varying vec3 vW; varying vec3 vN; varying vec3 vV;
    void main(){
      vec4 w = modelMatrix * vec4(position, 1.);
      vW = w.xyz;
      vN = normalize(mat3(modelMatrix) * normal);
      vV = normalize(cameraPosition - w.xyz);
      gl_Position = projectionMatrix * viewMatrix * w;
    }`;
  const XRAY_F = `
    uniform vec3 uColor; uniform float uTime, uReveal, uScan, uDim, uMirror, uLines, uPower, uBase;
    varying vec3 vW; varying vec3 vN; varying vec3 vV;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main(){
      float y = uMirror > .5 ? -vW.y : vW.y;
      float edge = uReveal - y;
      if(edge < 0.) discard;
      float cellH = hash(floor(gl_FragCoord.xy / 7.) + floor(uTime * 14.));
      if(edge < .14 && cellH > edge / .14) discard;                    /* front d'apparition pixelisé */
      vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
      float f = pow(1. - abs(dot(n, normalize(vV))), uPower);           /* fresnel : bords lumineux */
      float lines = smoothstep(.86, 1., fract(y * 70.)) * uLines;       /* lignes de niveau */
      float scan = exp(-pow((y - uScan) * 16., 2.));                    /* balayage */
      float front = smoothstep(.03, 0., edge);
      vec3 col = uColor * (uBase + f * 1.25) + vec3(1.) * f * .35 + uColor * lines * .5
               + vec3(1., .62, .3) * scan * .8 + vec3(1.) * front * 1.5;
      float a = clamp(uBase * .6 + f * .85 + lines * .25 + scan * .35 + front, 0., 1.) * uDim;
      if(uMirror > .5) a *= .22 * smoothstep(-.9, 0., vW.y);            /* reflet qui s'efface */
      gl_FragColor = vec4(col, a);
    }`;
  function xray(color, o = {}){
    return new THREE.ShaderMaterial({
      uniforms:{ ...U, uColor:{ value:new THREE.Color(color) }, uDim:{ value:1 }, uMirror:{ value:o.mirror ? 1 : 0 },
        uLines:{ value:o.lines ?? .5 }, uPower:{ value:o.power ?? 2.2 }, uBase:{ value:o.base ?? .05 } },
      vertexShader:XRAY_V, fragmentShader:XRAY_F,
      transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.DoubleSide
    });
  }

  /* ---------- sol blanc brillant, comme sous un scanner ---------- */
  const fc = document.createElement("canvas"); fc.width = fc.height = 1024;
  const fx = fc.getContext("2d");
  let grd = fx.createRadialGradient(512,512,0,512,512,512);
  grd.addColorStop(0, "rgba(236,238,242,1)"); grd.addColorStop(.35, "rgba(205,208,215,.95)"); grd.addColorStop(.7, "rgba(120,124,132,.45)"); grd.addColorStop(1, "rgba(0,0,0,0)");
  fx.fillStyle = grd; fx.fillRect(0,0,1024,1024);
  fx.strokeStyle = "rgba(40,44,52,.22)"; fx.lineWidth = 1.5;
  for(let i = 64; i < 1024; i += 64){ fx.beginPath(); fx.moveTo(i,0); fx.lineTo(i,1024); fx.moveTo(0,i); fx.lineTo(1024,i); fx.stroke(); }
  fx.strokeStyle = "rgba(255,90,40,.55)"; fx.lineWidth = 3; fx.setLineDash([14,10]);
  fx.beginPath(); fx.arc(512,512,150,0,Math.PI*2); fx.stroke();
  const floorMat = new THREE.MeshBasicMaterial({ map:new THREE.CanvasTexture(fc), transparent:true, depthWrite:false });
  floorMat.map.colorSpace = THREE.SRGBColorSpace;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), floorMat);
  floor.rotation.x = -Math.PI/2; floor.position.y = 0; floor.renderOrder = 0; scene.add(floor);

  const body = new THREE.Group(); scene.add(body);
  const mirror = new THREE.Group(); mirror.scale.y = -1; scene.add(mirror);
  /* matière musculaire pleine + effets scanner injectés dans le shader standard :
     liseré lumineux sur les bords, lignes de niveau, balayage, apparition pixelisée */
  function scanned(mat, o = {}){
    mat.userData.u = { uDim:{ value:1 }, uRim:{ value:o.rim ?? 1 }, uRimColor:{ value:new THREE.Color(o.rimColor || "#CFE0FF") }, uLines:{ value:o.lines ?? .35 } };
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U, mat.userData.u);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vWY;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvWY = (modelMatrix * vec4(transformed, 1.0)).y;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
        varying float vWY; uniform float uTime, uReveal, uScan, uDim, uRim, uLines; uniform vec3 uRimColor;
        float hashS(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
        .replace("void main() {", `void main() {
          float edgeR = uReveal - vWY;
          if(edgeR < 0.) discard;
          if(edgeR < .14 && hashS(floor(gl_FragCoord.xy / 7.) + floor(uTime * 14.)) > edgeR / .14) discard;`)
        .replace("#include <dithering_fragment>", `#include <dithering_fragment>
          float fr = pow(1. - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0., 1.), 3.);
          float ln = smoothstep(.9, 1., fract(vWY * 70.)) * uLines;
          float sc = exp(-pow((vWY - uScan) * 16., 2.));
          float frontR = smoothstep(.03, 0., edgeR);
          gl_FragColor.rgb = gl_FragColor.rgb * uDim + uRimColor * fr * uRim * (.35 + .65 * uDim) + vec3(1.) * ln * .08 * uDim
            + vec3(1., .62, .3) * sc * .45 + vec3(1.) * frontR * 1.4;`);
    };
    return mat;
  }
  const muscleMat = (color, o = {}) => scanned(new THREE.MeshPhysicalMaterial({ color, roughness:.45, clearcoat:.45, clearcoatRoughness:.45,
    sheen:.5, sheenColor:new THREE.Color("#FFB59A"), emissive:new THREE.Color(o.emissive || "#000"), emissiveIntensity:o.ei ?? 0 }), o);
  const mats = {}, solids = {}, anchors = {};
  for(const o of analysis.list){
    mats[o.id] = muscleMat(levelColor(o));
    solids[o.id] = muscleMat("#FF6A1F", { emissive:"#FF4A10", ei:.35, rimColor:"#FFE2C8" });
  }
  const otherMat = muscleMat("#4E2E2E", { rim:.8 });
  const boneMat = scanned(new THREE.MeshStandardMaterial({ color:"#D9D0BF", roughness:.6 }), { rim:.6, lines:.15 });
  const mirrorMat = xray("#C9CFDD", { mirror:true, lines:0 });
  const meshesById = {};
  /* proportions réelles : géométries d'origine, déformation, mètres ruban */
  const geos = [], bases = [], sides = {}; let morph = null, prop = opts.proportions || null, anim = null, mode = "muscles", rings = [];
  const ringG = new THREE.Group(); ringG.visible = false; body.add(ringG);
  const tapeMat = new THREE.MeshBasicMaterial({ color:"#FF9A3C", side:THREE.DoubleSide }), tapeEst = new THREE.MeshBasicMaterial({ color:"#C9D3EA", side:THREE.DoubleSide, transparent:true, opacity:.55 });
  function reanchor(){ for(const [id, l] of Object.entries(meshesById)) anchors[id] = anchorOf(l[l.length-1].geometry, analysis.muscles[id].side === "b"); }
  function buildRings(warp){
    ringG.traverse(o => o.geometry && o.geometry.dispose()); ringG.clear(); rings = [];
    for(const z of opts.zones || []){
      const v = prop.v[z.key]; if(!v) continue;
      const r = morph.ring(z.key, warp, prop.height), h = .0085, pos = [], idx = [], n = r.pts.length;
      r.pts.forEach(([x, zz]) => pos.push(x, r.y - h, zz, x, r.y + h, zz));
      for(let i = 0; i < n; i++){ const a = i*2, b = ((i+1)%n)*2; idx.push(a, b, a+1, b, b+1, a+1); }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      ringG.add(new THREE.Mesh(g, v.real ? tapeMat : tapeEst));
      const best = f => r.pts.reduce((m, q) => f(q) > f(m) ? q : m), sx = z.left ? -1 : 1;
      const at = q => new THREE.Vector3(q[0], r.y, q[1]);
      rings.push({ ...z, cm:v.cm, real:v.real, f:at(best(q => q[1] + sx*q[0]*.6)), b:at(best(q => -q[1] + sx*q[0]*.6)) });
    }
  }
  function commit(){ for(const g of geos){ g.attributes.position.needsUpdate = true; } }
  function setProportions(next, animate = true){
    prop = next; if(!morph) return;
    const warp = morph.warpFor(prop), to = bases.map(b => new Float32Array(b.length)); morph.apply(warp, to);
    const done = () => { geos.forEach((g, i) => g.attributes.position.array.set(to[i])); commit(); for(const g of geos){ g.computeBoundingSphere(); g.computeBoundingBox(); } reanchor(); buildRings(warp); relabel(); };
    if(!animate || RM){ anim = null; done(); }
    else { ringG.visible = false; labelsEl.classList.add("busy"); anim = { from:geos.map(g => g.attributes.position.array.slice()), to, t:0, done(){ done(); ringG.visible = mode === "mesures"; labelsEl.classList.remove("busy"); } }; }
    needs = true; wake();
  }
  function setMode(m){ mode = m; selected = null; reset(); ringG.visible = m === "mesures"; paint(); relabel(); idle = 0; wake(); }
  function relabel(){ if(mode === "mesures") setRingLabels(); else setLabels(selected ? [selected] : defaultLabels()); }
  const cmTxt = r => (r.real ? "" : "≈ ") + (r.real ? String(Math.round(r.cm*10)/10).replace(".", ",") : Math.round(r.cm)) + " cm";
  function setRingLabels(){
    labelsEl.innerHTML = `<svg class="hud-lines"></svg>` + rings.map(r => `<i class="hud-dot${r.real ? "" : " est"}" data-id="${r.key}"></i><div class="hud-label mtape${r.real ? "" : " est"}" data-id="${r.key}">${(r.short || r.name).toUpperCase()} <b>${cmTxt(r)}</b></div>`).join("");
  }

  /* repère d'étiquette : centre du côté droit, poussé vers la surface visible */
  function anchorOf(geo, back){
    const p = geo.attributes.position, v = new THREE.Vector3(), c = new THREE.Vector3(); let n = 0;
    for(let i = 0; i < p.count; i += 3){ v.fromBufferAttribute(p, i); if(v.x > .01){ c.add(v); n++; } }
    if(!n) return new THREE.Vector3(0, 1, 0);
    c.divideScalar(n);
    let ext = back ? Infinity : -Infinity;
    for(let i = 0; i < p.count; i += 3){ v.fromBufferAttribute(p, i);
      if(v.x > .01 && Math.abs(v.y - c.y) < .05 && Math.abs(v.x - c.x) < .05) ext = back ? Math.min(ext, v.z) : Math.max(ext, v.z); }
    if(isFinite(ext)) c.z = ext;
    return c;
  }

  /* étiquettes HUD : point rouge sur le muscle, texte dans une colonne au bord, trait coudé entre les deux */
  function setLabels(ids){
    labelsEl.innerHTML = `<svg class="hud-lines"></svg>` + ids.filter(id => id && anchors[id]).map(id => {
      const o = analysis.muscles[id];
      return `<i class="hud-dot" data-id="${id}"></i><div class="hud-label" data-id="${id}">${o.name.toUpperCase()} <b>${o.trained ? "V" + o.version.toFixed(1) : "—"}</b>${o.delta > 0 ? ` <em>▲${o.delta.toFixed(1)}</em>` : ""}</div>`;
    }).join("");
  }

  /* ---------- interaction : 1 doigt tourne, 2 doigts zooment et déplacent, double-tap recentre ---------- */
  let rotY = .25, rotTarget = .25, vel = 0, idle = 0;
  let el = .05, elT = .05, zoom = 1, zoomT = 1;
  const pan = new THREE.Vector2(0, 0), panT = new THREE.Vector2(0, 0);
  let selected = null, pulse = 0, needs = true, ready = false;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const ptrs = new Map(); let gesture = null, downX = 0, downY = 0, moved = 0, lastTap = 0;
  function pick(cx, cy){
    const r = canvas.getBoundingClientRect();
    ndc.set(((cx - r.left)/r.width)*2-1, -((cy - r.top)/r.height)*2+1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(body.children, false)[0];
    return hit && hit.object.userData.id ? hit.object.userData.id : null;
  }
  const wpp = () => (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov/2)) * baseDist / zoomT) / host.clientHeight;
  function zoomAt(f, cx, cy){
    const r = canvas.getBoundingClientRect();
    const ox = cx - r.left - r.width/2, oy = cy - r.top - r.height/2;
    const w0 = wpp();
    zoomT = THREE.MathUtils.clamp(zoomT * f, 1, 7);
    const w1 = wpp();
    panT.x += ox * (w0 - w1); panT.y -= oy * (w0 - w1);
    if(zoomT === 1) panT.set(0, 0);
    syncTouch(); idle = 0; wake();
  }
  function syncTouch(){ const z = zoomT > 1.02; canvas.style.touchAction = z ? "none" : "pan-y"; host.classList.toggle("zoomed", z); }
  function reset(){ zoomT = 1; panT.set(0,0); elT = .05; syncTouch(); wake(); }
  const mid = () => { const a = [...ptrs.values()]; return { x:(a[0].x+a[1].x)/2, y:(a[0].y+a[1].y)/2, d:Math.hypot(a[0].x-a[1].x, a[0].y-a[1].y), ang:Math.atan2(a[1].y-a[0].y, a[1].x-a[0].x) }; };
  canvas.addEventListener("pointerdown", e => {
    ptrs.set(e.pointerId, { x:e.clientX, y:e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch(_){}
    if(ptrs.size === 1){ gesture = "one"; downX = e.clientX; downY = e.clientY; moved = 0; vel = 0; }
    if(ptrs.size === 2){ gesture = { ...mid() }; }
    idle = 0; wake();
  });
  canvas.addEventListener("pointermove", e => {
    const p = ptrs.get(e.pointerId); if(!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if(ptrs.size === 1 && gesture === "one"){
      moved += Math.abs(dx) + Math.abs(dy);
      rotTarget += dx * .011; vel = dx * .011;
      if(zoomT > 1.02) elT = THREE.MathUtils.clamp(elT + dy * .006, -.7, .9);
    } else if(ptrs.size === 2 && gesture && gesture !== "one"){
      const m = mid();
      if(gesture.d > 0) zoomAt(m.d / gesture.d, m.x, m.y);
      const w = wpp(); panT.x -= (m.x - gesture.x) * w; panT.y += (m.y - gesture.y) * w;
      rotTarget += (m.ang - gesture.ang) * 1.0;
      Object.assign(gesture, m); moved += 99;
    }
    idle = 0; wake();
  });
  function up(e){
    const wasOne = ptrs.size === 1 && gesture === "one";
    ptrs.delete(e.pointerId);
    if(ptrs.size === 1){ gesture = "one-rest"; }
    if(ptrs.size === 0){
      if(wasOne && moved < 8 && ready){
        const now = performance.now();
        if(now - lastTap < 300){ reset(); lastTap = 0; }
        else { lastTap = now; const id = pick(e.clientX, e.clientY); if(id && mode === "muscles") select(id, false, true); }
      }
      gesture = null;
    }
  }
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", e => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * .0015), e.clientX, e.clientY); }, { passive:false });
  canvas.addEventListener("gesturestart", e => e.preventDefault());

  function paint(){
    for(const [id, list] of Object.entries(meshesById)){
      const on = !selected || id === selected;
      for(const m of list) m.material = id === selected ? solids[id] : mats[id];
      mats[id].userData.u.uDim.value = mode === "mesures" ? .62 : on ? 1 : .32;
    }
    otherMat.userData.u.uDim.value = selected ? .32 : 1;
    boneMat.userData.u.uDim.value = selected ? .4 : 1;
  }
  const FRONT = ["epaules","pecs","avantbras","quadriceps"], BACK = ["trapezes","dorsaux","ischios","mollets"];
  function defaultLabels(){ return (Math.cos(rotY) < 0 ? BACK : FRONT).filter(id => anchors[id]); }
  function focus(id){
    const a = anchors[id]; if(!a) return;
    zoomT = 2.2; elT = .05;
    panT.set(0, a.y - target.y);
    syncTouch();
  }
  function select(id, turn = true, fromTap = false){
    selected = id; pulse = 0; paint();
    if(id && turn){
      const want = analysis.muscles[id].side === "b" ? Math.PI : 0;
      rotTarget = want + Math.round((rotTarget - want) / (Math.PI*2)) * Math.PI * 2;
    }
    if(id && !fromTap) focus(id);
    if(!id) reset();
    relabel();
    idle = 0; wake();
    if(opts.onSelect && id) opts.onSelect(id);
  }

  /* ---------- boucle ---------- */
  let running = false, visible = true, t0 = performance.now(), baseDist = 4, revealing = false, scanT = 0;
  const look = new THREE.Vector3();
  function placeCamera(){
    const d = baseDist / zoom;
    look.set(target.x + pan.x, target.y + pan.y, 0);
    camera.position.set(look.x, look.y + Math.sin(el) * d + .1 / zoom, Math.cos(el) * d);
    camera.lookAt(look);
  }
  function size(){
    const w = host.clientWidth, h = host.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const tn = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    baseDist = Math.max(1.95 / tn, .95 / (tn * camera.aspect));
    camera.updateProjectionMatrix();
    needs = true; wake();
  }
  const tmp = new THREE.Vector3();
  let lastBack = null;
  function placeLabels(){
    const w = host.clientWidth, h = host.clientHeight, back = Math.cos(rotY) < 0;
    if(back !== lastBack){ lastBack = back; host.querySelectorAll(".body-ctrl button").forEach(b => b.setAttribute("aria-pressed", String((b.dataset.side === "b") === back))); if(!selected && mode === "muscles") setLabels(defaultLabels()); }
    const svg = labelsEl.querySelector(".hud-lines"); if(!svg) return;
    const items = [];
    let idx = 0;
    for(const dot of labelsEl.querySelectorAll(".hud-dot")){
      const id = dot.dataset.id, tape = mode === "mesures", ring = tape && rings.find(r => r.key === id);
      if(tape){ if(!ring) continue; tmp.copy(back ? ring.b : ring.f); }
      else { tmp.copy(anchors[id]); if(!selected && idx++ % 2 === 1) tmp.x = -tmp.x; }   /* alternance gauche / droite */
      tmp.applyMatrix4(body.matrixWorld).project(camera);
      const x = (tmp.x * .5 + .5) * w, y = (-tmp.y * .5 + .5) * h;
      const facing = tape || (analysis.muscles[id].side === "b") === back;
      const vis = facing && Math.abs(tmp.x) < .98 && Math.abs(tmp.y) < .98;
      items.push({ id, dot, lab:labelsEl.querySelector(`.hud-label[data-id="${id}"]`), x, y, vis, right:x > w/2 });
    }
    /* dans chaque colonne, les étiquettes ne se chevauchent pas */
    for(const side of [true, false]){
      const col = items.filter(i => i.right === side).sort((a,b) => a.y - b.y);
      let last = -1e9;
      for(const i of col){ i.ly = Math.max(i.y - 34, last + 30, 30); last = i.ly; }
    }
    let path = "";
    for(const i of items){
      i.dot.style.transform = `translate(${i.x}px, ${i.y}px)`;
      i.dot.classList.toggle("hidden", !i.vis); i.lab.classList.toggle("hidden", !i.vis);
      i.lab.classList.toggle("left", !i.right); i.lab.classList.toggle("on-floor", i.ly > h * .8);
      i.lab.style.top = i.ly + "px";
      const lw = i.lab.offsetWidth, ex = i.right ? w - 12 - lw : 12 + lw;
      if(i.right){ i.lab.style.left = "auto"; i.lab.style.right = "12px"; } else { i.lab.style.right = "auto"; i.lab.style.left = "12px"; }
      if(i.vis){
        const kx = i.right ? Math.min(ex - 6, i.x + 26) : Math.max(ex + 6, i.x - 26);
        path += `<polyline points="${i.x},${i.y} ${kx},${i.ly + 22} ${ex},${i.ly + 22}" class="${i.ly > h*.8 ? "dark" : ""}"/>`;
      }
    }
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.innerHTML = path;
  }
  function frame(now){
    const dt = Math.min(.05, (now - t0) / 1000); t0 = now; idle += dt;
    const dragging = ptrs.size > 0;
    if(!dragging){
      if(!RM && !selected && zoomT <= 1.02 && idle > 2.5) rotTarget += dt * .3;
      if(Math.abs(vel) > .0005){ rotTarget += vel; vel *= .9; }
    }
    const k = Math.min(1, dt * 7);
    rotY += (rotTarget - rotY) * k; zoom += (zoomT - zoom) * k; el += (elT - el) * k; pan.lerp(panT, k);
    placeCamera();
    body.rotation.y = rotY; mirror.rotation.y = rotY;
    U.uTime.value = now / 1000;
    if(revealing){ U.uReveal.value = Math.min(2.1, U.uReveal.value + dt * (RM ? 9 : .9)); if(U.uReveal.value >= 2.1) revealing = false; }
    if(!RM){ scanT += dt; U.uScan.value = -.3 + ((scanT * .45) % 2.6); } else U.uScan.value = -1;
    if(selected){ pulse += dt; solids[selected].emissiveIntensity = .3 + Math.sin(pulse * 4) * .18; }
    if(anim){ anim.t = Math.min(1, anim.t + dt / .9); const e = anim.t < .5 ? 2*anim.t*anim.t : 1 - Math.pow(-2*anim.t + 2, 2)/2;
      geos.forEach((g, i) => { const o = g.attributes.position.array, f = anim.from[i], t = anim.to[i]; for(let k = 0; k < o.length; k++) o[k] = f[k] + (t[k]-f[k])*e; }); commit();
      if(anim.t >= 1){ const d = anim.done; anim = null; d(); } }
    body.updateMatrixWorld(); mirror.updateMatrixWorld();
    renderer.render(scene, camera);
    if(ready) placeLabels();
    const moving = anim || revealing || (!RM && ready) || dragging || Math.abs(rotTarget - rotY) > .0008 || Math.abs(zoomT - zoom) > .002 || Math.abs(elT - el) > .001 || pan.distanceTo(panT) > .0005 || Math.abs(vel) > .0005 || selected || (!RM && idle > 2.5 && zoomT <= 1.02);
    if(visible && (moving || needs)){ needs = false; requestAnimationFrame(frame); } else running = false;
  }
  function wake(){ if(!running && visible){ running = true; t0 = performance.now(); requestAnimationFrame(frame); } }

  new ResizeObserver(size).observe(host);
  new IntersectionObserver(es => { visible = es[0].isIntersecting; if(visible) wake(); }).observe(host);
  document.addEventListener("visibilitychange", () => { visible = !document.hidden; if(visible) wake(); });
  size();

  /* ---------- chargement du modèle ---------- */
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load(MODEL, gltf => {
    const kids = []; gltf.scene.traverse(o => { if(o.isMesh) kids.push(o); });
    gltf.scene.updateMatrixWorld(true);
    for(const o of kids){
      const g = new THREE.BufferGeometry();
      for(const k of ["position","normal"]){
        const a = o.geometry.attributes[k]; if(!a) continue;
        const f = new Float32Array(a.count * 3);
        for(let i = 0; i < a.count; i++){ f[i*3] = a.getX(i); f[i*3+1] = a.getY(i); f[i*3+2] = a.getZ(i); }
        g.setAttribute(k, new THREE.BufferAttribute(f, 3));
      }
      if(o.geometry.index) g.setIndex(o.geometry.index);
      g.applyMatrix4(o.matrixWorld);
      if(!g.attributes.normal) g.computeVertexNormals();
      g.computeBoundingSphere(); g.computeBoundingBox();
      o.geometry = g;
      o.position.set(0,0,0); o.rotation.set(0,0,0); o.scale.set(1,1,1);
      const id = o.name.replace(/_\d+$/, "");
      if(id === "squelette"){ o.material = boneMat; }
      else if(mats[id]){ o.material = mats[id]; o.userData.id = id; anchors[id] = anchorOf(o.geometry, analysis.muscles[id].side === "b"); (meshesById[id] = meshesById[id] || []).push(o); }
      else { o.material = otherMat; }
      body.add(o);
      geos.push(g); bases.push(g.attributes.position.array.slice());
      if(id !== "squelette"){ const r = new THREE.Mesh(o.geometry, mirrorMat); r.renderOrder = 1; mirror.add(r); }
    }
    try { morph = makeMorph(bases); if(prop) setProportions(prop, false); } catch(e){ console.error(e); morph = null; }
    ready = true; revealing = true; U.uReveal.value = -.2;
    loadEl.classList.add("done"); setTimeout(() => loadEl.remove(), 500);
    select(null); if(mode === "mesures") relabel(); wake();
  }, ev => { if(ev.total) loadEl.querySelector("b").style.width = Math.round(ev.loaded / ev.total * 100) + "%"; },
  err => { console.error(err); loadEl.querySelector("span").textContent = "Impossible de charger le corps"; });

  return {
    select, clear(){ select(null); },
    showSide(back){ const want = back ? Math.PI : 0; rotTarget = want + Math.round((rotTarget - want)/(Math.PI*2))*Math.PI*2; idle = -4; wake(); },
    reset, setProportions, setMode, get rings(){ return rings; },
    get ready(){ return ready; },
    _anchors: anchors,
    _still(a, scan){ revealing = false; U.uReveal.value = 2.1; U.uScan.value = scan ?? -1; rotTarget = rotY = a; zoom = zoomT; el = elT; pan.copy(panT); idle = -1e9; vel = 0; body.rotation.y = a; mirror.rotation.y = a; placeCamera(); body.updateMatrixWorld(); mirror.updateMatrixWorld(); renderer.render(scene, camera); if(ready) placeLabels(); }
  };
}

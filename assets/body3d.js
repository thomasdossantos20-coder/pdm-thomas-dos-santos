/* PDM — corps 3D anatomique (modèle Z-Anatomy préparé dans Blender, chargé en glTF) */
import * as THREE from "./vendor/three.module.min.js";
import { GLTFLoader } from "./vendor/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "./vendor/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "./vendor/environments/RoomEnvironment.js";

const MODEL = "assets/models/corps.glb?v=38";
/* rouge musculaire : terne quand le muscle n'a pas progressé, vif et chaud quand il monte */
const LOW = new THREE.Color("#4A3533"), MID = new THREE.Color("#8E2620"), HIGH = new THREE.Color("#FF7424"), OFF = new THREE.Color("#2E2A30");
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
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
  scene.environmentIntensity = .55;
  const camera = new THREE.PerspectiveCamera(26, 1, .05, 50);
  const target = new THREE.Vector3(0, .9, 0);

  const key = new THREE.DirectionalLight(0xFFE6CC, 2.4); key.position.set(1.4, 2.6, 2.6); scene.add(key);
  const fill = new THREE.DirectionalLight(0xA9B8FF, .6); fill.position.set(-2, 1.2, 1.6); scene.add(fill);
  const rim = new THREE.DirectionalLight(0x8FB0FF, 2.4); rim.position.set(-1.6, 2, -2.6); scene.add(rim);
  const rim2 = new THREE.DirectionalLight(0xFF8A1F, 1.6); rim2.position.set(2, .8, -2.2); scene.add(rim2);

  /* sol façon scanner */
  const fc = document.createElement("canvas"); fc.width = fc.height = 512;
  const fx = fc.getContext("2d");
  const grd = fx.createRadialGradient(256,256,0,256,256,256);
  grd.addColorStop(0, "rgba(255,178,77,.5)"); grd.addColorStop(.25, "rgba(255,138,31,.14)"); grd.addColorStop(1, "rgba(255,138,31,0)");
  fx.fillStyle = grd; fx.fillRect(0,0,512,512);
  fx.strokeStyle = "rgba(255,210,160,.28)"; fx.lineWidth = 2;
  [70,130,190,240].forEach((r,i) => { fx.setLineDash(i % 2 ? [6,10] : []); fx.beginPath(); fx.arc(256,256,r,0,Math.PI*2); fx.stroke(); });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), new THREE.MeshBasicMaterial({ map:new THREE.CanvasTexture(fc), transparent:true, depthWrite:false }));
  floor.rotation.x = -Math.PI/2; floor.position.y = .003; scene.add(floor);

  const body = new THREE.Group(); scene.add(body);
  const mats = {}, anchors = {};
  for(const o of analysis.list){
    const col = levelColor(o);
    mats[o.id] = new THREE.MeshPhysicalMaterial({ color:col, roughness:.42, metalness:0, clearcoat:.35, clearcoatRoughness:.5, sheen:.4, sheenColor:new THREE.Color("#FFB08A"), emissive:col.clone().multiplyScalar(.06) });
  }
  const otherMat = new THREE.MeshPhysicalMaterial({ color:"#3A2426", roughness:.5, clearcoat:.2, clearcoatRoughness:.6 });
  const boneMat = new THREE.MeshStandardMaterial({ color:"#D8CDB8", roughness:.7 });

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

  function setLabels(ids){
    labelsEl.innerHTML = ids.filter(id => id && anchors[id]).map(id => {
      const o = analysis.muscles[id];
      return `<div class="hud-tag" data-id="${id}"><i></i><span><b>${o.name.toUpperCase()}</b> ${o.trained ? "V" + o.version.toFixed(1) : "—"}${o.delta > 0 ? ` <em>▲${o.delta.toFixed(1)}</em>` : ""}</span></div>`;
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
        else { lastTap = now; const id = pick(e.clientX, e.clientY); if(id) select(id, false, true); }
      }
      gesture = null;
    }
  }
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", e => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * .0015), e.clientX, e.clientY); }, { passive:false });
  canvas.addEventListener("gesturestart", e => e.preventDefault());

  function paint(){
    for(const [k, m] of Object.entries(mats)){
      const col = levelColor(analysis.muscles[k]), on = !selected || k === selected;
      m.color.copy(on ? col : col.clone().lerp(new THREE.Color("#120E12"), .9)); m.sheen = on ? .4 : 0; m.clearcoat = on ? .35 : .05;
      m.emissive.copy(col).multiplyScalar(k === selected ? .45 : on ? .06 : 0);
    }
    otherMat.color.set(selected ? "#1E1517" : "#3A2426");
    boneMat.color.set(selected ? "#6E675C" : "#D8CDB8");
  }
  function defaultLabels(){
    const tr = analysis.list.filter(o => o.trained && anchors[o.id]);
    const best = [...tr].sort((a,b) => b.version - a.version)[0];
    const weak = best && tr.filter(o => o.id !== best.id && o.side === best.side && Math.abs(anchors[o.id].y - anchors[best.id].y) > .25).sort((a,b) => a.version - b.version)[0];
    return [best && best.id, weak && weak.id];
  }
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
    setLabels(id ? [id] : defaultLabels());
    idle = 0; wake();
    if(opts.onSelect && id) opts.onSelect(id);
  }

  /* ---------- boucle ---------- */
  let running = false, visible = true, t0 = performance.now(), baseDist = 4;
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
    if(back !== lastBack){ lastBack = back; host.querySelectorAll(".body-ctrl button").forEach(b => b.setAttribute("aria-pressed", String((b.dataset.side === "b") === back))); }
    const placed = [];
    for(const el of labelsEl.children){
      const id = el.dataset.id, a = anchors[id]; if(!a) continue;
      const facing = (analysis.muscles[id].side === "b") === back;
      tmp.copy(a).applyMatrix4(body.matrixWorld).project(camera);
      let x = (tmp.x * .5 + .5) * w, y = (-tmp.y * .5 + .5) * h;
      const right = x > w/2;
      for(const py of placed) if(Math.abs(py - y) < 26) y = py + (y >= py ? 26 : -26);
      placed.push(y);
      const sw = (el.querySelector("span")?.offsetWidth || 0) + 34;
      if(right && x + sw > w - 12) x = w - 12 - sw;
      if(!right && x - sw < 12) x = 12 + sw;
      el.style.transform = `translate(${x}px, ${y}px)`;
      el.classList.toggle("left", !right);
      el.classList.toggle("hidden", !facing || Math.abs(tmp.x) > .98 || Math.abs(tmp.y) > .98);
    }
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
    body.rotation.y = rotY;
    if(selected){ pulse += dt; const col = levelColor(analysis.muscles[selected]); mats[selected].emissive.copy(col).multiplyScalar(.3 + Math.sin(pulse*4)*.18); }
    body.updateMatrixWorld();
    renderer.render(scene, camera);
    if(ready) placeLabels();
    const moving = dragging || Math.abs(rotTarget - rotY) > .0008 || Math.abs(zoomT - zoom) > .002 || Math.abs(elT - el) > .001 || pan.distanceTo(panT) > .0005 || Math.abs(vel) > .0005 || selected || (!RM && idle > 2.5 && zoomT <= 1.02);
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
      if(id === "squelette") o.material = boneMat;
      else if(mats[id]){ o.material = mats[id]; o.userData.id = id; anchors[id] = anchorOf(o.geometry, analysis.muscles[id].side === "b"); }
      else o.material = otherMat;
      body.add(o);
    }
    ready = true; loadEl.classList.add("done"); setTimeout(() => loadEl.remove(), 500);
    select(null);
  }, ev => { if(ev.total) loadEl.querySelector("b").style.width = Math.round(ev.loaded / ev.total * 100) + "%"; },
  err => { console.error(err); loadEl.querySelector("span").textContent = "Impossible de charger le corps"; });

  return {
    select, clear(){ select(null); },
    showSide(back){ const want = back ? Math.PI : 0; rotTarget = want + Math.round((rotTarget - want)/(Math.PI*2))*Math.PI*2; idle = -4; wake(); },
    reset,
    get ready(){ return ready; },
    _still(a){ rotTarget = rotY = a; zoom = zoomT; el = elT; pan.copy(panT); idle = -1e9; vel = 0; body.rotation.y = a; placeCamera(); body.updateMatrixWorld(); renderer.render(scene, camera); if(ready) placeLabels(); }
  };
}

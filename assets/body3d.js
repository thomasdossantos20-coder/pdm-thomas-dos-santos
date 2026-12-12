/* PDM — corps 3D procédural (Three.js) : peau rayons X, squelette au trait, muscles cliquables */
import * as THREE from "./vendor/three.module.min.js";

const COLD = new THREE.Color("#3B4A7A"), MID = new THREE.Color("#C9302A"), HOT = new THREE.Color("#FFB24D"), OFF = new THREE.Color("#2A3150");
function levelColor(o){
  if(!o.trained) return OFF.clone();
  const t = Math.max(0, Math.min(1, (o.version - 1) / 1));
  return t < .5 ? COLD.clone().lerp(MID, t*2) : MID.clone().lerp(HOT, (t-.5)*2);
}

/* sphère déformée : rayons, effilement haut/bas, courbure avant */
function blob(r, o = {}){
  const g = new THREE.SphereGeometry(1, 28, 20);
  const p = g.attributes.position, v = new THREE.Vector3();
  const tTop = o.top ?? 1, tBot = o.bot ?? 1, bend = o.bend ?? 0, flatBack = o.flatBack ?? 0;
  for(let i = 0; i < p.count; i++){
    v.fromBufferAttribute(p, i);
    const t = (v.y + 1) / 2;                       // 0 bas → 1 haut
    const k = tBot + (tTop - tBot) * t;
    v.x *= r[0] * k; v.z *= r[2] * k; v.y *= r[1];
    if(flatBack && v.z < 0) v.z *= (1 - flatBack);
    v.z += bend * (1 - (v.y / r[1]) ** 2) * r[2];
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/* membre : capsule entre deux points */
function limb(a, b, ra, rb){
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(rb, ra, len, 18, 1, false);
  const cap1 = new THREE.SphereGeometry(ra, 18, 12); cap1.translate(0, -len/2, 0);
  const cap2 = new THREE.SphereGeometry(rb, 18, 12); cap2.translate(0, len/2, 0);
  const m = new THREE.Group();
  [g, cap1, cap2].forEach(x => m.add(new THREE.Mesh(x)));
  m.position.copy(a).add(b).multiplyScalar(.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), b.clone().sub(a).normalize());
  return m;
}

const V = (x,y,z=0) => new THREE.Vector3(x,y,z);

export function mountBody(host, analysis, opts = {}){
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canvas = document.createElement("canvas");
  canvas.className = "body-canvas";
  canvas.setAttribute("aria-hidden", "true");
  host.prepend(canvas);
  const labelsEl = host.querySelector(".body-labels");

  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:true, powerPreference:"high-performance" }); }
  catch(e){ canvas.remove(); host.classList.add("no-gl"); return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, .1, 50);
  const target = V(0, .93, 0);

  /* lumières : clé chaude, contre-jour froid pour le liseré */
  scene.add(new THREE.HemisphereLight(0xBFC8FF, 0x140C08, .7));
  const key = new THREE.DirectionalLight(0xFFE2C0, 2.2); key.position.set(1.6, 2.6, 2.4); scene.add(key);
  const rim = new THREE.DirectionalLight(0x7FA0FF, 2.6); rim.position.set(-1.8, 1.8, -2.6); scene.add(rim);
  const rim2 = new THREE.DirectionalLight(0xFF8A1F, 1.2); rim2.position.set(2, .6, -2); scene.add(rim2);

  /* sol : halo + anneaux, façon scanner */
  const fc = document.createElement("canvas"); fc.width = fc.height = 512;
  const fx = fc.getContext("2d");
  const grd = fx.createRadialGradient(256,256,0,256,256,256);
  grd.addColorStop(0, "rgba(255,178,77,.55)"); grd.addColorStop(.25, "rgba(255,138,31,.16)"); grd.addColorStop(1, "rgba(255,138,31,0)");
  fx.fillStyle = grd; fx.fillRect(0,0,512,512);
  fx.strokeStyle = "rgba(255,210,160,.28)"; fx.lineWidth = 2;
  [70,130,190,240].forEach((r,i) => { fx.setLineDash(i % 2 ? [6,10] : []); fx.beginPath(); fx.arc(256,256,r,0,Math.PI*2); fx.stroke(); });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), new THREE.MeshBasicMaterial({ map:new THREE.CanvasTexture(fc), transparent:true, depthWrite:false }));
  floor.rotation.x = -Math.PI/2; floor.position.y = .002; scene.add(floor);

  const body = new THREE.Group(); scene.add(body);

  /* ---------- peau rayons X (fresnel) ---------- */
  const xray = new THREE.ShaderMaterial({
    uniforms:{ c:{ value:new THREE.Color("#9FB4FF") }, p:{ value:2.6 }, a:{ value:.42 } },
    vertexShader:`varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader:`uniform vec3 c; uniform float p; uniform float a; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.-abs(dot(vN,vV)), p); gl_FragColor = vec4(c*(.25+f*1.4), f*a+.03); }`,
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.FrontSide
  });
  const skin = new THREE.Group(); body.add(skin);
  const inner = new THREE.MeshBasicMaterial({ color:0x0E1430 });
  const addSkin = (obj) => {
    const core = obj.clone(true);
    core.traverse(o => { if(o.isMesh){ o.material = inner; o.renderOrder = 1; } });
    if(obj.isGroup) core.scale.set(.66, .97, .66); else { core.scale.x *= .78; core.scale.z *= .72; core.scale.y *= .985; }
    skin.add(core);
    obj.traverse(o => { if(o.isMesh){ o.material = xray; o.renderOrder = 5; } }); skin.add(obj);
  };

  // tronc (profil tourné)
  const prof = [[0,.84],[.14,.86],[.172,.93],[.165,1.0],[.148,1.07],[.152,1.16],[.17,1.27],[.185,1.37],[.19,1.45],[.165,1.51],[.08,1.555],[0,1.56]].map(([r,y]) => new THREE.Vector2(r,y));
  const torso = new THREE.Mesh(new THREE.LatheGeometry(prof, 40)); torso.scale.z = .62; addSkin(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24)); head.scale.set(.088, .118, .102); head.position.set(0, 1.715, .005); addSkin(head);
  addSkin(limb(V(0,1.53,-.005), V(0,1.64,.005), .052, .048));
  const J = s => ({
    sh:V(s*.2,1.475,0), el:V(s*.295,1.18,-.01), wr:V(s*.365,.93,.01),
    hip:V(s*.09,.9,0), kn:V(s*.105,.5,0), an:V(s*.11,.085,-.01)
  });
  for(const s of [-1,1]){
    const j = J(s);
    addSkin(limb(j.sh, j.el, .05, .042));
    addSkin(limb(j.el, j.wr, .04, .03));
    const hand = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 14)); hand.scale.set(.028, .075, .045);
    hand.position.copy(j.wr).add(V(s*.018,-.07,0)); hand.rotation.z = s*.25; addSkin(hand);
    addSkin(limb(j.hip, j.kn, .078, .052));
    addSkin(limb(j.kn, j.an, .05, .033));
    const foot = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12)); foot.scale.set(.04, .03, .11);
    foot.position.set(s*.115, .03, .045); addSkin(foot);
  }

  /* ---------- squelette au trait ---------- */
  const bonePts = [];
  const seg = (a,b) => bonePts.push(a.clone(), b.clone());
  for(let y = .92; y < 1.52; y += .045) seg(V(0,y,-.06), V(0,y+.03,-.06));         // colonne
  for(let i = 0; i < 7; i++){                                                     // côtes
    const y = 1.44 - i*.045, rx = .135 + Math.sin(i/6*Math.PI)*.02, rz = .085;
    const pts = []; for(let k = 0; k <= 24; k++){ const a = -Math.PI*.92 + k/24*Math.PI*1.84; pts.push(V(Math.sin(a)*rx, y - Math.cos(a)*.012, -Math.cos(a)*rz)); }
    for(let k = 0; k < pts.length-1; k++) seg(pts[k], pts[k+1]);
  }
  for(const s of [-1,1]){
    const j = J(s);
    seg(V(s*.02,1.505,.06), j.sh); seg(j.sh, j.el); seg(j.el, j.wr); seg(j.el.clone().add(V(0,0,.015)), j.wr.clone().add(V(0,0,.015)));
    seg(V(s*.05,.98,0), V(s*.15,.95,.0)); seg(V(s*.15,.95,0), j.hip); seg(V(s*.05,.98,0), V(s*.03,.88,.03));
    seg(j.hip, j.kn); seg(j.kn, j.an); seg(j.kn.clone().add(V(s*.02,0,0)), j.an.clone().add(V(s*.02,0,0)));
  }
  const bones = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(bonePts),
    new THREE.LineBasicMaterial({ color:0xE8EEFF, transparent:true, opacity:.16, depthWrite:false, depthTest:false }));
  bones.renderOrder = 9; body.add(bones);

  /* ---------- muscles ---------- */
  const meshes = [], byId = {};
  const mats = {};
  const fib = document.createElement("canvas"); fib.width = 256; fib.height = 64;
  const fg = fib.getContext("2d"); fg.fillStyle = "#808080"; fg.fillRect(0,0,256,64);
  for(let i = 0; i < 256; i += 2){ const l = 90 + Math.random()*90; fg.fillStyle = `rgb(${l},${l},${l})`; fg.fillRect(i, 0, 1 + Math.random()*1.5, 64); }
  const fibTex = new THREE.CanvasTexture(fib); fibTex.wrapS = fibTex.wrapT = THREE.RepeatWrapping; fibTex.repeat.set(3, 1);
  for(const o of analysis.list){
    const col = levelColor(o);
    mats[o.id] = new THREE.MeshStandardMaterial({ color:col, roughness:.5, metalness:.06, bumpMap:fibTex, bumpScale:1.6, emissive:col.clone().multiplyScalar(.18) });
    byId[o.id] = [];
  }
  function M(id, geo, pos, rot = [0,0,0]){
    const m = new THREE.Mesh(geo, mats[id]);
    m.position.copy(pos); m.rotation.set(...rot); m.userData.id = id;
    body.add(m); meshes.push(m); byId[id].push(m);
    return m;
  }
  for(const s of [-1,1]){
    // pectoraux : plaque large qui épouse le thorax
    M("pecs", blob([.092,.066,.026], { top:1.12, bot:.78, flatBack:.7 }), V(s*.084,1.39,.092), [-.18, s*.38, s*-.18]);
    // épaules (deltoïde) : capuchon
    M("epaules", blob([.058,.082,.06], { top:1.12, bot:.5, flatBack:.2 }), V(s*.2,1.455,0), [0, 0, s*.3]);
    // biceps / triceps
    M("biceps", blob([.036,.094,.034], { top:.8, bot:.7, bend:.25 }), V(s*.252,1.32,.024), [0,0,s*.32]);
    M("triceps", blob([.04,.11,.034], { top:1.05, bot:.65 }), V(s*.25,1.335,-.027), [0,0,s*.32]);
    // avant-bras
    M("avantbras", blob([.038,.115,.033], { top:1.1, bot:.55 }), V(s*.326,1.075,.006), [0,0,s*.27]);
    // obliques (sur le flanc)
    M("obliques", blob([.026,.09,.05], { top:.95, bot:.9 }), V(s*.128,1.12,.025), [0, s*.95, s*.05]);
    // abdos : plaquettes
    for(let r = 0; r < 3; r++) M("abdos", blob([.032,.034,.013], { flatBack:.6 }), V(s*.034, 1.25 - r*.072, .09 - r*.003), [-.08,s*.12,0]);
    M("abdos", blob([.034,.05,.012], { top:1, bot:.6, flatBack:.6 }), V(s*.032, 1.005, .085), [-.15,s*.12,0]);
    // dorsaux : ailes
    M("dorsaux", blob([.078,.16,.024], { top:1.2, bot:.35, flatBack:.7 }), V(s*.112,1.27,-.063), [.08, s*-.52, s*.22]);
    // trapèzes (haut) et lombaires
    M("trapezes", blob([.075,.032,.032], { top:.75, flatBack:.3 }), V(s*.075,1.52,-.03), [0, 0, s*-.38]);
    M("lombaires", blob([.026,.11,.018], { flatBack:.5 }), V(s*.033,1.06,-.08), [.12,0,0]);
    // fessiers
    M("fessiers", blob([.084,.088,.045], { top:.9, bot:.95, flatBack:.5 }), V(s*.076,.9,-.07), [.05,s*-.15,0]);
    // quadriceps : droit, vaste externe, vaste interne
    M("quadriceps", blob([.042,.175,.036], { top:1, bot:.55, bend:.3 }), V(s*.098,.71,.04), [.05,0,s*.05]);
    M("quadriceps", blob([.04,.165,.042], { top:1, bot:.65 }), V(s*.136,.69,.008), [0,s*.4,s*.06]);
    M("quadriceps", blob([.038,.072,.034], { top:.7, bot:1 }), V(s*.07,.59,.03), [0,0,s*-.1]);
    // adducteurs
    M("adducteurs", blob([.034,.12,.04], { top:1.15, bot:.45 }), V(s*.052,.76,.002), [0,0,s*-.2]);
    // ischios
    M("ischios", blob([.05,.17,.038], { top:1, bot:.6, flatBack:.3 }), V(s*.1,.69,-.04), [0,0,s*.05]);
    // mollets (jumeaux)
    M("mollets", blob([.028,.1,.036], { top:1.15, bot:.4 }), V(s*.124,.355,-.026), [0,0,s*.04]);
    M("mollets", blob([.028,.095,.036], { top:1.15, bot:.4 }), V(s*.092,.36,-.026), [0,0,s*-.02]);
  }
  M("trapezes", blob([.07,.13,.018], { top:1.15, bot:.3, flatBack:.7 }), V(0,1.4,-.085), [.06,0,0]);

  /* repères des étiquettes */
  const anchors = {
    pecs:V(.09,1.4,.12), epaules:V(.24,1.48,.02), biceps:V(.27,1.31,.065), triceps:V(.27,1.33,-.07),
    avantbras:V(.34,1.06,.04), abdos:V(.035,1.18,.11), obliques:V(.14,1.12,.07), dorsaux:V(.14,1.27,-.1),
    trapezes:V(0,1.42,-.11), lombaires:V(.04,1.06,-.1), fessiers:V(.08,.92,-.13), quadriceps:V(.12,.7,.09),
    ischios:V(.11,.68,-.09), adducteurs:V(.05,.78,.045), mollets:V(.12,.36,-.07)
  };

  /* ---------- étiquettes HUD ---------- */
  let labelIds = [];
  function setLabels(ids){
    labelIds = ids.filter(Boolean);
    labelsEl.innerHTML = labelIds.map(id => {
      const o = analysis.muscles[id];
      return `<div class="hud-tag" data-id="${id}"><i></i><span><b>${o.name.toUpperCase()}</b> ${o.trained ? "V" + o.version.toFixed(1) : "—"}${o.delta > 0 ? ` <em>▲${o.delta.toFixed(1)}</em>` : ""}</span></div>`;
    }).join("");
  }

  /* ---------- interaction ---------- */
  let rotY = 0, rotTarget = 0, vel = 0, dragging = false, lastX = 0, downX = 0, downY = 0, idle = 0;
  let selected = null, pulse = 0, needs = true;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pick(cx, cy){
    const r = canvas.getBoundingClientRect();
    ndc.set(((cx - r.left)/r.width)*2-1, -((cy - r.top)/r.height)*2+1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(meshes, false)[0];
    return hit ? hit.object.userData.id : null;
  }
  canvas.addEventListener("pointerdown", e => { dragging = true; lastX = downX = e.clientX; downY = e.clientY; vel = 0; idle = 0; canvas.setPointerCapture(e.pointerId); wake(); });
  canvas.addEventListener("pointermove", e => {
    if(!dragging) return;
    const dx = e.clientX - lastX; lastX = e.clientX;
    rotTarget += dx * .011; vel = dx * .011; wake();
  });
  canvas.addEventListener("pointerup", e => {
    dragging = false;
    if(Math.abs(e.clientX - downX) < 7 && Math.abs(e.clientY - downY) < 7){ const id = pick(e.clientX, e.clientY); if(id) select(id, false); }
  });
  canvas.addEventListener("pointercancel", () => dragging = false);

  function select(id, turn = true){
    selected = id; pulse = 0;
    for(const [k, m] of Object.entries(mats)){
      const o = analysis.muscles[k], col = levelColor(o);
      const on = !id || k === id;
      m.color.copy(on ? col : col.clone().lerp(new THREE.Color("#141B38"), .6));
      m.emissive.copy(col).multiplyScalar(k === id ? .5 : on ? .18 : .03);
    }
    if(id && turn){
      const back = analysis.muscles[id].side === "b";
      const want = back ? Math.PI : 0;
      const k = Math.round((rotTarget - want) / (Math.PI*2));
      rotTarget = want + k * Math.PI * 2;
    }
    const best = analysis.list.filter(o => o.trained).sort((a,b) => b.version - a.version)[0];
    const weak = best && analysis.list.filter(o => o.trained && o.id !== best.id && o.side === best.side && Math.abs(anchors[o.id].y - anchors[best.id].y) > .25).sort((a,b) => a.version - b.version)[0];
    setLabels(id ? [id] : [best && best.id, weak && weak.id]);
    idle = 0; wake();
    if(opts.onSelect && id) opts.onSelect(id);
  }

  /* ---------- boucle ---------- */
  let running = false, visible = true, t0 = performance.now();
  function size(){
    const w = host.clientWidth, h = host.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const dist = Math.max(4.3, 4.3 * (.62 / camera.aspect) * .92);
    camera.position.set(0, 1.08, dist);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    needs = true; wake();
  }
  const tmp = new THREE.Vector3();
  let lastBack = null;
  function placeLabels(){
    const w = host.clientWidth, h = host.clientHeight;
    const back = Math.cos(rotY) < 0;
    if(back !== lastBack){ lastBack = back; host.querySelectorAll(".body-ctrl button").forEach(b => b.setAttribute("aria-pressed", String((b.dataset.side === "b") === back))); }
    const placed = [];
    for(const el of labelsEl.children){
      const id = el.dataset.id, a = anchors[id];
      const side = a.x >= 0 ? 1 : -1;
      // côté de l'étiquette : la moitié du corps la plus visible
      tmp.copy(a); tmp.applyMatrix4(body.matrixWorld);
      const facing = (analysis.muscles[id].side === "b") === (Math.cos(rotY) < 0);
      tmp.project(camera);
      let x = (tmp.x * .5 + .5) * w, y = (-tmp.y * .5 + .5) * h;
      const right = x > w/2;
      for(const py of placed) if(Math.abs(py - y) < 26) y = py + (y >= py ? 26 : -26);
      placed.push(y);
      const span = el.querySelector("span"), sw = span ? span.offsetWidth + 34 : 0;
      if(right && x + sw > w - 12) x = w - 12 - sw;
      if(!right && x - sw < 12) x = 12 + sw;
      el.style.transform = `translate(${x}px, ${y}px)`;
      el.classList.toggle("left", !right);
      el.classList.toggle("hidden", !facing);
    }
  }
  function frame(now){
    const dt = Math.min(.05, (now - t0) / 1000); t0 = now;
    idle += dt;
    if(!dragging){
      if(!RM && !selected && idle > 2.5) rotTarget += dt * .32;
      if(Math.abs(vel) > .0005){ rotTarget += vel; vel *= .9; }
    }
    rotY += (rotTarget - rotY) * Math.min(1, dt * 7);
    body.rotation.y = rotY;
    if(selected){
      pulse += dt;
      const m = mats[selected], col = levelColor(analysis.muscles[selected]);
      m.emissive.copy(col).multiplyScalar(.35 + Math.sin(pulse*4)*.2);
    }
    body.updateMatrixWorld();
    renderer.render(scene, camera);
    placeLabels();
    const moving = dragging || Math.abs(rotTarget - rotY) > .0008 || Math.abs(vel) > .0005 || selected || (!RM && idle > 2.5);
    if(visible && (moving || needs)){ needs = false; requestAnimationFrame(frame); } else running = false;
  }
  function wake(){ if(!running && visible){ running = true; t0 = performance.now(); requestAnimationFrame(frame); } }

  new ResizeObserver(size).observe(host);
  new IntersectionObserver(es => { visible = es[0].isIntersecting; if(visible) wake(); }).observe(host);
  document.addEventListener("visibilitychange", () => { visible = !document.hidden; if(visible) wake(); });
  size(); select(null);

  return {
    select, clear(){ select(null); },
    showSide(back){ const want = back ? Math.PI : 0; rotTarget = want + Math.round((rotTarget - want)/(Math.PI*2))*Math.PI*2; idle = -4; wake(); },
    /* pour les captures : rendu figé à un angle */
    _still(a){ rotTarget = rotY = a; idle = -1e9; vel = 0; body.rotation.y = a; body.updateMatrixWorld(); renderer.render(scene, camera); placeLabels(); }
  };
}

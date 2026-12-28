/* PDM — met le modèle anatomique aux vraies proportions.
   Chaque segment est élargi ou affiné autour de son axe jusqu'à ce que son tour (muscle + peau) vaille la mesure. */
const MODEL_H = 1.7053;
/* hauteur de la coupe (modèle brut), segment, épaisseur peau + gras en cm */
export const CUTS = {
  brasf:{ y:1.17, seg:"arm", skin:.35 }, avantbras:{ y:1.0, seg:"arm", skin:.25 },
  epaules:{ y:1.33, seg:"all", skin:.4 }, poitrine:{ y:1.235, seg:"torso", skin:.5 }, ventre:{ y:1.02, seg:"torso", skin:.8 },
  hanches:{ y:.85, seg:"torso", skin:1 }, cuisse:{ y:.62, seg:"leg", skin:.6 }, mollet:{ y:.38, seg:"leg", skin:.35 }, cou:{ y:1.5, seg:"torso", skin:.3 }
};
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x-a)/(b-a))); return t*t*(3-2*t); };
/* frontière torse / bras (|x|) et largeur de la transition */
function armW(x, y){
  if(y > 1.47 || y < .66) return 0;
  const b = y < .95 ? .195 : y < 1.2 ? .195 - (y-.95)/.25*.032 : .163, w = y < 1.2 ? .012 : .012 + (y-1.2)*.16;
  return ss(b-w, b+w, x) * (1 - ss(1.4, 1.47, y));
}
const armAxis = y => { const t = Math.max(0, Math.min(1, (1.38-y)/.6)); return [.198 + t*.078, -.035 + t*.045]; };
function curve(pts){ return y => { if(y <= pts[0][0]) return pts[0][1];
  for(let i = 1; i < pts.length; i++) if(y <= pts[i][0]) return pts[i-1][1] + (pts[i][1]-pts[i-1][1]) * ss(pts[i-1][0], pts[i][0], y);
  return pts[pts.length-1][1]; }; }
export function hull(p){
  p = p.slice().sort((a,b) => a[0]-b[0] || a[1]-b[1]); const cr = (o,a,b) => (a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
  const half = q => { const h = []; for(const c of q){ while(h.length > 1 && cr(h[h.length-2], h[h.length-1], c) <= 0) h.pop(); h.push(c); } h.pop(); return h; };
  return half(p).concat(half(p.reverse()));
}
const perim = h => h.reduce((s,a,i) => { const b = h[(i+1)%h.length]; return s + Math.hypot(a[0]-b[0], a[1]-b[1]); }, 0);

export function makeMorph(bases){            /* bases : tableaux Float32Array des positions d'origine */
  /* axe avant / arrière du torse et des jambes, par tranche */
  const N = 60, zT = new Float32Array(N), zL = new Float32Array(N);
  const zc = (sel, out) => { const lo = new Float32Array(N).fill(9), hi = new Float32Array(N).fill(-9);
    for(const p of bases) for(let i = 0; i < p.length; i += 3){ const x = Math.abs(p[i]), y = p[i+1]; if(!sel(x,y)) continue;
      const k = Math.min(N-1, Math.max(0, Math.floor(y/MODEL_H*N))); lo[k] = Math.min(lo[k], p[i+2]); hi[k] = Math.max(hi[k], p[i+2]); }
    for(let k = 0; k < N; k++) out[k] = hi[k] > -9 ? (lo[k]+hi[k])/2 : 0;
    for(let r = 0; r < 3; r++) for(let k = 1; k < N-1; k++) out[k] = (out[k-1]+2*out[k]+out[k+1])/4; };
  zc((x,y) => armW(x,y) < .1, zT); zc((x,y) => armW(x,y) < .1 && y < .95, zL);
  const zAt = (a, y) => { const f = Math.max(0, Math.min(N-1.001, y/MODEL_H*N-.5)), k = Math.floor(f); return a[k] + (a[k+1]-a[k])*(f-k); };
  const legX = y => .083 + .008 * ss(.5, .85, y);

  function slice(key, warp){
    const c = CUTS[key], pts = [], q = [0,0,0];
    for(const p of bases) for(let i = 0; i < p.length; i += 3){
      const y = p[i+1]; if(Math.abs(y - c.y) > .011) continue; const x = p[i], w = armW(Math.abs(x), y);
      if(c.seg === "arm" && !(x < 0 && w > .5)) continue;
      if(c.seg === "torso" && w > .5) continue;
      if(c.seg === "leg" && !(x < 0 && w < .5)) continue;
      if(warp){ warp(p[i], y, p[i+2], q); pts.push([q[0], q[2]]); } else pts.push([x, p[i+2]]);
    }
    return hull(pts);
  }
  const base = {}; for(const k of Object.keys(CUTS)) base[k] = perim(slice(k)) * 100;      /* cm, modèle brut */

  function warpFor(prop){
    const H = prop.height / 100 / MODEL_H, f = {};
    for(const [k, c] of Object.entries(CUTS)) f[k] = (prop.v[k].cm - 2*Math.PI*c.skin) / (base[k] * H);
    let shF = f.epaules;
    const make = () => {
      const T = curve([[.78,f.hanches],[.86,f.hanches],[1.02,f.ventre],[1.235,f.poitrine],[1.34,(f.poitrine+shF)/2],[1.43,shF],[1.5,f.cou],[1.56,1]]);
      const L = curve([[.04,1],[.12,(1+f.mollet)/2],[.38,f.mollet],[.47,(f.mollet+f.cuisse)/2*.5+.5],[.62,f.cuisse],[.78,f.cuisse],[.86,f.hanches]]);
      const A = curve([[.76,1],[.86,(1+f.avantbras)/2],[1.0,f.avantbras],[1.07,(f.avantbras+f.brasf)/2],[1.17,f.brasf],[1.4,f.brasf]]);
      const push = (shF - 1) * .175;
      return (x0, y, z, out) => {
        const s = x0 < 0 ? -1 : 1, x = Math.abs(x0);
        const wl = 1 - ss(.74, .88, y), wa = armW(x, y);
        const t = T(y), zt = zAt(zT, y); let X = x*t, Z = zt + (z-zt)*t;
        if(wl > 0){ const l = L(y), lx = legX(y), zl = zAt(zL, y); X += (Math.max(Math.min(x,.001), lx + (x-lx)*l) - X)*wl; Z += (zl + (z-zl)*l - Z)*wl; }
        if(wa > 0){ const a = A(y), [ax, az] = armAxis(y); X += (ax + push + (x-ax)*a - X)*wa; Z += (az + (z-az)*a - Z)*wa; }
        out[0] = s*X*H; out[1] = y*H; out[2] = Z*H;
      };
    };
    /* quelques itérations : le tour des épaules dépend aussi des bras, et les axes ne sont pas parfaitement centrés */
    let w = make();
    for(let n = 0; n < 7; n++){
      for(const [k, c] of Object.entries(CUTS)){
        const r = (prop.v[k].cm - 2*Math.PI*c.skin) / (perim(slice(k, w)) * 100), g = Math.max(.9, Math.min(1.1, r));
        if(k === "epaules") shF *= g; else f[k] *= g;
      }
      w = make();
    }
    return w;
  }
  return {
    warpFor,
    apply(warp, targets){ const q = [0,0,0];
      bases.forEach((p, b) => { const o = targets[b]; for(let i = 0; i < p.length; i += 3){ warp(p[i], p[i+1], p[i+2], q); o[i] = q[0]; o[i+1] = q[1]; o[i+2] = q[2]; } }); },
    /* contour du mètre ruban : enveloppe de la coupe, écartée de l'épaisseur de peau */
    ring(key, warp, height){
      const c = CUTS[key], h = slice(key, warp), n = h.length, sk = c.skin/100, pts = [];
      for(let i = 0; i < n; i++){ const a = h[(i+n-1)%n], b = h[i], d = h[(i+1)%n];
        const n1 = Math.atan2(-(b[0]-a[0]), b[1]-a[1]), n2 = Math.atan2(-(d[0]-b[0]), d[1]-b[1]); let dn = n2-n1; while(dn < 0) dn += 2*Math.PI; 
        const m = Math.max(1, Math.ceil(dn/.25)); for(let j = 0; j <= m; j++){ const t = n1 + dn*j/m; pts.push([b[0]+Math.cos(t)*sk, b[1]+Math.sin(t)*sk]); } }
      return { y: c.y * height/100/MODEL_H, pts, cm: perim(pts)*100 };
    }
  };
}

// 3D-Fahrt ueber die Nordschleife. Welt: x = Ost, y = Hoehe, z = Sued (Meter)
import * as T from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';

import { ueberlagerung } from './ueberlagerung.js';
import { baueAuto, umgebung } from './auto.js';

const $ = i => document.getElementById(i);
const SICHT = innerWidth < 700 ? 750 : 1300; // Baeume bis zu dieser Entfernung (m)
const Y0 = 480;                       // Hoehe, die in der Welt null ist
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export async function start(melde) {
  let da = 0;
  const lade = async n => { const r = await (await fetch(n)).json(); melde(++da / 4); return r; };
  const [S, G, F, B] = await Promise.all(['strecke.json', 'gelaende.json', 'fern.json', 'baeume.json'].map(lade));
  const N = S.x.length, DS = 2, LEN = (S.nz.length - 1) * 4;
  const X = S.x.map(v => v / 100), N_ = S.y.map(v => v / 100), H = S.z.map(v => v / 100 - Y0), eL = S.eL.map(v => v / 100), eR = S.eR.map(v => v / 100);

  // ---- Lage auf der Strecke
  const cr = (a, u) => { u = clamp(u, 0, a.length - 1.001); const i = Math.floor(u), f = u - i, p = a[Math.max(0, i - 1)], q = a[i], r = a[i + 1], s = a[Math.min(a.length - 1, i + 2)]; return q + .5 * f * (r - p + f * (2 * p - 5 * q + 4 * r - s + f * (3 * (q - r) + s - p))); };
  const nx = new Float32Array(N), ny = new Float32Array(N);
  for (let i = 0; i < N; i++) { const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1), dx = X[b] - X[a], dy = N_[b] - N_[a], l = Math.hypot(dx, dy); nx[i] = -dy / l; ny[i] = dx / l; }
  const AUS = S.aus;
  const quer = (i, n) => {            // Hoehe ueber der Mittellinie
    const a = eR[i], b = eL[i];
    if (n >= a && n <= b) { const u = clamp((n - a) / (b - a) * 16, 0, 15.999), k = Math.floor(u); return (S.zf[i * 17 + k] * (1 - u + k) + S.zf[i * 17 + k + 1] * (u - k)) / 100; }
    const l = n > b, d = l ? n - b : a - n, z = l ? S.zl : S.zr; let p = 0, zp = S.zf[i * 17 + (l ? 16 : 0)];
    for (let k = 0; k < 4; k++) { const zk = z[i * 4 + k]; if (d <= AUS[k]) return (zp + (zk - zp) * (d - p) / (AUS[k] - p)) / 100; p = AUS[k]; zp = zk; } return zp / 100;
  };
  const punkt = (s, n, h = 0, o = new T.Vector3()) => { const u = clamp(s / DS, 0, N - 1.001), i = Math.floor(u), f = u - i, a = cr(nx, u), b = cr(ny, u); return o.set(cr(X, u) + a * n, cr(H, u) + quer(i, n) * (1 - f) + quer(Math.min(N - 1, i + 1), n) * f + h, -(cr(N_, u) + b * n)); };

  // ---- Buehne
  const box = $('f3'), ren = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); ren.outputColorSpace = T.SRGBColorSpace;
  box.prepend(ren.domElement); ren.domElement.setAttribute('aria-hidden', 'true');
  const sc = new T.Scene(), HIM = 0xc9dcea; sc.background = new T.Color(HIM); sc.fog = new T.Fog(HIM, 250, 3800);
  const cam = new T.PerspectiveCamera(62, 2, .25, 9000);
  sc.add(new T.HemisphereLight(0xf2f7ff, 0x6d7a55, 2.3)); const so = new T.DirectionalLight(0xfff1d6, 1.7); so.position.set(-.6, 1, .45); sc.add(so);
  const himmel = new T.Mesh(new T.SphereGeometry(7000, 24, 12), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, vertexShader: 'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 p;void main(){float h=clamp(p.y*2.2,0.,1.);gl_FragColor=vec4(mix(vec3(.79,.865,.92),vec3(.33,.56,.82),pow(h,.7)),1.);}' })); sc.add(himmel);

  // ---- Texturen aus Rauschen
  const rausch = (w, f) => { const c = document.createElement('canvas'); c.width = c.height = w; const g = c.getContext('2d'), d = g.createImageData(w, w); let r = 7; const z = () => (r = (r * 16807) % 2147483647) / 2147483647; for (let i = 0; i < w * w; i++) { const q = f(z, i % w, i / w | 0); d.data.set([q[0], q[1], q[2], 255], i * 4); } g.putImageData(d, 0, 0); const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
  const tAsph = rausch(256, z => { const v = 176 + (z() - .5) * 60 + (z() > .985 ? 50 : 0); return [v, v, v + 3]; }), tGras = rausch(256, z => { const v = 205 + (z() - .5) * 95; return [v, v, v * .93]; });
  const tCurb = rausch(16, (z, x, y) => y < 8 ? [196, 40, 34] : [240, 238, 232]); tCurb.magFilter = T.NearestFilter;

  const netz = (pos, col, uv, idx, mat) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); if (col) g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); if (uv) g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere(); const m = new T.Mesh(g, mat); m.matrixAutoUpdate = false; return m; };
  const L = o => new T.MeshLambertMaterial(o), lin = v => Math.pow(v / 255, 2.2);
  const mAs = L({ map: tAsph, vertexColors: true }), mGr = L({ map: tGras, vertexColors: true, side: T.DoubleSide }), mWe = L({ color: 0xf5f5f0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), mCu = L({ map: tCurb, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const v = new T.Vector3(), P = (i, n, h) => { v.set(X[i] + nx[i] * n, H[i] + quer(i, n) + h, -(N_[i] + ny[i] * n)); return [v.x, v.y, v.z]; };
  const band = (a, b, spalten, mat, farb, hoehe, uvf) => {  // Streifen mit den Spalten n(i)
    const pos = [], col = farb ? [] : null, uv = uvf ? [] : null, idx = [], m = spalten.length;
    for (let i = a; i <= b; i++) for (let k = 0; k < m; k++) { const n = spalten[k](i); pos.push(...P(i, n, typeof hoehe === 'function' ? hoehe(k) : hoehe)); if (col) col.push(...farb(i, k)); if (uv) uv.push(...uvf(i, n, k)); }
    for (let i = 0; i < b - a; i++) for (let k = 0; k < m - 1; k++) { const p = i * m + k; idx.push(p, p + m, p + 1, p + 1, p + m, p + m + 1); }
    return netz(pos, col, uv, idx, mat);
  };
  const gLinie = new T.Group(), gDu = new T.Group(), gBe = new T.Group(), gRa = new T.Group(); sc.add(gLinie, gDu, gBe, gRa); gRa.visible = false;
  // Fahrlinien: Gas = volle Fahrerfarbe, Bremsen = rot, Rollen = gelb, beides mit duennem Kern in der Fahrerfarbe; unsicher = blasser
  const uPx = { value: .001 }, uF = { value: 1 }, uB = { value: 1 };
  const linMat = (farbe, halb, min, off) => new T.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: off, polygonOffsetUnits: off, side: T.DoubleSide, uniforms: { c: { value: new T.Color(farbe) }, rot: { value: new T.Color(0xff2d20) }, gelb: { value: new T.Color(0xffc21a) }, halb: { value: halb }, mi: { value: min }, px: uPx, uF, uB },
    vertexShader: 'attribute vec3 quer;attribute float seite,art,unsi;uniform float halb,mi,px,uF;varying float vS,vU;flat varying float vB;void main(){vec4 m=modelViewMatrix*vec4(position,1.);float w=max(halb,.5*mi*uF*-m.z*px);vS=seite;vB=art;vU=unsi;gl_Position=projectionMatrix*modelViewMatrix*vec4(position+quer*seite*w,1.);}',
    fragmentShader: 'uniform vec3 c,rot,gelb;uniform float uB;varying float vS,vU;flat varying float vB;void main(){float a=abs(vS),w=min(.5,fwidth(vS));vec3 f=c;if(uB>.5&&vB>.5)f=mix(c,vB<1.5?rot:gelb,mix(1.,smoothstep(.36-w*.6,.36+w*.6,a),smoothstep(.40,.24,w)));f*=mix(1.,.35,smoothstep(.80,.96,a));gl_FragColor=vec4(f,mix(1.,.45,vU));\n#include <colorspace_fragment>\n}' });
  const mRa = new T.MeshBasicMaterial({ color: 0xffe21a, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, depthWrite: false, side: T.DoubleSide });
  const nB = S.nb.map(q => q / 100), nZ = S.nz.map(q => q / 100), nD = S.nd.map(q => q / 100), aZ = S.az.map(q => q / 100), CH = 80;
  const uvm = (i, n) => [n / 3, i * DS / 3];
  const LIN = [{ g: gLinie, n: nZ, p: S.pz, h: .03, ab: 0, m: linMat(0x1686ff, .105, 4.6, -4) }, { g: gBe, n: S.nb.map(q => q / 100), p: S.pb, u: S.unb, h: .04, ab: 0, m: linMat(0xb23cff, .105, 4.6, -6) }, { g: gDu, n: nD, p: S.pd, h: .05, ab: 0, m: linMat(0xffffff, .08, 3.6, -8) }];
  // 0 Gas, 1 bremsen, 2 rollen; Schnipsel unter 12 m (Schaltpausen) zaehlen nicht
  const arten = p => { const a = p.map(v => v < 0 ? 1 : v > 0 ? 0 : 2); for (let i = 0, j; i < a.length; i = j) { j = i; while (j < a.length && a[j] === a[i]) j++; if (j - i < 3 && i > 0) for (let k = i; k < j; k++) a[k] = a[i - 1]; } return a; };
  for (const q of LIN) q.b = arten(q.p);
  const linie = (a, b, q) => { const pos = [], qu = [], se = [], br = [], un = [], idx = [], A = new T.Vector3(), B = new T.Vector3(); for (let i = a; i <= b; i++) { const n = cr(q.n, i / 2), k = clamp(Math.round(i / 2), 0, q.p.length - 1), p = P(i, n, q.h); A.set(...P(i, n + .7, q.h)); B.set(...P(i, n - .7, q.h)); A.sub(B).normalize(); for (const s of [1, -1]) { pos.push(...p); qu.push(A.x, A.y, A.z); se.push(s); br.push(q.b[k]); un.push(q.u ? q.u[k] : 0); } const o = (i - a) * 2; if (i < b) idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
    const g = new T.BufferGeometry(), f = (n, v, z) => g.setAttribute(n, new T.Float32BufferAttribute(v, z)); f('position', pos, 3); f('quer', qu, 3); f('seite', se, 1); f('art', br, 1); f('unsi', un, 1); g.setIndex(idx); g.computeBoundingSphere(); const m = new T.Mesh(g, q.m); m.matrixAutoUpdate = false; return m; };
  for (let a = 0; a < N - 1; a += CH) {
    const b = Math.min(N - 1, a + CH);
    sc.add(band(a, b, [...Array(17).keys()].map(k => i => eR[i] + (eL[i] - eR[i]) * k / 16), mAs, (i, k) => S.beton[i] && (eL[i] - eR[i]) * (1 - k / 16) > .6 && (eL[i] - eR[i]) * (1 - k / 16) < 4.3 ? [.80, .79, .74] : (k > 3 && k < 13 ? [.30, .305, .32] : [.36, .365, .375]), 0, uvm));
    const fl = (c, i, k) => { const q = (i * 4 + Math.max(0, k - 1)) * 3; let a = lin(c[q]) * .6 + .05, b2 = lin(c[q + 1]) * .6 + .075, d = lin(c[q + 2]) * .5 + .025; const h = (a + b2 + d) / 3, m = clamp(h, .13, .26) / h; return [a * m, b2 * m, d * m]; };
    sc.add(band(a, b, [i => eL[i], ...AUS.map(d => i => eL[i] + d)], mGr, (i, k) => fl(S.cl, i, k), 0, uvm));
    sc.add(band(a, b, [...AUS].reverse().map(d => i => eR[i] - d).concat([i => eR[i]]), mGr, (i, k) => fl(S.cr, i, 4 - k), 0, uvm));
    sc.add(band(a, b, [i => eL[i] - .13, i => eL[i]], mWe, null, .012), band(a, b, [i => eR[i], i => eR[i] + .13], mWe, null, .012));
    for (const [K, e, g] of [[S.kl, eL, 1], [S.kr, eR, -1]]) for (let i = a; i < b;) { if (!K[i]) { i++; continue; } let j = i; const art = K[i]; while (j < b && K[j] === art) j++; if (j > i) { /* LASER7: Hoehe steckt im gemessenen Seitenprofil */ const n = [i2 => e[i2] + g * .10, i2 => e[i2] + g * .55, i2 => e[i2] + g * 1.25], h = [.02, .025, .02]; const sp = g > 0 ? n : [...n].reverse(), hh = g > 0 ? h : [...h].reverse(); sc.add(art === 2 ? band(i, j, sp, mAs, () => [.58, .55, .48], k => hh[k], uvm) : band(i, j, sp, mCu, null, k => hh[k], (q, _, k) => [k / 2, q * DS / 2])); } i = Math.max(j, i + 1); }
    const f4 = i => i / 2, li = (A, w) => [i => cr(A, f4(i)) - w, i => cr(A, f4(i)) + w];
    for (const q of LIN) if (a * DS >= q.ab) q.g.add(linie(a, b, q)); 
    gRa.add(band(a, b, [i => eL[i] - .14, i => eL[i] + .02], mRa, null, .05), band(a, b, [i => eR[i] - .02, i => eR[i] + .14], mRa, null, .05));
  }

  // ---- Gelaende (Waldschatten im Luftbild aufhellen, sonst stehen dort schwarze Flaechen)
  const wald = m => { m.onBeforeCompile = q => { q.fragmentShader = q.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\nfloat hl = dot(diffuseColor.rgb, vec3(.3, .59, .11)); diffuseColor.rgb = mix(vec3(.050, .078, .032), diffuseColor.rgb, smoothstep(.01, .085, hl));'); }; return m; };
  const TL = new T.TextureLoader(), kach = [];
  for (const k of G.k) {
    const m = k.n, pos = [], uv = [], idx = [], ex = G.E + k.i * G.TS, ny0 = G.N + k.j * G.TS; let sx = 0, sy = 0, c = 0;
    for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) { const z = k.z[a * m + b]; pos.push(ex + a * G.st, z == null ? 0 : z / 10 - Y0, -(ny0 + b * G.st)); uv.push(a / (m - 1), b / (m - 1)); if (z != null) { sx += ex + a * G.st; sy += ny0 + b * G.st; c++; } }
    for (let a = 0; a < m - 1; a++) for (let b = 0; b < m - 1; b++) { const p = a * m + b, q = [p, p + m, p + m + 1, p + 1]; if (q.every(o => k.z[o] != null)) idx.push(q[0], q[1], q[2], q[0], q[2], q[3]); }
    if (!idx.length) continue; const mat = wald(L({ color: 0x5d7040 })), me = netz(pos, null, uv, idx, mat); sc.add(me); kach.push({ mat, c: new T.Vector3(sx / c, 0, -sy / c), n: `k_${k.i}_${k.j}.webp`, t: 0 });
  }
  { const pos = [], uv = [], idx = [], m = F.ny; for (let a = 0; a < F.nx; a++) for (let b = 0; b < m; b++) { const z = F.z[a * m + b], d = F.d[a * m + b]; pos.push(F.E + a * F.st, z == null ? 0 : z / 10 - Y0 - (d < 62 ? 18 : d < 110 ? 5 : 0), -(F.N + b * F.st)); uv.push(a / (F.nx - 1), b / (F.ny - 1)); }
    for (let a = 0; a < F.nx - 1; a++) for (let b = 0; b < m - 1; b++) { const p = a * m + b, q = [p, p + m, p + m + 1, p + 1]; if (q.every(o => F.z[o] != null) && !q.every(o => F.d[o] < 45)) idx.push(q[0], q[1], q[2], q[0], q[2], q[3]); }
    const t = TL.load('fern.webp', bild); t.colorSpace = T.SRGBColorSpace; sc.add(netz(pos, null, uv, idx, wald(L({ map: t })))); }
  const kacheln = () => { for (const k of kach) { const d = Math.hypot(k.c.x - cam.position.x, k.c.z - cam.position.z); if (d < 1000 && !k.t) { k.t = 1; TL.load(k.n, t => { t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; k.mat.map = t; k.mat.color.set(0xffffff); k.mat.needsUpdate = true; k.tex = t; bild(); }, undefined, () => { k.t = 0; }); } else if (d > 2200 && k.tex) { k.mat.map = null; k.mat.color.set(0x5d7040); k.mat.needsUpdate = true; k.tex.dispose(); k.tex = null; k.t = 0; } } };

  // ---- Baeume, je 400 m ein Paket
  const gBaum = new T.Group(); sc.add(gBaum); const pak = new Map(); for (let i = 0; i < B.b.length; i += 5) { const k = B.b[i + 4] / 400 | 0, t = (Math.sin(B.b[i] * .0017) + Math.sin(B.b[i + 1] * .0023 + 1) + ((B.b[i] * 37 + B.b[i + 1] * 91) % 101) / 34 > 2.1) ? 'n' : 'l'; const key = k + t; if (!pak.has(key)) pak.set(key, []); pak.get(key).push(i); }
  const teile = li => { const pos = [], nor = [], col = []; for (const [g, sx, sy, sz, x, y, z, f0, f1] of li) { const q = g.index ? g.toNonIndexed() : g, p = q.attributes.position, m = q.attributes.normal; for (let i = 0; i < p.count; i++) { const a = p.getX(i), b = p.getY(i), c = p.getZ(i), rund = f1 !== f0, w = rund ? 1 + .13 * Math.sin(a * 8 + c * 5) + .1 * Math.sin(b * 9 + a * 4) : 1; pos.push(a * sx * w + x, b * sy * w + y, c * sz * w + z); if (rund) { const l = Math.hypot(a, b, c) || 1; nor.push(a / l, b / l, c / l); } else nor.push(m.getX(i), m.getY(i), m.getZ(i)); const h = f0 + (f1 - f0) * clamp((b + 1) / 2, 0, 1); col.push(h, h, h); } } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); return g; };
  const ku1 = new T.IcosahedronGeometry(1, 1), ku0 = new T.IcosahedronGeometry(1, 0), stamm = new T.CylinderGeometry(1, 1.3, 1, 5, 1, true), keg = new T.ConeGeometry(1, 1, 8, 1, true);
  const krone = teile([[ku1, .25, .30, .25, 0, .66, 0, .35, 1.15], [ku0, .20, .20, .19, .15, .46, .07, .3, .95], [ku0, .19, .19, .20, -.13, .43, -.11, .3, .95], [ku0, .17, .15, .17, .02, .36, .17, .28, .85], [stamm, .018, .4, .018, 0, .18, 0, .3, .3]]);
  const tanne = teile([[keg, .19, .5, .19, 0, .30, 0, .6, .6], [keg, .145, .42, .145, 0, .54, 0, .8, .8], [keg, .095, .34, .095, 0, .80, 0, 1, 1], [stamm, .016, .2, .016, 0, .06, 0, .4, .4]]);
  const mB = L({ color: 0xffffff, vertexColors: true, side: T.DoubleSide }), M = new T.Matrix4(), Q = new T.Quaternion(), C = new T.Color(), auf = new T.Vector3(0, 1, 0);
  for (const [key, li] of pak) { const n = key.endsWith('n'), im = new T.InstancedMesh(n ? tanne : krone, mB, li.length); let sx = 0, sz = 0; li.forEach((i, j) => { const h = B.b[i + 3] / 10 * (n ? 1.15 : 1), x = B.b[i] / 10, z = -B.b[i + 1] / 10, r = ((B.b[i] * 13 + B.b[i + 1] * 31) % 100) / 100; sx += x; sz += z; M.compose(v.set(x, B.b[i + 2] / 10 - Y0 - .4, z), Q.setFromAxisAngle(auf, r * 6.28), new T.Vector3(h * (.85 + r * .4), h, h * (.85 + r * .4))); im.setMatrixAt(j, M); im.setColorAt(j, n ? C.setRGB(.05 + r * .03, .13 + r * .05, .055 + r * .02) : C.setRGB(.10 + r * .09, .20 + r * .09, .045 + r * .03)); }); im.computeBoundingSphere(); im.userData.c = [sx / li.length, sz / li.length]; gBaum.add(im); }

  // ---- Schilder mit Kurvennamen
  for (const [, name, s] of S.namen) { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 512; c.height = 96; g.font = '700 54px -apple-system,system-ui,Arial'; const w = Math.min(500, g.measureText(name).width + 40); g.fillStyle = 'rgba(28,28,30,.86)'; g.beginPath(); g.roundRect(256 - w / 2, 8, w, 80, 26); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(name, 256, 67, 480); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; const sp = new T.Sprite(new T.SpriteMaterial({ map: t, fog: true, depthTest: false })); sp.scale.set(13, 2.45, 1); const i = Math.min(N - 1, s / 2 | 0), li = (cr(X, i + 8) - 2 * X[i] + cr(X, i - 8)) * nx[i] + (cr(N_, i + 8) - 2 * N_[i] + cr(N_, i - 8)) * ny[i] > 0; punkt(s, li ? eR[i] - 7 : eL[i] + 7, 5, sp.position); sp.userData.s = s; sc.add(sp); (S.sch ??= []).push(sp); }

  // ---- Merkpunkte: Bremsen, Einlenken, Scheitel, Gas. Pfosten am Rand, beim Bremsen dazu ein Streifen quer ueber die Fahrbahn
  const gMark = new T.Group(); sc.add(gMark); const tText = new Map(), schrift = (t, c) => { const k = t + c; if (!tText.has(k)) { const e = document.createElement('canvas'), g = e.getContext('2d'); e.width = 384; e.height = 80; g.font = '700 46px -apple-system,system-ui,Arial'; const w = g.measureText(t).width + 44; g.fillStyle = c; g.beginPath(); g.roundRect(192 - w / 2, 6, w, 68, 16); g.fill(); g.fillStyle = c === '#ffc21a' || c === '#ffffff' ? '#111' : '#fff'; g.textAlign = 'center'; g.fillText(t, 192, 57); const x = new T.CanvasTexture(e); x.colorSpace = T.SRGBColorSpace; tText.set(k, new T.SpriteMaterial({ map: x, depthTest: false, fog: false })); } return tText.get(k); };
  const gPf = new T.BoxGeometry(.14, 1.1, .14), mPf = {}, setMarken = li => { for (const m of [...gMark.children]) { m.traverse(o => { if (o.geometry && o.geometry !== gPf && !o.isSprite) o.geometry.dispose(); }); gMark.remove(m); } for (const m of li) { const g = new T.Group(), i = clamp(Math.round(m.s / 2), 0, N - 2); g.userData.s = m.s; mPf[m.c] ??= new T.MeshBasicMaterial({ color: m.c }); for (const w of m.wo) { const q = new T.Mesh(gPf, mPf[m.c]); punkt(m.s, w > 0 ? eL[i] + 1.5 : eR[i] - 1.5, .55, q.position); g.add(q); }
      const t = new T.Sprite(schrift(m.t, m.c)); t.scale.set(4.6, .96, 1); punkt(m.s, m.wo[0] > 0 ? eL[i] + 1.9 : eR[i] - 1.9, m.h || 1.7, t.position); t.renderOrder = 9; g.add(t); g.userData.text = t;
      if (m.streif) { const b = band(i, i + 1, [...Array(9).keys()].map(k => j => eR[j] + (eL[j] - eR[j]) * k / 8), new T.MeshBasicMaterial({ color: m.c, transparent: true, opacity: .5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: T.DoubleSide }), null, .02); b.position.set(0, 0, 0); g.add(b); } gMark.add(g); } bild(); };
  // ---- Autos
  sc.environment = umgebung(T, ren);
  const auto = farbe => { const g = baueAuto(T, farbe); sc.add(g); return g; };
  const nA = t => { const o = Float64Array.from(t, q => q / 100); for (let i = 1; i < o.length; i++) if (o[i] <= o[i - 1]) o[i] = o[i - 1] + .01; return o; };
  const R = { ziel: { p: S.pz, n: nZ, v: S.vz.map(q => q / 10), t: nA(S.tz), g: auto(0x1686ff), name: 'Ziel' }, du: { p: S.pd, n: nD, v: S.vd.map(q => q / 10), t: nA(S.td), g: auto(0x2a2f33), name: 'Du' }, berg: { p: S.pb, n: nB, v: S.vb.map(q => q / 10), t: nA(S.tb), g: auto(0xb23cff), name: 'Bergmeister' } };
  for (const r of Object.values(R)) r.a = Float32Array.from(r.t, (_, i) => { const a = Math.max(0, i - 2), b = Math.min(r.t.length - 1, i + 2); return (r.v[b] - r.v[a]) / 3.6 / (r.t[b] - r.t[a]) / 9.81; });
  const sAt = (r, t) => { const a = r.t; t = clamp(t, 0, a[a.length - 1]); let lo = 0, hi = a.length - 1; while (hi - lo > 1) { const m = lo + hi >> 1; a[m] <= t ? lo = m : hi = m; } return (lo + (t - a[lo]) / (a[hi] - a[lo])) * 4; }, tAt = (r, s) => { const u = clamp(s / 4, 0, r.t.length - 1.001), i = Math.floor(u); return r.t[i] + (r.t[i + 1] - r.t[i]) * (u - i); };

  [gLinie, gBe, gDu, gRa].forEach((g, i) => g.traverse(o => { o.layers.enable(1); o.renderOrder = i + 1; }));
  let tempo = 1, wer = 'ziel', kam = 'cockpit', s = 0, s0 = 0, tau = 0, lauf = false, letzt = 0, neu = true, sicht = true, dreht = false, zieht = false, war = false, kurbel = 0, schleife = null, vZeit = 0, schilder = true, autos = true, ruhigBis = 0;
  const f = new T.Vector3(), u = new T.Vector3(), r = new T.Vector3(), p = new T.Vector3(), q = new T.Vector3(), ziel = new T.Vector3(), camZ = new T.Vector3(), MM = new T.Matrix4();
  const stelle = (R_, st, g) => { const n = cr(R_.n, st / 4); punkt(st, n, 0, p); punkt(Math.min(LEN, st + 2), cr(R_.n, (st + 2) / 4), 0, q); f.subVectors(q, p); if (f.lengthSq() < 1e-6) f.set(1, 0, 0); f.normalize(); punkt(st, n + .8, 0, q); r.subVectors(p, q).normalize(); u.crossVectors(r, f).normalize(); r.crossVectors(f, u); if (g) { MM.makeBasis(f, u, r); g.position.copy(p); g.quaternion.setFromRotationMatrix(MM); } };
  const OV = ueberlagerung({ T, S, $, clamp, cr, punkt, N, LEN, eL, eR, ren, sc, cam, R, sAt, tAt, bild: () => bild(), himmel });
  const E = {};
  const naechste = () => { let b = S.namen[0]; for (const k of S.namen) if (s >= k[0]) b = k; return b; };
  const de = (x, k = 1) => x.toFixed(k).replace('.', ',').replace('-', '−');
  function bild() { neu = true; if (!dreht) requestAnimationFrame(zeichne); }
  function groesse() { const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; ren.setPixelRatio(Math.min((devicePixelRatio || 1) * 1.25, Math.sqrt((innerWidth < 700 ? 1.2e6 : 5.5e6) / (w * h)))); ren.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); bild(); }
  const vid = () => OV.extern && OV.an, eig = () => OV.da && !OV.extern && kam === 'video';   // laeuft die Zeit im YouTube-Player / im eigenen Video?
  function zeichne() {
    if (!neu && !dreht) return; neu = false; const A = R[wer]; s = clamp(s, 0, LEN - 3);
    for (const [k, o] of Object.entries(R)) if (k !== wer) { const st = sAt(o, tAt(o, s0) + tau); o.g.visible = autos && Math.abs(st - s) < 900 && Math.abs(st - s) > (kam === 'cockpit' || kam === 'video' ? 6 : 4.6); if (eig() || vid()) o.g.visible = false; if (o.g.visible) stelle(o, st, o.g); }
    stelle(A, s, A.g); A.g.visible = kam !== 'cockpit' && kam !== 'video';
    punkt(Math.min(LEN, s + 14), cr(A.n, (s + 14) / 4), 0, ziel);
    if (kam === 'cockpit') { cam.fov = 64; cam.position.copy(p).addScaledVector(u, 1.14).addScaledVector(f, .15); cam.up.copy(u).lerp(auf, .35).normalize(); camZ.copy(ziel).addScaledVector(u, 1.0); }
    else if (kam === 'video') { cam.up.copy(auf); }
    else if (kam === 'hinten') { cam.fov = 58; const h = punkt(Math.max(0, s - 8.5), cr(A.n, Math.max(0, s - 8.5) / 4), 0, q); cam.position.copy(h).addScaledVector(auf, 2.7); cam.up.copy(auf); camZ.copy(ziel).addScaledVector(auf, .8); }
    else if (kam === 'heli') { cam.fov = 50; const h = punkt(Math.max(0, s - 21), cr(A.n, s / 4) * .6, 0, q); cam.position.copy(h).addScaledVector(auf, 15); cam.up.copy(auf); punkt(Math.min(LEN, s + 22), 0, 0, ziel); camZ.copy(ziel); }
    else { cam.fov = 45; cam.position.copy(p).addScaledVector(auf, 36); cam.up.copy(f).setY(0).normalize(); camZ.copy(p); }
    if (s < 9 && kam === 'hinten') cam.position.addScaledVector(f, s - 9);
    if (kam === 'video') OV.kamera(s, wer, A.n); else { cam.updateProjectionMatrix(); cam.lookAt(camZ); } himmel.position.copy(cam.position); uPx.value = 2 * Math.tan(cam.fov * Math.PI / 360) / Math.max(200, box.clientHeight); uF.value = kam === 'oben' || kam === 'heli' ? 1.75 : 1;
    for (const b of gBaum.children) b.visible = Math.hypot(b.userData.c[0] - cam.position.x, b.userData.c[1] - cam.position.z) < SICHT; for (const h of S.sch) { const d = h.userData.s - s; h.visible = schilder && d > 6 && d < 420 && kam !== 'oben'; } for (const m of gMark.children) { const d = m.userData.s - s; m.visible = d > -30 && d < 260; if (m.userData.text) m.userData.text.visible = d > 5 && d < 230 && kam !== 'oben'; }
    kacheln(); kam === 'video' ? OV.malen() : ren.render(sc, cam);
    A.g.userData.bremse(A.p[clamp(Math.round(s / 4), 0, A.p.length - 1)] < 0); E.anzeige?.();
  }
  const an = () => { if (!dreht) { dreht = true; letzt = performance.now(); requestAnimationFrame(takt); } };
  function takt(t) {
    if (!lauf && !kurbel) { dreht = false; bild(); return; } const d = Math.min(.1, Math.max(0, t - letzt) / 1000); letzt = t;
    if (kurbel) { s = s0 = clamp(sAt(R[wer], tAt(R[wer], s) + d * kurbel), 0, LEN - 4); tau = 0; if (vid() && t - vZeit > 330) { vZeit = t; OV.video.suche(OV.sZuZeit(s), true); } zeichne(); }
    else if (zieht) { if (neu) zeichne(); }
    else if (vid() || eig()) { s = clamp(OV.zeitZuS(), 0, LEN - 4); if (OV.video.ended || eig() && s >= LEN - 5) spiel(false); if (schleife && s >= schleife[1] && s < schleife[1] + 60) rundeVoll(); zeichne(); }
    else if (sicht) { tau += d * tempo; s = sAt(R[wer], tAt(R[wer], s0) + tau); if (schleife && s >= schleife[1] && s < schleife[1] + 60) rundeVoll(); if (s >= LEN - 4) spiel(false); zeichne(); }
    requestAnimationFrame(takt);
  }
  function rundeVoll() { if (E.runde?.()) return; springe(schleife[0]); }
  // still: der Player hat selbst gemeldet, dass er laeuft oder steht
  function spiel(b, still) { if (b && !vid() && s >= LEN - 6) springe(0); if (!lauf && b) { s0 = s; tau = 0; } lauf = b; if (!still && (vid() || eig())) { OV.video.playbackRate = tempo; if (b) OV.video.play().catch(() => { }); else OV.video.pause(); } if (b) an(); else { s0 = s; tau = 0; bild(); } E.zustand?.(); }
  function springe(z, fein) { s = s0 = clamp(z, 0, LEN - 4); tau = 0; if (vid()) OV.video.suche(OV.sZuZeit(s), !fein); else if (OV.da && !OV.extern) { const v = OV.video, q = OV.sZuZeit(s); v.currentTime = clamp(q, 0, v.duration - .05); if (q < 0 || q > v.duration) melden('Diese Stelle liegt außerhalb des Videos.'); } bild(); }
  // Ziehen wie im Video-Player: greifen haelt an, loslassen faehrt weiter, wenn es vorher lief
  function greif() { if (zieht) return; zieht = true; war = lauf; if (lauf && (vid() || eig())) OV.video.pause(); }
  function los() { if (!zieht) return; zieht = false; springe(s); if (war) { ruhigBis = performance.now() + 700; if (vid() || eig()) OV.video.play().catch(() => { }); } E.zustand?.(); }
  function dreh(r) { if (r) { greif(); kurbel = r; an(); } else if (kurbel) { kurbel = 0; los(); } }
  const setWer = w => { wer = w; if (OV.extern && kam === 'video' && w !== 'berg') kam = 'cockpit'; if (!vid()) { s0 = s; tau = 0; } bild(); E.zustand?.(); };
  const setKam = k => { if (eig() && k !== 'video') OV.video.pause(); kam = k; if (k === 'video' && OV.da) wer = OV.wer; if (eig() && lauf) { OV.video.currentTime = OV.sZuZeit(s); OV.video.play().catch(() => { }); } if (!vid()) { s0 = s; tau = 0; } bild(); E.zustand?.(); };
  const setTempo = r => { if (!vid() && !eig()) { s0 = s; tau = 0; } tempo = r; if (OV.video) OV.video.playbackRate = r; E.zustand?.(); };
  function melden(x) { if ($('ovt')) $('ovt').textContent = x; }
  if ($('ov')) {
  // ---- Video ueberlagern
  const RE = [['h', 'Höhe der Kamera', .6, 1.8, .01, 'm', 2], ['f', 'Bildwinkel', 40, 125, .5, '°', 0], ['k', 'Neigung', -12, 12, .1, '°', 1], ['g', 'Drehung', -20, 20, .1, '°', 1], ['r', 'Schräglage', -8, 8, .1, '°', 1], ['q', 'seitlicher Versatz', -1.2, 1.2, .01, 'm', 2], ['k1', 'Wölbung des Bildes', -.35, .1, .005, '', 2]];
  const zuR = (n, v) => n === 'f' ? 2 * Math.atan(.5 / v) * 180 / Math.PI : v, vonR = (n, v) => n === 'f' ? .5 / Math.tan(v * Math.PI / 360) : v, regler = {};
  for (const [n, t, a, b, st, e, k] of RE) { const l = document.createElement('label'), o = document.createElement('output'), i = document.createElement('input'), z = document.createElement('span'); z.textContent = t + ' '; z.append(o); i.type = 'range'; i.min = a; i.max = b; i.step = st; l.append(z, i); $('ovr').append(l); regler[n] = { zeig: () => { const v = zuR(n, OV.K[OV.wer][n]); i.value = v; o.textContent = de(v, k) + (e ? ' ' + e : ''); } }; i.oninput = () => { OV.K[OV.wer][n] = vonR(n, +i.value); o.textContent = de(+i.value, k) + (e ? ' ' + e : ''); bild(); }; }
  const zeitR = () => { $('ovo').value = OV.K[OV.wer].off.toFixed(2); }, zeitS = v => { if (!Number.isFinite(v)) return; OV.K[OV.wer].off = v; zeitR(); if (OV.da) s = clamp(OV.zeitZuS(), 0, LEN - 4); bild(); };
  $('ovo').onchange = e => zeitS(+e.target.value); document.querySelectorAll('[data-dz]').forEach(b => b.onclick = () => zeitS(OV.K[OV.wer].off + +b.dataset.dz));
  const alleR = () => { zeitR(); for (const q of Object.values(regler)) q.zeig(); }, knopf = b => { for (const i of ['ova', 'ovz', 'ovw', 'ovx']) $(i).disabled = b; };
  const videoAn = () => { gRa.visible = $('ovk').checked; alleR(); setWer(OV.wer); setKam('video'); s = s0 = clamp(OV.zeitZuS(), 0, LEN - 4); bild(); };
  $('ovf').onchange = async e => { const d = e.target.files[0]; if (!d) return; spiel(false); melden('Video wird geöffnet'); try { await OV.laden(d); $('ovs').hidden = false; OV.video.currentTime = Math.max(.05, OV.K[OV.wer].off); videoAn(); knopf(false); melden('Stelle zuerst den Rundenstart ein, bis die gelben Ränder ungefähr auf der Straße liegen (auf 2 Sekunden genau reicht). Dann „Automatisch einpassen“.'); } catch { melden('Dieses Video kann der Browser nicht lesen. Am sichersten geht MP4 (H.264).'); } };
  $('ovw').onchange = e => { OV.wer = e.target.value; if (OV.da) videoAn(); }; $('ovm').oninput = bild; $('ovk').onchange = () => { gRa.visible = OV.da && $('ovk').checked; bild(); };
  $('ovz').onclick = () => { OV.standard(); alleR(); bild(); };
  $('ovx').onclick = () => { spiel(false); OV.weg(); gRa.visible = false; setKam('cockpit'); $('ovs').hidden = true; $('ovf').value = ''; melden(''); bild(); };
  $('ova').onclick = async () => { spiel(false); knopf(true); try { const o = await OV.einpassen(R[OV.wer].n, melden); s = s0 = clamp(OV.zeitZuS(), 0, LEN - 4); alleR(); bild(); melden(o.ok ? 'Eingepasst. Prüfe es an zwei, drei Kurven und stelle bei Bedarf fein nach.' : 'Das hat nicht sicher gepasst. Stelle Zeit, Neigung und Drehung grob ein und versuche es noch einmal.'); } catch (x) { console.error(x); melden('Beim Einpassen ist etwas schiefgegangen.'); } knopf(false); };
  }
  const ro = new ResizeObserver(groesse); ro.observe(box); const io = new IntersectionObserver(e => { sicht = e[0].isIntersecting; }); io.observe(box); groesse();
  // Bergmeisters Runde aus einem der beiden Videos uebernehmen; v = Griffe des Players (oder null)
  const extern = (v, V) => {
    const z = s; OV.anschliessen(v, V); R.berg.n = LIN[1].n = V.nw.map(q => q / 100); R.berg.p = LIN[1].p = V.p; LIN[1].b = arten(V.p); for (const o of [...gBe.children]) { o.geometry.dispose(); gBe.remove(o); }
    for (let a = 0; a < N - 1; a += CH) { const m = linie(a, Math.min(N - 1, a + CH), LIN[1]); m.layers.enable(1); m.renderOrder = 2; gBe.add(m); } R.berg.v = V.v.map(q => q / 10);
    const m = V.i13, d = V.t.map(x => x / 1000); R.berg.t = Float32Array.from(d, (x, i) => i < m ? x - d[0] : x - d[m] + d[m - 1] - d[0] + .02); s = s0 = z; tau = 0; bild(); };
  const autoBild = (farbe, B = 480, H_ = 150) => { const rt = new T.WebGLRenderTarget(B, H_, { samples: 4 }), z = new T.Scene(), a = baueAuto(T, farbe); a.userData.schatten.visible = false; z.add(a, new T.HemisphereLight(0xffffff, 0x8d9296, 2.6)); const d = new T.DirectionalLight(0xffffff, 1.5); d.position.set(.3, 1, 1); z.add(d); z.environment = sc.environment; const w = 4.62, h = w * H_ / B, c = new T.OrthographicCamera(-w / 2, w / 2, h, 0, .1, 30); c.position.set(0, -.03, 12); c.lookAt(0, -.03, 0); const alt = ren.getClearAlpha(); ren.setClearAlpha(0); ren.setRenderTarget(rt); ren.clear(); ren.render(z, c); const px = new Uint8Array(B * H_ * 4); ren.readRenderTargetPixels(rt, 0, 0, B, H_, px); ren.setRenderTarget(null); ren.setClearAlpha(alt); rt.dispose(); a.traverse(o => o.geometry?.dispose());
    const e = document.createElement('canvas'), g = e.getContext('2d'); e.width = B; e.height = H_; const o = g.createImageData(B, H_), f = v => { v /= 255; return 255 * (v <= .0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - .055); }; for (let y = 0; y < H_; y++) for (let x = 0; x < B; x++) { const p = ((H_ - 1 - y) * B + x) * 4, q = (y * B + x) * 4, k = px[p + 3] / 255 || 1; for (let m = 0; m < 3; m++) o.data[q + m] = f(Math.min(255, px[p + m] / k)); o.data[q + 3] = px[p + 3]; } g.putImageData(o, 0, 0); return e.toDataURL(); };
  const zeig = { ziel: gLinie, berg: gBe, du: gDu, rand: gRa, baum: gBaum };
  return Object.assign(E, { S, R, OV, LEN, X, Y: N_, eL, eR, info: ren.info, leinwand: ren.domElement, cam, bildern: () => ren.render(sc, cam), tAt, sAt, wert: (a, x) => cr(a, x / 4), extern, autoBild, setMarken, spiel, springe, greif, los, dreh, setWer, setKam, setTempo, naechste,
    stand: () => ({ s, lauf, kam, wer, tempo, zieht, schleife }), folge: () => { s = s0 = clamp(OV.zeitZuS(), 0, LEN - 4); tau = 0; bild(); }, ruhig: () => zieht || performance.now() < ruhigBis,
    zeichne: () => { neu = true; zeichne(); }, sicht: (k, an_) => { if (k === 'autos') autos = an_; else if (k === 'schilder') schilder = an_; else if (k === 'marken') gMark.visible = an_; else if (k === 'pedale') uB.value = an_ ? 1 : 0; else zeig[k].visible = an_; bild(); }, setSchleife: (x, still) => { schleife = x; if (x && !still && (s < x[0] - 5 || s > x[1])) springe(x[0]); bild(); E.zustand?.(); } });
}

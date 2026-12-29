// Procedural saber sound font. Pure maths: runs in a Web Worker and in Node (tests).
// Returns { name: Float32Array } at SR. Loops are seamless by construction.
(function (root) {
'use strict';
const SR = 44100, TAU = Math.PI * 2;

// ---- TUNING -------------------------------------------------------------
const TUNE = {
  humHz: 92,          // idle pitch
  humBeat: 0.75,      // Hz between the two "motors": the slow throb
  loopSec: 4,
  // Swing pairs: [low pitch, high pitch] as multiples of humHz
  pairs: [[0.84, 1.42], [0.75, 1.26], [0.94, 1.60]],
};
// -------------------------------------------------------------------------

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const len = s => Math.round(s * SR);
const buf = s => new Float32Array(len(s));
const lerp = (a, b, x) => a + (b - a) * x;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const glide = (a, b, x) => a * Math.pow(b / a, clamp(x, 0, 1));

function addSine(out, f, amp, ph) {           // fast recurrence oscillator
  const w = TAU * f / SR, c = 2 * Math.cos(w);
  let y1 = Math.sin(ph - w), y2 = Math.sin(ph - 2 * w);
  for (let i = 0; i < out.length; i++) { const y = c * y1 - y2; y2 = y1; y1 = y; out[i] += amp * y; }
}
function white(n, r) { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = r() * 2 - 1; return o; }

// State-variable filter; fc may be a number or a function of time in seconds.
function svf(x, fc, q, mode) {
  const o = new Float32Array(x.length), k = 1 / q, fn = typeof fc === 'function';
  let s1 = 0, s2 = 0, g = 0, a1 = 0;
  for (let i = 0; i < x.length; i++) {
    if (i % 16 === 0 && (fn || i === 0)) {
      g = Math.tan(Math.PI * clamp(fn ? fc(i / SR) : fc, 20, 18000) / SR); a1 = 1 / (1 + g * (g + k));
    }
    const v3 = x[i] - s2, v1 = a1 * (s1 + g * v3), v2 = s2 + g * v1;
    s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    o[i] = mode === 'lp' ? v2 : mode === 'bp' ? v1 * k : x[i] - k * v1 - v2;
  }
  return o;
}
function mix(out, src, g) {
  const fn = typeof g === 'function';
  for (let i = 0, n = Math.min(out.length, src.length); i < n; i++) out[i] += src[i] * (fn ? g(i / SR) : g);
}
function finish(x, drive, peak, fade) {       // DC removal, saturation, normalise
  let m = 0; for (const v of x) m += v; m /= x.length;
  let p = 1e-9; for (let i = 0; i < x.length; i++) { x[i] -= m; p = Math.max(p, Math.abs(x[i])); }
  let q = 1e-9; for (let i = 0; i < x.length; i++) { x[i] = Math.tanh(x[i] / p * drive); q = Math.max(q, Math.abs(x[i])); }
  const nf = fade ? len(fade) : 0;
  for (let i = 0; i < x.length; i++) { x[i] *= peak / q; const r = x.length - 1 - i; if (r < nf) x[i] *= r / nf; }
  return x;
}
function loopNoise(sec, r, shape) {           // equal-power crossfaded noise loop
  const n = len(sec), xf = len(0.25), x = shape(white(n + xf, r)), o = x.slice(0, n);
  for (let i = 0; i < xf; i++) { const a = i / xf * Math.PI / 2; o[i] = x[i] * Math.sin(a) + x[n + i] * Math.cos(a); }
  return o;
}

// Two slightly detuned motors plus mains-style buzz.
function drone(f0, o) {
  const r = rng(o.seed), L = TUNE.loopSec, out = buf(L), snap = f => Math.round(f * L) / L;
  const form = f => o.form.reduce((s, [c, w, g]) => s + g * Math.exp(-(((f - c) / w) ** 2)), 0.35);
  for (const [det, lvl] of [[0, 1], [TUNE.humBeat, 0.6]]) {
    for (let n = 1; n * f0 < o.top; n++) {
      const f = n * (f0 + det);
      addSine(out, snap(f), lvl * form(f) / Math.pow(n, o.tilt) * (n % 2 ? 1 : 0.8), r() * TAU);
    }
  }
  const buzz = loopNoise(L, r, x => svf(svf(x, o.buzzHz, 1.2, 'bp'), 300, 0.7, 'hp'));
  const fb = snap(f0), p1 = r() * TAU, p2 = r() * TAU;
  let e = 0; for (const v of out) e += v * v; e = Math.sqrt(e / out.length);
  for (let i = 0; i < out.length; i++) {
    const t = i / SR, saw = 1 - ((t * fb) % 1);
    out[i] = (out[i] + buzz[i] * e * o.buzz * saw * saw * 4)
      * (1 + 0.07 * Math.sin(TAU * 0.5 * t + p1) + 0.05 * Math.sin(TAU * 6.25 * t + p2));
  }
  return finish(out, o.drive, 0.8);
}

function crackle(sec, r, rate, decay) {       // sparse random electrical pops
  const o = buf(sec); let v = 0, k = Math.exp(-1 / (0.0009 * SR));
  for (let i = 0; i < o.length; i++) {
    if (r() < rate(i / SR) / SR) v += (r() < 0.5 ? -1 : 1) * (0.3 + 0.7 * r());
    o[i] = v * (r() * 1.4 - 0.2) * decay(i / SR); v *= k;
  }
  return o;
}
function gliding(sec, f, harm, tilt, env) {   // harmonic tone with moving pitch
  const o = buf(sec); let ph = 0, ph2 = 0;
  for (let i = 0; i < o.length; i++) {
    const t = i / SR, hz = f(t); ph += TAU * hz / SR; ph2 += TAU * hz * 1.009 / SR;
    let s = 0; for (let n = 1; n <= harm; n++) if (n * hz < 9000) s += (Math.sin(n * ph) + 0.7 * Math.sin(n * ph2)) / Math.pow(n, tilt);
    o[i] = s * env(t);
  }
  return o;
}

function clash(seed) {
  const r = rng(seed), D = 0.95 + r() * 0.3, o = buf(D), pit = 0.85 + r() * 0.35, H = TUNE.humHz;
  // 1. crack
  mix(o, svf(white(len(0.12), r), 1500 * pit, 0.7, 'hp'), t => 1.5 * Math.exp(-t / 0.014));
  // 2. body thump
  mix(o, gliding(0.35, t => glide(210 * pit, 55, t / 0.12), 3, 1.3, t => Math.min(1, t / 0.002) * Math.exp(-t / 0.075)), 0.9);
  // 3. overloaded blade: pitch surge falling back to the hum
  mix(o, svf(gliding(D, t => glide(H * 2.3 * pit, H, t / 0.35), 26, 0.55, t => Math.min(1, t / 0.004) * Math.exp(-t / 0.2)),
    t => glide(5200 * pit, 700, t / 0.6), 1.3, 'lp'), 0.42);
  // 4. arcing "bzzzt": noise chopped at an unsteady mains-like rate
  const z = white(o.length, r); let ph = 0, hold = 1;
  for (let i = 0; i < z.length; i++) {
    ph += (118 * pit * hold) / SR; if (ph >= 1) { ph -= 1; hold = 0.6 + r() * 0.9; }
    z[i] *= Math.exp(-ph * 5) * hold;
  }
  const ez = t => Math.exp(-t / 0.23);
  mix(o, svf(z, t => glide(2900 * pit, 1300, t / 0.5), 2.2, 'bp'), t => 2.6 * ez(t));
  mix(o, svf(z, 5200 * pit, 1.5, 'bp'), t => 1.2 * Math.exp(-t / 0.12));
  // 5. sparks falling away
  mix(o, svf(crackle(D, r, t => 900 * Math.exp(-t / 0.3) + 30, t => Math.exp(-t / 0.4)), 1800, 0.8, 'hp'), 1.3);
  return finish(o, 2.6, 0.95, 0.12);
}

function ignite() {
  const r = rng(77), D = 1.15, o = buf(D), H = TUNE.humHz;
  mix(o, svf(white(len(0.06), r), 2200, 0.8, 'bp'), t => 3 * Math.exp(-t / 0.008));                    // switch snap
  mix(o, svf(crackle(0.3, r, () => 500, t => Math.exp(-t / 0.09)), 1200, 0.7, 'hp'), 1.2);            // plasma catching
  mix(o, svf(white(o.length, r), t => glide(500, 4600, t / 0.24), 1.1, 'bp'),
    t => 1.9 * smooth(t / 0.05) * Math.exp(-Math.max(0, t - 0.1) / 0.17));                             // hiss
  mix(o, svf(gliding(D, t => t < 0.22 ? glide(38, H * 1.75, t / 0.22) : glide(H * 1.75, H, (t - 0.22) / 0.4), 30, 0.7,
    t => smooth(t / 0.03) * (1 - smooth((t - 0.45) / 0.7))), t => t < 0.22 ? glide(350, 4200, t / 0.22) : glide(4200, 900, (t - 0.22) / 0.6), 2, 'lp'), 0.5);
  return finish(o, 1.9, 0.9, 0.2);
}
function retract() {
  const r = rng(99), D = 1.0, o = buf(D), H = TUNE.humHz;
  mix(o, svf(gliding(D, t => glide(H * 1.35, 30, t / 0.6), 30, 0.7, t => smooth(t / 0.02) * (1 - smooth((t - 0.2) / 0.45))),
    t => glide(3600, 180, t / 0.55), 2.2, 'lp'), 0.5);
  mix(o, svf(white(o.length, r), t => glide(4200, 350, t / 0.5), 1.2, 'bp'), t => 1.5 * smooth(t / 0.04) * Math.exp(-t / 0.2));
  const th = buf(0.2); mix(th, svf(white(th.length, r), 420, 1.5, 'bp'), t => 3 * Math.exp(-t / 0.02));
  const at = len(0.56); for (let i = 0; i < th.length && at + i < o.length; i++) o[at + i] += th[i];  // emitter shuts
  return finish(o, 1.8, 0.85, 0.15);
}
function whoosh(seed) {                       // accent layered over hard swings
  const r = rng(seed), D = 0.5 + r() * 0.12, o = buf(D), pk = D * 0.42, top = 1100 + r() * 700;
  const bell = t => Math.exp(-(((t - pk) / (D * 0.2)) ** 2)), H = TUNE.humHz;
  mix(o, svf(white(o.length, r), t => 260 + top * bell(t), 1.8, 'bp'), t => 1.3 * bell(t));
  mix(o, svf(gliding(D, t => H * (0.9 + 0.95 * bell(t)), 22, 0.6, bell), t => 300 + 2.2 * top * bell(t), 1.8, 'lp'), 0.42);
  return finish(o, 1.6, 0.8, 0.06);
}
function lockup() {                           // blades grinding: seamless
  const r = rng(31), L = 3, n = len(L), grind = loopNoise(L, r, x => {
    let ph = 0, h = 1;
    for (let i = 0; i < x.length; i++) { ph += 104 * h / SR; if (ph >= 1) { ph -= 1; h = 0.45 + r() * 1.2; } x[i] *= Math.exp(-ph * 4) * h; }
    const a = svf(x, 1900, 1.6, 'bp'), b = svf(x, 4300, 1.4, 'bp');
    for (let i = 0; i < x.length; i++) x[i] = a[i] * 1.6 + b[i];
    mix(x, svf(crackle(x.length / SR, r, () => 160, () => 1), 1200, 0.7, 'hp'), 1.1);
    return x;
  });
  const tone = new Float32Array(n);
  for (let k = 1; k < 24; k++) addSine(tone, Math.round(TUNE.humHz * 1.12 * k * L) / L, 0.11 / Math.pow(k, 0.6), r() * TAU);
  mix(grind, tone, 1);
  return finish(grind, 2.4, 0.8);
}
function impulse() {                          // small, dark room for the reverb
  const r = rng(5), x = svf(white(len(1.1), r), t => glide(6500, 900, t / 0.9), 0.6, 'lp');
  for (let i = 0; i < x.length; i++) x[i] *= Math.exp(-i / SR / 0.24) * smooth(i / SR / 0.012);
  return x;
}

function render(progress, only) {
  const H = TUNE.humHz, out = {}, jobs = [];
  jobs.push(['hum', () => drone(H, { seed: 1, tilt: 0.95, top: 5200, drive: 1.5, buzz: 0.22, buzzHz: 1700,
    form: [[190, 140, 1.5], [430, 170, 1.0], [1050, 330, 0.8]] })]);
  TUNE.pairs.forEach(([lo, hi], i) => {
    jobs.push(['low' + i, () => drone(H * lo, { seed: 10 + i, tilt: 0.8, top: 5000, drive: 1.8, buzz: 0.3, buzzHz: 900,
      form: [[260, 150, 1.4], [560 + 60 * i, 200, 1.6]] })]);
    jobs.push(['high' + i, () => drone(H * hi, { seed: 20 + i, tilt: 0.62, top: 7500, drive: 1.9, buzz: 0.42, buzzHz: 2300,
      form: [[480, 220, 1.0], [1150 + 130 * i, 380, 1.9], [2500, 600, 0.9]] })]);
  });
  for (let i = 0; i < 6; i++) jobs.push(['clash' + i, () => clash(100 + i * 13)]);
  for (let i = 0; i < 3; i++) jobs.push(['whoosh' + i, () => whoosh(200 + i * 7)]);
  jobs.push(['ignite', ignite], ['retract', retract], ['lockup', lockup], ['impulse', impulse]);
  const want = only ? jobs.filter(j => only.includes(j[0])) : jobs;
  want.forEach(([k, f], i) => { out[k] = f(); if (progress) progress((i + 1) / want.length); });
  return out;
}

const api = { SR, TUNE, render };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SaberSynth = api;
if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope) {
  root.onmessage = e => {
    const s = render(p => root.postMessage({ progress: p }), e.data);
    root.postMessage({ sounds: s, sr: SR }, Object.values(s).map(a => a.buffer));
  };
}
})(typeof self !== 'undefined' ? self : globalThis);

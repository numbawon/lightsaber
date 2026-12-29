// Ties sensors, sound and visuals together.
(function () {
'use strict';
// ---- TUNING -------------------------------------------------------------
const LEVEL = { hum: 0.34, swing: 0.62, whoosh: 0.45, clash: 0.95, power: 0.7, lockup: 0.6, unstable: 0.13, reverb: 0.16 };
const COLORS = { // linear-ish RGB for the shader, CSS colour for the swatch
  blue: [[0.04, 0.22, 1.0], '#2f6bff'], green: [[0.05, 1.0, 0.12], '#22e04a'], red: [[1.0, 0.03, 0.02], '#ff2418'],
  purple: [[0.5, 0.06, 1.0], '#a033ff'], gold: [[1.0, 0.55, 0.04], '#ffb21f'], white: [[0.6, 0.72, 0.9], '#dfe9ff'],
};
// -------------------------------------------------------------------------
const $ = id => document.getElementById(id), clamp = (x, a, b) => Math.min(b, Math.max(a, x));
let saved = {}; try { saved = JSON.parse(localStorage.saber2 || '{}'); } catch (e) {}
const cfg = Object.assign({ color: 'blue', volume: 0.9, swing: 1, hit: 1, unstable: false, calm: matchMedia('(prefers-reduced-motion: reduce)').matches }, saved);
if (!COLORS[cfg.color]) cfg.color = 'blue';
const save = () => { try { localStorage.saber2 = JSON.stringify(cfg); } catch (e) {} };

const motion = new SaberMotion.Motion();
let vis; try { vis = SaberVisual.create($('gl'), $('sparks')); } catch (e) { $('msg').textContent = 'Graphics failed: ' + e.message; throw e; }

// ---- sound --------------------------------------------------------------
let ctx, bus, master, blade, buffers = null, loops = {}, raw = null, on = false, last = {};
const ready = new Promise((ok, fail) => {
  const w = new Worker('synth.js');
  w.onmessage = e => { if (e.data.sounds) { raw = e.data; w.terminate(); ok(); } else $('bar').style.width = e.data.progress * 100 + '%'; };
  w.onerror = e => fail(new Error(e.message || 'sound engine failed')); w.postMessage(0);
});
const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
function openAudio() {
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.002; lim.release.value = 0.12;
  master = gain(cfg.volume, ctx.destination); lim.connect(master); bus = gain(1, lim);
  const rev = ctx.createConvolver(); bus.connect(rev); rev.connect(gain(LEVEL.reverb, lim)); blade = gain(0, bus);
  buffers = {};
  for (const [k, d] of Object.entries(raw.sounds)) { // A convolver rejects any rate but the context's own, so the reverb noise is simply relabelled.
    buffers[k] = ctx.createBuffer(1, d.length, k === 'impulse' ? ctx.sampleRate : raw.sr); buffers[k].copyToChannel(d, 0); }
  rev.buffer = buffers.impulse;
  for (const k of ['hum', 'low0', 'high0', 'low1', 'high1', 'low2', 'high2', 'lockup']) {
    const s = ctx.createBufferSource(), g = gain(0, blade); s.buffer = buffers[k]; s.loop = true; s.connect(g); s.start(0, Math.random() * 2); loops[k] = { s, g: g.gain };
  }
  raw = null;
}
function play(k, vol, rate) { const s = ctx.createBufferSource(); s.buffer = buffers[k]; s.playbackRate.value = rate || 1; s.connect(gain(vol, bus)); s.start(); }
function pick(k, n) { let i = Math.floor(Math.random() * n); if (i === last[k]) i = (i + 1) % n; last[k] = i; return k + i; }
const buzz = p => { if (navigator.vibrate) navigator.vibrate(p); };

function toggle() {
  if (!ctx) return; if (ctx.state !== 'running') ctx.resume();
  on = !on; const t = ctx.currentTime, g = blade.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
  if (on) { play('ignite', LEVEL.power); g.linearRampToValueAtTime(0, t + 0.12); g.linearRampToValueAtTime(1, t + 0.55); buzz([25, 30, 120]); }
  else { play('retract', LEVEL.power); g.linearRampToValueAtTime(0, t + 0.3); buzz(60); }
  document.body.classList.toggle('on', on); panel(false);
}
function strike(p, at) {
  if (!on || vis.len < 0.5) return;
  play(pick('clash', 6), LEVEL.clash * (0.45 + 0.55 * p), 0.93 + Math.random() * 0.14 + (1 - p) * 0.12);
  vis.strike(at || 0.35 + Math.random() * 0.5, p, cfg.calm); buzz(p > 0.6 ? [70, 25, 40] : 35);
}

// ---- sensors ------------------------------------------------------------
let turn = 0, gotMotion = false, touchUntil = 0;
function feed(gx, gy, gz, ax, ay, az, t) {
  const ev = motion.sample(gx, gy, gz, ax, ay, az, t); turn = gz;
  if (!on) return; if (ev.hit) strike(ev.hit); if (ev.accent) play(pick('whoosh', 3), LEVEL.whoosh * ev.accent);
}
addEventListener('devicemotion', e => {
  const r = e.rotationRate, a = e.accelerationIncludingGravity; if (!r || r.alpha == null || !a || a.x == null) return;
  if (!gotMotion) { gotMotion = true; $('hint').classList.remove('stay'); }
  if (performance.now() < touchUntil) return;
  feed(r.alpha, r.beta, r.gamma, a.x, a.y, a.z, e.timeStamp / 1000);   // Chrome: alpha,beta,gamma = x,y,z
});

// ---- touch: hilt = power, tap blade = strike, hold = grind, drag = swing -
let touch = null, lock = null;
const stage = $('sparks'), yOf = e => 1 - e.clientY / innerHeight;
stage.addEventListener('pointerdown', e => {
  if (!$('panel').hidden) return panel(false);
  if (yOf(e) < SaberVisual.EMIT + 0.02 && Math.abs(e.clientX - innerWidth / 2) < innerHeight * 0.09) return toggle();
  touch = { id: e.pointerId, x: e.clientX, t: e.timeStamp, y: yOf(e), moved: 0, drag: false }; const me = touch;
  setTimeout(() => { if (touch === me && !me.drag && on) { strike(0.4, vis.along(me.y)); lock = me; buzz(4000); } }, 190);
});
stage.addEventListener('pointermove', e => {
  if (!touch || e.pointerId !== touch.id) return;
  const dx = e.clientX - touch.x, dt = Math.max(4, e.timeStamp - touch.t) / 1000; touch.moved += Math.abs(dx); touch.y = yOf(e);
  if (!lock && touch.moved > 14) { touch.drag = true; touchUntil = performance.now() + 120; feed(0, 0, clamp(-dx / innerWidth * 130 / dt, -1100, 1100), 0, 9.8, 0, e.timeStamp / 1000); }
  touch.x = e.clientX; touch.t = e.timeStamp;
});
function up(e) {
  if (!touch || e.pointerId !== touch.id) return;
  if (lock) buzz(0); else if (!touch.drag && e.type === 'pointerup') strike(0.75, vis.along(touch.y));
  if (touch.drag) { motion.raw = 0; turn = 0; } touch = lock = null;
}
stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);

// ---- frame --------------------------------------------------------------
let then = performance.now();
function frame(now) {
  const dt = clamp((now - then) / 1000, 0.001, 0.05); then = now;
  if (touch && touch.drag && now > touchUntil) { motion.raw = 0; turn = 0; }
  const m = motion.step(dt);
  vis.len = on ? Math.min(1, vis.len + dt / 0.26 * (1.15 - vis.len * 0.6)) : Math.max(0, vis.len - dt / 0.42);
  vis.swing = m.s; vis.lit += ((on ? 1 : 0.25 + 0.2 * Math.sin(now / 700)) - vis.lit) * 0.1;
  if (lock && on) vis.grind(vis.along(lock.y), true);
  if (ctx) {
    const t = ctx.currentTime, set = (k, v) => loops[k].g.setTargetAtTime(v, t, 0.012);
    set('hum', LEVEL.hum * m.hum * (lock ? 0.6 : 1));
    for (let i = 0; i < 3; i++) { set('low' + i, i === m.pair ? LEVEL.swing * m.low : 0); set('high' + i, i === m.pair ? LEVEL.swing * m.high : 0); }
    set('lockup', lock && on ? LEVEL.lockup * (0.8 + Math.random() * 0.35) : cfg.unstable ? LEVEL.unstable * (0.6 + Math.random() * 0.7) : 0);
    loops.hum.s.playbackRate.setTargetAtTime(1 + 0.09 * m.s, t, 0.03);
  }
  vis.draw(now / 1000, dt, on ? turn : 0); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---- settings -----------------------------------------------------------
function panel(show) { $('panel').hidden = !show; $('gear').setAttribute('aria-expanded', show); }
function apply() {
  vis.color = COLORS[cfg.color][0]; vis.unstable = cfg.unstable ? 1 : 0; motion.swingSens = cfg.swing; motion.hitSens = cfg.hit;
  document.documentElement.style.setProperty('--c', COLORS[cfg.color][1]); if (master) master.gain.value = cfg.volume;
  document.querySelectorAll('#colors button').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === cfg.color)); save();
}
for (const [k, c] of Object.entries(COLORS)) {
  const b = document.createElement('button'); b.style.background = c[1]; b.dataset.c = k; b.setAttribute('aria-label', k); b.onclick = () => { cfg.color = k; apply(); }; $('colors').append(b);
}
for (const k of ['volume', 'swing', 'hit']) { $(k).value = cfg[k]; $(k).oninput = e => { cfg[k] = +e.target.value; apply(); }; }
for (const k of ['unstable', 'calm']) { $(k).checked = cfg[k]; $(k).onchange = e => { cfg[k] = e.target.checked; apply(); }; }
$('gear').onclick = () => panel($('panel').hidden); apply();

// ---- start --------------------------------------------------------------
const awake = async () => { try { await navigator.wakeLock.request('screen'); } catch (e) {} };
ready.then(() => { $('msg').textContent = 'Tap to begin'; $('start').classList.add('ready'); }, e => { $('msg').textContent = 'Sound failed: ' + e.message; });
$('start').onclick = async () => {
  if (!raw || ctx) return;
  try { openAudio(); } catch (e) { if (ctx) ctx.close(); ctx = null; loops = {}; $('msg').textContent = 'Sound failed: ' + e.message; return; }
  ctx.resume(); $('start').hidden = true;
  try { if (window.DeviceMotionEvent && DeviceMotionEvent.requestPermission) DeviceMotionEvent.requestPermission(); } catch (e) {}
  // Portrait lock only works in fullscreen; without it, swinging would rotate the page.
  try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation.lock('portrait'); } catch (e) {}
  awake(); setTimeout(toggle, 350);
  setTimeout(() => { if (!gotMotion) { $('hint').textContent = 'No motion sensor data. Drag to swing, tap the blade to strike.'; $('hint').classList.add('stay'); } }, 2500);
};
document.addEventListener('visibilitychange', () => {
  if (!ctx) return; if (document.hidden) { touch = lock = null; buzz(0); ctx.suspend(); } else { ctx.resume(); awake(); }
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__saber = { motion, vis, strike, feed, get on() { return on; }, get ctx() { return ctx; }, get master() { return master; } };
})();

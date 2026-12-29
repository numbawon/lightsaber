// Ties sensors, sound and visuals together.
(function () {
'use strict';
// ---- TUNING -------------------------------------------------------------
const LEVEL = { hum: 0.34, swing: 0.62, whoosh: 0.45, clash: 0.95, power: 0.7, lockup: 0.6, unstable: 0.13, reverb: 0.16, fontReverb: 0.05 };
const COLORS = { // linear-ish RGB for the shader, CSS colour for the swatch
  blue: [[0.04, 0.22, 1.0], '#2f6bff'], green: [[0.05, 1.0, 0.12], '#22e04a'], red: [[1.0, 0.03, 0.02], '#ff2418'],
  purple: [[0.5, 0.06, 1.0], '#a033ff'], gold: [[1.0, 0.55, 0.04], '#ffb21f'], white: [[0.6, 0.72, 0.9], '#dfe9ff'],
};
// -------------------------------------------------------------------------
const $ = id => document.getElementById(id), clamp = (x, a, b) => Math.min(b, Math.max(a, x));
let saved = {}; try { saved = JSON.parse(localStorage.saber2 || '{}'); } catch (e) {}
const cfg = Object.assign({ color: 'blue', font: 'jedi', volume: 0.9, swing: 1, hit: 1, unstable: false, calm: matchMedia('(prefers-reduced-motion: reduce)').matches }, saved);
if (!COLORS[cfg.color]) cfg.color = 'blue';
const save = () => { try { localStorage.saber2 = JSON.stringify(cfg); } catch (e) {} };

const motion = new SaberMotion.Motion();
let vis; try { vis = SaberVisual.create($('gl'), $('sparks')); } catch (e) { $('msg').textContent = 'Graphics failed: ' + e.message; throw e; }

// ---- sound --------------------------------------------------------------
let ctx, bus, master, blade, wet, room = null, synth = null, font = null, fonts = {}, impulse, loops = {}, on = false, last = {};
// Generated sounds are only made when needed: the reverb always, the rest for the Synthesised font.
const generate = only => new Promise((ok, fail) => {
  const w = new Worker('synth.js');
  w.onmessage = e => { if (e.data.sounds) { w.terminate(); ok(e.data); } else if (!only) progress(e.data.progress); };
  w.onerror = e => { w.terminate(); fail(new Error(e.message || 'sound engine failed')); }; w.postMessage(only);
});
const progress = p => { $('bar').style.width = p * 100 + '%'; };
const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
function openAudio() {
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.002; lim.release.value = 0.12;
  master = gain(cfg.volume, ctx.destination); lim.connect(master); bus = gain(1, lim);
  wet = gain(0, lim); const rev = ctx.createConvolver(); bus.connect(rev); rev.connect(wet); blade = gain(0, bus);
  // A convolver rejects any rate but the context's own, so the reverb noise is simply relabelled.
  impulse = ctx.createBuffer(1, room.length, ctx.sampleRate); impulse.copyToChannel(room, 0); rev.buffer = impulse;
  useFont(font);
}
// A font is { id, buf: {name: AudioBuffer}, gain: {name: number}, count: {clash: 6, ...} }
function makeFont(id, buf, gains) {
  const count = {}; for (const k in buf) { const m = /^([a-z]+)\d+$/.exec(k); if (m) count[m[1]] = (count[m[1]] || 0) + 1; }
  // Order clashes from lightest to heaviest by energy, so a hit can pick one that suits it.
  const energy = k => { const d = buf[k].getChannelData(0); let e = 0; for (let i = 0; i < d.length; i += 4) e += d[i] * d[i]; return e * (gains[k] || 1) ** 2; };
  const clashes = Array.from({ length: count.clash }, (_, i) => i).map(i => [energy('clash' + i), i]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  return { id, buf, gain: gains, count, clashes };
}
async function synthFont() {
  if (!synth) synth = await generate();
  const buf = {}; for (const [k, d] of Object.entries(synth.sounds)) if (k !== 'impulse') {
    const n = k === 'ignite' || k === 'retract' ? k + '0' : k; buf[n] = new AudioBuffer({ length: d.length, sampleRate: synth.sr }); buf[n].copyToChannel(d, 0);
  }
  return makeFont('synth', buf, {});
}
async function loadFont(id) {
  if (!fonts[id]) return synthFont();
  let done = 0; const dec = new OfflineAudioContext(1, 1, 44100), buf = {}, names = Object.keys(fonts[id].files);
  await Promise.all(names.map(async k => {
    const r = await fetch(`fonts/${id}/${k}.flac`); if (!r.ok) throw new Error(k + ' ' + r.status); buf[k] = await dec.decodeAudioData(await r.arrayBuffer()); progress(++done / names.length);
  }));
  if (!buf.lockup) buf.lockup = (await synthFont()).buf.lockup;
  return makeFont(id, buf, fonts[id].files);
}
function useFont(f) {
  const old = loops, t = ctx.currentTime; font = f; loops = {}; last = {}; motion.pairs = f.count.low; motion.swinging = false; motion.pair = 0;
  for (const k in old) { old[k].g.cancelScheduledValues(t); old[k].g.setTargetAtTime(0, t, 0.02); old[k].s.stop(t + 0.15); }
  for (const k in f.buf) if (/^(hum|lockup|low\d+|high\d+)$/.test(k)) {
    const s = ctx.createBufferSource(), g = gain(0, blade); s.buffer = f.buf[k]; s.loop = true; s.connect(g); s.start(0, Math.random() * s.buffer.duration); loops[k] = { s, g: g.gain };
  }
  wet.gain.value = f.id === 'synth' ? LEVEL.reverb : LEVEL.fontReverb;
}
// Random variation, never the same one twice running. weight 0..1 picks light to heavy clashes.
function play(kind, vol, rate, weight) {
  const n = font.count[kind]; if (!n) return; let i;
  if (weight == null) { i = Math.floor(Math.random() * n); if (n > 1 && i === last[kind]) i = (i + 1) % n; }
  else {
    const near = font.clashes.map((id, rank) => [Math.abs(rank / Math.max(1, n - 1) - weight), id]).sort((a, b) => a[0] - b[0]).slice(0, 3).map(x => x[1]).filter(id => n === 1 || id !== last[kind]);
    i = near[Math.floor(Math.random() * near.length)];
  }
  last[kind] = i;
  const s = ctx.createBufferSource(); s.buffer = font.buf[kind + i]; s.playbackRate.value = rate || 1; s.connect(gain(vol * (font.gain[kind + i] || 1), bus)); s.start();
}
const buzz = p => { if (navigator.vibrate) navigator.vibrate(p); };

let sleepy = 0;
function toggle() {
  if (!ctx) return; clearTimeout(sleepy); if (ctx.state !== 'running') ctx.resume();
  on = !on; const t = ctx.currentTime, g = blade.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
  if (on) { play('ignite', LEVEL.power); g.linearRampToValueAtTime(0, t + 0.12); g.linearRampToValueAtTime(1, t + 0.55); buzz([25, 30, 120]); }
  else { play('retract', LEVEL.power); g.linearRampToValueAtTime(0, t + 0.3); buzz(60); sleepy = setTimeout(() => { if (!on) ctx.suspend(); }, 3000); }   // audio sleeps while off
  document.body.classList.toggle('on', on); panel(false);
}
function strike(p, at) {
  if (!on || vis.len < 0.5) return;
  play('clash', LEVEL.clash * (0.45 + 0.55 * p), 0.96 + Math.random() * 0.08 + (1 - p) * 0.08, clamp((p - 0.35) / 0.65, 0, 1));
  vis.strike(at || 0.35 + Math.random() * 0.5, p, cfg.calm); buzz(p > 0.6 ? [70, 25, 40] : 35);
}

// ---- sensors ------------------------------------------------------------
let gotMotion = false, touchUntil = 0;
function feed(gx, gy, gz, ax, ay, az, t) {
  const ev = motion.sample(gx, gy, gz, ax, ay, az, t);
  if (!on) return; if (ev.hit) strike(ev.hit); if (ev.accent) play('whoosh', LEVEL.whoosh * ev.accent);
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
  if (touch.drag) motion.raw = 0; touch = lock = null;
}
stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);

// ---- frame --------------------------------------------------------------
let then = performance.now(), drawn = 0;
function frame(now) {
  const dt = clamp((now - then) / 1000, 0.001, 0.05); then = now;
  if (touch && touch.drag && now > touchUntil) motion.raw = 0;
  const m = motion.step(dt);
  vis.len = on ? Math.min(1, vis.len + dt / 0.26 * (1.15 - vis.len * 0.6)) : Math.max(0, vis.len - dt / 0.42);
  vis.swing = m.s; vis.lit += ((on ? 1 : 0.25 + 0.2 * Math.sin(now / 700)) - vis.lit) * 0.1;
  if (lock && on) vis.grind(vis.along(lock.y), true);
  if (ctx && ctx.state === 'running') {
    const t = ctx.currentTime, set = (k, v) => loops[k].g.setTargetAtTime(v * (font.gain[k] || 1), t, 0.012);
    set('hum', LEVEL.hum * m.hum * (lock ? 0.6 : 1));
    for (let i = 0; i < font.count.low; i++) { set('low' + i, i === m.pair ? LEVEL.swing * m.low : 0); set('high' + i, i === m.pair ? LEVEL.swing * m.high : 0); }
    set('lockup', lock && on ? LEVEL.lockup * (0.8 + Math.random() * 0.35) : cfg.unstable ? LEVEL.unstable * (0.6 + Math.random() * 0.7) : 0);
    loops.hum.s.playbackRate.setTargetAtTime(1 + (font.id === 'synth' ? 0.09 : 0.03) * m.s, t, 0.03);
  }
  // Blade off: 10 frames a second is plenty for the pulsing button.
  if (on || vis.len > 0 || vis.busy() || now - drawn > 95) { vis.draw(now / 1000, dt); drawn = now; vis.frames++; }
  requestAnimationFrame(frame);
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
let fontJob = 0;
async function chooseFont(id) {
  const job = ++fontJob; $('credit').textContent = 'Loading';
  try { const f = await loadFont(id); if (job !== fontJob) return; if (ctx) useFont(f); else font = f; cfg.font = id; save(); if (ctx) keepFont(); $('credit').textContent = fonts[id] ? fonts[id].credit : 'Generated by the app'; }
  catch (e) { if (job !== fontJob) return; if (!font) { font = await synthFont(); if (ctx) useFont(font); } $('font').value = font.id; $('credit').textContent = 'Could not load that sound: ' + e.message; }
}
$('font').onchange = e => chooseFont(e.target.value);
$('gear').onclick = () => panel($('panel').hidden); apply();

// ---- start --------------------------------------------------------------
const awake = async () => { try { await navigator.wakeLock.request('screen'); } catch (e) {} };
async function setupFonts() {
  const roomReady = generate(['impulse']).then(d => { room = d.sounds.impulse; }); try { fonts = await (await fetch('fonts.json')).json(); } catch (e) {}
  for (const [id, name] of [...Object.entries(fonts).map(([k, f]) => [k, f.name]), ['synth', 'Synthesised']]) $('font').add(new Option(name, id));
  const id = fonts[cfg.font] ? cfg.font : 'synth'; $('font').value = id; await chooseFont(id); await roomReady; if (!font) throw new Error('no sound font');
}
async function keepFont() {                   // store the font in use for offline play
  const id = font.id; if (!fonts[id]) return;
  try { const c = await caches.open('saberfonts-v1'); for (const k in fonts[id].files) { const u = `fonts/${id}/${k}.flac`; if (!await c.match(u)) await c.add(u); } } catch (e) {}
}
setupFonts().then(() => { window.__ready = performance.now(); $('msg').textContent = 'Tap to begin'; $('start').classList.add('ready'); }, e => { $('msg').textContent = 'Sound failed: ' + e.message; });
$('start').onclick = async () => {
  if (!font || ctx) return;
  try { openAudio(); } catch (e) { if (ctx) ctx.close(); ctx = null; loops = {}; $('msg').textContent = 'Sound failed: ' + e.message; return; }
  ctx.resume(); $('start').hidden = true;
  try { if (window.DeviceMotionEvent && DeviceMotionEvent.requestPermission) DeviceMotionEvent.requestPermission(); } catch (e) {}
  // Portrait lock only works in fullscreen; without it, swinging would rotate the page.
  try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation.lock('portrait'); } catch (e) {}
  awake(); setTimeout(toggle, 350); setTimeout(keepFont, 3000);
  setTimeout(() => { if (!gotMotion) { $('hint').textContent = 'No motion sensor data. Drag to swing, tap the blade to strike.'; $('hint').classList.add('stay'); } }, 2500);
};
document.addEventListener('visibilitychange', () => {
  if (!ctx) return; if (document.hidden) { touch = lock = null; buzz(0); ctx.suspend(); } else { if (on) ctx.resume(); awake(); }
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__saber = { motion, vis, strike, feed, chooseFont, get font() { return font; }, get on() { return on; }, get ctx() { return ctx; }, get master() { return master; } };
})();

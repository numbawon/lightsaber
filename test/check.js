// node test/check.js [outdir]  - checks sounds and motion logic, writes WAVs plus a demo mix
const fs = require('fs'), path = require('path'), assert = require('assert');
const S = require('../synth.js'), { Motion } = require('../motion.js');
const out = process.argv[2]; if (out) fs.mkdirSync(out, { recursive: true });
function wav(name, x) {
  if (!out) return; const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22); b.writeUInt32LE(S.SR, 24); b.writeUInt32LE(S.SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  fs.writeFileSync(path.join(out, name + '.wav'), b);
}
const t0 = Date.now(), snd = S.render(); console.log('render ms', Date.now() - t0);
for (const [k, x] of Object.entries(snd)) {
  let p = 0, e = 0, step = 0;
  for (let i = 0; i < x.length; i++) { assert(Number.isFinite(x[i]), k + ' not finite'); p = Math.max(p, Math.abs(x[i])); e += x[i] ** 2; if (i) step = Math.max(step, Math.abs(x[i] - x[i - 1])); }
  const seam = Math.abs(x[0] - x[x.length - 1]), loop = /hum|low|high|lockup/.test(k);
  console.log(k.padEnd(9), (x.length / S.SR).toFixed(2) + 's', 'peak', p.toFixed(2), 'rms', Math.sqrt(e / x.length).toFixed(3), loop ? 'seam ' + seam.toFixed(3) + ' maxstep ' + step.toFixed(3) : '');
  assert(p <= 1, k + ' clips'); if (loop) assert(seam <= step, k + ' loop clicks');
  wav(k, x);
}
// Motion: run traces at 60 Hz. f(t) -> [gx, gz, linear accel]
function run(sec, f, opt = {}) {
  const m = Object.assign(new Motion(() => 0.4), opt), r = { hits: [], accents: 0, max: 0, frames: [] };
  for (let i = 0; i < sec * 60; i++) {
    const t = i / 60, [gx, gz, a] = f(t), ev = m.sample(gx, 0, gz, a, 9.8, 0, t);
    if (ev.hit) r.hits.push([t, ev.hit]); if (ev.accent) r.accents++;
    const q = m.step(1 / 60); r.max = Math.max(r.max, q.s); r.frames.push({ t, ...q, ev });
  }
  return r;
}
const bell = (t, c, w) => Math.exp(-(((t - c) / w) ** 2));
let r = run(3, () => [2, 2, 0.2 * Math.random()]); assert(!r.hits.length && r.max < 0.01, 'still phone must be quiet');
r = run(3, t => [120 * Math.sin(t * 3), 0, 1.5 * Math.sin(t * 3)]); assert(!r.hits.length && r.max > 0.02 && r.max < 0.4, 'slow swing ' + r.max);
r = run(2, t => [900 * bell(t, 1, 0.16), 0, 45 * bell(t, 1, 0.16)]); assert(!r.hits.length, 'smooth hard swing must not clash'); assert(r.max > 0.95 && r.accents >= 1);
r = run(2, t => t < 1 ? [700 * bell(t, 1, 0.2), 0, 20 * bell(t, 1, 0.2)] : [20, 0, -12 * Math.exp(-(t - 1) / 0.03)]); assert.equal(r.hits.length, 1, 'stopped swing = 1 clash');
r = run(2, t => [5, 0, t >= 1 && t < 1.03 ? 32 : 0]); assert.equal(r.hits.length, 1, 'knock = 1 clash');
console.log('motion ok');
// Demo mix: the real motion code driving the real sounds
const D = 11, mixd = new Float32Array(D * S.SR), put = (x, at, g) => { const o = Math.round(at * S.SR); for (let i = 0; i < x.length && o + i < mixd.length; i++) mixd[o + i] += x[i] * g; };
const d = run(D, t => [340 * bell(t, 2.4, 0.4) + 850 * bell(t, 4, 0.2) + 950 * bell(t, 5, 0.18) + (t < 6.5 ? 800 * bell(t, 6.5, 0.22) : 0), 0,
  t < 6.5 ? 20 * bell(t, 6.5, 0.2) : -14 * Math.exp(-(t - 6.5) / 0.03)]);
let g = { hum: 0, low: 0, high: 0 };
for (let i = 0; i < mixd.length; i++) {
  const t = i / S.SR, f = d.frames[Math.min(d.frames.length - 1, Math.floor(t * 60))], on = Math.max(0, Math.min(1, (t - 0.45) / 0.4, (9.3 - t) / 0.15));
  g.hum += (f.hum * 0.34 - g.hum) / 700; g.low += (f.low * 0.62 - g.low) / 700; g.high += (f.high * 0.62 - g.high) / 700;
  mixd[i] = on * (snd.hum[i % snd.hum.length] * g.hum + snd['low' + f.pair][i % snd.low0.length] * g.low + snd['high' + f.pair][i % snd.high0.length] * g.high);
}
put(snd.ignite, 0.2, 0.7); put(snd.retract, 9.2, 0.7); let n = 0;
for (const f of d.frames) { if (f.ev.accent) put(snd['whoosh' + n++ % 3], f.t, 0.45 * f.ev.accent); if (f.ev.hit) { console.log('demo clash at', f.t.toFixed(2)); put(snd['clash' + n++ % 6], f.t, 0.85); } }
for (let i = 0; i < mixd.length; i++) mixd[i] = Math.tanh(mixd[i]); wav('demo', mixd);
// Files the app relies on
const root = path.join(__dirname, '..'), has = f => fs.existsSync(path.join(root, f)), fonts = JSON.parse(fs.readFileSync(path.join(root, 'fonts.json')));
const list = eval(/F = (\[.*?\])/.exec(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'))[1]); for (const f of list) assert(f === './' || has(f), 'sw.js lists missing ' + f);
for (const m of fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/(?:src|href)="([^"]+)"/g)) assert(list.includes(m[1]), m[1] + ' is not stored offline');
for (const [id, f] of Object.entries(fonts)) { for (const k in f.files) assert(has(`fonts/${id}/${k}.flac`), id + ' missing ' + k); for (const k of ['hum', 'low0', 'high0', 'clash0', 'ignite0', 'retract0']) assert(k in f.files, id + ' lacks ' + k); }
console.log('files ok');

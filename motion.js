// Turns phone motion into swing and impact data. No DOM: testable in Node.
(function (root) {
'use strict';
// ---- TUNING -------------------------------------------------------------
const TUNE = {
  swingStart: 25,     // deg/s before a swing is audible
  swingFull: 520,     // deg/s for full swing volume (divided by sensitivity)
  curve: 1.5,         // higher = quieter slow moves
  humDuck: 0.7,       // how much the idle hum dips in a full swing
  accentAt: 430,      // deg/s that triggers the extra whoosh
  jerk: 17,           // m/s2 change between samples that counts as a hit
  jerkPerDps: 0.022,  // raises that limit while swinging, avoids false hits
  stopFrom: 330,      // a swing this fast that stops dead also counts as a hit
  refractory: 0.24,   // s between hits; also hides the vibration motor
};
// -------------------------------------------------------------------------
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

class Motion {
  constructor(rand) {
    this.rand = rand || Math.random; this.swingSens = 1; this.hitSens = 1;
    this.raw = 0; this.speed = 0; this.prev = null; this.hist = []; this.lastHit = -9; this.lastAccent = -9;
    this.swinging = false; this.pair = 0; this.pairs = 3; this.flip = false; this.t1 = null; this.t2 = null;
  }
  // g: deg/s about phone x,y,z. a: m/s2. t: seconds. Returns {hit, accent} (0 = none).
  sample(gx, gy, gz, ax, ay, az, t) {
    const T = TUNE, ev = { hit: 0, accent: 0 };
    // The blade runs along the phone's y axis, so twisting barely moves it.
    const sp = Math.hypot(gx, gz, gy * 0.25);
    this.hist = this.hist.filter(h => t - h.t < 0.09);
    const peak = this.hist.reduce((m, h) => Math.max(m, h.sp), 0);
    this.raw = sp;
    if (this.prev && t - this.lastHit > T.refractory) {
      const j = Math.hypot(ax - this.prev[0], ay - this.prev[1], az - this.prev[2]);
      const limit = (T.jerk + T.jerkPerDps * Math.max(sp, peak)) / this.hitSens;
      let p = j > limit ? 0.35 + 0.65 * clamp((j - limit) / 35, 0, 1) : 0;
      if (peak > T.stopFrom / this.hitSens && sp < peak * 0.3 && j > limit * 0.5) p = Math.max(p, clamp(peak / 900, 0.45, 1));
      if (p) { ev.hit = p; this.lastHit = t; this.hist = []; }
    }
    if (!ev.hit && sp > T.accentAt / this.swingSens && t - this.lastAccent > 0.42 && t - this.lastHit > 0.3) {
      this.lastAccent = t; ev.accent = clamp(sp / 1000, 0.4, 1);
    }
    this.prev = [ax, ay, az]; this.hist.push({ t, sp });
    return ev;
  }
  // Call each frame. Crossfades low/high loops by blade ANGLE, which gives the Doppler sweep.
  step(dt) {
    const T = TUNE;
    this.speed += (this.raw - this.speed) * (1 - Math.exp(-dt / (this.raw > this.speed ? 0.025 : 0.075)));
    const s = Math.pow(clamp((this.speed - T.swingStart) / (T.swingFull / this.swingSens), 0, 1), T.curve);
    if (!this.swinging && s > 0.004) {
      this.swinging = true; this.pair = Math.floor(this.rand() * this.pairs) % this.pairs; this.flip = this.rand() < 0.5;
      this.t1 = { mid: 15 + this.rand() * 50, w: 50 }; this.t2 = { mid: this.t1.mid + 180, w: 150 };
    } else if (this.swinging && s < 0.001) this.swinging = false;
    let x = 0;
    if (this.swinging) {
      const d = this.speed * dt; this.t1.mid -= d; this.t2.mid -= d;
      while (this.t1.mid + this.t1.w / 2 < 0) {
        this.flip = !this.flip; const w = this.t1.w; this.t1 = this.t2; this.t2 = { mid: this.t1.mid + 180, w };
      }
      x = clamp((this.t1.w / 2 - this.t1.mid) / this.t1.w, 0, 1);
    }
    const a = s * Math.cos(x * Math.PI / 2), b = s * Math.sin(x * Math.PI / 2);
    return { s, hum: 1 - T.humDuck * s, low: this.flip ? b : a, high: this.flip ? a : b, pair: this.pair };
  }
}
const api = { TUNE, Motion };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SaberMotion = api;
})(typeof self !== 'undefined' ? self : globalThis);

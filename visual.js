// WebGL blade, haze and hilt, plus a 2D canvas for sparks.
(function () {
'use strict';
// ---- TUNING -------------------------------------------------------------
const TUNE = { bladeWidth: 0.021, lag: 0.00055, maxLean: 0.3, maxScale: 1.5, minScale: 0.6 };
// -------------------------------------------------------------------------
const N = 6, EMIT = 0.215, REACH = 0.7;       // y runs 0 (bottom) to 1 (top)
const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FS = `precision highp float;
uniform vec2 R; uniform float T,L,S,F,U,W,B; uniform float A[${N}]; uniform vec3 C,H;
const vec2 E=vec2(0.,${EMIT}); const float r=${TUNE.bladeWidth};
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return noise(p)*.55+noise(p*2.1+7.)*.3+noise(p*4.3+3.)*.15;}
float seg(vec2 p,float a,float l){vec2 d=vec2(sin(a),cos(a));p-=E;return length(p-d*clamp(dot(p,d),0.,l));}
vec3 hilt(vec2 p,vec3 lit){
 float y=p.y, w=.036;
 if(y>.2)w=.041-.25*(y-.2); else if(y>.182)w=.031; else if(y>.172)w=.040; else if(y<.012)w=.040;
 float x=p.x/w; if(abs(x)>1.||y>${EMIT})return vec3(-1.);
 float nz=sqrt(max(0.,1.-x*x));
 float env=.05+.55*pow(max(0.,1.-abs(x+.42)*2.4),2.)+.9*pow(max(0.,1.-abs(x+.36)*9.),2.)+.22*pow(max(0.,1.-abs(x-.62)*4.),2.);
 vec3 base=vec3(.78,.8,.84); float gloss=1.;
 if(y>.022&&y<.092){                       // rubber grips
  float k=abs(fract((asin(x)/3.1416+.5)*7.)-.5); float g=smoothstep(.13,.2,k);
  base=mix(vec3(.5),vec3(.045),g); gloss=mix(.8,.45,g);
 } else if(y>.102&&y<.112){base=vec3(.75,.55,.25);}
 else if(y>.182&&y<.2){base=vec3(.16);}
 float ring=smoothstep(.0012,.0,min(min(abs(y-.097),abs(y-.117)),min(abs(y-.172),abs(y-.012))));
 vec3 c=base*env*gloss*(.96+.08*noise(vec2(p.x*30.,y*900.)));
 c*=1.-.8*ring;
 float near=exp(-(${EMIT}-y)*13.);
 c+=lit*base*(near*(.35+.9*pow(nz,3.))+.10*pow(1.-nz,2.));
 c+=lit*smoothstep(.005,.0,${EMIT}-y)*1.6;
 vec2 b=vec2(p.x,y-.145); float d=length(b);  // activator
 c=mix(c,vec3(.03),smoothstep(.0145,.0135,d));
 c=mix(c,C*(.25+.75*B)*(1.2-d*50.),smoothstep(.0105,.0095,d));
 return c;
}
void main(){
 vec2 p=vec2((gl_FragCoord.x-.5*R.x)/R.y,gl_FragCoord.y/R.y);
 float on=smoothstep(0.,.03,L), len=L*${REACH};
 float fl=.955+.03*sin(T*61.)+.025*(noise(vec2(T*23.,1.))-.5);
 fl*=1.+S*.3;
 vec2 q=p; float wob=(noise(vec2(p.y*26.-T*9.,T*5.))-.5)*.0016;
 wob+=U*(noise(vec2(p.y*34.-T*24.,T*17.))-.5)*.017; q.x+=wob*on;
 float rr=r*(1.+U*.35*(noise(vec2(p.y*70.-T*40.,T*13.))-.5));
 float d=seg(q,A[0],len), e=max(d-rr*.72,0.);
 float haze=.6+.8*fbm(p*vec2(5.,4.)+vec2(T*.05,-T*.11));
 float g=1.15*exp(-e*62.)+.42*exp(-e*17.)+.21*exp(-e*5.5)*haze+W*.16*exp(-e*1.7)*haze;
 vec3 col=C*g*fl*on;
 for(int i=1;i<${N};i++){                  // motion trail
  float a0=A[i-1],a1=A[i],k=1.-float(i)/${N}.;   // sweep the arc between two past positions
  float dt=seg(q,clamp(atan(q.x-E.x,max(q.y-E.y,.001)),min(a0,a1),max(a0,a1)),len);
  float gap=smoothstep(.002,.03,abs(a1-a0));
  col+=on*gap*k*k*(C*(.6*exp(-max(dt-r*.5,0.)*48.)+.08*exp(-dt*12.))+vec3(.16)*smoothstep(r,r*.2,dt));
 }
 float core=smoothstep(rr,rr*.62,d);
 col+=on*core*(vec3(2.6)+C)*fl;
 vec2 tip=E+vec2(sin(A[0]),cos(A[0]))*len;   // leading edge while extending
 col+=(C+.4)*exp(-length(p-tip)*26.)*on*(1.-L)*2.2;
 col+=C*exp(-length((p-E)*vec2(1.,2.2))*34.)*on*.9;
 if(H.z>.001){                              // impact flare
  vec2 h=p-H.xy; float a=atan(h.y,h.x),m=length(h);
  float ray=.55+.9*pow(noise(vec2(a*5.+H.x*90.,H.y*50.)),3.);
  col+=H.z*(vec3(1.,.93,.8)*(.017/(m+.007))*ray+(C*.6+.4)*.9*exp(-m*7.)+vec3(1.5)*exp(-m*42.));
 }
 vec3 hc=hilt(p,C*on*fl*1.3+vec3(1.,.95,.85)*F*.8);
 if(hc.x>=0.)col=hc+col*.06;
 else col+=(C*.5+.5)*F*(.35+.65*exp(-length(p-H.xy)*2.2));
 col=1.-exp(-col*1.5);
 col+=(hash(gl_FragCoord.xy+fract(T)*61.)-.5)/200.;
 gl_FragColor=vec4(col,1.);
}`;

function create(glc, sc) {
  const gl = glc.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL is not available');
  const c2 = sc.getContext('2d'); let u, scale = Math.min(devicePixelRatio || 1, TUNE.maxScale), W, Hh, slow = 0, fast = 0;
  function build() {
    const pr = gl.createProgram();
    [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]].forEach(([t, s]) => {
      const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(pr, sh);
    });
    gl.linkProgram(pr); gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    u = {}; for (const k of ['R', 'T', 'L', 'S', 'F', 'U', 'W', 'B', 'A', 'C', 'H']) u[k] = gl.getUniformLocation(pr, k);
  }
  function resize() {
    W = innerWidth; Hh = innerHeight;
    glc.width = Math.round(W * scale); glc.height = Math.round(Hh * scale); gl.viewport(0, 0, glc.width, glc.height);
    const d = Math.min(devicePixelRatio || 1, 2); sc.width = W * d; sc.height = Hh * d; c2.setTransform(d, 0, 0, d, 0, 0);
  }
  build(); resize(); addEventListener('resize', resize);
  glc.addEventListener('webglcontextlost', e => e.preventDefault());
  glc.addEventListener('webglcontextrestored', () => { build(); resize(); });

  const v = { color: [0.05, 0.25, 1], len: 0, swing: 0, flash: 0, unstable: 0, room: 1, lit: 0, hit: [0, 0.6, 0] };
  let ang = 0, vel = 0, hist = new Array(24).fill(0), sparks = [], dirty = false, shake = 0;

  v.along = y => Math.max(0.12, Math.min(v.len, (y - EMIT) / (REACH * Math.cos(ang)))); // 0..1 up the blade
  v.point = f => [Math.sin(ang) * REACH * f, EMIT + Math.cos(ang) * REACH * f];
  v.burst = (f, power, n) => {
    const [x, y] = v.point(f), X = W / 2 + x * Hh, Y = Hh - y * Hh;
    for (let i = 0; i < n && sparks.length < 260; i++) {
      const a = Math.random() * 6.283, s = Hh * (0.12 + Math.random() ** 2 * 1.1) * (0.5 + power * 0.6);
      sparks.push({ x: X, y: Y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - Hh * 0.15, t: 0, life: 0.18 + Math.random() * 0.55, w: 0.8 + Math.random() * 1.8 });
    }
    return [x, y];
  };
  v.strike = (f, power, calm) => {
    const [x, y] = v.burst(f, power, Math.round(35 + 90 * power));
    v.hit = [x, y, (0.7 + power * 1.1) * (calm ? 0.35 : 1)]; v.flash = calm ? 0.06 : 0.25 + power * 0.85;
    vel += (Math.random() < 0.5 ? -1 : 1) * (1.5 + 3 * power); shake = calm ? 0 : power;
  };
  v.grind = (f, on) => { if (on) { const [x, y] = v.burst(f, 0.45, Math.random() < 0.7 ? 4 : 0); v.hit = [x, y, Math.max(v.hit[2], 0.4 + Math.random() * 0.45)]; } };

  // turn = signed deg/s across the screen
  v.draw = (time, dt, turn) => {
    const goal = Math.max(-TUNE.maxLean, Math.min(TUNE.maxLean, turn * TUNE.lag));
    for (let i = 0; i < 4; i++) { vel += ((goal - ang) * 420 - vel * 24) * dt / 4; ang += vel * dt / 4; }
    hist.unshift(ang); hist.pop();
    v.flash *= Math.exp(-dt / 0.085); v.hit[2] *= Math.exp(-dt / 0.13); shake *= Math.exp(-dt / 0.08);
    const step = Math.max(1, Math.round(0.016 / Math.max(dt, 0.004)));
    gl.uniform2f(u.R, glc.width, glc.height); gl.uniform1f(u.T, time % 600); gl.uniform1f(u.L, v.len); gl.uniform1f(u.S, v.swing);
    gl.uniform1f(u.F, v.flash); gl.uniform1f(u.U, v.unstable); gl.uniform1f(u.W, v.room); gl.uniform1f(u.B, v.lit);
    gl.uniform1fv(u.A, Array.from({ length: N }, (_, i) => hist[i * step])); gl.uniform3fv(u.C, v.color); gl.uniform3fv(u.H, v.hit);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const m = shake > 0.02 ? `translate(${(Math.random() - 0.5) * 26 * shake}px,${(Math.random() - 0.5) * 26 * shake}px) scale(1.03)` : '';
    if (glc.style.transform !== m) glc.style.transform = m;
    if (sparks.length || dirty) {
      c2.clearRect(0, 0, W, Hh); c2.globalCompositeOperation = 'lighter'; c2.lineCap = 'round'; dirty = sparks.length > 0;
      const drag = Math.exp(-dt * 2.6);
      sparks = sparks.filter(s => {
        s.t += dt; if (s.t > s.life) return false;
        s.vx *= drag; s.vy = s.vy * drag + Hh * 1.5 * dt; s.x += s.vx * dt; s.y += s.vy * dt;
        const k = 1 - s.t / s.life;
        c2.strokeStyle = `rgba(255,${Math.round(110 + 140 * k)},${Math.round(30 + 215 * k * k)},${k})`; c2.lineWidth = s.w * (0.4 + k);
        c2.beginPath(); c2.moveTo(s.x, s.y); c2.lineTo(s.x - s.vx * 0.022, s.y - s.vy * 0.022); c2.stroke(); return true;
      });
    }
    // Trade resolution for frame rate on slower phones
    if (dt > 0.021) { fast = 0; if (++slow > 45 && scale > TUNE.minScale) { slow = 0; scale = Math.max(TUNE.minScale, scale * 0.82); resize(); } }
    else if (++fast > 20) slow = 0;
  };
  return v;
}
window.SaberVisual = { create, EMIT, TUNE };
})();

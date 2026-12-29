// node test/browser.js outdir - drives the app in headless Chromium (starts its own server, or pass a URL as the second argument)
const { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const out = process.argv[2], prof = fs.mkdtempSync(path.join(out, 'prof-')); const env = { ...process.env }; delete env.LD_LIBRARY_PATH;
const cr = spawn('chromium-browser', ['--headless=new', '--no-sandbox', '--remote-debugging-port=9333', '--user-data-dir=' + prof, '--use-gl=angle', '--use-angle=gles-egl',
  '--ignore-gpu-blocklist', '--window-size=412,892', '--hide-scrollbars', 'about:blank'], { env, stdio: 'ignore' });
const srv = spawn('python3', ['-m', 'http.server', '8099'], { cwd: path.join(__dirname, '..'), stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let tab; for (let i = 0; i < 60 && !tab; i++) { await sleep(500); try { tab = (await (await fetch('http://127.0.0.1:9333/json')).json()).find(t => t.type === 'page'); } catch (e) {} }
  if (!tab) throw new Error('chromium did not start');
  const ws = new WebSocket(tab.webSocketDebuggerUrl), wait = {}, errs = []; let id = 0; await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) wait[d.id](d.result || d.error); if (d.method === 'Runtime.exceptionThrown') errs.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errs.push(d.params.entry.text + ' ' + (d.params.entry.url || '')); };
  const cdp = (method, params = {}) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  const js = async e => { const r = await cdp('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception.description); return r.result.value; };
  const shot = async n => fs.writeFileSync(path.join(out, n + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  const press = (type, x, y) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 412, height: 892, deviceScaleFactor: 1, mobile: true });
  // Phones run audio at 48 kHz; desktop headless defaults to 44.1
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `{const A=AudioContext;window.AudioContext=class extends A{constructor(o){super({sampleRate:48000,...o})}}}` });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
  await cdp('Page.navigate', { url: process.argv[3] || 'http://localhost:8099/' });
  for (let i = 0; i < 80; i++) { await sleep(500); await js(`if(window.SaberVisual)SaberVisual.TUNE.minScale=1`); if (await js(`document.querySelector('#start')?.classList.contains('ready')`)) break; }
  console.log('start:', await js(`document.querySelector('#msg').textContent`)); await shot('0-start'); console.log('ready ms', await js('Math.round(window.__ready||0)'), 'KB', await js(`Math.round(performance.getEntriesByType('resource').reduce((a,e)=>a+e.encodedBodySize,0)/1024)`));
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 206, y: 400 }] }); await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(3500);
  if (!await js('__saber.on')) throw new Error('tap did not start the app: ' + errs.join('; '));
  console.log('on:', await js(`JSON.stringify([__saber.on,__saber.vis.len,__saber.ctx.state])`)); await shot('1-idle');
  // Tap the output and measure level
  await js(`(()=>{const s=__saber,a=s.ctx.createAnalyser();a.fftSize=8192;s.master.connect(a);window.lvl=()=>{const b=new Float32Array(8192);a.getFloatTimeDomainData(b);let e=0,p=0;for(const v of b){e+=v*v;p=Math.max(p,Math.abs(v))}return 'rms '+Math.sqrt(e/8192).toFixed(3)+' peak '+p.toFixed(2)}})()`);
  await sleep(600); console.log('hum  ', await js('lvl()'));
  const dm = (gz, a) => `dispatchEvent(new DeviceMotionEvent('devicemotion',{rotationRate:{alpha:0,beta:0,gamma:${gz}},accelerationIncludingGravity:{x:${a},y:9.8,z:0}}))`;
  await js(`window.iv=setInterval(()=>{${dm(-650, 2)}},16)`); await sleep(700); console.log('swing', await js('lvl()'), await js('JSON.stringify(__saber.motion.step(0.001))')); await shot('2-swing');
  await js(`clearInterval(iv);${dm(0, 40)}`); await sleep(40); console.log('hit energy', await js('__saber.vis.hit[2]')); await shot('3-clash'); console.log('clash', await js('lvl()'));
  await sleep(1200); await press('mousePressed', 206, 350); await sleep(900); console.log('grind', await js('lvl()')); await shot('4-grind'); await press('mouseReleased', 206, 350);
  await sleep(700); const g = await js(`(()=>{const r=document.querySelector('#gear').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,gap:innerHeight-r.bottom}})()`);
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: g.x, y: g.y }] }); await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(400);
  const open = await js(`!document.querySelector('#panel').hidden`); console.log('settings by touch:', open, 'gap below', g.gap); if (!open || g.gap < 60) errs.push('settings button'); await js(`document.querySelector('[data-c=red]').click();document.querySelector('#unstable').click()`); await sleep(400); await shot('5-settings');
  await js(`document.querySelector('#gear').click()`); await sleep(300); await shot('6-unstable');
  await press('mousePressed', 206, 800); await press('mouseReleased', 206, 800); await sleep(1800); console.log('off:', await js(`JSON.stringify([__saber.on,__saber.vis.len])`), await js('lvl()')); await shot('7-off');
  await sleep(1800); const n0 = await js('__saber.vis.frames'); await sleep(2000); console.log('off: fps', (await js('__saber.vis.frames') - n0) / 2, 'audio', await js('__saber.ctx.state'));
  console.log('fonts stored:', await js(`caches.open('saberfonts-v1').then(c=>c.keys()).then(k=>[...new Set(k.map(r=>r.url.split('/').at(-2)))].join())`));
  const csp = await js(`new Promise(r=>{let n=0;document.addEventListener('securitypolicyviolation',()=>n++);const i=document.createElement('script');i.textContent='window.__evil=1';document.head.append(i);const x=document.createElement('script');x.src='https://example.com/x.js';document.head.append(x);setTimeout(()=>r(n+' blocked, ran: '+!!window.__evil),600)})`);
  console.log('foreign code:', csp); if (!csp.startsWith('2 ') || csp.endsWith('true')) errs.push('CSP'); for (let i = errs.length; i--;) if (/Content Security Policy/.test(errs[i])) errs.splice(i, 1);
  const w = await js(`(()=>{const f=__saber.font,e=i=>{const d=f.buf['clash'+i].getChannelData(0);let s=0;for(const v of d)s+=v*v;return Math.round(s)};return f.clashes.map(e)})()`); console.log('clash energy, light to heavy:', w.join(' ')); if (w.some((v, i) => i && v < w[i - 1])) errs.push('clash order');
  console.log('cached:', await js(`caches.open('saber-v7').then(c=>c.keys()).then(k=>k.length)`));
  await press('mousePressed', 206, 800); await press('mouseReleased', 206, 800); await sleep(300);
  if (!await js('__saber.on')) errs.push('did not switch back on');
  for (const f of ['fuzz', 'rogue', 'crystal', 'teensy', 'synth', 'jedi']) {
    await js(`__saber.chooseFont('${f}')`);
    await sleep(2600); const h = await js('lvl()'); await js(`window.iv=setInterval(()=>{${dm(-650, 2)}},16)`); await sleep(900); const s = await js('lvl()'); await js(`clearInterval(iv);${dm(0, 40)}`); await sleep(190);
    console.log(f.padEnd(8), await js('__saber.font.id+" pairs "+__saber.motion.pairs'), '| hum', h, '| swing', s, '| clash', await js('lvl()')); await js(dm(0, 0));
    if (await js('__saber.font.id') !== f || h.includes('rms 0.000')) errs.push('font failed: ' + f); await sleep(900);
  }
  for (let i = 0; i < 40; i++) { await sleep(500); if (await js(`caches.open('saberfonts-v1').then(c=>c.keys()).then(k=>k.length)===undefined`)) break; if (await js(`(async()=>{const c=await caches.open('saberfonts-v1'),n=(await c.keys()).length,f=await(await fetch('fonts.json')).json();return n>=Object.values(f).reduce((a,x)=>a+Object.keys(x.files).length,0)})()`)) { console.log('all fonts stored offline'); break; } }
  if (process.argv[3]) { console.log('errors:', errs.length ? errs : 'none'); if (errs.length) process.exitCode = 1; return; }   // cannot switch off a remote server
  srv.kill(); await sleep(500); await cdp('Page.reload'); await sleep(7000);
  const off = await js(`document.querySelector('#msg')?.textContent`); console.log('server dead, reload:', off); const of = await js('__saber.font.id'); console.log('offline font:', of); if (off !== 'Tap to begin' || of !== 'jedi') process.exitCode = 1;
  if (await js(`document.querySelector('#gl').getContext('webgl').isContextLost()`)) errs.push('WebGL context lost');
  if (errs.length) process.exitCode = 1;
  console.log('errors:', errs.length ? errs : 'none');
})().catch(e => { console.error('FAIL', e); process.exitCode = 1; }).finally(() => { cr.kill(); srv.kill(); setTimeout(() => { fs.rmSync(prof, { recursive: true, force: true }); process.exit(); }, 800); });

// node --test install/test-fixes.mjs : regressions, with mock engines and simulated hardware. No GPU, no model, no internet.
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process'; import { createHash } from 'node:crypto';
import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
import { simulate, assess } from './preflight.mjs'; import { prend } from './leger.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const WIN = process.platform === 'win32', posix = { skip: WIN };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 15000) => { const end = Date.now() + ms; let v; while (!(v = await f())) { if (Date.now() > end) throw new Error('timeout'); await wait(100); } return v; };
const listen = h => new Promise(r => { const s = http.createServer(h).listen(0, '127.0.0.1', () => r(s)); });
const freePort = async () => { const s = await listen(); const p = s.address().port; await new Promise(r => s.close(r)); return p; };
const tmp = name => fs.mkdtempSync(path.join(os.tmpdir(), name));
const copyApp = to => fs.cpSync(ROOT, to, { recursive: true, filter: f => !/[\\/](data|\.git)$/.test(f) });

// ---- hardware profiles
test('pre-check: NVIDIA, AMD, CPU only, low VRAM, missing driver, low disk', () => {
  const run = n => assess(simulate(n));
  assert.equal(run('nvidia').model.id, 'qwen4'); assert.equal(run('nvidia').model.engine, 'strata');
  assert.equal(run('amd').model.id, 'qwen4');
  assert.equal(run('cpu').model.engine, 'cpu'); assert.equal(run('cpu').quant, 'Q4_K_M');
  assert.equal(run('lowvram').model.id, 'petit');
  assert.match(run('nodriver').warnings.join(), /driver/);
  assert.equal(run('lowdisk').compatible, false);
  assert.equal(assess(simulate('cpu'), 'qwen4').compatible, false);
  assert.equal(assess({ ...simulate('nvidia'), disk: 12 }).model.id, 'ornith');
});

// ---- downloads
test('failed download throws; a complete but damaged .part is replaced', () => {
  const d = tmp('qa-dl-'), src = path.join(d, 'src'), out = path.join(d, 'out');
  fs.writeFileSync(src, 'good-bytes'); const sum = createHash('sha256').update('good-bytes').digest('hex');
  const url = f => new URL('file://' + f.replace(/\\/g, '/')).href;
  assert.throws(() => prend(url(path.join(d, 'absent')), out, sum, 10));
  fs.writeFileSync(out + '.part', 'BAD!-bytes'); prend(url(src), out, sum, 10);
  assert.equal(fs.readFileSync(out, 'utf8'), 'good-bytes');
});

// ---- terminal client
const T = require(path.join(ROOT, 'tui.js'));
const plain = s => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
test('TUI: code keeps its indentation and colours never corrupt text', () => {
  const src = '```js\nif (a) {\n    const u = "http://x"; // note\n}\n```';
  const lines = T.markdown(src, 60).map(plain);
  assert.ok(lines.includes('      const u = "http://x"; // note'), lines.join('\n'));
  assert.equal(plain(T.highlightCode('x = "const if" # no', 'py')), 'x = "const if" # no');
});
test('TUI: wide characters are counted in cells and clipping keeps colour', () => {
  assert.equal(T.cells('ab漢字'), 6); assert.equal(T.cells('é'), 1);
  assert.ok(T.wrap('漢'.repeat(30), 20).every(l => T.cells(l) <= 20));
  const cut = T.fit('\x1b[31mhello world\x1b[0m', 6); assert.ok(cut.startsWith('\x1b[31m')); assert.equal(T.cells(cut), 6);
});
test('TUI: tool results go to their own call', () => {
  const items = T.transcriptOf([{ role: 'assistant', tool_calls: ['a', 'b'].map(id => ({ id, function: { name: id, arguments: '{}' } })) },
    { role: 'tool', tool_call_id: 'a', content: 'A' }, { role: 'tool', tool_call_id: 'b', content: 'B' }]);
  assert.deepEqual(items.map(i => i.result), ['A', 'B']);
});
test('TUI: emoji editing and a paste marker split in two', () => {
  const app = new T.TerminalApp(); app.render = () => {};
  app.insert('a😀'); app.key('\x7f'); assert.equal(app.input, 'a');
  app.onData('\x1b[200~x\r\ny\x1b[20'); app.onData('1~z');
  assert.equal(app.input, 'ax\nyz'); assert.equal(app.paste, false); assert.equal(app.cursor, app.input.length);
});
test('TUI: switching sessions is not undone by the old stream; a dropped stream reconnects', async () => {
  let hits = 0;
  const s = await listen((req, res) => {
    const u = new URL(req.url, 'http://x'), id = u.searchParams.get('id');
    if (u.pathname === '/api/session') return res.end(JSON.stringify({ id, messages: [] }));
    if (u.pathname === '/api/state') return res.end(JSON.stringify({ sessions: [], running: [] }));
    if (id === 'slow') return res.writeHead(200).write(': open\n\n');
    if (++hits === 1) return res.end('data: {"type":"status","text":"half"}\n\n');
    if (hits === 2) return res.end('data: {"type":"done"}\n\n');
    res.writeHead(409).end('{}');
  });
  process.env.QA_URL = `http://127.0.0.1:${s.address().port}`;
  delete require.cache[require.resolve(path.join(ROOT, 'tui.js'))];
  const app = new (require(path.join(ROOT, 'tui.js')).TerminalApp)(); app.render = () => {};
  app.session = { id: 'slow' }; const old = app.watch('slow'); await wait(100);
  await app.openSession('other'); await old; assert.equal(app.session.id, 'other');
  await app.watch('flaky'); assert.equal(hits, 2); assert.equal(app.status, 'Ready');
  s.closeAllConnections(); s.close();
});

// ---- backend, driven through the real server.js
async function backend(settings = {}, prepare = () => ({})) {
  const dir = tmp('qa-app-'), home = tmp('qa-home-'); copyApp(dir);
  const port = await freePort();
  const extra = prepare(dir, home);
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'data/settings.json'), JSON.stringify({ port, previewPort: await freePort(), maj: false, langue: 'en', cwd: home, manageServer: false, ...settings, ...extra }));
  const p = spawn(process.execPath, ['server.js', '--no-window'], { cwd: dir, env: { ...process.env, HOME: home, USERPROFILE: home }, stdio: ['ignore', 'pipe', 'pipe'] });
  const base = `http://127.0.0.1:${port}`;
  const api = async (r, b) => (await fetch(base + r, b === undefined ? {} : { method: 'POST', body: JSON.stringify(b) })).json();
  await until(() => api('/api/ping').catch(() => null));
  const stop = async () => { await api('/api/quit', {}).catch(() => {}); await until(() => p.exitCode !== null || p.signalCode, 12000).catch(() => p.kill('SIGKILL')); };
  return { dir, home, api, base, stop };
}
const sse = (res, deltas) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const delta of deltas) res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`); res.end('data: [DONE]\n\n'); };
async function mockEngine() {
  const m = { mode: 'text' };
  m.server = await listen(async (req, res) => {
    if (req.url === '/health') return res.end('ok');
    let b = ''; for await (const d of req) b += d;
    if (m.mode === 'down') return res.writeHead(500).end('engine broke');
    if (m.mode === 'hang') return res.writeHead(200).write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'partial' } }] })}\n\n`);
    if (m.mode === 'tool' && !/"role":"tool"/.test(b)) return sse(res, [{ tool_calls: [{ index: 0, id: 'c1', function: { name: 'write_file', arguments: '{"path":"made.txt","content":"ok"}' } }] }]);
    sse(res, [{ content: 'hello' }]);
  });
  m.url = `http://127.0.0.1:${m.server.address().port}`; m.close = () => { m.server.closeAllConnections(); m.server.close(); };
  return m;
}

test('backend: answer, tool permission, engine error, delete while running', async t => {
  const m = await mockEngine(), b = await backend({ apiUrl: m.url });
  t.after(async () => { await b.stop(); m.close(); });
  const turn = async () => { const s = await b.api('/api/session/new', { cwd: b.home }); await b.api('/api/chat', { id: s.id, text: 'go' }); return s.id; };
  const idle = () => until(async () => !(await b.api('/api/ping')).running.length);
  let id = await turn(); await idle(); assert.equal((await b.api('/api/session?id=' + id)).messages.at(-1).content, 'hello');
  m.mode = 'tool'; id = await turn(); await until(async () => (await b.api('/api/ping')).attend.length);
  assert.ok(!fs.existsSync(path.join(b.home, 'made.txt')), 'nothing runs before approval');
  await b.api('/api/permission', { id: 'c1', allow: true }); await idle(); assert.equal(fs.readFileSync(path.join(b.home, 'made.txt'), 'utf8'), 'ok');
  m.mode = 'down'; id = await turn(); const stream = await (await fetch(b.base + '/api/stream?id=' + id)).text().catch(() => ''); await idle();
  assert.match(stream || fs.readFileSync(path.join(b.dir, 'data/app.log'), 'utf8'), /500|engine broke/);
  m.mode = 'hang'; id = await turn(); await until(async () => (await b.api('/api/ping')).running.length); await wait(300);
  await b.api('/api/session/delete', { id }); await idle(); await wait(300);
  assert.ok(!fs.existsSync(path.join(b.dir, 'data/sessions', id + '.json')), 'deleted session came back');
  assert.deepEqual(await b.api('/api/session'), {});
  const put = body => fetch(b.base + '/api/wallpaper', { method: 'POST', body });
  assert.equal((await put('<svg onload=alert(1)>')).status, 400, 'only real images');
  assert.equal((await put(Buffer.from('89504e470d0a1a0a00', 'hex'))).status, 200);
  assert.equal((await fetch(b.base + '/api/wallpaper')).headers.get('content-type'), 'image/png');
  if (!WIN) assert.equal(fs.statSync(path.join(b.dir, 'data')).mode & 0o777, 0o700);
});

const engineState = async (b, want) => until(async () => { const p = await b.api('/api/ping'); return p.llama === want && p; });
const fakeModel = (home, dirName = 'm') => { const f = path.join(home, dirName, 'x.gguf'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'gguf'); return f; };
const fakeEngine = (home, script) => { const d = path.join(home, 'engine'); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'llama-server'), '#!/bin/sh\n' + script + '\n', { mode: 0o755 }); return d; };
const managed = async (t, prepare) => { const api = `http://127.0.0.1:${await freePort()}`; const b = await backend({ manageServer: true, apiUrl: api }, prepare); t.after(b.stop); return b; };

test('engine: missing model is reported', async t => {
  const b = await managed(t, (d, home) => ({ model: path.join(home, 'none.gguf') }));
  assert.match((await engineState(b, 'error')).error, /none\.gguf/);
});
test('engine: missing binary and crash are reported', posix, async t => {
  for (const script of [null, 'echo boom >&2; exit 3']) {
    const b = await managed(t, (d, home) => ({ model: fakeModel(home), serverDir: script ? fakeEngine(home, script) : path.join(home, 'nowhere') }));
    const p = await engineState(b, 'error'); if (script) assert.match(p.error, /3[\s\S]*boom/);
  }
});
test('engine: a broken strata.json does not leave it "starting" for ever', posix, async t => {
  const b = await managed(t, (d, home) => { const model = fakeModel(home); fs.writeFileSync(path.join(path.dirname(model), 'strata.json'), '{"x":1}'); return { model }; });
  await engineState(b, 'error');
});
test('engine: stop works when the engine ignores SIGTERM', posix, async t => {
  const b = await managed(t, (d, home) => ({ model: fakeModel(home), serverDir: fakeEngine(home, "trap '' TERM\nsleep 60") }));
  await engineState(b, 'starting'); await wait(300);
  const t0 = Date.now(); await b.api('/api/llama/stop', {}); assert.ok(Date.now() - t0 < 20000, 'stop hung'); assert.equal((await b.api('/api/ping')).llama, 'down');
});
test('port used by another program: clear message, non-zero exit', async () => {
  const other = await listen((q, r) => r.end('not qwenagent')), dir = tmp('qa-port-'); copyApp(dir);
  fs.mkdirSync(path.join(dir, 'data')); fs.writeFileSync(path.join(dir, 'data/settings.json'), JSON.stringify({ port: other.address().port, maj: false, manageServer: false }));
  const p = spawn(process.execPath, ['server.js', '--no-window'], { cwd: dir }); let err = ''; p.stderr.on('data', d => err += d);
  const code = await new Promise(r => p.on('close', r)); other.closeAllConnections(); other.close();
  assert.equal(code, 1); assert.match(err, /is used by another program/);
});

// ---- installer
test('Linux install: odd path characters, idempotent, clean uninstall', { skip: process.platform !== 'linux' }, () => {
  const home = fs.realpathSync(tmp('qa-inst-')), app = path.join(home, `My "apps" $x 100% o'k`, 'QwenAgent'); copyApp(app);
  const env = { ...process.env, HOME: home, XDG_DATA_HOME: '', XDG_BIN_HOME: '' };
  const sh = (...a) => { const r = spawnSync('sh', a, { env, encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout + r.stderr); return r.stdout; };
  const desktop = path.join(home, '.local/share/applications/qwenagent.desktop'), tui = path.join(home, '.local/bin/qwenagent-tui');
  sh(path.join(app, 'install.sh'), '--app-only'); const first = fs.readFileSync(desktop, 'utf8');
  sh(path.join(app, 'install.sh'), '--app-only'); assert.equal(fs.readFileSync(desktop, 'utf8'), first);
  // Decode Exec as the Desktop Entry Specification says: string escapes, then quoting, then %%.
  const exec = first.match(/^Exec=(.*)$/m)[1].replace(/\\\\/g, '\\');
  const args = [...exec.matchAll(/"((?:\\.|[^"\\])*)"/g)].map(x => x[1].replace(/\\(.)/g, '$1').replace(/%%/g, '%'));
  assert.equal(args[1], path.join(app, 'server.js'));
  assert.match(sh(tui, '--help'), /QwenAgent TUI/);
  sh(path.join(app, 'uninstall.sh')); sh(path.join(app, 'uninstall.sh'));
  assert.ok(!fs.existsSync(desktop) && !fs.existsSync(tui) && fs.existsSync(path.join(app, 'server.js')));
});

test('TUI: starts the server once, never again after the user quits it', () => {
  const js = fs.readFileSync(path.join(ROOT, 'tui.js'), 'utf8');
  assert.equal(js.match(/connectServer\(\)/g).length, 2); // its definition and the call at startup
});

test('GUI: nothing puts a filter on #app, which would stop every panel blurring the background', () => {
  const css = fs.readFileSync(path.join(ROOT, 'appearance.css'), 'utf8');
  assert.doesNotMatch(css, /#app\s*\{[^}]*(?<![-\w])filter\s*:/);
  assert.match(css, /body\.qa-glass #qa-back,body\.qa-frosted #qa-back\{background:/); // the backdrop the panels blur
  assert.doesNotMatch(css, /#app[^{}]*\{[^}]*mix-blend-mode/);
});

test('GUI: Liquid Glass is an extra experimental theme, never the default', () => {
  const js = fs.readFileSync(path.join(ROOT, 'appearance.js'), 'utf8');
  assert.match(js, /const defaults=\{theme:'midnight'/);
  assert.match(js, /levels:\{\},effects:\{transitions:true\}/); // layers lie over the text when the panels are solid: opt-in only
  assert.match(js, /const glass=settings\.theme==='liquid'/);
  assert.match(js, /Experimental · not tested/);
});

test('GUI: every effect has its own layer or particles, a strength slider, and the in-app test covers it', () => {
  const js = fs.readFileSync(path.join(ROOT, 'appearance.js'), 'utf8'), css = fs.readFileSync(path.join(ROOT, 'appearance.css'), 'utf8');
  assert.match(js, /pools=\{snow:\[\],rain:\[\],stars:\[\],particles:\[\]\}/); // snow, rain, stars and particles used to share one array
  assert.match(js, /data-level="\$\{id\}"/);
  const ids = [...js.match(/const effects=\[(.*)\];/)[1].matchAll(/\['(\w+)'/g)].map(m => m[1]);
  assert.ok(ids.includes('frosted'));
  const shown = js.match(/const shows=\{(.*)\};/)[1];
  for (const id of ids.filter(i => !['typing', 'transitions'].includes(i))) assert.match(shown, new RegExp(`\\b${id}:`), id);
  // the aurora switch must outweigh the rule that hides the layer
  assert.match(css, /body\.qa-aurora #qa-back>#qa-aurora\{opacity/);
});

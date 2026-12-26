// node install/test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const t = fs.mkdtempSync(path.join(os.tmpdir(), 'qwenagent-'));
const mk = (f, s = '') => { const p = path.join(t, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); return p; };
try {
  const model = mk('lms/models/qwen4-35b-a3b/prepared/B/trunk.gguf');
  mk('lms/x/qwen4-35b-a3b-dflash2.q4_0.pack');
  const pack = mk('lms/x/qwen4-35b-a3b-dflash2.q4_0-selq4.pack');
  mk('Strata/launch/b.choices.json', '{"model":"b"}');
  mk('Strata/launch/b.json', JSON.stringify({ cwd: 'C:/s', port: 8091, user_args: [], env: { KEEP: '1' }, args: ['--native', model, '--spec', '4', '--max-context', '65536'] }));
  mk('data/settings.json', '{"phoneToken":"keep"}');
  execFileSync(process.execPath, [new URL('./strata-config.mjs', import.meta.url).pathname.replace(/^\/(?=[A-Z]:)/i, ''), path.join(t, 'Strata/launch'), path.join(t, 'lms'), path.join(t, 'data')]);
  const c = JSON.parse(fs.readFileSync(path.join(path.dirname(model), 'strata.json'), 'utf8'));
  const arg = k => c.args[c.args.indexOf(k) + 1];
  assert.equal(arg('--spec'), '6');
  assert.equal(c.args.filter(a => a === '--spec').length, 1);
  assert.equal(arg('--draft-model'), pack);
  assert.equal(c.port, 8080);
  assert.deepEqual([c.env.KEEP, c.env.STRATA_ROUTE_TAIL_SKIP, c.user_args], ['1', '2', undefined]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(t, 'data/settings.json'), 'utf8')), { phoneToken: 'keep', model });
  console.log('ok');
} finally { fs.rmSync(t, { recursive: true, force: true }); }
// tri des photos : une adresse ouverte par un autre site (GET) ne doit ni analyser ni supprimer
{ const { createRequire } = await import('node:module'), P = createRequire(import.meta.url)('../photos.js'); for (const p of ['supprime', 'analyse', 'arrete']) { let code = 0; await P.route(new URL('http://x/api/photos/' + p), {}, {}, null, (_, v, c = 200) => { code = c; }); if (code !== 404) throw new Error('photos : GET accepté sur ' + p); } }
// la WebSocket (terminaux et navigateur)
{ const { createRequire } = await import('node:module'), R = createRequire(import.meta.url);
  // un message de 1,4 Mo arrive entier, octet par octet
  { const { EventEmitter } = await import('node:events'), ws = R('../commun.js').webSocket; let g = 7; const h = n => (g = g * 48271 % 2147483647) % n; // hasard toujours pareil
    for (let essai = 0; essai < 400; essai++) { const s = new EventEmitter(), lu = [], dit = [], fil = []; Object.assign(s, { write() {}, setNoDelay() {}, destroyed: false }); let m = []; ws({ headers: { 'sec-websocket-key': 'x' } }, s, (p, fini) => { m.push(...p); if (fini) { lu.push(m); m = []; } });
      for (let i = 0; i < 3; i++) { const c = Array.from({ length: 1 + h(h(2) ? 9 : 300) }, () => h(256)), k = [h(256), h(256), h(256), h(256)]; dit.push(c); fil.push(0x82, ...(c.length < 126 ? [128 | c.length] : [254, c.length >> 8, c.length & 255]), ...k, ...c.map((x, j) => x ^ k[j & 3])); }
      for (let i = 0; i < fil.length;) { const n = 1 + h(h(2) ? 5 : 200), b = Buffer.alloc(n + 4), d = h(4); b.set(fil.slice(i, i + n), d); s.emit('data', b.subarray(d, d + Math.min(n, fil.length - i))); i += n; } assert.deepEqual(lu, dit); } }
  if (globalThis.WebSocket) { const srv = (await import('node:http')).createServer(), recu = []; srv.on('upgrade', (q, s) => R('../commun.js').webSocket(q, s, (p, fini, repond) => { recu.push(Buffer.from(p)); if (fini) repond({ ok: recu.length }); })); await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const w = new WebSocket(`ws://127.0.0.1:${srv.address().port}/`), b = Uint8Array.from({ length: 1382406 }, (_, i) => i * 7 % 251); await new Promise(r => { w.onopen = r; }); for (const x of [b, b.subarray(0, 100), b.subarray(0, 40000)]) { recu.length = 0; w.send(x); const r = JSON.parse((await new Promise(ok => { w.onmessage = ok; })).data); assert.ok(r.ok > 0); assert.ok(Buffer.concat(recu).equals(Buffer.from(x)), 'message de ' + x.length); } w.close(); srv.close(); }
  // du texte et des octets dans les deux sens, et une réponse à ses « tu es là ? » même au milieu d'un message
  { const { EventEmitter } = await import('node:events'), s = new EventEmitter(), sorti = [], lu = []; Object.assign(s, { write(x) { sorti.push(Buffer.from(x)); }, setNoDelay() {}, destroyed: false }); const repond = R('../commun.js').webSocket({ headers: { 'sec-websocket-key': 'x' } }, s, (p, fini, _, texte) => lu.push([Buffer.from(p).toString(), fini, texte])); sorti.length = 0;
    const trame = (tete, t) => { const b = Buffer.from(t), k = [1, 2, 3, 4]; return Buffer.concat([Buffer.from([tete, 128 | b.length, ...k]), Buffer.from(b.map((x, i) => x ^ k[i & 3]))]); }; s.emit('data', Buffer.concat([trame(1, 'MOT\tbon'), trame(0x89, 'là ?'), trame(0x80, 'jour'), trame(0x82, 'son'), trame(0x89, '')]));
    assert.deepEqual(lu, [['MOT\tbon', false, true], ['jour', true, true], ['son', true, false]]); assert.deepEqual(sorti.map(b => [b[0], b.subarray(2).toString()]), [[0x8a, 'là ?'], [0x8a, '']]); sorti.length = 0;
    repond('DIT'); repond(Buffer.alloc(300)); assert.deepEqual(sorti.map(b => [b[0], b[1], b.length]), [[0x81, 3, 5], [0x82, 126, 304]]); } }

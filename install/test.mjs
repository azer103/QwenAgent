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

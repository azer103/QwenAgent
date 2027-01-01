// node install/test-vrai.mjs : l'appli installée, son vrai modèle, une vraie petite tâche. Sur un port à part.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const QA = path.dirname(path.dirname(fileURLToPath(import.meta.url))), U = 'http://127.0.0.1:7777', d = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-vrai-')), dors = ms => new Promise(r => setTimeout(r, ms));
const poste = async (p, b = {}) => (await fetch(U + p, { method: 'POST', body: JSON.stringify(b) })).json(), ping = () => fetch(U + '/api/ping').then(r => r.json(), () => null);
const s = spawn(process.execPath, ['server.js', '--no-window'], { cwd: QA, stdio: 'inherit' }); try {
  let p; for (let i = 0; i < 240; i++) { p = await ping(); if (p?.llama === 'ready') break; if (p?.llama === 'error') throw new Error(p.error); await dors(1000); } assert.equal(p?.llama, 'ready', fs.existsSync(QA + '/data/app.log') ? fs.readFileSync(QA + '/data/app.log', 'utf8').slice(-2000) : '');
  const t0 = Date.now(), { id } = await poste('/api/session/new', { mode: 'code', cwd: d }); await poste('/api/session/regle', { id, perm: 'auto' }); await poste('/api/chat', { id, text: 'Create a file named hello.txt that contains only the word: bonjour. Then stop.' });
  for (let i = 0; i < 600; i++) { await dors(1000); if (!(await ping())?.running.includes(id)) break; } const c = await (await fetch(U + '/api/session?id=' + id)).json(); console.log(c.messages.map(m => `[${m.role}] ${m.content || ''} ${JSON.stringify(m.tool_calls?.map(x => x.function) || '')}`.slice(0, 400)).join('\n'));
  assert.match(fs.readFileSync(path.join(d, 'hello.txt'), 'utf8'), /bonjour/i); console.log('ok', Math.round((Date.now() - t0) / 1000) + ' s');
} finally { await poste('/api/quit').catch(() => {}); await dors(1500); s.kill(); } process.exit(0);

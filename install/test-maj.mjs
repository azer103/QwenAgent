// node install/test-maj.mjs : la langue (chaque phrase de en.json existe encore, le code traduit est valide), le choix du modèle, et une vraie mise à jour, avec un faux GitHub.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http'; import { execFileSync, spawn } from 'node:child_process'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url'; import { choisit } from './materiel.mjs';
const QA = path.dirname(path.dirname(fileURLToPath(import.meta.url))), R = createRequire(import.meta.url), lit = f => fs.readFileSync(path.join(QA, f), 'utf8').replace(/\r\n/g, '\n'), WIN = process.platform === 'win32';
{ // langue
  const { enAnglais } = R('../langue.js'), T = JSON.parse(lit('en.json')), F = fs.readdirSync(QA).filter(f => /\.(js|html)$/.test(f) && f !== 'langue.js'), tout = F.map(lit).join('\n');
  for (const k of Object.keys(T.brut)) assert.ok(tout.includes(k), 'en.json, brut, plus dans le code : ' + k); for (const k of Object.keys(T.textes)) assert.ok(tout.includes(k) || tout.includes(k.replace(/'/g, "\\'")), 'en.json, plus dans le code : ' + k);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-en-')); for (const f of F.filter(f => f.endsWith('.js'))) { const p = path.join(d, f); fs.writeFileSync(p, enAnglais(lit(f))); execFileSync(process.execPath, ['--check', p]); } fs.rmSync(d, { recursive: true });
  assert.match(enAnglais(lit('index.html')), />New conversation</); assert.match(enAnglais("x('C\\'est un dossier.')"), /^x\('This is a folder\.'\)$/); assert.equal(enAnglais('// Fichier\nfait()'), '// Fichier\nfait()');
}
{ // quel modèle pour quelle machine
  const h = (marque, nom, vram, ram, cap = 8.6, os_ = 'win32', arch = 'x64') => choisit({ os: os_, arch, ram, cpu: '', gpus: marque ? [{ marque, nom, vram, cap }] : [] }), v = (...a) => { const c = h(...a); return [c.modele, c.moteur, c.reglage].join(' ').trim(); };
  assert.equal(v('nvidia', 'RTX 3070', 8, 16), 'qwen4 strata rapide'); assert.equal(v('nvidia', 'RTX 4090', 24, 32), 'qwen4 strata exact'); assert.equal(v('amd', 'AMD Radeon RX 7800 XT', 16, 32, 0), 'qwen4 strata strata');
  const q = (...a) => h(...a).version; assert.match(q('nvidia', 'RTX 3080 Ti', 12, 32), /IQ3_XXS/); assert.match(q('nvidia', 'RTX 3060', 12, 16), /IQ2_S/); assert.match(q('amd', 'AMD Radeon RX 6700 XT', 12, 32, 0), /IQ2_S/);
  for (const c of JSON.parse(lit('install/machines.json'))) assert.equal(v(...c.machine), c.attendu, JSON.stringify(c.machine));
}
// mise à jour : une vieille copie, sans Git, voit la nouvelle version, l'installe, garde ses données et redémarre
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-maj-')), app = path.join(T, 'appli'), PORT = 7793, dors = ms => new Promise(r => setTimeout(r, ms)), suivis = execFileSync('git', ['-C', QA, 'ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter(f => f && fs.existsSync(path.join(QA, f)));
const copie = d => { for (const f of suivis) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.copyFileSync(path.join(QA, f), path.join(d, f)); } };
copie(app); copie(path.join(T, 'QwenAgent-main')); fs.writeFileSync(path.join(app, 'version.json'), '{"version":"1.0.9"}'); fs.writeFileSync(path.join(T, 'QwenAgent-main/version.json'), '{"version":"1.10.0","fr":"Essai.","en":"Test."}'); fs.appendFileSync(path.join(T, 'QwenAgent-main/qwen.css'), '\n/* neuf */\n'); fs.appendFileSync(path.join(app, 'qwen.css'), '\n/* vieux */\n');
fs.mkdirSync(path.join(app, 'data/sessions'), { recursive: true }); fs.writeFileSync(path.join(app, 'data/settings.json'), JSON.stringify({ port: PORT, previewPort: PORT + 1, manageServer: false, langue: 'en', firefox: false })); fs.writeFileSync(path.join(app, 'data/lecons.md'), '- à garder\n');
execFileSync(WIN ? path.join(process.env.SystemRoot, 'System32/tar.exe') : 'tar', ['-czf', path.join(T, 'q.tgz'), '-C', T, 'QwenAgent-main']);
const gh = http.createServer((q, s) => q.url === '/version.json' ? s.end(fs.readFileSync(path.join(T, 'QwenAgent-main/version.json'))) : s.end(fs.readFileSync(path.join(T, 'q.tgz')))); await new Promise(r => gh.listen(0, '127.0.0.1', r)); const G = `http://127.0.0.1:${gh.address().port}`, U = `http://127.0.0.1:${PORT}`, env = { ...process.env, QA_DEPOT: G, QA_ARCHIVE: G + '/q.tgz', QA_SANS_FENETRE: '1' };
const etat = async () => { try { return await (await fetch(U + '/api/state')).json(); } catch { return null; } }, attend = async f => { for (let i = 0; i < 80; i++) { const e = await etat(); if (e && f(e)) return e; await dors(250); } throw new Error('rien après 20 s : ' + JSON.stringify((await etat())?.maj)); };
spawn(process.execPath, ['server.js', '--no-window'], { cwd: app, env, stdio: 'ignore', windowsHide: true });
try {
  const e = await attend(e => e.maj); assert.deepEqual([e.version, e.maj.version, e.maj.dit, e.langue], ['1.0.9', '1.10.0', 'Test.', 'en']);
  const page = await (await fetch(U + '/')).text(); assert.match(page, /New conversation/); assert.doesNotMatch(page, /Nouvelle conversation/);
  await new Promise((ok, non) => { const p = spawn(process.execPath, [path.join(app, 'install/maj.mjs')], { env, stdio: 'inherit' }); p.on('exit', c => c ? non(new Error('maj.mjs : code ' + c)) : ok()); });
  const a = await attend(e => e.version === '1.10.0'); assert.equal(a.maj, null); assert.equal(a.settings.port, PORT); assert.match(fs.readFileSync(path.join(app, 'data/lecons.md'), 'utf8'), /à garder/);
  assert.match(fs.readFileSync(path.join(app, 'qwen.css'), 'utf8'), /neuf/); assert.match(fs.readFileSync(path.join(app, 'data/avant-maj/qwen.css'), 'utf8'), /vieux/); if (WIN) assert.ok(fs.existsSync(path.join(app, 'QwenAgent.exe')));
  console.log('ok');
} finally { await fetch(U + '/api/quit', { method: 'POST', body: '{}' }).catch(() => {}); gh.close(); gh.closeAllConnections(); await dors(1200); try { fs.rmSync(T, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {} } // le navigateur intégré peut tenir le dossier encore un peu
process.exit(process.exitCode || 0);

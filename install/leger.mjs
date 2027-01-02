// The smaller models, with llama.cpp, for the computers Qwen4 35B does not fit.
//   node install/leger.mjs [--model ornith|petit]     called by install.ps1 and install.sh; safe to run again, downloads continue where they stopped
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync, execFileSync } from 'node:child_process'; import { createHash } from 'node:crypto'; import { fileURLToPath, pathToFileURL } from 'node:url'; import { detecte, choisit } from './materiel.mjs';
const APP = path.dirname(path.dirname(fileURLToPath(import.meta.url))), DATA = process.env.QA_DATA || path.join(APP, 'data'), LMS = path.join(os.homedir(), '.lmstudio/models'), WIN = process.platform === 'win32', EXE = WIN ? 'llama-server.exe' : 'llama-server';
const VERSION = 'b13880', BASE = `https://github.com/ggml-org/llama.cpp/releases/download/${VERSION}/`;
// name -> SHA-256, from the release page
const PAQUETS = {
  'win32-x64-cuda': [['llama-b13880-bin-win-cuda-12.4-x64.zip', '657ff47fece15f540d82dc7cd4fd351bb186a112566e87fd7976cf2e15195eba'], ['cudart-llama-bin-win-cuda-12.4-x64.zip', '8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6']],
  'win32-x64-vulkan': [['llama-b13880-bin-win-vulkan-x64.zip', '7cdfd16bd222b31295d97ef27154d55a0604b097fa6231e773dd00152900b95a']],
  'win32-x64-cpu': [['llama-b13880-bin-win-cpu-x64.zip', '7e68d505477f6389defca1a1108e3e2c513cdbce4ac6589070062e284c3c24f0']],
  'win32-arm64-cpu': [['llama-b13880-bin-win-cpu-arm64.zip', 'f19bcb167527a9aa6634d8ef6822fa8ec88264999a5d51ae3a404da8f80d8da5']],
  'linux-x64-cuda': [['llama-b13880-bin-ubuntu-cuda-12.8-x64.tar.gz', 'dfeb2fefaca387a269491794b9226ec448275d13bebbb88bb4e9210805f28491'], ['cudart-llama-b13880-bin-ubuntu-cuda-12.8-x64.tar.gz', '678db8c92426e809849e95dc90bd18e1e77906dd65b5e7a8f1e83c038e3196a1']],
  'linux-x64-vulkan': [['llama-b13880-bin-ubuntu-vulkan-x64.tar.gz', 'de8998146335e3b1b3a05833e465219c067ff10b4794c3b100fe20b45f6ddb35']],
  'linux-x64-cpu': [['llama-b13880-bin-ubuntu-x64.tar.gz', '968a0f3ce8e134d4495c13cbe3eedbbbd3f41e5955024181b2bdbf8d9d5cb2f6']],
  'linux-arm64-cpu': [['llama-b13880-bin-ubuntu-arm64.tar.gz', 'da51e4c1381085255733e5b2fb7b1d240ea63ec28e99ea19f57154dedd96fcb8']],
  'darwin-arm64-metal': [['llama-b13880-bin-macos-arm64.tar.gz', '9f245b4069528caf10d583ab8a99d784d5419fbae10915ec8f6af888b120d782']],
};
const sha = f => { const h = createHash('sha256'), fd = fs.openSync(f, 'r'), b = Buffer.alloc(1 << 22); for (let n; (n = fs.readSync(fd, b)) > 0;) h.update(b.subarray(0, n)); fs.closeSync(fd); return h.digest('hex'); };
// IPv4 first: where IPv6 to Hugging Face is broken, a download crawls for hours.
export function prend(url, f, somme, taille) {
  if (fs.existsSync(f) && sha(f) === somme) return; fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = f + '.part';
  // A complete but wrong .part can not be resumed: curl would fail on it for ever.
  if (taille && fs.existsSync(tmp) && fs.statSync(tmp).size >= taille && sha(tmp) !== somme) fs.rmSync(tmp);
  for (const ip of ['-4', '']) { const r = spawnSync(WIN ? 'curl.exe' : 'curl', [...(ip ? [ip] : []), '-L', '--fail', '--progress-bar', '--retry', '5', '-C', '-', '-o', tmp, url], { stdio: 'inherit' }); if (r.error) throw new Error('curl was not found.'); if (!r.status || fs.existsSync(tmp) && sha(tmp) === somme) break; if (!ip) throw new Error('The download stopped. Run the installer again: it continues where it stopped.'); }
  if (sha(tmp) !== somme) { fs.rmSync(tmp); throw new Error(path.basename(f) + ' is damaged. Run the installer again.'); } fs.renameSync(tmp, f);
}
const trouve = d => fs.existsSync(d) ? fs.readdirSync(d, { recursive: true }).map(f => path.join(d, f)).find(f => path.basename(f) === EXE) : null;
function moteur(quel) {
  const l = PAQUETS[`${process.platform}-${process.arch}-${quel}`]; if (!l) return null; const d = path.join(DATA, 'llama', VERSION + '-' + quel); let exe = trouve(d);
  if (!exe) { const prep = d + '.incoming'; fs.rmSync(prep, { recursive: true, force: true }); fs.mkdirSync(prep, { recursive: true }); for (const [n, s] of l) { const z = path.join(DATA, 'llama', n); prend(BASE + n, z, s); execFileSync(WIN ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/tar.exe') : 'tar', ['-xf', z, '-C', prep]); fs.rmSync(z); } fs.renameSync(prep, d); exe = trouve(d); }
  return exe;
}
// The graphics card, not the small chip inside the processor: with both, the model would be cut in two.
function carte(exe) {
  const r = spawnSync(exe, ['--list-devices'], { encoding: 'utf8', cwd: path.dirname(exe), windowsHide: true, timeout: 60000, env: { ...process.env, LD_LIBRARY_PATH: path.dirname(exe) } }); if (r.status) return null;
  const l = [...r.stdout.matchAll(/^\s+(\w+\d+): (.+) \((\d+) MiB/gm)].map(m => ({ id: m[1], nom: m[2], mo: +m[3] })), vraies = l.filter(x => !/Iris|UHD|HD Graphics|Radeon(\(TM\))? Graphics|llvmpipe|Paravirtual/i.test(x.nom)); return (vraies.length ? vraies : l.filter(x => !/llvmpipe|Paravirtual/i.test(x.nom))).sort((a, b) => b.mo - a.mo)[0] || '';
}

const dit = t => console.log('  ' + t), i = process.argv.indexOf('--model');
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) try {
  const seul = process.argv.includes('--moteur'), c = choisit(detecte(), seul ? 'petit' : i > 0 ? process.argv[i + 1] : ''); // --moteur: only the engine, for a model added from the app, which writes the settings itself
  if (c.modele === 'qwen4') throw new Error('Qwen4 35B is installed by install.ps1 or install.sh.');
  // A driver that is missing or too old: the next engine in the list, and the processor at worst.
  let exe, gpu; for (const q of [...new Set([c.moteur, ...(c.moteur === 'cuda' ? ['vulkan'] : []), 'cpu'])]) { dit(`llama.cpp ${VERSION} (${q})`); const x = moteur(q); if (!x) continue; exe = x; gpu = carte(exe); if (q === 'cpu' || gpu) break; dit(`no graphics card answers with ${q}`); }
  if (!exe) throw new Error(`There is no llama.cpp for ${process.platform} ${process.arch}. Use the app alone (-AppOnly or --app-only) with your own model server.`);
  dit(gpu ? `graphics card: ${gpu.nom}` : 'no graphics card: the processor will do the work, slowly');
  const reglages = { serverDir: path.dirname(exe), threads: Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2))), llamaArgs: ['--load-mode', 'none', ...(gpu ? ['--device', gpu.id] : ['--device', 'none'])] };
  if (seul) { console.log('MOTEUR ' + JSON.stringify(reglages)); process.exit(0); }
  dit(`${c.nom}, ${c.go} GB`);
  const model = path.join(LMS, c.depot, c.fichier); prend(`https://huggingface.co/${c.depot}/resolve/${c.commit}/${c.fichier}`, model, c.sha256, c.taille);
  const f = path.join(DATA, 'settings.json'); let avant = {}; try { avant = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
  fs.writeFileSync(f, JSON.stringify({ ...avant, model, ctx: c.ctx, ...reglages }, null, 2)); dit('settings written');
} catch (e) { console.error('  ' + e.message); process.exit(1); }

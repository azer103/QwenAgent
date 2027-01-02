// Compatibility pre-check: what this machine has, which model fits, what blocks. Changes nothing.
//   node install/preflight.mjs [--json] [--profile nvidia|amd|cpu|lowvram|nodriver|lowdisk] [--model qwen4|ornith|petit]
// The choice of model stays in materiel.mjs (the same one the installers use).
import fs from 'node:fs'; import os from 'node:os'; import { execFileSync } from 'node:child_process'; import { pathToFileURL } from 'node:url';
import { detecte, choisit, deja, MODELES } from './materiel.mjs';

// Simulated machines. They are inputs for tests and demos, not measurements.
export const PROFILES = {
  nvidia: { ram: 32, disk: 200, gpus: [{ nom: 'Simulated RTX 4070', marque: 'nvidia', vram: 12, cap: 8.9 }] },
  amd: { ram: 16, disk: 200, gpus: [{ nom: 'Simulated Radeon RX 6600', marque: 'amd', vram: 8 }] },
  cpu: { ram: 16, disk: 200, gpus: [] },
  lowvram: { ram: 16, disk: 200, gpus: [{ nom: 'Simulated GTX 1650', marque: 'nvidia', vram: 4, cap: 7.5 }] },
  nodriver: { ram: 16, disk: 200, gpus: [], sansPilote: 'nvidia' },
  lowdisk: { ram: 32, disk: 4, gpus: [] },
};
export const simulate = name => {
  const p = PROFILES[name]; if (!p) throw new Error(`Unknown profile: ${name} (${Object.keys(PROFILES).join(', ')})`);
  return { os: 'linux', arch: 'x64', distro: 'simulated', cores: 8, cpu: 'Simulated CPU', driver: '', simulated: name, ...structuredClone(p) };
};

export function host() {
  const h = detecte();
  h.cores = os.cpus().length; h.distro = os.type() + ' ' + os.release();
  try { h.distro = fs.readFileSync('/etc/os-release', 'utf8').match(/^PRETTY_NAME="?([^"\n]*)/m)[1]; } catch {}
  try { h.driver = execFileSync('nvidia-smi', ['--query-gpu=driver_version', '--format=csv,noheader'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 }).split('\n')[0].trim(); } catch { h.driver = ''; }
  try { const s = fs.statfsSync(os.homedir()); h.disk = Math.floor(s.bavail * s.bsize / 2 ** 30); } catch { h.disk = null; }
  return h;
}

export function assess(h, force = '', already = () => 0) {
  const blockers = [], warnings = [];
  let c;
  try { c = choisit(h, force); } catch (e) { return { compatible: false, host: h, model: null, quant: '', blockers: [e.message], warnings }; }
  const fits = m => h.disk == null || h.disk + already(m) >= m.disque;
  if (!force) for (const smaller of ['ornith', 'petit']) {
    if (fits(c) || MODELES[smaller].disque >= c.disque) continue;
    warnings.push(`${h.disk} GB free is not enough for ${c.nom} (${c.disque} GB): trying ${MODELES[smaller].nom}.`);
    c = choisit(h, smaller);
  }
  if (!fits(c)) blockers.push(`${h.disk} GB free, ${c.nom} needs about ${c.disque} GB.`);
  if (h.disk == null) warnings.push('Free disk space could not be read.');
  if (!['x64', 'arm64'].includes(h.arch)) blockers.push(`No llama.cpp build for the ${h.arch} processor. Use the app with a remote model server.`);
  if (h.sansPilote) warnings.push('An NVIDIA card is present but nvidia-smi does not answer: install or repair the driver. Until then the model does not use it.');
  if (!h.gpus.length) warnings.push('No usable graphics card: the processor will run the model, slowly.');
  else if (c.moteur === 'cpu') warnings.push('This graphics card has no supported engine: the processor will run the model.');
  else if (h.gpus[0].vram && h.gpus[0].vram < 5.5) warnings.push(`${h.gpus[0].vram} GB of graphics memory: part of the model may stay in RAM.`);
  if (h.ram < 8) warnings.push(`Only ${h.ram} GB of RAM: the model may be slow or fail to load.`);
  const quant = c.version || c.fichier?.match(/(Q\d[A-Z0-9_]*)\.gguf$/i)?.[1] || '';
  return { compatible: !blockers.length, host: h, model: { id: c.modele, name: c.nom, downloadGB: c.go, diskGB: c.disque, engine: c.moteur, context: c.ctx }, quant, blockers, warnings };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv, arg = n => { const i = a.indexOf(n); return i > 0 ? a[i + 1] || '' : ''; };
  try {
    const h = arg('--profile') ? simulate(arg('--profile')) : host();
    const r = assess(h, arg('--model'), h.simulated ? () => 0 : m => deja(m));
    if (a.includes('--json')) console.log(JSON.stringify(r, null, 2));
    else {
      console.log(`${h.simulated ? `SIMULATED profile "${h.simulated}"\n` : ''}OS      ${h.distro} (${h.arch})\nCPU     ${h.cpu}, ${h.cores} threads\nRAM     ${h.ram} GB\nGPU     ${h.gpus.map(g => `${g.nom} [${g.marque}${g.vram ? `, ${g.vram} GB` : ''}]`).join('; ') || 'none'}\nDriver  ${h.driver || 'n/a'}\nDisk    ${h.disk ?? '?'} GB free\n`);
      if (r.model) console.log(`Model   ${r.model.name} ${r.quant} (${r.model.engine}, ${r.model.downloadGB} GB download)`);
      for (const w of r.warnings) console.log('warn    ' + w);
      for (const b of r.blockers) console.log('STOP    ' + b);
    }
    process.exitCode = r.compatible ? 0 : 1;
  } catch (e) { console.error(e.message); process.exitCode = 2; }
}

// What this computer has, and the biggest model that runs well on it.
//   node install/materiel.mjs          in plain words
//   node install/materiel.mjs --json   for install.ps1 and install.sh   (--model qwen4|ornith|petit forces the choice)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { pathToFileURL } from 'node:url';
const run = (p, a) => { try { return execFileSync(p, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000, windowsHide: true }).trim(); } catch { return ''; } };

export const MODELES = {
  qwen4: { nom: 'Qwen4 35B-A3B', go: 36, disque: 60 },
  ornith: { nom: 'Ornith 1.5 9B', go: 5.6, disque: 9, depot: 'mradermacher/Huihui-Ornith-1.5-9B-abliterated-i1-GGUF', commit: 'a6d52bc87e9dce9d882a09c2de2d61ffe57e01e5', fichier: 'Huihui-Ornith-1.5-9B-abliterated.i1-Q4_K_M.gguf', taille: 5629109984, sha256: '5edf83bf8f412290ec9d6ead8a2ae33e94d534cc7e8ae9761df598511e5d2651' },
  petit: { nom: 'Qwen3.5 4B', go: 2.8, disque: 6, depot: 'insraq/Qwen3.5-4B-EmperoAI-Qwen3.8-Distill-Heretic-Abliterated-MTP-GGUF', commit: '538d127c4e8980283b36e68978ffa74534f4d194', fichier: 'Qwen3.5-4B-EmperoAI-Qwen3.8-Distill-Heretic-Abliterated-MTP-GGUF-Q4_K_M.gguf', taille: 2790000800, sha256: '7b95847ce1684f98d96f13bad2daaeffcfd2f95ea2ff3821ee68943590a10159' },
};

export function detecte() {
  const h = { os: process.platform, arch: process.arch, ram: Math.round(os.totalmem() / 2 ** 30), cpu: os.cpus()[0]?.model.trim() || '', gpus: [] };
  if (h.os === 'darwin') { h.gpus.push({ nom: h.cpu, marque: h.arch === 'arm64' ? 'apple' : '', vram: 0 }); return h; }
  for (const l of run('nvidia-smi', ['--query-gpu=name,memory.total,compute_cap', '--format=csv,noheader,nounits']).split('\n')) { const [nom, mo, cap] = l.split(/,\s*/); if (+mo) h.gpus.push({ nom, marque: 'nvidia', vram: +(mo / 1024).toFixed(1), cap: +cap || 0 }); }
  if (h.os === 'win32') {
    const s = run('powershell.exe', ['-NoProfile', '-Command', "ConvertTo-Json -Compress @(Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue|%{@{n=$_.DriverDesc;m=[string]$_.'HardwareInformation.qwMemorySize'}})"]);
    let l = []; try { l = [JSON.parse(s)].flat(); } catch {} for (const { n, m } of l) { const marque = /radeon|\bamd\b/i.test(n) ? 'amd' : /intel/i.test(n) ? 'intel' : ''; if (marque) h.gpus.push({ nom: n, marque, vram: +((+m || 0) / 2 ** 30).toFixed(1) }); }
  } else for (const c of fs.existsSync('/sys/class/drm') ? fs.readdirSync('/sys/class/drm').filter(x => /^card\d+$/.test(x)) : []) {
    const d = `/sys/class/drm/${c}/device/`, lit = f => { try { return fs.readFileSync(d + f, 'utf8').trim(); } catch { return ''; } }, marque = { '0x1002': 'amd', '0x8086': 'intel' }[lit('vendor')]; if (!marque) continue;
    let pci = ''; try { pci = path.basename(fs.realpathSync(d)); } catch {} h.gpus.push({ nom: run('lspci', ['-s', pci]).replace(/^.*?: /, '') || marque.toUpperCase(), marque, vram: +((+lit('mem_info_vram_total') || 0) / 2 ** 30).toFixed(1) });
  }
  h.gpus.sort((a, b) => b.vram - a.vram); return h;
}

// The cards Strata has an engine for. Radeon RX 6600, 7600, 9060 and up and PRO R9700 (not the 6500, not the chips inside a processor); Arc B-series.
export const STRATA_AMD = n => /RX\s*(6[6-9]\d\d|7[6-9]\d\d|90\d\d)|R9700/i.test(n), STRATA_INTEL = n => /Arc.*\bB(5[78]0|[567]0|65)\b/i.test(n);
export function choisit(h, force) {
  const g = h.gpus[0] || { nom: '', marque: '', vram: 0 }, mac = g.marque === 'apple';
  const strata = mac || h.arch === 'x64' && (g.marque === 'nvidia' && g.cap >= 6 || g.marque === 'amd' && STRATA_AMD(g.nom) || g.marque === 'intel' && STRATA_INTEL(g.nom));
  const memoire = mac ? h.ram * .66 : g.vram; // a Mac shares its memory with the graphics chip
  // Qwen4 35B wherever it can run: measured at 25 tokens/s with 5 GB of graphics memory and 16 GB of RAM. Under 24 GB, a Mac would read it from its disk.
  let modele = strata && (mac ? h.ram >= 23 : g.vram >= 5.5 && h.ram >= 15) ? 'qwen4' : memoire >= 5.5 && h.ram >= 7 || h.ram >= 30 && memoire >= 3.5 ? 'ornith' : 'petit';
  if (force) { if (!MODELES[force]) throw new Error('Unknown model: ' + force); if (force === 'qwen4' && !strata) throw new Error('Qwen4 35B needs an NVIDIA card (GTX 10 or newer), a Radeon RX 6600 or newer, an Arc B-series or an Apple chip.'); modele = force; }
  // Cards with room for the more precise build. 12 GB NVIDIA cards only with 32 GB of RAM: measured with that, not with less.
  const large = g.vram >= 15 || g.marque === 'nvidia' && g.cap >= 7.5 && g.vram >= 11.5 && h.ram >= 30;
  // rapide: measured with 8 GB, DFlash2 and the routing shortcut. exact: on large cards most experts fit, nothing is approximated. strata: no DFlash2 there (AMD, Intel, Mac, GTX 10), Strata's own settings.
  const reglage = modele !== 'qwen4' ? '' : g.marque !== 'nvidia' || g.cap < 7.5 ? 'strata' : large ? 'exact' : 'rapide';
  // The IQ2_S build is the one that fits small cards. IQ3_XXS keeps more quality, and is the only one the Mac engine reads.
  const version = modele !== 'qwen4' ? '' : mac || large ? 'GSQ-RCO-IQ3_XXS-abliterated' : 'GSQ-RCO-IQ2_S-abliterated';
  const moteur = modele === 'qwen4' ? 'strata' : g.marque === 'nvidia' && g.cap >= 5 ? 'cuda' : mac ? 'metal' : g.marque ? 'vulkan' : 'cpu', backend = modele === 'qwen4' ? { amd: 'amd', intel: 'intel' }[g.marque] || '' : '';
  const ctx = modele === 'qwen4' || memoire >= 7.5 ? 65536 : 32768;
  return { modele, ...MODELES[modele], moteur, backend, reglage, version, ctx, gpu: g.nom, marque: g.marque, vram: g.vram, ram: h.ram, teste: reglage === 'rapide' && h.os === 'win32' };
}

// What an interrupted install already left on the disk, in GB: it does not have to be free any more.
function deja(c) {
  let n = 0; const L = path.join(os.homedir(), '.lmstudio'), compte = d => { try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) compte(p); else n += fs.statSync(p).size; } } catch {} };
  const sous = d => { try { return fs.readdirSync(path.join(L, d)).map(x => path.join(L, d, x)); } catch { return []; } }; if (c.depot) compte(path.join(L, 'models', c.depot)); else [...sous('models'), ...sous('models/SC117'), ...sous('packs')].filter(p => /qwen4-35b/i.test(p)).forEach(compte); return Math.round(n / 2 ** 30);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv, h = detecte(), i = a.indexOf('--model');
  try { const c = choisit(h, i > 0 ? a[i + 1] : ''); console.log(a.includes('--json') ? JSON.stringify({ ...c, deja: deja(c) }) : `${c.gpu || h.cpu}${c.vram ? `, ${c.vram} GB` : ''}, ${h.ram} GB of RAM\n-> ${c.nom} (${c.go} GB to download, ${c.moteur})`); } catch (e) { console.error(e.message); process.exit(1); }
}

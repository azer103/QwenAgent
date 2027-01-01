// Turns the run config written by `strata launch` into the strata.json QwenAgent reads, with the measured fast settings.
// Usage: node install/strata-config.mjs <launch folder> <models folder> <QwenAgent data folder> [rapide|exact|strata]
// rapide: 8 to 12 GB NVIDIA cards, everything measured. exact: from 16 GB, or 12 GB with 32 GB of RAM, same drafter but no routing shortcut and Strata's own memory margins.
// strata: AMD, where DFlash2 does not exist. Strata's own settings, untouched.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Measured on an RTX 3070 Ti Laptop 8 GB / 16 GB RAM: 56 -> 120 tok/s on average (docs in the README).
const ARGS = { '--spec': '6', '--draft-conf': '0.55', '--adapt-async': '1', '--kv-resident': '65536', '--kv': 'q4_0', '--vram-reserve-mib': '64', '--pcie-frac': '1' };
// Never set STRATA_ROUTE_TAIL_SKIP to 1: faster, but it produced a repetition loop.
const ENV = { STRATA_ROUTE_PRIOR: '2', STRATA_ROUTE_TAIL_SKIP: '2', STRATA_SPEC_COST: '1', STRATA_RESIDENT_HEADROOM_GIB: '0.3', STRATA_RAM_KEEP_GIB: '0.3' };

const EXACT = { '--spec': '6', '--draft-conf': '0.55', '--adapt-async': '1' };

export function fastConfig(cfg, pack, mode = 'rapide') {
  const args = [...cfg.args];
  const set = (k, v) => { const i = args.indexOf(k); if (i < 0) args.push(k, v); else args[i + 1] = v; };
  if (mode !== 'strata') for (const [k, v] of Object.entries({ ...(mode === 'exact' ? EXACT : ARGS), '--draft': 'dflash2', '--draft-model': pack, '--draft-tap': 'block-input' })) set(k, v);
  if (!args.includes('--max-context')) set('--max-context', '65536');
  const out = { ...cfg, args, port: 8080, ...(mode !== 'strata' && { drafting: 'dflash2' }), env: { ...cfg.env, ...(mode === 'rapide' && ENV) } };
  for (const k of ['args_written', 'args_derived', 'own_gguf_dir', 'user_args', 'launch_set', 'ui_effort_base']) delete out[k];
  return out;
}

const readJSON = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const files = d => fs.existsSync(d) ? fs.readdirSync(d, { recursive: true }).map(f => path.join(d, f)) : [];

function main([launchDir, modelsDir, dataDir, mode = 'rapide']) {
  const cfg = files(launchDir).filter(f => f.endsWith('.json')).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
    .map(readJSON).find(c => Array.isArray(c?.args) && c.args.includes('--native') && /qwen4-35b/i.test(JSON.stringify(c.args)));
  if (!cfg) throw new Error(`No Qwen4 run config in ${launchDir}. Run install.ps1 again: the Strata step did not finish.`);
  const packs = [modelsDir, path.dirname(launchDir)].flatMap(files).filter(f => /qwen4-35b.*dflash2.*\.pack$/i.test(f));
  const pack = packs.find(f => /selq4/.test(f)) || packs[0]; // the q4 selector saves 174 MiB of VRAM: it matters on 8 GB
  if (!pack && mode !== 'strata') throw new Error('The DFlash2 drafter was not found. Run install.ps1 again.');
  const model = cfg.args[cfg.args.indexOf('--native') + 1];
  if (!fs.existsSync(model)) throw new Error('Model file not found: ' + model);
  const target = path.join(path.dirname(model), 'strata.json');
  if (fs.existsSync(target)) fs.copyFileSync(target, target + '.bak');
  fs.writeFileSync(target, JSON.stringify({ ...fastConfig(cfg, pack, mode), log: path.join(dataDir, 'strata.log') }, null, 2));
  fs.mkdirSync(dataDir, { recursive: true });
  const settingsFile = path.join(dataDir, 'settings.json');
  fs.writeFileSync(settingsFile, JSON.stringify({ ...readJSON(settingsFile), model }, null, 2));
  console.log('Fast settings written: ' + target);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
}

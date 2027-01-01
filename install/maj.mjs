// Updates QwenAgent in place: node install/maj.mjs   (the app's update button runs this file)
// Saved anywhere else, it finds the app through its desktop shortcut, or takes its folder: node maj.mjs <folder>
// Conversations, settings (data/), your own skills and the model are never touched. Replaced files are kept in data/avant-maj.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync, spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { createInterface } from 'node:readline/promises';
const WIN = process.platform === 'win32', ARCHIVE = process.env.QA_ARCHIVE || 'https://github.com/dxw1d/QwenAgent/archive/refs/heads/feat/linux-liquid-glass-tui.tar.gz';
const args = process.argv.slice(2), iPort = args.indexOf('--port'), auBouton = iPort >= 0, donne = args.find((a, i) => !a.startsWith('--') && i !== iPort + (auBouton ? 1 : NaN));
const fr = process.env.QA_LANGUE === 'fr', dit = (f, e) => console.log('  ' + (fr ? f : e)), dors = ms => new Promise(r => setTimeout(r, ms));
const run = (prog, a, o = {}) => execFileSync(prog, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...o }).trim();
const ps = c => run('powershell.exe', ['-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + c]);
const estAppli = d => !!d && fs.existsSync(path.join(d, 'server.js')) && fs.existsSync(path.join(d, 'install'));
function dossier() {
  if (donne) { if (!estAppli(path.resolve(donne))) throw new Error('QwenAgent is not in ' + path.resolve(donne)); return path.resolve(donne); }
  const ici = path.dirname(path.dirname(fileURLToPath(import.meta.url))); if (estAppli(ici)) return ici;
  if (WIN) { const d = ps("(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'QwenAgent.lnk')).WorkingDirectory"); if (estAppli(d)) return d; }
  throw new Error('QwenAgent was not found. Give its folder:  node maj.mjs "C:\\path\\to\\QwenAgent"');
}
const fichiers = d => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(d, path.join(e.parentPath, e.name)));
async function ferme(app, port) {
  const appelle = (p, b) => fetch(`http://127.0.0.1:${port}/api/${p}`, { ...b, signal: AbortSignal.timeout(2000) }).then(r => r.ok && r.json(), () => null);
  if (WIN) ps(`$d=${litteral(app + path.sep)};$p=Get-Process QwenAgent,Terminal,Voix -ErrorAction SilentlyContinue|?{$_.Path -and $_.Path.StartsWith($d,'OrdinalIgnoreCase')};$p|%{[void]$_.CloseMainWindow()};if($p){Start-Sleep 2};$p|?{-not $_.HasExited}|Stop-Process -Force -ErrorAction SilentlyContinue;exit 0`);
  await appelle('quit', { method: 'POST', body: '{}' });
  for (let i = 0; i < 40; i++) { if (!await appelle('ping')) return; await dors(500); } throw new Error(fr ? 'QwenAgent ne se ferme pas. Ferme-le, puis recommence.' : 'QwenAgent does not close. Close it, then try again.');
}
const litteral = s => `'${s.replace(/'/g, "''")}'`;
const construit = d => run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(d, 'native/build.ps1')]);
function rouvre(app, ouverte) {
  const exe = path.join(app, 'QwenAgent.exe'), [prog, a] = WIN && !process.env.QA_SANS_FENETRE && fs.existsSync(exe) ? [exe, []] : [process.execPath, ['server.js', ...(ouverte ? ['--no-window'] : [])]];
  spawn(prog, a, { cwd: app, detached: true, stdio: 'ignore' }).unref();
}

let app, tmp, ferme_ = false, code = 0;
try {
  console.log('\nQwenAgent\n'); app = dossier(); const version = d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'version.json'), 'utf8')).version; } catch { return '1.0'; } }, avant = version(app);
  const port = auBouton ? +args[iPort + 1] : (() => { try { return JSON.parse(fs.readFileSync(path.join(app, 'data/settings.json'), 'utf8')).port; } catch {} })() || 7777;
  dit('Téléchargement…', 'Downloading…'); tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qwenagent-maj-')); const tgz = path.join(tmp, 'q.tar.gz'), neuf = path.join(tmp, 'neuf'); fs.mkdirSync(neuf);
  const r = await fetch(ARCHIVE, { signal: AbortSignal.timeout(300000) }); if (!r.ok) throw new Error('GitHub: HTTP ' + r.status); fs.writeFileSync(tgz, Buffer.from(await r.arrayBuffer()));
  run(WIN ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/tar.exe') : 'tar', ['-xzf', tgz, '-C', neuf, '--strip-components=1']); if (!estAppli(neuf)) throw new Error('The downloaded archive is not QwenAgent.');
  // La fenêtre se compile à part : si ça échoue, l'appli d'avant n'a pas bougé.
  if (WIN) { dit('Préparation de la fenêtre…', 'Building the window…'); construit(neuf); }
  // Un dossier cloné avec Git avance avec Git : ce que l'utilisateur y a changé n'est jamais écrasé.
  let git = false; if (fs.existsSync(path.join(app, '.git'))) { try { run('git', ['--version']); git = true; } catch {} }
  if (git) {
    run('git', ['-C', app, 'fetch', '-q', 'origin', 'main']); const gene = run('git', ['-C', app, 'diff', '--name-only', 'HEAD']).split('\n').filter(Boolean), change = run('git', ['-C', app, 'diff', '--name-only', 'HEAD', 'FETCH_HEAD']).split('\n'), deux = gene.filter(f => change.includes(f));
    if (deux.length) throw new Error(fr ? `Tu as modifié des fichiers que la mise à jour change aussi : ${deux.join(', ')}. Mets-les de côté (git stash), puis recommence.` : `You changed files that the update also changes: ${deux.join(', ')}. Put them aside (git stash), then try again.`);
  }
  dit('Fermeture de QwenAgent…', 'Closing QwenAgent…'); await ferme(app, port); ferme_ = true;
  dit('Remplacement des fichiers…', 'Replacing the files…');
  if (git) run('git', ['-C', app, 'merge', '-q', '--ff-only', 'FETCH_HEAD']);
  const garde = path.join(app, 'data/avant-maj'), faits = []; fs.rmSync(garde, { recursive: true, force: true });
  try {
    for (const f of fichiers(neuf)) {
      if (git && !/^[^\\/]+\.exe$/.test(f)) continue; const de = path.join(neuf, f), vers = path.join(app, f), vieux = fs.existsSync(vers); if (vieux && fs.readFileSync(de).equals(fs.readFileSync(vers))) continue;
      if (vieux) { fs.mkdirSync(path.dirname(path.join(garde, f)), { recursive: true }); fs.copyFileSync(vers, path.join(garde, f)); } faits.push([f, vieux]); fs.mkdirSync(path.dirname(vers), { recursive: true }); fs.copyFileSync(de, vers);
    }
  } catch (e) { for (const [f, vieux] of faits) try { vieux ? fs.copyFileSync(path.join(garde, f), path.join(app, f)) : fs.rmSync(path.join(app, f), { force: true }); } catch {} throw e; } // un fichier bloqué : tout revient comme avant
  dit(`Terminé : ${avant} → ${version(app)}`, `Done: ${avant} → ${version(app)}`);
} catch (e) { code = 1; console.error('\n  ' + (fr ? 'La mise à jour a échoué, rien n\'est perdu : ' : 'The update failed, nothing is lost: ') + [e.message.split('\n')[0], e.stderr, e.stdout].filter(Boolean).join('\n  ').slice(0, 1500)); }
finally { if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
if (ferme_) rouvre(app, auBouton);
if (code && WIN && process.stdin.isTTY) { const l = createInterface({ input: process.stdin, output: process.stdout }); await l.question(fr ? '\n  Entrée pour fermer ' : '\n  Press Enter to close '); l.close(); } else if (!code && WIN && auBouton) await dors(2500);
process.exit(code);

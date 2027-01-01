'use strict';
// L'atelier de QwenAgent, côté serveur : terminaux, commandes en arrière-plan, fichiers, différences, points de retour, Git, crochets et tâches prévues.
const { spawn, execFile } = require('child_process'), { StringDecoder } = require('string_decoder'), { createHash } = require('crypto'), path = require('path'), fs = require('fs'), os = require('os');
const { Ecran } = require('./terminal.js'), J = require('./commun.js'), { webSocket } = J;
const WIN = process.platform === 'win32';

// ---------------------------------------------------------------- différences entre deux textes (Myers), par blocs avec 3 lignes autour. null : le fichier n'existe pas
function compare(X, Y) {
  const n = X.length, m = Y.length, max = Math.min(n + m, 2500), o = max + 1, V = new Int32Array(2 * max + 3), traces = []; let fin = -1;
  for (let D = 0; D <= max && fin < 0; D++) {
    traces.push(V.slice(o - D - 1, o + D + 2));
    for (let k = -D; k <= D; k += 2) {
      let x = k === -D || k !== D && V[o + k - 1] < V[o + k + 1] ? V[o + k + 1] : V[o + k - 1] + 1, y = x - k;
      while (x < n && y < m && X[x] === Y[y]) { x++; y++; } V[o + k] = x; if (x >= n && y >= m) { fin = D; break; }
    }
  }
  if (fin < 0) return [...X.map(l => '-' + l), ...Y.map(l => '+' + l)]; // tout a changé : inutile de chercher
  const r = []; let x = n, y = m;
  for (let D = fin; D > 0; D--) {
    const v = traces[D], c = D + 1, k = x - y, q = k === -D || k !== D && v[c + k - 1] < v[c + k + 1] ? k + 1 : k - 1, px = v[c + q], py = px - q;
    while (x > px && y > py) { r.push(' ' + X[--x]); y--; } if (x === px) r.push('+' + Y[py]); else r.push('-' + X[px]); x = px; y = py;
  }
  while (x > 0) { r.push(' ' + X[--x]); } return r.reverse();
}
function diff(a, b, autour = 3) {
  const coupe = t => { if (t == null) return []; const l = t.replace(/^\uFEFF/, '').split(/\r?\n/); if (l.at(-1) === '') l.pop(); return l; }, A = coupe(a), B = coupe(b);
  let d = 0, fa = A.length, fb = B.length; while (d < fa && d < fb && A[d] === B[d]) d++; while (fa > d && fb > d && A[fa - 1] === B[fb - 1]) { fa--; fb--; }
  const avant = Math.max(0, d - autour), l = [...A.slice(avant, d).map(x => ' ' + x), ...compare(A.slice(d, fa), B.slice(d, fb)), ...A.slice(fa, fa + autour).map(x => ' ' + x)];
  const blocs = []; let na = avant + 1, nb = avant + 1, bloc = null, vides = 0, plus = 0, moins = 0;
  l.forEach((x, i) => {
    if (x[0] !== ' ') {
      if (!bloc) { const h = Math.max(0, i - autour), t = l.slice(h, i); bloc = { a: na - t.length, b: nb - t.length, l: t }; blocs.push(bloc); }
      bloc.l.push(x); vides = 0; if (x[0] === '+') { plus++; nb++; } else { moins++; na++; } return;
    }
    na++; nb++; if (bloc) { bloc.l.push(x); if (++vides > autour * 2) { bloc.l.splice(-(vides - autour)); bloc = null; } }
  });
  if (bloc && vides > autour) bloc.l.splice(-(vides - autour)); return { plus, moins, blocs };
}

// Classe les fichiers qui ressemblent à ce qu'il tape : ses lettres dans l'ordre, le nom avant le dossier.
function ressemble(q, f) {
  if (!q) return 1 / (1 + f.length); q = q.toLowerCase(); const g = f.toLowerCase(), nom = g.slice(g.lastIndexOf('/') + 1); if (nom === q) return 100; if (nom.startsWith(q)) return 60 - nom.length / 100; if (nom.includes(q)) return 40 - nom.length / 100; if (g.includes(q)) return 20 - g.length / 100;
  let i = 0; for (const c of g) if (c === q[i]) i++; return i === q.length ? 5 - g.length / 100 : -1;
}

// Une tâche prévue doit-elle partir ? PC éteint à l'heure dite : elle part à son retour, le même jour.
const jourDe = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const due = (p, d) => !!p.actif && p.dernier !== jourDe(d) && `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` >= p.heure && (p.jours?.length ? p.jours.includes(d.getDay() || 7) : (p.date || jourDe(d)) === jourDe(d));

// reglages() : les réglages ; previens(conversation, texte) : relance l'agent quand une de ses commandes finit ; parcourt : les fichiers d'un dossier ; partage(fichier) : son adresse d'aperçu
module.exports = ({ APP, DATA, log, readJSON, writeJSON, reglages, previens, parcourt, partage }) => {
  const dit = (e, code = 400, plus) => Object.assign(new Error(e), { http: code, plus });

  // ---------------------------------------------------------------- terminaux
  const terms = new Map(), fonds = new Map(); let nT = 0, nF = 0;
  // L'invite de PowerShell dit aussi dans quel dossier on est ; la sienne est gardée.
  const INVITE = "$global:__qa=$function:prompt;function global:prompt{[char]27+']9;9;'+$PWD.ProviderPath+[char]7+(& $global:__qa)}";
  const SHELLS = !WIN ? { sh: { nom: 'Terminal' } } : Object.fromEntries(Object.entries({
    powershell: { nom: 'PowerShell', cmd: `powershell.exe -NoLogo -NoExit -Command "${INVITE}"` }, pwsh: { nom: 'PowerShell 7', exe: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe', args: `-NoLogo -NoExit -Command "${INVITE}"` },
    cmd: { nom: 'Invite de commandes', cmd: 'cmd.exe' }, bash: { nom: 'Git Bash', exe: 'C:\\Program Files\\Git\\bin\\bash.exe', args: '-il' }, wsl: { nom: 'Linux (WSL)', exe: 'C:\\Windows\\System32\\wsl.exe', args: '' },
  }).filter(([k, s]) => k === 'wsl' ? fs.existsSync(path.join(process.env.LOCALAPPDATA || '', 'wsl')) || fs.existsSync(path.join(process.env.LOCALAPPDATA || '', 'Docker', 'wsl')) : !s.exe || fs.existsSync(s.exe)));
  const trame = (type, b) => { const h = Buffer.alloc(5); h[0] = type.charCodeAt(0); h.writeInt32LE(b.length, 1); return Buffer.concat([h, b]); };
  function ouvre({ cwd, shell, c = 100, r = 30 } = {}) {
    if (terms.size >= 12) throw dit('Déjà 12 terminaux ouverts : fermes-en un.');
    const id = 't' + ++nT, dir = cwd && fs.existsSync(cwd) ? path.resolve(cwd) : reglages().cwd, quoi = SHELLS[shell] ? shell : Object.keys(SHELLS)[0], s = SHELLS[quoi], env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' }; c = Math.max(20, Math.min(500, c | 0)); r = Math.max(4, Math.min(200, r | 0));
    const p = WIN ? spawn(path.join(APP, 'Terminal.exe'), [String(c), String(r), `"${dir.replace(/\\$/, '\\.')}"`, s.cmd || `"${s.exe}" ${s.args}`], { windowsVerbatimArguments: true, windowsHide: true, env }) : spawn(process.platform === 'darwin' ? 'sh' : 'script', process.platform === 'darwin' ? ['-c', 'cat -u | script -q /dev/null "$0"', process.env.SHELL || 'zsh'] : ['-qfc', process.env.SHELL || 'bash', '/dev/null'], { cwd: dir, env });
    const t = { id, p, e: new Ecran(c, r), subs: new Set(), shell: quoi, nom: s.nom, cwd: dir }, dec = new StringDecoder('utf8'); terms.set(id, t); let err = '';
    p.stdout.on('data', d => {
      t.e.ecris(dec.write(d)); for (const x of t.subs) x.dit(d);
      if ([...t.subs].some(x => x.s.writableLength > 2e6)) { p.stdout.pause(); const v = setInterval(() => { if ([...t.subs].every(x => x.s.writableLength < 2e5)) { clearInterval(v); p.stdout.resume(); } }, 40); } // un téléphone lent ne doit pas remplir la mémoire
    });
    p.stderr.on('data', d => { err += d; }); p.stdin.on('error', () => {});
    const fin = code => { if (!terms.delete(id)) return; for (const x of t.subs) { x.dit({ fini: code, err: err.slice(0, 300) }); x.s.end(); } }; p.on('error', e => { err = e.message; fin(-1); }); p.on('exit', fin); return t;
  }
  const touches = (t, x) => t.p.stdin.write(WIN ? trame('D', Buffer.from(x)) : x);
  function taille(t, c, r, qui) {
    c = Math.max(20, Math.min(500, c | 0)); r = Math.max(4, Math.min(200, r | 0)); if (c === t.e.c && r === t.e.r) return; t.e.taille(c, r); if (WIN) { const b = Buffer.alloc(4); b.writeInt16LE(c, 0); b.writeInt16LE(r, 2); t.p.stdin.write(trame('T', b)); }
    for (const x of t.subs) if (x !== qui) x.dit({ d: [c, r] }); // le même terminal ouvert ailleurs suit la taille du dernier qui s'en sert
  }
  function branche(req, s) {
    const t = terms.get(new URL(req.url, 'http://x').searchParams.get('id')); if (!t) return void s.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'); let recu = [], n = 0; const moi = { s }; s.setKeepAlive(true, 30000);
    moi.dit = webSocket(req, s, (m, fini) => { if ((n += m.length) > 2e6) return s.destroy(); recu.push(Buffer.from(m)); if (!fini) return; let x; try { x = JSON.parse(Buffer.concat(recu)); } catch { return s.destroy(); } finally { recu = []; n = 0; } if (typeof x.t === 'string') touches(t, x.t); if (Array.isArray(x.d)) taille(t, x.d[0], x.d[1], moi); });
    moi.dit({ d: [t.e.c, t.e.r] }); moi.dit(Buffer.from(t.e.serie())); t.subs.add(moi); s.on('close', () => t.subs.delete(moi));
  }
  const listeTerms = () => [...terms.values()].map(t => ({ id: t.id, nom: t.nom, shell: t.shell, titre: t.e.titre, cwd: t.e.dossier || t.cwd }));

  // ---------------------------------------------------------------- commandes en arrière-plan de l'agent
  const tue = p => WIN ? execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], () => {}) : (() => { try { process.kill(-p.pid, 'SIGKILL'); } catch {} })();
  function lance(command, cwd, sess) {
    const id = 'c' + ++nF, p = WIN ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + command], { cwd, windowsHide: true }) : spawn('bash', ['-lc', command], { cwd, detached: true });
    const f = { id, p, command, cwd, sess, out: '', lu: 0, debut: Date.now(), fin: 0, code: null, arrete: false }; fonds.set(id, f); for (const [k, x] of fonds) if (fonds.size > 40 && x.fin) fonds.delete(k);
    const lit = d => { f.out += d; if (f.out.length > 400000) { const n = f.out.length - 200000; f.out = f.out.slice(n); f.lu = Math.max(0, f.lu - n); } }; p.stdout.on('data', lit); p.stderr.on('data', lit);
    const fin = code => { if (f.fin) return; f.fin = Date.now(); f.code = code ?? -1; if (!f.arrete) previens(sess, `La commande en arrière-plan ${id} est terminée (code ${f.code}) : ${command.slice(0, 300)}\nFin de sa sortie :\n${f.out.slice(-2000).trim() || '(rien)'}`); }; p.on('error', e => { f.out += e.message; fin(-1); }); p.on('close', fin); return f;
  }
  // L'outil « commande » : la suite de la sortie depuis la dernière lecture, ou l'arrêt. « terminal » : ce qu'on voit dans le terminal de l'utilisateur.
  async function commande({ id, arreter }) {
    if (/^t\d*$|^terminal/i.test(id || 'terminal')) { const t = terms.get(id) || [...terms.values()].at(-1); return t ? `Terminal ${t.id} (${t.nom}, ${t.e.dossier || t.cwd}) :\n${t.e.texte(150) || '(vide)'}` : 'Aucun terminal ouvert.'; }
    const f = fonds.get(id); if (!f) return `Commande inconnue. ${[...fonds.values()].map(x => `${x.id} : ${x.command.slice(0, 80)} (${x.fin ? 'finie, code ' + x.code : 'en cours'})`).join('\n') || 'Aucune commande en arrière-plan.'}`;
    if (arreter && !f.fin) { f.arrete = true; tue(f.p); return `Commande ${id} arrêtée.`; }
    if (!f.fin && f.lu >= f.out.length) await new Promise(r => setTimeout(r, 3000)); // rien de neuf : on lui laisse un peu de temps, sinon il redemande en boucle
    const neuf = f.out.slice(f.lu); f.lu = f.out.length; return `${f.fin ? `Finie (code ${f.code})` : `En cours depuis ${Math.round((Date.now() - f.debut) / 1000)} s`}.\n${neuf.slice(-8000).trim() || '(rien de nouveau)'}`;
  }
  const listeFonds = () => [...fonds.values()].map(({ p, out, lu, ...f }) => ({ ...f, bout: out.slice(-300).trim().split('\n').at(-1) })).reverse();

  // ---------------------------------------------------------------- points de retour : avant chaque écriture de l'agent, le fichier est gardé tel qu'il était
  const POINTS = path.join(DATA, 'points'), dossier = id => path.join(POINTS, String(id).replace(/[^\w-]/g, '')), index = id => readJSON(path.join(dossier(id), 'index.json'), []);
  const lu = f => { try { return fs.readFileSync(f); } catch { return null; } };
  function empreinte(id, f) { // null : il n'existe pas ; false : trop gros pour être gardé
    try { if (fs.statSync(f).size > 8e6) return false; } catch { return null; } const b = lu(f); if (!b) return null; const h = createHash('sha1').update(b).digest('hex'), d = path.join(dossier(id), h); if (!fs.existsSync(d)) { fs.mkdirSync(dossier(id), { recursive: true }); fs.writeFileSync(d, b); } return h;
  }
  function garde(id, t, f) { const l = index(id); let p = l.at(-1); if (p?.t !== t) l.push(p = { t, f: {} }); if (f in p.f) return; p.f[f] = empreinte(id, f); fs.mkdirSync(dossier(id), { recursive: true }); writeJSON(path.join(dossier(id), 'index.json'), l); }
  const origine = (id, depuis = 0) => { const o = {}; for (const p of index(id)) if (p.t >= depuis) for (const [f, h] of Object.entries(p.f)) if (!(f in o)) o[f] = h; return o; }; // chaque fichier, comme il était avant ce moment
  const contenu = (id, h) => h ? lu(path.join(dossier(id), h)) : null;
  function remet(id, o) { const rates = []; for (const [f, h] of Object.entries(o)) try { if (h === false) throw 0; if (h === null) fs.rmSync(f, { force: true }); else { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, contenu(id, h)); } } catch { rates.push(path.basename(f)); } return rates; }
  // Revient avant le message t. Ce qui est défait est gardé une fois, pour pouvoir changer d'avis.
  function revient(sess, t, { fichiers = true, messages = true } = {}) {
    const i = sess.messages.findIndex(m => m.t === t), o = fichiers ? origine(sess.id, t) : {}, l = index(sess.id), d = dossier(sess.id); if (messages && i < 0) throw dit('Ce message a été résumé : seuls les fichiers peuvent revenir en arrière.');
    const avant = { t: Date.now(), f: Object.fromEntries(Object.keys(o).map(f => [f, empreinte(sess.id, f)])), index: fichiers ? l : null, messages: messages ? sess.messages.slice(i) : null, ctx: sess.ctxUsed };
    fs.mkdirSync(d, { recursive: true }); writeJSON(path.join(d, 'retour.json'), avant); const rates = remet(sess.id, o); if (fichiers) writeJSON(path.join(d, 'index.json'), l.filter(p => p.t < t));
    let texte = ''; if (messages) { texte = String(sess.messages[i].content); sess.messages = sess.messages.slice(0, i); sess.ctxUsed = Math.round(JSON.stringify(sess.messages).length / 3.5); delete sess.taches; } return { texte, fichiers: Object.keys(o).length, rates };
  }
  function annuleRetour(sess) {
    const f = path.join(dossier(sess.id), 'retour.json'), r = readJSON(f, null); if (!r) throw dit('Rien à rétablir.'); const rates = remet(sess.id, r.f); if (r.index) writeJSON(path.join(dossier(sess.id), 'index.json'), r.index);
    if (r.messages) { sess.messages.push(...r.messages); sess.ctxUsed = r.ctx; } fs.rmSync(f, { force: true }); return { rates };
  }
  const texteDe = b => b == null ? null : b.subarray(0, 8000).includes(0) ? undefined : b.toString('utf8');
  const enDiff = (a, b) => a === undefined || b === undefined ? { binaire: true, plus: 0, moins: 0, blocs: [] } : diff(a, b);
  function modifs(id) { return Object.entries(origine(id)).map(([f, h]) => { if (h === false) return { f, plus: 0, moins: 0, gros: true }; const a = contenu(id, h), b = lu(f); if (a && b && a.equals(b) || !a && !b) return null; const { plus, moins } = enDiff(texteDe(a), texteDe(b)); return { f, plus, moins, etat: h === null ? 'neuf' : b ? 'change' : 'parti' }; }).filter(Boolean); }

  // ---------------------------------------------------------------- Git
  const git = (cwd, ...a) => new Promise((ok, non) => execFile('git', ['-C', cwd, '-c', 'core.quotepath=off', ...a], { windowsHide: true, maxBuffer: 3e7, timeout: 120000, encoding: 'buffer', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } }, (e, o, err) => e ? non(dit(e.code === 'ENOENT' ? 'Git n\'est pas installé.' : (String(err) || e.message).trim().slice(0, 600))) : ok(o)));
  const racine = async cwd => { try { return path.resolve(String(await git(cwd, 'rev-parse', '--show-toplevel')).trim()); } catch { return null; } };
  function litStatut(s) { // « git status --porcelain=v1 -z --branch »
    const l = s.split('\0'), r = { branche: '', suivie: '', avance: 0, retard: 0, fichiers: [] };
    for (let i = 0; i < l.length; i++) {
      if (l[i].startsWith('## ')) { const m = l[i].slice(3).match(/^(?:No commits yet on )?(.+?)(?:\.\.\.(\S+))?(?: \[(?:ahead (\d+))?(?:, )?(?:behind (\d+))?(?:gone)?\])?$/); if (m) Object.assign(r, { branche: m[1], suivie: m[2] || '', avance: +m[3] || 0, retard: +m[4] || 0 }); continue; }
      if (l[i].length < 4) continue; const x = l[i].slice(0, 2), f = { f: l[i].slice(3), etat: x === '??' || /A/.test(x) ? 'neuf' : /D/.test(x) ? 'parti' : /U/.test(x) ? 'conflit' : 'change' }; if (/[RC]/.test(x)) f.avant = l[++i]; r.fichiers.push(f);
    }
    return r;
  }
  async function etatGit(cwd) {
    const r = await racine(cwd); if (!r) return { racine: null }; const e = litStatut(String(await git(r, 'status', '--porcelain=v1', '-z', '--branch', '-uall'))), n = new Map(); let l = []; try { l = String(await git(r, 'diff', 'HEAD', '--numstat', '--no-renames')).split('\n'); } catch {}
    for (const x of l) { const [p, m, f] = x.split('\t'); if (f) n.set(f, [+p || 0, +m || 0]); }
    e.total = e.fichiers.length; e.fichiers = e.fichiers.slice(0, 400).map(f => { const [plus, moins] = n.get(f.f) || (f.etat === 'neuf' ? [compte(path.join(r, f.f)), 0] : [0, 0]); return { ...f, plus, moins }; }); return { racine: r, distant: !!String(await git(r, 'remote')).trim(), ...e };
  }
  const compte = f => { try { if (fs.statSync(f).size > 1e6) return 0; const t = texteDe(fs.readFileSync(f)); return t ? t.split('\n').length - (t.endsWith('\n') ? 1 : 0) : 0; } catch { return 0; } };
  const dedans = (r, f) => { const p = path.resolve(r, String(f)), x = path.relative(r, p); if (!x || x.startsWith('..') || path.isAbsolute(x)) throw dit('Fichier hors du projet.'); return x.replace(/\\/g, '/'); };

  // ---------------------------------------------------------------- fichiers
  const POUBELLE = J.LIRE + 'Add-Type -AssemblyName Microsoft.VisualBasic;$p=$i|ConvertFrom-Json;if([IO.DriveInfo]::new($p).DriveType -ne "Fixed"){throw "pas de corbeille sur ce disque"};if([IO.Directory]::Exists($p)){[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p,"OnlyErrorDialogs","SendToRecycleBin")}else{[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p,"OnlyErrorDialogs","SendToRecycleBin")}';
  async function jette(p) { if (!WIN) { const d = path.join(os.homedir(), process.platform === 'darwin' ? '.Trash' : '.local/share/Trash/files'); fs.mkdirSync(d, { recursive: true }); return fs.renameSync(p, path.join(d, path.basename(p) + '.' + Date.now())); } await J.powershell(['-Command', POUBELLE], JSON.stringify(p), 60000); if (fs.existsSync(p)) throw dit('Windows ne l\'a pas mis à la corbeille : il est peut-être ouvert ailleurs.'); }
  const GENRE = f => /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/i.test(f) ? 'image' : /\.(mp4|webm|mov|mp3|wav|ogg|m4a|pdf)$/i.test(f) ? 'media' : '';
  function lire(f) {
    const s = fs.statSync(f), g = GENRE(f), base = { path: f, taille: s.size, t: s.mtimeMs, genre: g || 'texte' }; if (s.isDirectory()) throw dit('C\'est un dossier.'); if (g && !/\.svg$/i.test(f)) return { ...base, ...partage(f) };
    if (s.size > 3e6) return { ...base, genre: 'gros' }; const b = fs.readFileSync(f); if (b.subarray(0, 8000).includes(0)) return { ...base, genre: 'binaire' }; const t = b.toString('utf8'); return { ...base, crlf: /\r\n/.test(t), bom: t.startsWith('\uFEFF'), texte: t.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'), ...(/\.(html?|svg|md)$/i.test(f) && partage(f)) };
  }
  function ecrire(b) {
    const f = path.resolve(String(b.path)); let s = null; try { s = fs.statSync(f); } catch {} if (s && b.t && Math.abs(s.mtimeMs - b.t) > 2 && !b.force) throw dit('Ce fichier a changé sur le disque depuis que tu l\'as ouvert.', 409, { change: true });
    let t = String(b.texte ?? ''); if (b.crlf) t = t.replace(/\r?\n/g, '\r\n'); fs.writeFileSync(f, (b.bom ? '\uFEFF' : '') + t); return { t: fs.statSync(f).mtimeMs };
  }
  const listes = new Map(); // dossier -> { t, l } : la liste des fichiers, gardée 20 s pour suivre la frappe
  function fichiersDe(cwd) { let x = listes.get(cwd); if (!x || Date.now() - x.t > 20000) { listes.clear(); listes.set(cwd, x = { t: Date.now(), l: [...parcourt(cwd)] }); } return x.l; }
  const mentions = (cwd, q, n = 30) => fichiersDe(cwd).map(f => [ressemble(q, f), f]).filter(x => x[0] >= 0).sort((a, b) => b[0] - a[0]).slice(0, n).map(x => x[1]);
  async function cherche(cwd, q) {
    const out = [], bas = q.toLowerCase(); let i = 0; for (const f of fichiersDe(cwd)) {
      if (++i % 60 === 0) await new Promise(setImmediate); let b; try { const p = path.join(cwd, f); if (fs.statSync(p).size > 1e6) continue; b = fs.readFileSync(p); } catch { continue; } if (b.subarray(0, 8000).includes(0)) continue; const l = b.toString('utf8').split(/\r?\n/), la = []; for (let k = 0; k < l.length && la.length < 20; k++) if (l[k].toLowerCase().includes(bas)) la.push([k + 1, l[k].trim().slice(0, 200)]); if (la.length) out.push({ f, l: la }); if (out.length >= 60) break;
    } return out;
  }

  // ---------------------------------------------------------------- pièces jointes : gardées dans data/pieces, et le texte des images lu par Windows
  const LIRE_IMAGE = J.LIRE + `Add-Type -AssemblyName System.Runtime.WindowsRuntime;[void][Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime];[void][Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics,ContentType=WindowsRuntime];[void][Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime];
$m=[WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'}|select -First 1;function A($o,$t){$k=$m.MakeGenericMethod($t).Invoke($null,@($o));$k.Wait();$k.Result}
$f=A ([Windows.Storage.StorageFile]::GetFileFromPathAsync(($i|ConvertFrom-Json))) ([Windows.Storage.StorageFile]);$s=A ($f.OpenAsync('Read')) ([Windows.Storage.Streams.IRandomAccessStream]);$d=A ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder]);$b=A ($d.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$r=A ([Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages().RecognizeAsync($b)) ([Windows.Media.Ocr.OcrResult]);[Console]::OutputEncoding=[Text.Encoding]::UTF8;($r.Lines|%{$_.Text}) -join "\`n"`;
  async function piece(sess, nom, donnees) {
    const d = path.join(DATA, 'pieces', String(sess).replace(/[^\w-]/g, '') || 'x'); fs.mkdirSync(d, { recursive: true }); nom = path.basename(String(nom || 'fichier')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(-120) || 'fichier'; let f = path.join(d, nom); for (let i = 2; fs.existsSync(f); i++) f = path.join(d, nom.replace(/(\.[^.]*)?$/, ` (${i})$1`)); fs.writeFileSync(f, donnees);
    let texte = ''; if (WIN && /\.(png|jpe?g|bmp|gif|webp)$/i.test(nom)) texte = String(await J.powershell(['-Command', LIRE_IMAGE], JSON.stringify(f), 20000).catch(e => (log('image', e.message), ''))).trim(); return { path: f, nom, taille: donnees.length, genre: GENRE(f), texte: texte.slice(0, 6000) };
  }

  // ---------------------------------------------------------------- crochets : data/crochets.json, { "avant": [{ "outil": "bash", "commande": "…" }], "apres": […], "fin": […] }
  // La commande reçoit l'appel en JSON sur son entrée. « avant », code de sortie 2 : l'action est refusée, et ce qu'elle a écrit dit pourquoi.
  const CROCHETS = path.join(DATA, 'crochets.json');
  async function crochet(quand, x, cwd) {
    let texte = ''; for (const c of readJSON(CROCHETS, {})[quand] || []) {
      if (!c.commande || c.outil && !new RegExp(`^(?:${c.outil})$`).test(x.outil || '')) continue;
      const r = await new Promise(ok => { let o = ''; const p = WIN ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::InputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);' + c.commande], { cwd, windowsHide: true }) : spawn('bash', ['-c', c.commande], { cwd }), m = setTimeout(() => tue(p), 60000); p.stdin.on('error', () => {}); p.stdin.end(JSON.stringify(x)); p.stdout.on('data', d => o += d); p.stderr.on('data', d => o += d); p.on('error', e => ok({ code: 1, o: e.message })); p.on('close', code => { clearTimeout(m); ok({ code, o: o.trim() }); }); });
      if (quand === 'avant' && r.code === 2) return { refus: r.o || 'refusé par un crochet' }; if (r.o && quand === 'apres') texte += `\n[crochet] ${r.o.slice(0, 2000)}`;
    } return { texte };
  }

  // ---------------------------------------------------------------- tâches prévues
  const PREVUES = path.join(DATA, 'prevues.json'), prevues = () => readJSON(PREVUES, []);
  function prevoit(b) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.heure || '')) throw dit('Heure attendue : 08:30.'); if (!String(b.texte || '').trim()) throw dit('Dis ce qu\'il faut faire.'); const l = prevues().filter(p => p.id !== b.id), jours = (b.jours || []).filter(j => j >= 1 && j <= 7), d = new Date(), tard = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` >= b.heure;
    const p = { id: b.id || Date.now().toString(36), nom: String(b.nom || b.texte).trim().slice(0, 60), texte: String(b.texte).trim(), heure: b.heure, jours, cwd: b.cwd || reglages().cwd, actif: b.actif !== false, dernier: tard ? jourDe(d) : null }; if (!jours.length) { const q = new Date(+d + (tard ? 864e5 : 0)); p.date = b.date || jourDe(q); if (p.date !== jourDe(d)) p.dernier = null; } writeJSON(PREVUES, [...l, p]); return p;
  }
  function aFaire(d = new Date()) { const l = prevues(), x = l.filter(p => due(p, d)); if (x.length) { for (const p of x) { p.dernier = jourDe(d); if (!p.jours.length) p.actif = false; } writeJSON(PREVUES, l); } return x; }

  // ---------------------------------------------------------------- routes : /api/at/…
  async function route(quoi, b, charge, garde_) {
    const cwd = b.cwd && fs.existsSync(b.cwd) ? path.resolve(String(b.cwd)) : reglages().cwd, p = b.path && path.resolve(cwd, String(b.path)), sess = b.id ? charge(b.id) : null, faut = x => { if (!x) throw dit('Conversation introuvable.', 404); return x; };
    switch (quoi) {
      case 'terms': return { terms: listeTerms(), shells: Object.entries(SHELLS).map(([id, s]) => ({ id, nom: s.nom })) };
      case 'term/ouvre': return { id: ouvre({ ...b, cwd }).id };
      case 'term/ferme': { const t = terms.get(b.id); if (t) { t.p.stdin.end(); setTimeout(() => t.p.exitCode === null && tue(t.p), 1500); } return {}; }
      case 'fonds': return { fonds: listeFonds() };
      case 'fond': { const f = fonds.get(b.id); if (!f) throw dit('Commande inconnue.', 404); if (b.arrete && !f.fin) { f.arrete = true; tue(f.p); } return { out: f.out.slice(-60000), fin: f.fin, code: f.code }; }
      case 'liste': { const p = b.path ? path.resolve(cwd, String(b.path)) : cwd;
        const l = fs.readdirSync(p, { withFileTypes: true }).filter(e => e.name !== '.git' && !/^(System Volume Information|\$RECYCLE\.BIN)$/i.test(e.name)).slice(0, 2000).map(e => { let d = e.isDirectory(), s = null; try { s = d ? null : fs.statSync(path.join(p, e.name)); if (s?.isDirectory()) { d = true; s = null; } } catch {} return { nom: e.name, path: path.join(p, e.name), d, taille: s?.size, t: s?.mtimeMs }; });
        return { path: p, l: l.sort((x, y) => y.d - x.d || x.nom.localeCompare(y.nom, 'fr', { numeric: true, sensitivity: 'base' })) };
      }
      case 'lire': return lire(p);
      case 'ecrire': return ecrire(b);
      case 'nouveau': { const nom = String(b.nom || '').trim(); if (!nom || /[<>:"|?*]/.test(nom) || /(^|[\\/])\.\.([\\/]|$)/.test(nom)) throw dit('Nom invalide.'); const f = path.join(p, nom); if (fs.existsSync(f)) throw dit('Ce nom est déjà pris.'); if (b.dossier) fs.mkdirSync(f, { recursive: true }); else { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); } listes.clear(); return { path: f }; }
      case 'renomme': { const nom = String(b.nom || '').trim(); if (!nom || /[<>:"/\\|?*]/.test(nom) || /^\.+$/.test(nom)) throw dit('Nom invalide.'); const f = path.join(path.dirname(p), nom); if (fs.existsSync(f) && f.toLowerCase() !== p.toLowerCase()) throw dit('Ce nom est déjà pris.'); fs.renameSync(p, f); listes.clear(); return { path: f }; }
      case 'jette': await jette(p); listes.clear(); return {};
      case 'mentions': return { l: mentions(cwd, String(b.q || '')) };
      case 'cherche': return { l: String(b.q || '').trim().length < 2 ? [] : await cherche(cwd, String(b.q).trim()) };
      case 'modifs': return { l: modifs(faut(sess).id), retour: fs.existsSync(path.join(dossier(sess.id), 'retour.json')) };
      case 'modif': { const o = origine(faut(sess).id); if (!(p in o)) throw dit('Ce fichier n\'a pas été modifié ici.', 404); return enDiff(texteDe(contenu(sess.id, o[p])), texteDe(lu(p))); }
      case 'modif/annule': { const o = origine(faut(sess).id); if (!(p in o)) throw dit('Ce fichier n\'a pas été modifié ici.', 404); garde(sess.id, Date.now(), p); const r = remet(sess.id, { [p]: o[p] }); if (r.length) throw dit('Impossible de le remettre comme avant.'); return {}; }
      case 'revient': { const r = revient(faut(sess), +b.t, b); garde_(sess); return r; }
      case 'revient/combien': return { n: Object.keys(origine(faut(sess).id, +b.t)).length };
      case 'revient/annule': { const r = annuleRetour(faut(sess)); garde_(sess); return r; }
      case 'git': return await etatGit(cwd);
      case 'git/diff': { const r = await racine(cwd); if (!r) throw dit('Pas de dépôt Git ici.'); const f = dedans(r, b.f); let a = null; try { a = await git(r, 'show', 'HEAD:' + (b.avant ? dedans(r, b.avant) : f)); } catch {} return { ...enDiff(texteDe(a), texteDe(lu(path.join(r, f)))), path: path.join(r, f) }; }
      case 'git/commit': { const r = await racine(cwd), l = (b.fichiers || []).map(f => dedans(r, f)), m = String(b.message || '').trim(); if (!m) throw dit('Écris un message.'); if (!l.length) throw dit('Choisis au moins un fichier.'); await git(r, 'add', '-A', '--', ...l); return { texte: String(await git(r, 'commit', '-m', m, '--', ...l)).trim().split('\n')[0] }; }
      case 'git/annule': { const r = await racine(cwd), f = dedans(r, b.f); let suivi = true; try { await git(r, 'cat-file', '-e', 'HEAD:' + f); } catch { suivi = false; } if (suivi) await git(r, 'restore', '--source=HEAD', '--staged', '--worktree', '--', f); else { await git(r, 'rm', '--cached', '-q', '--ignore-unmatch', '--', f); await jette(path.join(r, f)); } return {}; }
      case 'git/branches': { const r = await racine(cwd); return { l: String(await git(r, 'for-each-ref', '--format=%(refname:short)', '--sort=-committerdate', '--count=60', 'refs/heads')).split('\n').filter(Boolean) }; }
      case 'git/branche': { const r = await racine(cwd), n = String(b.nom || '').trim(); if (!/^[^\s~^:?*[\\-][^\s~^:?*[\\]*$/.test(n)) throw dit('Nom de branche invalide.'); await git(r, 'switch', ...(b.neuve ? ['-c'] : []), n); return {}; }
      case 'git/pousse': { const r = await racine(cwd); let suivie = true; try { await git(r, 'rev-parse', '--abbrev-ref', '@{u}'); } catch { suivie = false; } await git(r, 'push', ...(suivie ? [] : ['-u', 'origin', 'HEAD'])); return {}; }
      case 'git/tire': await git(await racine(cwd), 'pull', '--ff-only'); return {};
      case 'git/histoire': { const r = await racine(cwd); let l = ''; try { l = String(await git(r, 'log', '-40', '--format=%h%x1f%an%x1f%ct%x1f%s')); } catch {} return { l: l.split('\n').filter(Boolean).map(x => { const [h, qui, t, s] = x.split('\x1f'); return { h, qui, t: t * 1000, s }; }) }; }
      case 'git/creer': await git(cwd, 'init', '-q'); return {};
      case 'prevues': return { l: prevues() };
      case 'prevoit': return prevoit(b);
      case 'prevue/ote': writeJSON(PREVUES, prevues().filter(x => x.id !== b.id)); return {};
      case 'crochets': if (b.texte === undefined) return { texte: fs.existsSync(CROCHETS) ? fs.readFileSync(CROCHETS, 'utf8') : '{\n  "avant": [],\n  "apres": [],\n  "fin": []\n}' }; { let v; try { v = JSON.parse(b.texte); } catch (e) { throw dit('JSON invalide : ' + e.message); } for (const c of Object.values(v).flat()) if (c?.outil) try { new RegExp(c.outil); } catch { throw dit('« outil » invalide : ' + c.outil); } fs.writeFileSync(CROCHETS, b.texte); return {}; }
    }
    throw dit('introuvable', 404);
  }
  function oublie(id) { for (const d of [dossier(id), path.join(DATA, 'pieces', String(id).replace(/[^\w-]/g, ''))]) if (path.dirname(d) !== DATA && path.basename(d) !== 'points' && path.basename(d) !== 'pieces') fs.rmSync(d, { recursive: true, force: true }); }
  function arrete() { for (const t of terms.values()) t.p.stdin.end(); for (const f of fonds.values()) if (!f.fin) { f.arrete = true; tue(f.p); } }
  return { route, branche, commande, lance, garde, crochet, piece, aFaire, oublie, arrete, prevoit, jette, enCours: () => [...fonds.values()].filter(f => !f.fin).length, ouverts: () => terms.size };
};
Object.assign(module.exports, { diff, ressemble, due, jourDe });

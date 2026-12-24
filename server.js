// QwenAgent : agent local façon Claude Code pour le modèle Qwen. Zéro dépendance npm (Node >= 20).
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { spawn, execFile } = require('child_process');

const APP = __dirname, DATA = path.join(APP, 'data'), SESS = path.join(DATA, 'sessions'), SKILLS = path.join(APP, 'skills');
for (const d of [DATA, SESS, SKILLS]) fs.mkdirSync(d, { recursive: true });
const SETTINGS_FILE = path.join(DATA, 'settings.json'), MCP_FILE = path.join(DATA, 'mcp.json'), LOG = path.join(DATA, 'app.log');
const HOME = os.homedir(), LMS = path.join(HOME, '.lmstudio'), WIN = process.platform === 'win32';
const MODEL_DIR = path.join(LMS, 'models/qwen4-35b-a3b/prepared/GSQ-RCO-IQ2_S-abliterated');

const DEFAULTS = {
  port: 7777,
  // Moteur : URL d'une API compatible OpenAI. Local par défaut ; peut pointer vers un autre PC (manageServer: false).
  apiUrl: 'http://127.0.0.1:8080', manageServer: true, modelName: 'qwen36',
  serverDir: path.join(LMS, 'extensions/backends/llama.cpp-win-x86_64-nvidia-cuda12-avx2-2.89.0'),
  cudaVendorDir: path.join(LMS, 'extensions/backends/vendor/win-llama-cuda12-vendor-v2'),
  model: path.join(MODEL_DIR, 'trunk40-GSQ-RCO-IQ2_S-abliterated.gguf'),
  ctx: 65536, kvType: 'q8_0', mtp: true, threads: 6,
  thinking: false, temperature: 0.6, permission: 'ask',
  cwd: fs.existsSync(path.join(HOME, 'Desktop')) ? path.join(HOME, 'Desktop') : HOME, compactAt: 0.8, maxToolOutput: 12000,
  phoneAccess: false, phonePort: 7778, previewPort: 7779,
};
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
// Écrit à côté puis renomme : une coupure en pleine écriture ne perd pas la conversation.
const writeJSON = (f, v) => { fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 2)); fs.renameSync(f + '.tmp', f); };
let settings = { ...DEFAULTS, ...readJSON(SETTINGS_FILE, {}) };
for (const k of ['engine', 'remoteUrl', 'remoteKey', 'template']) delete settings[k]; // anciens réglages Kaggle
if (!settings.phoneToken) { settings.phoneToken = require('crypto').randomBytes(18).toString('base64url'); writeJSON(SETTINGS_FILE, settings); }
const LESSONS = path.join(DATA, 'lecons.md');
const lessons = () => { try { return fs.readFileSync(LESSONS, 'utf8').trim(); } catch { return ''; } };
if (!fs.existsSync(MCP_FILE)) writeJSON(MCP_FILE, { servers: {} });
const log = (...a) => fs.appendFileSync(LOG, `[${new Date().toISOString()}] ${a.join(' ')}\n`);

// ---------------------------------------------------------------- moteur (llama-server)
let llama = null, llamaState = 'down', llamaErr = '', llamaTail = '';
async function llamaUp() {
  try { return (await fetch(settings.apiUrl + '/health', { signal: AbortSignal.timeout(3000) })).ok; } catch { return false; }
}
// Modèles .gguf installés (dossier de LM Studio) : l'utilisateur choisit dans l'appli.
const LABELS = [[/Qwen4-35B/i, 'Qwen4 35B', 'le plus fort'], [/Ornith-1\.5-9B/i, 'Ornith 1.5 9B', 'code, rapide (conseillé)'], [/Qwen3\.5-4B/i, 'Qwen3.8 4B', 'le plus rapide, tâches simples']];
function listModels() {
  const root = path.join(LMS, 'models'); let files = [];
  try { files = fs.readdirSync(root, { recursive: true }); } catch {}
  // À côté d'un strata.json, le -00001-of- est le fichier d'origine du même modèle : ne pas le lister deux fois.
  const double = f => /-00001-of-/i.test(f) && files.includes(path.join(path.dirname(f), 'strata.json'));
  return files.filter(f => /\.gguf$/i.test(f) && !/mmproj|imatrix|-000(?!01)\d\d-of-/i.test(f) && !double(f)).map(f => {
    const p = path.join(root, f), l = LABELS.find(([re]) => re.test(f));
    return { path: p, name: l?.[1] || path.basename(f, '.gguf'), hint: l?.[2] || '', size: fs.statSync(p).size };
  }).sort((a, b) => b.size - a.size);
}
async function ensureLlama() {
  if (llama && llamaState === 'ready') return; // occupé, il peut tarder à répondre à /health : ce n'est pas une panne
  if (await llamaUp()) return (llamaState = 'ready');
  if (!settings.manageServer) { llamaState = 'down'; throw new Error(`Le modèle ne répond pas sur ${settings.apiUrl}`); }
  if (llamaState !== 'starting') {
    if (!fs.existsSync(settings.model)) { llamaState = 'error'; llamaErr = 'Modèle introuvable : ' + settings.model; throw new Error(llamaErr); }
    llamaState = 'starting'; llamaErr = ''; llamaTail = '';
    const port = new URL(settings.apiUrl).port || '8080', big = fs.statSync(settings.model).size > 8e9;
    const args = ['-m', settings.model, '--fit', 'on', '--fit-target', '500', '-c', String(settings.ctx), '-np', '1',
      '-fa', 'on', '-ctk', settings.kvType, '-ctv', settings.kvType, '--jinja', '-t', String(settings.threads),
      // Par défaut llama-server garde jusqu'à 8 Go de vieilles conversations en RAM.
      '--cache-ram', big ? '0' : '512', '--ctx-checkpoints', '6',
      // Mesuré ici (RTX 3070 Ti 8 Go) : le gros modèle lit 7 fois plus vite par lots de 2048 ; les petits tiennent dans la carte, sans copie en RAM.
      ...(big ? ['-b', '2048', '-ub', '2048'] : ['--no-mmap']),
      '--port', port, '--host', '127.0.0.1', '--alias', settings.modelName];
    const template = path.join(path.dirname(settings.model), 'template-agent.jinja');
    if (fs.existsSync(template)) args.push('--chat-template-file', template);
    if (settings.mtp && /MTP/.test(settings.model)) args.push('--spec-type', 'draft-mtp');
    // Un strata.json à côté du modèle : il tourne avec Strata (même API), mesuré ici 3 à 4 fois plus rapide que llama.cpp sur Qwen4 35B.
    const strata = readJSON(path.join(path.dirname(settings.model), 'strata.json'), null);
    // Strata installé dans un dossier à part a son propre dossier local/ ; sinon il range tout dans %LOCALAPPDATA%.
    const strataLocal = strata && path.join(strata.cwd, '../../local');
    if (strata) {
      strata.args[strata.args.indexOf('--max-context') + 1] = String(settings.ctx);
      writeJSON(path.join(DATA, 'strata.json'), strata);
    }
    const p = llama = strata ? spawn(path.join(strata.cwd, 'python/python.exe'), ['-m', 'serve.server', '--engine', 'strata', '--config', path.join(DATA, 'strata.json'), '--host', '127.0.0.1', '--port', port, '--parallel', '1'], {
      cwd: strata.cwd, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
      env: { ...process.env, ...(fs.existsSync(strataLocal) && { LOCALAPPDATA: strataLocal }), PYTHONUTF8: '1', PYTHONNOUSERSITE: '1' },
    }) : spawn(path.join(settings.serverDir, 'llama-server.exe'), args, {
      cwd: settings.serverDir, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
      env: { ...process.env, PATH: `${settings.serverDir};${settings.cudaVendorDir};${process.env.PATH}` },
    });
    // Priorité basse : le modèle prend le CPU libre, mais Windows et les fenêtres restent fluides pendant qu'il génère.
    try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
    p.stderr.on('data', d => { llamaTail = (llamaTail + d).slice(-4000); });
    const gone = why => {
      if (llama !== p) return; llama = null; // arrêté exprès, ou déjà remplacé par un autre modèle
      if (llamaState === 'starting') { llamaState = 'error'; llamaErr = why + ' ' + llamaTail.slice(-600); } else llamaState = 'down';
      log('llama', why, llamaTail.slice(-600));
    };
    p.on('error', e => gone(e.message)); p.on('exit', code => gone(`Le modèle s'est arrêté (code ${code}).`));
  }
  for (let t = 0; t < 600; t++) {
    if (llamaState === 'error') throw new Error(llamaErr);
    if (llamaState === 'down') throw new Error('Le modèle a été arrêté.');
    if (await llamaUp()) return (llamaState = 'ready');
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('Le modèle met trop de temps à démarrer.');
}
async function stopLlama() {
  if (!settings.manageServer) return;
  const p = llama; llama = null; llamaState = 'down'; // taskkill /T : Strata fait tourner son moteur dans un processus enfant
  if (p) { if (p.exitCode === null) await new Promise(r => { p.once('exit', r); WIN ? execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], e => e && p.kill()) : p.kill(); }); }
  // Un serveur lancé ailleurs (ex. « Lancer Qwen local.bat ») bloquerait le port : on l'arrête aussi.
  else if (WIN && await llamaUp()) await new Promise(r => execFile('taskkill', ['/IM', 'llama-server.exe', '/F'], () => r()));
}

// ---------------------------------------------------------------- MCP (connecteurs, stdio JSON-RPC)
const mcp = new Map(); // nom -> {status, tools, error, proc, call}
function startMcp(name, cfg) {
  const st = { status: 'starting', tools: [], error: '', proc: null, pending: new Map(), seq: 0 };
  mcp.set(name, st);
  try {
    st.proc = spawn(WIN ? process.env.ComSpec || 'cmd.exe' : cfg.command, WIN ? ['/d', '/c', cfg.command, ...(cfg.args || [])] : cfg.args || [],
      { cwd: cfg.cwd || settings.cwd, env: { ...process.env, ...(cfg.env || {}) }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (e) { st.status = 'error'; st.error = e.message; return; }
  let buf = '';
  st.proc.stdout.on('data', d => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let msg; try { msg = JSON.parse(line); } catch { continue; }
      const p = msg.id != null && st.pending.get(msg.id);
      if (p) { st.pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message || 'erreur MCP')) : p.resolve(msg.result); }
    }
  });
  st.proc.stderr.on('data', d => { st.error = (st.error + d).slice(-1500); });
  st.proc.on('exit', code => { if (st.status !== 'stopped') { st.status = 'error'; st.error = `arrêté (code ${code}) ${st.error}`; } for (const p of st.pending.values()) p.reject(new Error('connecteur arrêté')); });
  const send = o => st.proc.stdin.write(JSON.stringify(o) + '\n');
  st.request = (method, params, ms = 60000) => new Promise((resolve, reject) => {
    const id = ++st.seq; st.pending.set(id, { resolve, reject }); send({ jsonrpc: '2.0', id, method, params });
    setTimeout(() => { if (st.pending.delete(id)) reject(new Error(`délai dépassé (${method})`)); }, ms);
  });
  (async () => {
    try {
      await st.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'QwenAgent', version: '1.0' } });
      send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      let cursor;
      do { const r = await st.request('tools/list', cursor ? { cursor } : {}); st.tools.push(...(r.tools || [])); cursor = r.nextCursor; } while (cursor);
      st.status = 'ready'; st.error = '';
    } catch (e) { st.status = 'error'; st.error = e.message + ' ' + st.error; }
  })();
}
function stopAllMcp() { for (const st of mcp.values()) { st.status = 'stopped'; try { st.proc?.kill(); } catch {} } mcp.clear(); }
function loadMcp() {
  stopAllMcp();
  const cfg = readJSON(MCP_FILE, { servers: {} }).servers || {};
  for (const [name, c] of Object.entries(cfg)) if (!c.disabled && c.command) startMcp(name, c);
}
const mcpToolName = (srv, t) => `mcp__${srv}__${t}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);

// ---------------------------------------------------------------- skills
function listSkills() {
  const out = [];
  for (const d of fs.readdirSync(SKILLS, { withFileTypes: true })) {
    const f = path.join(SKILLS, d.name, 'SKILL.md');
    if (!d.isDirectory() || !fs.existsSync(f)) continue;
    const txt = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '');
    const fm = (txt.match(/^---\s*\n([\s\S]*?)\n---/) || [])[1] || '';
    out.push({ name: (fm.match(/^name:\s*(.+)$/m) || [])[1]?.trim() || d.name, dir: d.name,
      description: (fm.match(/^description:\s*(.+)$/m) || [])[1]?.trim() || txt.replace(/^---[\s\S]*?---/, '').trim().slice(0, 150) });
  }
  return out;
}

// ---------------------------------------------------------------- outils
const T = (name, description, properties, required = []) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });
const S = d => ({ type: 'string', description: d }), N = d => ({ type: 'integer', description: d });
const BUILTIN = [
  T('read_file', 'Lit un fichier texte (lignes numérotées).', { path: S('chemin'), offset: N('1re ligne (1 par défaut)'), limit: N('nb de lignes (500 par défaut)') }, ['path']),
  T('write_file', 'Crée ou remplace entièrement un fichier.', { path: S('chemin'), content: S('contenu complet') }, ['path', 'content']),
  T('edit_file', 'Remplace un texte exact dans un fichier. old doit être unique sauf si all=true. Lis le fichier avant.', { path: S('chemin'), old: S('texte exact à remplacer'), new: S('nouveau texte'), all: { type: 'boolean', description: 'tout remplacer' } }, ['path', 'old', 'new']),
  T('list_dir', 'Liste un dossier.', { path: S('dossier (dossier de travail par défaut)') }),
  T('find_files', 'Trouve des fichiers par motif glob, ex. **/*.py', { pattern: S('motif glob'), path: S('dossier de départ') }, ['pattern']),
  T('grep', 'Cherche une expression régulière dans les fichiers.', { pattern: S('regex'), path: S('fichier ou dossier'), glob: S('filtre glob, ex. *.js'), ignore_case: { type: 'boolean' } }, ['pattern']),
  T('bash', WIN ? 'Exécute une commande PowerShell dans le dossier de travail (Windows).' : 'Exécute une commande bash dans le dossier de travail (Linux).', { command: S(WIN ? 'commande PowerShell' : 'commande bash'), timeout: N('secondes (120 par défaut, 600 max)') }, ['command']),
  T('envoyer_fichier', 'Affiche un fichier dans la conversation (image, PDF, page…). Inutile après write_file : c\'est automatique.', { path: S('chemin') }, ['path']),
  ...(WIN ? [T('tester_page', 'Ouvre une page HTML locale dans un navigateur au format téléphone et renvoie ce qui est visible, les erreurs JavaScript et les débordements.', { path: S('fichier .html'), clics: S('facultatif : boutons à cliquer avant de regarder (texte ou sélecteur CSS), séparés par |') }, ['path'])] : []),
  T('web_fetch', 'Télécharge une page web et renvoie son texte.', { url: S('URL http(s)') }, ['url']),
  T('skill', 'Charge les instructions complètes d\'un skill.', { name: S('nom du skill, ou nom/étape') }, ['name']),
  T('retenir', 'Enregistre une leçon pour tes prochaines sessions : erreur à ne plus refaire, préférence de l\'utilisateur, méthode qui a marché. Une phrase courte et générale.', { lecon: S('la leçon') }, ['lecon']),
];
// Outils sans permission : ils ne touchent ni aux fichiers de l'utilisateur ni au système.
const READ_ONLY = new Set(['read_file', 'list_dir', 'find_files', 'grep', 'skill', 'web_fetch', 'retenir', 'envoyer_fichier', 'tester_page']);

function allTools(sess) {
  if (sess.mode === 'chat') return BUILTIN.filter(t => t.function.name === 'web_fetch');
  const tools = [...BUILTIN];
  for (const [srv, st] of mcp) if (st.status === 'ready')
    for (const t of st.tools) tools.push({ type: 'function', function: { name: mcpToolName(srv, t.name), description: (t.description || '').slice(0, 600), parameters: t.inputSchema || { type: 'object', properties: {} } } });
  return tools;
}

const SKIP_DIRS = new Set(['node_modules', '.git', '__pycache__', '.venv', 'venv', 'dist', 'build', '.next', 'target']);
function* walk(dir, base = dir, budget = { n: 30000 }) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (--budget.n < 0) return;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) yield* walk(p, base, budget); }
    else yield path.relative(base, p).replace(/\\/g, '/');
  }
}
const globRe = g => new RegExp('^' + g.replace(/\\/g, '/').replace(/[.+^${}()|[\]]/g, '\\$&')
  .replace(/\*\*\//g, '\u0001').replace(/\*\*/g, '\u0002').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')
  .replace(/\u0001/g, '(?:.*/)?').replace(/\u0002/g, '.*') + '$', 'i');

function runShell(command, cwd, timeoutS, signal) {
  return new Promise(resolve => {
    const p = WIN ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + command], { cwd, windowsHide: true })
      : spawn('bash', ['-lc', command], { cwd, detached: true });
    let out = '', done = false;
    const finish = extra => { if (done) return; done = true; clearTimeout(timer); resolve((out + extra).trim() || '(aucune sortie)'); };
    const kill = msg => { if (WIN) execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], () => {}); else try { process.kill(-p.pid, 'SIGKILL'); } catch {} finish(msg); };
    const timer = setTimeout(() => kill(`\n[arrêté après ${timeoutS} s]`), timeoutS * 1000);
    signal?.addEventListener('abort', () => kill('\n[interrompu]'));
    p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
    p.on('close', code => finish(code ? `\n[code de sortie ${code}]` : ''));
    p.on('error', e => finish('\n[erreur] ' + e.message));
  });
}

const breathe = () => new Promise(setImmediate); // rend la main : l'interface répond pendant une longue recherche
async function runTool(name, a, sess, signal) {
  const abs = p => path.resolve(sess.cwd, p || '.');
  switch (name) {
    case 'read_file': {
      const f = abs(a.path);
      if (fs.statSync(f).isDirectory()) return 'C\'est un dossier : utilise list_dir.';
      const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/), start = Math.max(1, a.offset || 1), lim = a.limit || 500;
      const part = lines.slice(start - 1, start - 1 + lim).map((l, i) => `${start + i}\t${l.length > 2000 ? l.slice(0, 2000) + '…' : l}`);
      return part.join('\n') + (start - 1 + lim < lines.length ? `\n… (${lines.length} lignes au total, continue avec offset=${start + lim})` : '');
    }
    case 'write_file': {
      const f = abs(a.path); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, a.content);
      return `Écrit : ${f} (${a.content.split('\n').length} lignes)`;
    }
    case 'envoyer_fichier': { const f = abs(a.path); return fs.statSync(f).isFile() ? `Affiché : ${f}` : 'Erreur : ce n\'est pas un fichier.'; }
    case 'tester_page': return testPage(abs(a.path), sess.cwd, signal, a.clics);
    case 'edit_file': {
      const f = abs(a.path); let txt = fs.readFileSync(f, 'utf8'), old = a.old, neu = a.new;
      if (!txt.includes(old) && txt.includes('\r\n') && txt.includes(old.replace(/\r?\n/g, '\r\n'))) { old = old.replace(/\r?\n/g, '\r\n'); neu = neu.replace(/\r?\n/g, '\r\n'); }
      const n = txt.split(old).length - 1;
      if (!n) return 'Erreur : texte introuvable. Relis le fichier et copie le texte exact.';
      if (n > 1 && !a.all) return `Erreur : texte trouvé ${n} fois. Ajoute du contexte pour le rendre unique, ou all=true.`;
      fs.writeFileSync(f, txt.split(old).join(neu));
      return `Modifié : ${f} (${a.all ? n : 1} remplacement${n > 1 && a.all ? 's' : ''})`;
    }
    case 'list_dir': {
      const d = abs(a.path);
      const ents = fs.readdirSync(d, { withFileTypes: true }).slice(0, 500);
      return ents.map(e => e.isDirectory() ? e.name + '/' : `${e.name}  (${fmtSize(fs.statSync(path.join(d, e.name)).size)})`).join('\n') || '(vide)';
    }
    case 'find_files': {
      const re = globRe(a.pattern.includes('/') || a.pattern.startsWith('**') ? a.pattern : '**/' + a.pattern), out = [];
      let i = 0;
      for (const f of walk(abs(a.path))) { if (++i % 200 === 0) { await breathe(); if (signal.aborted) break; } if (re.test(f)) out.push(f); if (out.length >= 300) break; }
      return out.join('\n') || 'Aucun fichier.';
    }
    case 'grep': {
      const re = new RegExp(a.pattern, a.ignore_case ? 'i' : ''), root = abs(a.path), out = [];
      const fre = a.glob ? globRe(a.glob.includes('/') ? a.glob : '**/' + a.glob) : null;
      const one = !fs.statSync(root).isDirectory(); let i = 0;
      for (const rel of one ? [path.basename(root)] : walk(root)) {
        if (++i % 40 === 0) { await breathe(); if (signal.aborted) break; }
        if (fre && !fre.test(rel)) continue;
        const f = one ? root : path.join(root, rel);
        let buf; try { if (fs.statSync(f).size > 1e6) continue; buf = fs.readFileSync(f); } catch { continue; }
        if (buf.subarray(0, 8000).includes(0)) continue;
        buf.toString('utf8').split(/\r?\n/).forEach((l, i) => { if (out.length < 200 && re.test(l)) out.push(`${rel}:${i + 1}: ${l.trim().slice(0, 300)}`); });
        if (out.length >= 200) break;
      }
      return out.join('\n') || 'Aucun résultat.';
    }
    case 'bash': return runShell(a.command, sess.cwd, sess.stepCmds ? 1800 : Math.min(a.timeout || 120, 600), signal);
    case 'web_fetch': {
      if (!/^https?:\/\//i.test(a.url)) return 'Erreur : URL http(s) uniquement.';
      const r = await fetch(a.url, { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]), headers: { 'user-agent': 'Mozilla/5.0 QwenAgent' } });
      let t = await r.text();
      if (/html/i.test(r.headers.get('content-type') || '')) t = t.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ');
      return `HTTP ${r.status}\n${t.trim()}`;
    }
    case 'skill': { // « nom », ou « nom/étape » pour un skill découpé en étapes
      const [base, step] = String(a.name).split('/'), sk = listSkills().find(s => s.name === base || s.dir === base);
      if (!sk) return `Skill inconnu. Disponibles : ${listSkills().map(s => s.name).join(', ') || 'aucun'}`;
      const dir = path.join(SKILLS, sk.dir), f = path.join(dir, step ? path.basename(step, '.md') + '.md' : 'SKILL.md');
      if (!fs.existsSync(f)) return `Étape inconnue : ${step}`;
      const txt = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''), head = (txt.match(/^---\s*\n([\s\S]*?)\n---/) || [])[1] || '';
      const users = sess.messages.filter(m => m.role === 'user').length;
      // Pauses imposées par l'appli : un petit modèle local saute les « arrête-toi » écrits dans un texte.
      if (/^attendre: oui/m.test(head) && sess.stepAt === users) { sess.mute = true; return "Pas encore : l'utilisateur doit d'abord répondre. Présente-lui ce que tu as trouvé, pose ta question, puis termine ta réponse."; }
      sess.stepAt = users; sess.stepText = txt; if (/^message: oui/m.test(head)) sess.say = txt.replace(/^---[\s\S]*?\n---\s*/, '').trim(); // texte affiché tel quel, puis l'appli attend la réponse
      const only = (head.match(/^outils: (.+)$/m) || [])[1]; if (only) sess.stepTools = only.split(',').map(x => x.trim()); else delete sess.stepTools;
      const cmds = (head.match(/^commandes: (.+)$/m) || [])[1]; sess.stepName = `${sk.name}/${step || ''}`; sess.stepRan = false; // seules commandes acceptées pendant l'étape
      if (cmds) sess.stepCmds = cmds.split(',').map(x => path.join(dir, x.trim())); else delete sess.stepCmds;
      const next = (head.match(/^suite: (.+)$/m) || [])[1]; if (next) sess.nextStep = `${sk.name}/${next.trim()}`; else delete sess.nextStep;
      sess.nextIf = (head.match(/^suite_si: (.+)$/m) || [])[1]; // la suite ne se charge que si le message parle de ça
      const extra = fs.readdirSync(dir).filter(x => x !== 'SKILL.md' && !/^\d-/.test(x));
      return txt + (extra.length ? `\n\n(Fichiers du skill dans ${dir} : ${extra.join(', ')})` : '');
    }
    case 'retenir': {
      const all = (lessons() ? lessons().split('\n') : []).concat('- ' + String(a.lecon).replace(/\s+/g, ' ').trim());
      fs.writeFileSync(LESSONS, all.slice(-60).join('\n') + '\n'); // shortcut: garde les 60 dernières leçons, à trier à la main si ça déborde
      return 'Leçon enregistrée.';
    }
  }
  if (name.startsWith('mcp__')) {
    for (const [srv, st] of mcp) for (const t of st.tools) if (mcpToolName(srv, t.name) === name) {
      const r = await st.request('tools/call', { name: t.name, arguments: a }, 300000);
      const txt = (r.content || []).map(c => c.type === 'text' ? c.text : `[${c.type}]`).join('\n');
      return (r.isError ? 'Erreur : ' : '') + (txt || JSON.stringify(r.structuredContent || r));
    }
    return 'Connecteur indisponible.';
  }
  return `Outil inconnu : ${name}`;
}
const fmtSize = n => n < 1024 ? n + ' o' : n < 1048576 ? (n / 1024).toFixed(1) + ' Ko' : (n / 1048576).toFixed(1) + ' Mo';
function clip(s) {
  const max = settings.maxToolOutput;
  return s.length <= max ? s : s.slice(0, max * 0.7) + `\n\n… [${s.length - max} caractères coupés] …\n\n` + s.slice(-max * 0.3);
}

// ---------------------------------------------------------------- sessions
const sessFile = id => path.join(SESS, id.replace(/[^\w-]/g, '') + '.json');
const loadSess = id => readJSON(sessFile(id), null);
const saveSess = s => { s.updated = Date.now(); writeJSON(sessFile(s.id), s); };
const sessCache = new Map(); // fichier -> {t, meta}
function listSess() {
  return fs.readdirSync(SESS).filter(f => f.endsWith('.json')).map(f => {
    const p = path.join(SESS, f); let t = 0; try { t = fs.statSync(p).mtimeMs; } catch { return null; }
    if (sessCache.get(f)?.t !== t) { const s = readJSON(p, null); sessCache.set(f, { t, meta: s && { id: s.id, title: s.title, updated: s.updated, mode: s.mode || 'code', cwd: s.cwd } }); }
    return sessCache.get(f).meta;
  }).filter(Boolean).sort((a, b) => b.updated - a.updated);
}

function systemPrompt(sess) {
  const date = new Date().toLocaleDateString('fr-FR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  if (sess.mode === 'chat') return `Tu es QwenAgent, l'assistant de discussion privé de l'utilisateur. Réponds dans sa langue, de façon naturelle, claire et directe. Date : ${date}.
Si on te donne un lien ou s'il faut une information récente, lis la page avec web_fetch.`;
  const skills = listSkills(), learned = lessons();
  let proj = '';
  for (const n of ['AGENTS.md', 'QWEN.md', 'CLAUDE.md']) { const f = path.join(sess.cwd, n); if (fs.existsSync(f)) { proj = `\n\nInstructions du projet (${n}) :\n` + fs.readFileSync(f, 'utf8').slice(0, 8000); break; } }
  return `Tu es QwenAgent, un agent autonome installé sur ${WIN ? 'le PC Windows' : 'le serveur Linux'} de l'utilisateur. Tes outils agissent pour de vrai sur cette machine : tu as accès à tous ses fichiers, au terminal (${WIN ? 'PowerShell : ni &&, ni commandes Unix comme ls -la, grep ou touch' : 'bash'}) et à Internet. Réponds dans la langue de l'utilisateur, en peu de mots.
Dossier de travail : ${sess.cwd}
Date : ${date}

- Agis au lieu d'expliquer : crée, modifie et lance toi-même. Ne colle pas le code dans la conversation et ne dis jamais que tu n'as pas accès.
- Va jusqu'au bout de la demande sans t'arrêter à chaque étape. Pose une question seulement si tu es vraiment bloqué, ou si un skill te dit de t'arrêter pour demander : dans ce cas, arrête-toi vraiment.
- Lis un fichier avant de le modifier, ne devine pas son contenu. edit_file pour un changement, write_file pour un nouveau fichier.
- Vérifie : lance le code et lis la sortie, ou tester_page pour une page web (tout le contenu attendu doit être visible). En cas d'erreur, trouve la cause et corrige ; ne relance pas la même commande sans rien changer.
- L'utilisateur voit chaque fichier que tu écris dans la conversation, avec un aperçu, même sur son téléphone. Pour un fichier créé par une commande, appelle envoyer_fichier.
- Site ou page : mets-le dans son propre dossier avec un index.html, des chemins relatifs et un design soigné qui marche sur téléphone. Ne lance pas de serveur, l'aperçu suffit.
- Une commande qui ne se termine pas (serveur, watch) bloque : lance-la en arrière-plan.
- L'utilisateur te corrige, ou une erreur t'apprend quelque chose : appelle retenir.
- À la fin, réponds en 1 à 3 phrases, sans liste ni emoji : ce qui est fait et ce qui reste.` +
    (learned ? `\n\nLeçons apprises lors des sessions précédentes (applique-les) :\n${learned.slice(-6000)}` : '') +
    (skills.length ? `\n\nSkills disponibles (charge-en un avec l'outil skill dès que la tâche correspond) :\n` + skills.map(s => `- ${s.name} : ${s.description}`).join('\n') : '') + proj;
}

// ---------------------------------------------------------------- boucle agent
const runs = new Map(); // sessId -> {ctrl, perms: Map(id->resolve)}
async function* sse(body) {
  const dec = new TextDecoder(); let buf = '';
  for await (const chunk of body) {
    buf += dec.decode(chunk, { stream: true }); let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim(); if (data === '[DONE]') return;
      try { yield JSON.parse(data); } catch {}
    }
  }
}
// Une génération. Toujours en flux : fetch abandonne au bout de 5 min sans donnée, et l'avancement montre que ça travaille.
async function generate(messages, signal, emit, extra, onEvent) {
  const body = JSON.stringify({ model: settings.modelName, messages, temperature: settings.temperature, stream: true, stream_options: { include_usage: true }, return_progress: true, chat_template_kwargs: { enable_thinking: false }, ...extra });
  let r;
  for (let retry = 1; ; retry--) {
    await ensureLlama(); emit({ type: 'status', text: '' });
    try { r = await fetch(settings.apiUrl + '/v1/chat/completions', { method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (settings.apiKey || 'local') }, body }); break; }
    catch (e) { if (signal.aborted || !retry) throw e; log('moteur', 'injoignable, nouvel essai :', e.message); await new Promise(r => setTimeout(r, 1500)); } // le modèle a planté : on le relance une fois
  }
  if (!r.ok) throw new Error(`Moteur ${r.status} : ${(await r.text()).slice(0, 400)}`);
  for await (const ev of sse(r.body)) {
    if (ev.error) throw new Error('Moteur : ' + (ev.error.message || JSON.stringify(ev.error)).slice(0, 400));
    const p = ev.prompt_progress; if (p && p.total - (p.cache || 0) > 1500) emit({ type: 'progress', pct: Math.round((p.processed - (p.cache || 0)) / (p.total - (p.cache || 0)) * 100) });
    onEvent(ev);
  }
}
const estTokens = msgs => Math.round(JSON.stringify(msgs).length / 3.5);

async function compact(sess, emit, signal) {
  if (sess.messages.length < 2) return;
  emit({ type: 'status', text: 'Compactage de la conversation…' });
  const lines = sess.messages.map(m => m.role === 'tool' ? `[résultat outil] ${String(m.content).slice(0, 1500)}`
    : m.role === 'assistant' ? `[assistant] ${m.content || ''}${m.tool_calls ? ' ' + m.tool_calls.map(c => `{${c.function.name} ${c.function.arguments.slice(0, 400)}}`).join(' ') : ''}`
    : `[${m.role}] ${m.content}`);
  let transcript = lines.join('\n'); const maxChars = settings.ctx * 0.55 * 3.5;
  if (transcript.length > maxChars) transcript = '…' + transcript.slice(-maxChars);
  let summary = '';
  await generate([{ role: 'system', content: 'Tu résumes des conversations entre un utilisateur et un agent de programmation.' },
    { role: 'user', content: `Résume cette conversation pour que l'agent puisse continuer sans elle. Garde : la demande de l'utilisateur et ses préférences, les fichiers touchés (chemins exacts), les décisions, les erreurs rencontrées, ce qui est fini, ce qui reste à faire.\n\n${transcript}` }],
    signal, emit, { max_tokens: 2000 }, ev => { summary += ev.choices?.[0]?.delta?.content || ''; });
  if (!summary.trim()) throw new Error('Le résumé est vide, conversation gardée telle quelle.');
  sess.messages = [{ role: 'user', content: `[Résumé de la conversation précédente]\n${summary}\n\n(Continue à partir de là.)${sess.stepText ? '\n\nConsignes de l\'étape en cours du skill, à suivre à la lettre :\n' + sess.stepText : ''}` }];
  sess.ctxUsed = estTokens(sess.messages) + 2500; if (sess.stepAt != null) sess.stepAt = 1; // le résumé compte comme un message
  saveSess(sess); emit({ type: 'compact', summary, used: sess.ctxUsed, ctx: settings.ctx });
}

function stepAllows(sess, name, args) {
  if (name === 'write_file') { // seulement des paroles collées par l'utilisateur : le modèle en invente sinon
    const said = sess.messages.filter(m => m.role === 'user').map(m => String(m.content)).join('\n').replace(/\s+/g, ' ');
    const lines = String(args.content || '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    return /[\\/]sources[\\/]paroles\.txt$/.test(args.path || '') && lines.length > 0 && lines.every(l => said.includes(l));
  }
  if (name !== 'bash') return true;
  const cmd = String(args.command || '').trim().replace(/^&\s*/, '').replace(/^["']|(?<=\.ps1)["']/g, '');
  return sess.stepCmds.some(x => cmd.toLowerCase().startsWith(x.toLowerCase() + ' ')) && !/[;|\n]|\$\(/.test(cmd);
}
async function runAgent(sess, emit, run) {
  const { signal } = run.ctrl;
  if (llamaState !== 'ready') emit({ type: 'status', text: 'Démarrage du modèle…' });
  // Calculé une fois par tâche : s'il changeait en route (nouvelle leçon), le modèle relirait toute la conversation.
  const system = { role: 'system', content: systemPrompt(sess) }, tools = allTools(sess);
  const seen = new Map(); let loops = 0, empty = false; // anti-boucle : appels identiques sans changement entre deux
  for (let step = 0; step < 100; step++) {
    // Messages envoyés par l'utilisateur pendant la tâche : ajoutés avant le prochain tour du modèle.
    for (const text of run.queue.splice(0)) sess.messages.push({ role: 'user', content: `[Message de l'utilisateur envoyé pendant ta tâche]\n${text}` });
    if ((sess.ctxUsed || 0) > settings.ctx * settings.compactAt) await compact(sess, emit, signal);
    // Réglages d'échantillonnage recommandés pour Qwen ; presence_penalty limite les répétitions sans fin.
    let content = '', usage = null, timings = null, drafted = 0; const calls = [];
    const think = !empty && (!!settings.thinking || sess.stepAt != null); // sans réflexion, le modèle ne suit pas les étapes d'un skill
    const mute = sess.mute || empty && !(sess.stepCmds && !sess.stepRan); delete sess.mute; // un skill demande une pause : sans outils, l'agent ne peut que poser sa question
    try {
      await generate([system, ...sess.messages], signal, emit, { ...(mute ? {} : { tools: sess.stepTools ? tools.filter(t => sess.stepTools.includes(t.function.name)) : tools }), chat_template_kwargs: { enable_thinking: think },
        top_p: think ? 0.95 : 0.8, top_k: 20, min_p: 0, presence_penalty: 0.5 }, ev => {
        if (ev.usage) usage = ev.usage; if (ev.timings) timings = ev.timings;
        const d = ev.choices?.[0]?.delta; if (!d) return;
        if (d.reasoning_content) emit({ type: 'think', delta: d.reasoning_content });
        if (d.content) { content += d.content; emit({ type: 'text', delta: d.content }); }
        for (const tc of d.tool_calls || []) {
          const c = calls[tc.index ?? 0] ??= { id: '', type: 'function', function: { name: '', arguments: '' } };
          if (tc.id) c.id = tc.id; if (tc.function?.name) c.function.name += tc.function.name; if (tc.function?.arguments) c.function.arguments += tc.function.arguments;
          // Écrire un gros fichier prend du temps : on montre l'avancement.
          if (Date.now() - drafted > 400) { drafted = Date.now(); emit({ type: 'draft', name: c.function.name, path: (c.function.arguments.match(/"path"\s*:\s*"((?:[^"\\]|\\.)*)"/) || [])[1] || '', n: c.function.arguments.length }); }
        }
      });
    } catch (e) { if (content.trim()) { sess.messages.push({ role: 'assistant', content: content.split('</think>').pop().trim() }); saveSess(sess); } throw e; } // arrêt ou panne : on garde ce qui est déjà écrit
    const list = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${Date.now()}_${i}` }));
    sess.ctxUsed = usage ? usage.prompt_tokens + usage.completion_tokens : estTokens(sess.messages) + 3000;
    emit({ type: 'usage', used: sess.ctxUsed, ctx: settings.ctx, tps: timings?.predicted_per_second });
    // Le modèle laisse parfois fuiter une réflexion terminée par </think> dans la réponse : on garde la fin.
    const msg = { role: 'assistant', content: content.split('</think>').pop().split('<tool_call>')[0].trim() }; if (list.length) msg.tool_calls = list;
    sess.messages.push(msg); saveSess(sess);
    if (!list.length) {
      if (!msg.content && !empty) { sess.messages.pop(); empty = true; continue; } // il a réfléchi sans rien dire : on lui redemande une réponse écrite
      if (run.queue.length) { empty = false; continue; }
      if (!msg.content) { // toujours rien à dire : on montre au moins ce qui s'est passé
        const last = sess.messages.findLast(m => m.role === 'tool')?.content || '', t = (last.match(/^Erreur.*$/m) || ["Je n'ai pas réussi à finir. Envoie « continue » pour que je reprenne."])[0];
        msg.content = t; saveSess(sess); emit({ type: 'text', delta: t });
      }
      return;
    }
    const shown = [];
    for (const c of list) {
      let args; try { args = JSON.parse(c.function.arguments || '{}'); } catch { args = null; }
      emit({ type: 'tool_call', id: c.id, name: c.function.name, args: args ?? c.function.arguments });
      const sig = c.function.name + '\u0000' + c.function.arguments, n = (seen.get(sig) || 0) + 1;
      if (!READ_ONLY.has(c.function.name)) seen.clear(); // l'état a pu changer : refaire une autre action redevient utile
      seen.set(sig, n);
      let out;
      if (n > 1) {
        out = `Tu as déjà fait exactement cet appel (${n} fois) sans rien changer entre-temps : le résultat sera identique. Change d'approche, ou réponds à l'utilisateur avec ce que tu sais.`;
        if (++loops >= 4) { emit({ type: 'tool_result', id: c.id, output: out }); sess.messages.push({ role: 'tool', tool_call_id: c.id, content: out }); saveSess(sess); emit({ type: 'error', text: "L'agent tournait en rond (mêmes commandes répétées) : je l'ai arrêté. Reformule ta demande ou donne-lui une piste." }); return; }
      }
      else if (loops = 0, args === null) out = 'Erreur : arguments JSON invalides ou coupés. Réessaie, en plusieurs morceaux si le fichier est long.';
      else if (sess.stepCmds && !stepAllows(sess, c.function.name, args)) out = `Refusé : pendant cette étape du skill, lance seulement ${sess.stepCmds.map(x => '& ' + x).join(' ou ')} avec ses paramètres, sans rien d'autre. Sinon, réponds à l'utilisateur. N'écris jamais de paroles qu'il n'a pas collées : elles seront transcrites.`;
      else if (!(await allowed(sess, run, emit, c.id, c.function.name, args))) out = "L'utilisateur a refusé cette action. Demande-lui comment continuer.";
      else { try { out = String(await runTool(c.function.name, args, sess, signal)); } catch (e) { out = 'Erreur : ' + e.message; } }
      if (signal.aborted) out = '[interrompu par l\'utilisateur]';
      // un script de skill peut faire afficher des fichiers et rendre la main à l'utilisateur
      if (sess.stepCmds && c.function.name === 'bash') {
        sess.stepRan ||= !/^(Erreur|Refusé)/m.test(out);
        out = out.replace(/^ENVOYER (.+?)\r?$\n?/gm, (_, f) => (fs.existsSync(f) && shown.push(f), ''));
        if (/^REPONDRE/m.test(out)) { sess.mute = true; if (/^Erreur/m.test(out)) sess.nextStep = sess.stepName; }
      }
      out = clip(out);
      emit({ type: 'tool_result', id: c.id, output: out });
      sess.messages.push({ role: 'tool', tool_call_id: c.id, content: out }); saveSess(sess);
      if (signal.aborted) return;
    }
    if (shown.length) {
      const calls = shown.map((f, i) => ({ id: `call_${Date.now()}_f${i}`, type: 'function', function: { name: 'envoyer_fichier', arguments: JSON.stringify({ path: f }) } }));
      sess.messages.push({ role: 'assistant', content: '', tool_calls: calls });
      calls.forEach((c, i) => { const output = 'Affiché : ' + shown[i]; emit({ type: 'tool_call', id: c.id, name: 'envoyer_fichier', args: { path: shown[i] } }); emit({ type: 'tool_result', id: c.id, output }); sess.messages.push({ role: 'tool', tool_call_id: c.id, content: output }); });
      saveSess(sess);
    }
    if (sess.say) { const t = sess.say; delete sess.say; emit({ type: 'text', delta: t }); sess.messages.push({ role: 'assistant', content: t }); saveSess(sess); return; }
  }
  emit({ type: 'error', text: 'Arrêt après 100 étapes. Envoie « continue » pour reprendre.' });
}
function allowed(sess, run, emit, id, name, args) {
  if (READ_ONLY.has(name) || settings.permission === 'auto' || (sess.allow || []).includes(name)) return true;
  return new Promise(resolve => {
    run.perms.set(id, v => { run.perms.delete(id); emit({ type: 'permission_done', id, allow: !!v }); if (v === 'always') (sess.allow ||= []).push(name); resolve(v === true || v === 'always'); });
    run.ctrl.signal.addEventListener('abort', () => resolve(false));
    emit({ type: 'permission', id, name, args });
  });
}

// Une tâche continue même si la page se ferme (iPhone verrouillé, Wi-Fi coupé). Chaque appareil la suit par
// /api/stream : la conversation au départ, tout ce qui s'est passé depuis, puis la suite en direct.
let runSeq = 0, lastUse = Date.now(); const BOOT = Date.now().toString(36);
function startRun(s) {
  const run = { ctrl: new AbortController(), perms: new Map(), queue: [], log: [], subs: new Set(), snap: JSON.stringify({ type: 'snapshot', session: s, t0: Date.now() }) };
  runs.set(s.id, run); runSeq++; lastUse = Date.now();
  const emit = run.emit = e => {
    const last = run.log.at(-1);
    if (e.type === last?.type && (e.type === 'text' || e.type === 'think')) last.delta += e.delta;
    else if (e.type === last?.type && e.type === 'status') last.text = e.text;
    else if (e.type !== 'draft' && e.type !== 'progress') run.log.push({ ...e });
    for (const r of run.subs) r.write(`data: ${JSON.stringify(e)}\n\n`);
  };
  (async () => {
    try { do await runAgent(s, emit, run); while (run.queue.length && !run.ctrl.signal.aborted); }
    catch (e) { if (!run.ctrl.signal.aborted) { emit({ type: 'error', text: e.message }); log('run', e.stack); } }
    if (run.queue.length) { for (const content of run.queue) s.messages.push({ role: 'user', content }); saveSess(s); }
    runs.delete(s.id); lastUse = Date.now(); emit({ type: 'done', seq: ++runSeq });
    for (const r of run.subs) r.end();
  })();
}

// ---------------------------------------------------------------- aperçus : les fichiers produits, servis sur leur propre port
// Un autre port = une autre origine : une page générée ne peut pas commander l'agent.
const MIME = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', pdf: 'application/pdf',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', wasm: 'application/wasm' };
const roots = new Map(); // code secret -> dossier partagé en lecture
function shareFile(file, cwd) {
  const f = path.resolve(cwd || settings.cwd, file); if (!fs.statSync(f).isFile()) throw new Error('Ce n\'est pas un fichier.');
  // Dossier du projet (premier sous-dossier du dossier de travail), pour que ../style.css marche aussi.
  const rel = path.relative(cwd || settings.cwd, f), top = rel.split(path.sep);
  const dir = top.length > 1 && top[0] !== '..' && !path.isAbsolute(rel) ? path.join(cwd || settings.cwd, top[0]) : path.dirname(f);
  let key = [...roots].find(([, d]) => d === dir)?.[0];
  if (!key) roots.set(key = require('crypto').randomBytes(16).toString('hex'), dir);
  return { url: `/${key}/` + path.relative(dir, f).split(path.sep).map(encodeURIComponent).join('/'), port: settings.previewPort, path: f };
}
// Glissé dans la page testée : note les erreurs, puis remplace la page par un rapport que --dump-dom nous rend.
const PROBE = `<script>(()=>{const E=[];addEventListener('error',e=>E.push(e.message?e.message+' ('+(e.filename||'').split('/').pop().split('?')[0]+':'+e.lineno+')':'Fichier introuvable : '+(e.target.src||e.target.href)),true);
addEventListener('unhandledrejection',e=>E.push('Promesse : '+e.reason));const c=console.error;console.error=(...a)=>{E.push(a.join(' '));c(...a)};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
addEventListener('load',async()=>{await wait(800);for(const q of (new URLSearchParams(location.search).get('qatest')||'').split('|').map(x=>x.trim()).filter(Boolean)){let e;try{e=document.querySelector(q)}catch{}
e=e||[...document.querySelectorAll('button,a,[onclick],input[type=submit],label,li,div,span')].find(x=>(x.innerText||x.value||'').trim().toLowerCase()===q.toLowerCase());if(e)e.click();else E.push('Rien à cliquer pour : '+q);await wait(500)}
const w=innerWidth,all=[...document.body.querySelectorAll('*')],name=e=>e.tagName.toLowerCase()+(e.id?'#'+e.id:e.classList[0]?'.'+e.classList[0]:'');
const r={texte:document.body.innerText.trim().slice(0,1500),erreurs:E.slice(0,10),masques:[...document.querySelectorAll('section,main>*,article')].filter(e=>getComputedStyle(e).display==='none').map(name).slice(0,10),
deborde:document.documentElement.scrollWidth>w+2?all.filter(e=>e.getBoundingClientRect().right>w+2).map(name).slice(0,5):[]};
document.documentElement.innerHTML='<body><pre id=qa></pre>';document.getElementById('qa').textContent=JSON.stringify(r)})})()</script>`.replace(/\n/g, '');
async function testPage(f, cwd, signal, clicks) {
  const edge = edgePath(); if (!edge) return 'Navigateur indisponible sur cette machine.';
  if (!/\.html?$/i.test(f)) return 'Erreur : donne un fichier .html.';
  const p = shareFile(f, cwd), out = await new Promise(r => execFile(edge, ['--headless=new', '--dump-dom', '--virtual-time-budget=6000', '--window-size=390,844', '--disable-gpu', '--no-first-run', '--disable-extensions',
    '--user-data-dir=' + path.join(DATA, 'test'), `http://127.0.0.1:${p.port}${p.url}?qatest=${encodeURIComponent(clicks || '')}`], { timeout: 30000, signal, windowsHide: true, maxBuffer: 1e7 }, (e, o) => r(String(o || ''))));
  const m = out.match(/<pre id="qa">([\s\S]*?)<\/pre>/); if (!m) return 'Erreur : la page n\'a pas fini de charger (boucle infinie, ou ressource bloquée ?).';
  const v = JSON.parse(m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&'));
  return [`Erreurs : ${v.erreurs.join(' | ') || 'aucune'}`, v.masques.length ? `Masqué : ${v.masques.join(', ')}` : '', v.deborde.length ? `Dépasse de l'écran du téléphone : ${v.deborde.join(', ')}` : '',
    `Texte visible :\n${v.texte || '(rien : page vide)'}`].filter(Boolean).join('\n');
}
function servePreview(req, res) {
  const no = () => { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Fichier introuvable.'); };
  try {
    const url = new URL(req.url, 'http://x'), parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    // Les liens absolus d'un site (/style.css) n'ont pas le code dans l'adresse : il est alors dans le cookie.
    const key = roots.has(parts[0]) ? parts.shift() : (req.headers.cookie || '').match(/(?:^|;\s*)qp=(\w+)/)?.[1];
    const root = roots.get(key); if (!root || !['GET', 'HEAD'].includes(req.method)) return no();
    let f = path.join(root, ...parts); const rel = path.relative(root, f);
    if (path.isAbsolute(rel) || rel.split(/[\\/]/).some(p => p.startsWith('.'))) return no(); // hors du dossier, ou fichier caché (.env, .git)
    if (fs.statSync(f).isDirectory()) { if (!url.pathname.endsWith('/')) { res.writeHead(302, { location: url.pathname + '/' }); return res.end(); } f = path.join(f, 'index.html'); }
    if (url.searchParams.has('qatest')) { res.writeHead(200, { 'content-type': MIME.html, 'set-cookie': `qp=${key}; HttpOnly; SameSite=Strict; Path=/` }); return res.end(fs.readFileSync(f, 'utf8').replace(/<head[^>]*>|$/i, h => h + PROBE)); }
    const size = fs.statSync(f).size, m = (req.headers.range || '').match(/^bytes=(\d*)-(\d*)$/), head = {
      'content-type': MIME[path.extname(f).slice(1).toLowerCase()] || (url.searchParams.has('dl') ? 'application/octet-stream' : 'text/plain; charset=utf-8'),
      'cache-control': 'no-store', 'accept-ranges': 'bytes', 'set-cookie': `qp=${key}; HttpOnly; SameSite=Strict; Path=/` };
    if (url.searchParams.has('dl')) head['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(f))}`;
    let a = 0, z = size - 1;
    if (m && (m[1] || m[2])) { // Safari exige les plages pour lire une vidéo
      if (m[1]) { a = +m[1]; if (m[2]) z = Math.min(z, +m[2]); } else a = Math.max(0, size - m[2]);
      if (a > z) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); }
      head['content-range'] = `bytes ${a}-${z}/${size}`;
    }
    res.writeHead(head['content-range'] ? 206 : 200, { ...head, 'content-length': z - a + 1 });
    if (req.method === 'HEAD' || !size) return res.end();
    const st = fs.createReadStream(f, { start: a, end: z }); st.on('error', () => res.destroy()); res.on('close', () => st.destroy()); st.pipe(res);
  } catch { if (!res.headersSent) no(); else res.destroy(); }
}

// ---------------------------------------------------------------- HTTP
let lastPing = Date.now();
const body = req => new Promise(r => { let b = ''; req.on('data', d => b += d); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch { r({}); } }); });
const json = (res, v, code = 200) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(v)); };

function state() {
  return {
    settings, sessions: listSess(), running: [...runs.keys()], skills: listSkills(), skillsDir: SKILLS, llama: { state: llamaState, error: llamaErr },
    win: WIN, models: settings.manageServer ? listModels() : [],
    mcpText: fs.readFileSync(MCP_FILE, 'utf8'),
    mcp: [...mcp].map(([name, st]) => ({ name, status: st.status, tools: st.tools.length, error: st.error.slice(-300) })),
    lessons: lessons(), phone: { on: !!phoneSrv, error: phoneErr, urls: lanIps().map(ip => `http://${ip}:${settings.phonePort}/?k=${settings.phoneToken}`) },
  };
}
// Sans les adresses inutilisables depuis le téléphone : 169.254 (carte débranchée), 192.168.56 (VirtualBox), 172.17 (Docker).
const lanIps = () => Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal && !/^(169\.254|192\.168\.56|172\.1[78])\./.test(i.address)).map(i => i.address);
const sameToken = t => { const a = Buffer.from(String(t || '')), b = Buffer.from(settings.phoneToken); return a.length === b.length && require('crypto').timingSafeEqual(a, b); };

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  if (req.socket.localPort === settings.port) {
    // PC : seulement cette appli, pas les autres sites ouverts dans un navigateur (les outils exécutent des commandes).
    const okHost = [`127.0.0.1:${settings.port}`, `localhost:${settings.port}`];
    if (!okHost.includes(req.headers.host) || (req.headers.origin && !okHost.some(h => req.headers.origin === 'http://' + h))) { res.writeHead(403); return res.end(); }
  } else {
    // Téléphone : il faut le code secret (lien ?k=… une fois, puis cookie).
    if (!settings.phoneAccess) { res.writeHead(403); return res.end(); }
    if (url.searchParams.has('k')) {
      if (!sameToken(url.searchParams.get('k'))) { res.writeHead(401); return res.end('Code incorrect.'); }
      res.writeHead(302, { 'set-cookie': `qa_k=${settings.phoneToken}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`, location: '/' }); return res.end();
    }
    if (!sameToken((req.headers.cookie || '').match(/(?:^|;\s*)qa_k=([^;]+)/)?.[1])) { res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Accès refusé : ouvre le lien complet affiché dans QwenAgent > Réglages > Téléphone.'); }
    if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) { res.writeHead(403); return res.end(); }
  }
  lastPing = Date.now();
  try {
    if (req.method === 'GET' && url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(path.join(APP, 'index.html'))); }
    if (url.pathname === '/icon.png') { res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'max-age=86400' }); return res.end(fs.readFileSync(path.join(APP, 'icon.png'))); }
    if (url.pathname === '/api/ping') return json(res, { llama: llamaState, error: llamaErr, running: [...runs.keys()], seq: runSeq, boot: BOOT, model: settings.model });
    if (url.pathname === '/api/stream') {
      const run = runs.get(url.searchParams.get('id')); if (!run) return json(res, { error: 'idle' }, 409);
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      res.write(`data: ${run.snap}\n\n` + run.log.map(e => `data: ${JSON.stringify(e)}\n\n`).join(''));
      run.subs.add(res); res.on('close', () => run.subs.delete(res)); return;
    }
    if (url.pathname === '/api/state') return json(res, state());
    if (url.pathname === '/api/session') {
      const s = loadSess(url.searchParams.get('id')) || {};
      if (s.cwd) s.instructions = ['AGENTS.md', 'QWEN.md', 'CLAUDE.md'].find(n => fs.existsSync(path.join(s.cwd, n))) || null;
      return json(res, s);
    }
    if (req.method !== 'POST') return json(res, { error: 'introuvable' }, 404); // une image piégée (GET) ne doit rien déclencher
    const b = await body(req);
    if (!WIN && ['/api/open', '/api/pickfolder', '/api/skills/open'].includes(url.pathname)) return json(res, { error: 'Disponible seulement sur le PC Windows.' }, 400);
    switch (url.pathname) {
      case '/api/session/new': {
        const s = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: 'Nouvelle conversation', mode: b.mode === 'chat' ? 'chat' : 'code', cwd: b.cwd || settings.cwd, messages: [], ctxUsed: 0, created: Date.now() };
        saveSess(s); return json(res, s);
      }
      case '/api/session/delete': runs.get(b.id)?.ctrl.abort(); fs.rmSync(sessFile(b.id), { force: true }); return json(res, { ok: true });
      case '/api/session/rename': { const s = loadSess(b.id); if (s) { s.title = String(b.title || '').slice(0, 80) || s.title; saveSess(s); } return json(res, { ok: true }); }
      case '/api/session/cwd': { const s = loadSess(b.id); if (!fs.existsSync(b.cwd || '')) return json(res, { error: 'Dossier introuvable' }, 400); if (s) { s.cwd = b.cwd; saveSess(s); } return json(res, { ok: true }); }
      case '/api/open': { // montre un fichier dans l'Explorateur du PC
        const p = path.resolve(String(b.path || '')); if (!fs.existsSync(p)) return json(res, { error: 'Fichier introuvable' }, 404);
        spawn('explorer.exe', ['/select,', p], { detached: true }).unref(); return json(res, { ok: true });
      }
      case '/api/ls': { // navigateur de dossiers (marche aussi depuis le téléphone)
        const p = String(b.path || '');
        if (!p) {
          const dirs = [['Bureau', 'Desktop'], ['Documents', 'Documents'], ['Téléchargements', 'Downloads'], ['Dossier personnel', '']]
            .map(([name, sub]) => ({ name, path: path.join(HOME, sub) })).filter(d => fs.existsSync(d.path));
          if (WIN) { for (const l of 'CDEFGHIJKLMN') if (fs.existsSync(l + ':\\')) dirs.push({ name: `Disque ${l}:`, path: l + ':\\' }); }
          else dirs.push({ name: 'Racine /', path: '/' });
          return json(res, { path: '', parent: '', dirs, files: [] });
        }
        const abs = path.resolve(p), up = path.dirname(abs), ents = fs.readdirSync(abs, { withFileTypes: true });
        const byName = (x, y) => x.name.localeCompare(y.name, 'fr', { sensitivity: 'base' });
        const dirs = ents.filter(d => d.isDirectory() && !/^[.$]|^System Volume Information$|^node_modules$/.test(d.name))
          .map(d => ({ name: d.name, path: path.join(abs, d.name) })).sort(byName);
        // Avec files: true (onglet Fichiers), on liste aussi les fichiers.
        const files = !b.files ? [] : ents.filter(d => d.isFile()).slice(0, 1000)
          .map(d => { let size = 0; try { size = fs.statSync(path.join(abs, d.name)).size; } catch {} return { name: d.name, path: path.join(abs, d.name), size }; }).sort(byName);
        return json(res, { path: abs, parent: up === abs ? '' : up, dirs, files });
      }
      case '/api/read': { // lecture d'un fichier texte (onglet Fichiers)
        const f = path.resolve(String(b.path || '')), st = fs.statSync(f);
        if (st.size > 2e6) return json(res, { error: 'Fichier trop gros pour être affiché (' + fmtSize(st.size) + ').' }, 400);
        const buf = fs.readFileSync(f);
        if (buf.subarray(0, 8000).includes(0)) return json(res, { error: 'Fichier binaire (image, programme…) : pas affichable ici.' }, 400);
        return json(res, { path: f, size: st.size, text: buf.toString('utf8') });
      }
      case '/api/mkdir': {
        const name = String(b.name || '').trim();
        if (!name || /[<>:"/\\|?*]/.test(name) || /^\.+$/.test(name)) return json(res, { error: 'Nom de dossier invalide' }, 400);
        const p = path.join(path.resolve(String(b.path || settings.cwd)), name); fs.mkdirSync(p, { recursive: true }); return json(res, { path: p });
      }
      case '/api/pickfolder': { // boîte « Choisir un dossier » de Windows, au premier plan
        const ps = `Add-Type -AssemblyName System.Windows.Forms; $f=New-Object System.Windows.Forms.Form -Property @{TopMost=$true}; $d=New-Object System.Windows.Forms.FolderBrowserDialog; $d.SelectedPath=$env:QA_START; if($d.ShowDialog($f) -eq 'OK'){[Console]::OutputEncoding=[Text.Encoding]::UTF8; $d.SelectedPath}`;
        const out = await new Promise(r => execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { env: { ...process.env, QA_START: b.start || settings.cwd }, windowsHide: true }, (e, o) => r(String(o || '').trim())));
        return json(res, { path: out || null });
      }
      case '/api/settings': {
        const restart = b.restart; delete b.restart;
        delete b.phoneToken;
        settings = { ...settings, ...b }; writeJSON(SETTINGS_FILE, settings); syncPhone();
        if (restart) { for (const r of runs.values()) r.ctrl.abort(); await stopLlama(); if (settings.manageServer) ensureLlama().catch(e => log('llama', e.message)); }
        return json(res, { ok: true });
      }
      case '/api/preview': return json(res, shareFile(String(b.path || ''), b.cwd));
      case '/api/model': {
        if (runs.size) return json(res, { error: 'Une tâche est en cours : attends la fin ou arrête-la avant de changer de modèle.' }, 409);
        if (!listModels().some(m => m.path === b.path)) return json(res, { error: 'Modèle introuvable' }, 404);
        settings.model = b.path; writeJSON(SETTINGS_FILE, settings); await stopLlama(); lastUse = Date.now();
        ensureLlama().catch(e => log('llama', e.message)); return json(res, { ok: true });
      }
      case '/api/phone/newtoken': // l'ancien lien du téléphone ne marche plus
        settings.phoneToken = require('crypto').randomBytes(18).toString('base64url'); writeJSON(SETTINGS_FILE, settings); return json(res, { ok: true });
      case '/api/lessons': fs.writeFileSync(LESSONS, String(b.text || '')); return json(res, { ok: true });
      case '/api/llama/start': ensureLlama().catch(e => log('llama', e.message)); return json(res, { ok: true });
      case '/api/llama/stop': await stopLlama(); return json(res, { ok: true });
      case '/api/mcp': JSON.parse(b.text); fs.writeFileSync(MCP_FILE, b.text); loadMcp(); return json(res, { ok: true });
      case '/api/skills/open': spawn('explorer.exe', [SKILLS], { detached: true }).unref(); return json(res, { ok: true });
      case '/api/permission': { for (const r of runs.values()) r.perms.get(b.id)?.(b.allow); return json(res, { ok: true }); }
      case '/api/stop': runs.get(b.id)?.ctrl.abort(); return json(res, { ok: true });
      case '/api/compact': {
        if (runs.has(b.id)) return json(res, { error: 'Une tâche est en cours.' }, 409);
        const s = loadSess(b.id); lastUse = Date.now();
        await compact(s, () => {}, new AbortController().signal);
        return json(res, { ok: true, used: s.ctxUsed });
      }
      case '/api/quit': json(res, { ok: true }); return shutdown();
      // Fenêtre de QwenAgent.exe fermée : on libère la RAM tout de suite, sauf si le téléphone en a besoin.
      case '/api/window-closed': json(res, { ok: true }); if (!settings.phoneAccess) shutdown(); return;
      case '/api/chat': {
        const text = String(b.text || '').trim(); if (!text) return json(res, { error: 'Message vide' }, 400);
        const busy = runs.get(b.id);
        if (busy && !busy.ctrl.signal.aborted) { busy.queue.push(text); busy.emit({ type: 'user', text }); return json(res, { queued: true }); }
        if (busy) return json(res, { error: 'L\'arrêt est en cours, réessaie dans un instant.' }, 409);
        const s = loadSess(b.id); if (!s) return json(res, { error: 'session inconnue' }, 404);
        if (b.cwd && fs.existsSync(b.cwd)) s.cwd = b.cwd;
        if (!s.messages.length) s.title = text.slice(0, 60);
        s.messages.push({ role: 'user', content: text });
        delete s.stepTools; delete s.stepCmds;
        if (s.nextStep && (!s.nextIf || new RegExp(s.nextIf, 'i').test(text))) { // l'utilisateur a répondu à un skill en pause : l'appli charge l'étape suivante, le modèle l'oublie parfois
          const id = 'call_' + Date.now(), name = s.nextStep;
          s.messages.push({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: 'skill', arguments: JSON.stringify({ name }) } }] },
            { role: 'tool', tool_call_id: id, content: await runTool('skill', { name }, s) });
        }
        saveSess(s); startRun(s); return json(res, { ok: true });
      }
    }
    json(res, { error: 'introuvable' }, 404);
  } catch (e) { log('http', e.stack); if (!res.headersSent) json(res, { error: e.message }, 500); else res.end(); }
}
const server = http.createServer(handle);

// Accès téléphone : un second serveur ouvert sur le Wi-Fi, seulement quand l'option est activée.
let phoneSrv = null, phoneErr = '', previewSrv = null, previewHost = '';
function syncPhone() {
  const host = settings.phoneAccess ? '0.0.0.0' : '127.0.0.1';
  if (host !== previewHost) {
    previewHost = host; previewSrv?.close(); previewSrv?.closeAllConnections();
    previewSrv = http.createServer(servePreview); previewSrv.on('error', e => log('aperçu', e.message)); previewSrv.listen(settings.previewPort, host);
  }
  if (settings.phoneAccess && !phoneSrv) {
    phoneErr = ''; phoneSrv = http.createServer(handle);
    phoneSrv.on('error', e => { phoneErr = e.message; log('phone', e.message); phoneSrv = null; });
    phoneSrv.listen(settings.phonePort, '0.0.0.0');
  } else if (!settings.phoneAccess && phoneSrv) { phoneSrv.close(); phoneSrv.closeAllConnections(); phoneSrv = null; }
}

async function shutdown() {
  for (const r of runs.values()) r.ctrl.abort();
  stopAllMcp(); await stopLlama(); server.close(); phoneSrv?.close(); previewSrv?.close(); setTimeout(() => process.exit(0), 300);
}
// Personne depuis 90 s : on quitte et on libère toute la RAM (sauf si le téléphone doit pouvoir se connecter).
// 10 min sans message : le modèle est déchargé même fenêtre ouverte, il redémarre au prochain message.
setInterval(() => {
  if (runs.size) return;
  if (!settings.phoneAccess && Date.now() - lastPing > 90000) shutdown();
  else if (Date.now() - lastUse > 600000 && llamaState === 'ready') stopLlama();
}, 30000);

function edgePath() { return ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(f => fs.existsSync(f)); }
function openWindow() {
  const url = `http://127.0.0.1:${settings.port}`, edge = edgePath();
  if (!WIN || process.argv.includes('--no-window')) return;
  // Fenêtre Edge « app » réduite au minimum pour économiser la RAM (une seule page locale à afficher).
  if (edge) spawn(edge, [`--app=${url}`, `--user-data-dir=${path.join(DATA, 'window')}`, '--no-first-run', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--disable-default-apps', '--disable-component-update', '--disable-breakpad', '--disable-gpu',
    '--renderer-process-limit=1', '--disable-site-isolation-trials', '--js-flags=--max-old-space-size=96',
    '--disable-features=SpareRendererForSitePerProcess,Translate,OptimizationHints,MediaRouter,msEdgeSidebarV2,msShoppingExp,EdgeCollections,AutofillServerCommunication',
    '--window-size=1280,860'], { detached: true, stdio: 'ignore' }).unref();
  else spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
}

server.on('error', e => { if (e.code === 'EADDRINUSE') { openWindow(); process.exit(0); } log('listen', e.stack); process.exit(1); });
server.listen(settings.port, '127.0.0.1', () => {
  log('QwenAgent prêt sur le port', settings.port);
  loadMcp(); syncPhone(); openWindow(); if (settings.manageServer) ensureLlama().catch(e => log('llama', e.message));
});

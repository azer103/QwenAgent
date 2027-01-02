// QwenAgent : agent local façon Claude Code pour le modèle Qwen. Zéro dépendance npm (Node >= 22.13).
'use strict';
const Langue = globalThis.qaLangue ||= require('./langue.js');
if (Langue.LANGUE === 'en' && !globalThis.qaTraduit) { globalThis.qaTraduit = true; Langue.installe(); delete require.cache[__filename]; require(__filename); return; } // ce fichier se recharge, traduit
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { spawn, execFile, execFileSync } = require('child_process'), J = require('./commun.js'), Atelier = require('./atelier.js'), Navigateur = require('./navigateur.js'), Metrics = require('./metrics.js'), Modeles = require('./modeles.js');

const APP = __dirname, DATA = path.join(APP, 'data'), SESS = path.join(DATA, 'sessions'), SKILLS = path.join(APP, 'skills');
for (const d of [DATA, SESS, SKILLS]) fs.mkdirSync(d, { recursive: true });
if (process.platform !== 'win32') try { fs.chmodSync(DATA, 0o700); } catch {} // conversations, clés : pour ce compte seulement
const SETTINGS_FILE = path.join(DATA, 'settings.json'), MCP_FILE = path.join(DATA, 'mcp.json'), LOG = path.join(DATA, 'app.log');
const HOME = os.homedir(), LMS = path.join(HOME, '.lmstudio'), WIN = process.platform === 'win32', MAC = process.platform === 'darwin';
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
  consignes: '', moteur: 'https://www.google.com/search?q=', firefox: true, langue: '', maj: true, // ce qu'il veut dans chaque conversation ; la recherche du navigateur ; reprendre ses comptes de Firefox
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
process.on('unhandledRejection', e => log('non rattrapé', e?.stack || e)); // une page web qui se ferme au mauvais moment ne doit pas couper la tâche en cours
const titreDe = t => (t = t.replace(/\s+/g, ' ').trim()).length > 60 ? t.slice(0, 60).replace(/ \S*$/, '') + '…' : t;
const atelier = Atelier({ APP, DATA, log, readJSON, writeJSON, reglages: () => settings, previens: (id, t) => previens(id, t), parcourt: d => walk(d), partage: f => shareFile(f, path.dirname(f)) });
const nav = Navigateur({ APP, DATA, log, readJSON, writeJSON, reglages: () => settings, garde: (k, v) => { settings[k] = v; writeJSON(SETTINGS_FILE, settings); }, GRAVE: J.GRAVE });

// ---------------------------------------------------------------- moteur (llama-server)
let llama = null, llamaState = 'down', llamaErr = '', llamaTail = '', llamaModel = '', bascule = false;
async function llamaUp() {
  try { return (await fetch(settings.apiUrl + '/health', { signal: AbortSignal.timeout(3000) })).ok; } catch { return false; }
}
// Modèles .gguf installés (dossier de LM Studio) : l'utilisateur choisit dans l'appli.
const LABELS = [[/Qwen4-35B/i, 'Qwen4 35B', 'le plus fort'], [/Ornith-1\.5-9B/i, 'Ornith 1.5 9B', 'code, rapide (conseillé)'], [/Qwen3\.5-4B/i, 'Qwen3.5 4B', 'le plus rapide, tâches simples']];
const fichiersLms = () => { try { return fs.readdirSync(path.join(LMS, 'models'), { recursive: true }); } catch { return []; } };
const EXE = WIN ? 'llama-server.exe' : 'llama-server', CHEMINS = WIN ? '' : `${process.env.PATH}:/opt/homebrew/bin:/usr/local/bin`;
const modeles = Modeles({ APP, DATA, LMS, HOME, log, readJSON, writeJSON, connus: () => [...fichiersLms().map(f => path.join(LMS, 'models', f)), ...modeles.ajoutes().map(m => m.path)],
  moteurPret: () => fs.existsSync(path.join(settings.serverDir, EXE)) || !WIN && CHEMINS.split(':').some(d => d && fs.existsSync(path.join(d, EXE))), metMoteur: r => { Object.assign(settings, r); writeJSON(SETTINGS_FILE, settings); } });
// Un modèle que l'installateur n'a pas choisi : ses réglages sont calculés (modeles.js). Ceux de LABELS gardent les leurs, mesurés.
const ajoute = f => !fs.existsSync(path.join(path.dirname(f), 'strata.json')) && (!!modeles.nomDe(f) || !LABELS.some(([re]) => re.test(f)) && !fs.existsSync(path.join(path.dirname(f), 'template-agent.jinja')));
const ctxDe = (f = settings.model) => settings.manageServer && ajoute(f) ? modeles.ctxDe(f, settings) : settings.ctx, secours = new Set();
function listModels() {
  const root = path.join(LMS, 'models'), files = fichiersLms();
  // À côté d'un strata.json, le -00001-of- est le fichier d'origine du même modèle : ne pas le lister deux fois.
  const double = f => /-00001-of-/i.test(f) && files.includes(path.join(path.dirname(f), 'strata.json'));
  return files.filter(f => /\.gguf$/i.test(f) && !/mmproj|imatrix|-000(?!01)\d\d-of-/i.test(f) && !double(f) && modeles.entier(path.join(root, f))).map(f => {
    const p = path.join(root, f), l = LABELS.find(([re]) => re.test(f));
    let size; try { size = modeles.poids(p); } catch { return null; } // lien cassé ou fichier illisible
    return { path: p, name: modeles.nomDe(p) || l?.[1] || path.basename(f, '.gguf'), hint: !modeles.nomDe(p) && l?.[2] || '', size };
  }).filter(Boolean).concat(modeles.ajoutes().map(m => ({ path: m.path, name: m.name, hint: '', size: modeles.poids(m.path) }))).sort((a, b) => b.size - a.size);
}
// want : le modèle voulu. La carte graphique n'en tient qu'un : on change, sauf si une autre tâche se sert de celui qui est chargé.
async function ensureLlama(want = settings.model, run) {
  if (ajoute(want)) { const avant = settings.model; await modeles.machine(); if (want === avant) want = settings.model; } // avant tout le reste : il a pu changer de modèle pendant ce temps
  if (llama && llamaModel !== want && [...runs.values()].some(r => r !== run && r.modele === llamaModel)) want = llamaModel;
  if (llama && llamaModel !== want) { bascule = true; try { await stopLlama(); } finally { bascule = false; } }
  if (llama && llamaState === 'ready') return; // occupé, il peut tarder à répondre à /health : ce n'est pas une panne
  if (await llamaUp()) return (llamaState = 'ready');
  if (!settings.manageServer) { llamaState = 'down'; throw new Error(`Le modèle ne répond pas sur ${settings.apiUrl}`); }
  if (llamaState !== 'starting') {
    if (!fs.existsSync(want)) { llamaState = 'error'; llamaErr = 'Modèle introuvable : ' + want; throw new Error(llamaErr); }
    llamaState = 'starting'; llamaErr = ''; llamaTail = ''; llamaModel = want; const neuf = ajoute(want);
    try {
    const port = new URL(settings.apiUrl).port || '8080', big = fs.statSync(want).size > 8e9;
    const args = neuf ? [...modeles.args(want, settings, secours.has(want)), '--port', port, '--host', '127.0.0.1', '--alias', settings.modelName] : ['-m', want, '--fit', 'on', '--fit-target', '500', '-c', String(settings.ctx), '-np', '1',
      '-fa', 'on', '-ctk', settings.kvType, '-ctv', settings.kvType, '--jinja', '-t', String(settings.threads),
      // Par défaut llama-server garde jusqu'à 8 Go de vieilles conversations en RAM.
      '--cache-ram', big ? '0' : '512', '--ctx-checkpoints', '6',
      // Mesuré ici (RTX 3070 Ti 8 Go) : le gros modèle lit 7 fois plus vite par lots de 2048 ; les petits tiennent dans la carte, sans copie en RAM.
      ...(big ? ['-b', '2048', '-ub', '2048'] : settings.llamaArgs ? [] : ['--no-mmap']), ...(settings.llamaArgs || []), // llamaArgs : écrit par install/leger.mjs, pour son llama.cpp et la carte choisie
      '--port', port, '--host', '127.0.0.1', '--alias', settings.modelName];
    const template = path.join(path.dirname(want), 'template-agent.jinja');
    if (fs.existsSync(template)) args.push('--chat-template-file', template);
    if (!neuf && settings.mtp && /MTP/.test(want)) args.push('--spec-type', 'draft-mtp');
    // Un strata.json à côté du modèle : il tourne avec Strata (même API), mesuré ici 3 à 4 fois plus rapide que llama.cpp sur Qwen4 35B.
    const strata = readJSON(path.join(path.dirname(want), 'strata.json'), null);
    // Strata installé dans un dossier à part a son propre dossier local/ ; sinon il range tout dans %LOCALAPPDATA%.
    const strataLocal = strata && path.join(strata.cwd, '../../local');
    if (strata) {
      if (!Array.isArray(strata.args) || typeof strata.cwd !== 'string') throw new Error('Configuration de Strata invalide');
      const i = strata.args.indexOf('--max-context'); if (i < 0) strata.args.push('--max-context', ''); // sans ce test, i + 1 = 0 écrasait le premier argument
      strata.args[strata.args.indexOf('--max-context') + 1] = String(settings.ctx);
      writeJSON(path.join(DATA, 'strata.json'), strata);
    }
    const ici = WIN || fs.existsSync(path.join(settings.serverDir, EXE));
    const p = llama = strata ? spawn(path.join(strata.cwd, WIN ? 'python/python.exe' : 'python/bin/python3'), ['-m', 'serve.server', '--engine', 'strata', '--config', path.join(DATA, 'strata.json'), '--host', '127.0.0.1', '--port', port, '--parallel', '1'], {
      cwd: strata.cwd, windowsHide: true, detached: !WIN, stdio: ['ignore', 'ignore', 'pipe'],
      env: { ...process.env, ...(fs.existsSync(strataLocal) && { LOCALAPPDATA: strataLocal }), PYTHONUTF8: '1', PYTHONNOUSERSITE: '1' },
    }) : spawn(ici ? path.join(settings.serverDir, EXE) : EXE, args, {
      cwd: ici ? settings.serverDir : undefined, windowsHide: true, detached: !WIN, stdio: ['ignore', 'ignore', 'pipe'],
      env: { ...process.env, PATH: WIN ? `${settings.serverDir};${settings.cudaVendorDir};${process.env.PATH}` : CHEMINS, ...(!WIN && ici && { LD_LIBRARY_PATH: settings.serverDir }) }, // Mac et Linux : celui de l'installateur, sinon celui de Homebrew ou du PATH
    });
    // Priorité basse : le modèle prend le CPU libre, mais Windows et les fenêtres restent fluides pendant qu'il génère.
    try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
    p.stderr.on('data', d => { llamaTail = (llamaTail + d).slice(-4000); });
    const gone = why => {
      if (llama !== p) return; llama = null; // arrêté exprès, ou déjà remplacé par un autre modèle
      if (llamaState === 'starting' && neuf && !secours.has(want) && !/unknown model architecture|ENOENT/.test(why + llamaTail)) { log('llama', 'nouvel essai sans accélération', llamaTail.slice(-600)); secours.add(want); llamaState = 'relance'; return; } // le moteur a refusé un réglage : la boucle d'attente le relance au plus simple
      if (llamaState === 'starting') { llamaState = 'error'; if (/unknown model architecture/.test(llamaTail)) { llamaErr = 'Ce modèle est trop récent pour le moteur de QwenAgent. Choisis-en un autre.'; return log('llama', why, llamaTail.slice(-600)); } llamaErr = why + ' ' + llamaTail.slice(-600); } else llamaState = 'down';
      log('llama', why, llamaTail.slice(-600));
    };
    p.on('error', e => gone(e.message)); p.on('exit', (code, sig) => gone(`Le modèle s'est arrêté (code ${code ?? sig}).`));
    } catch (e) { llamaState = 'error'; llamaErr = e.message; log('llama', e.stack); throw e; }
  }
  for (let t = 0; t < 600; t++) {
    if (llamaState === 'relance') return ensureLlama(want, run);
    if (llamaState === 'error') throw new Error(llamaErr);
    if (llamaState === 'down' && !bascule) throw new Error('Le modèle a été arrêté.');
    if (await llamaUp()) return (llamaState = 'ready');
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('Le modèle met trop de temps à démarrer.');
}
const tueGroupe = p => { try { process.kill(-p.pid, 'SIGTERM'); } catch { p.kill(); } }; // Mac et Linux : le moteur est un enfant du serveur de Strata
async function stopLlama() {
  if (!settings.manageServer) return;
  const p = llama; llama = null; llamaState = 'down'; // taskkill /T : Strata fait tourner son moteur dans un processus enfant
  if (p) { if (p.exitCode === null && p.signalCode === null && p.pid) await new Promise(r => {
    const force = WIN ? null : setTimeout(() => { try { process.kill(-p.pid, 'SIGKILL'); } catch { p.kill('SIGKILL'); } }, 8000);
    p.once('exit', () => { clearTimeout(force); r(); }); WIN ? execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], e => e && p.kill()) : tueGroupe(p);
  }); }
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
  T('bash', WIN ? 'Exécute une commande PowerShell dans le dossier de travail (Windows).' : 'Exécute une commande bash dans le dossier de travail.', { command: S(WIN ? 'commande PowerShell' : 'commande bash'), timeout: N('secondes (120 par défaut, 600 max)'), arriere_plan: { type: 'boolean', description: 'serveur ou commande longue : rend la main tout de suite, tu seras prévenu à la fin' } }, ['command']),
  T('commande', 'Lit la suite de la sortie d\'une commande en arrière-plan, ou l\'arrête. id « terminal » : ce qui est affiché dans le terminal de l\'utilisateur.', { id: S('identifiant rendu par bash, ou terminal'), arreter: { type: 'boolean' } }, ['id']),
  T('envoyer_fichier', 'Affiche un fichier dans la conversation (image, PDF, page…). Inutile après write_file : c\'est automatique.', { path: S('chemin') }, ['path']),
  ...(edgePath() ? [T('tester_page', 'Ouvre une page HTML locale dans un navigateur au format téléphone et renvoie ce qui est visible, les erreurs JavaScript et les débordements.', { path: S('fichier .html'), clics: S('facultatif : boutons à cliquer avant de regarder (texte ou sélecteur CSS), séparés par |') }, ['path'])] : []),
  T('web_fetch', 'Télécharge une page web et renvoie son texte.', { url: S('URL http(s)') }, ['url']),
  T('recherche_web', 'Cherche sur le web : titres, adresses et extraits. Lis ensuite les pages utiles avec web_fetch.', { recherche: S('mots à chercher') }, ['recherche']),
  ...(WIN ? [T('navigateur', 'Le navigateur de l\'utilisateur, avec ses comptes connectés ; il voit ce que tu y fais. ouvrir (cible : adresse, recherche, ou page .html du dossier de travail), lire (la page affichée ; cible « suite » pour continuer), cliquer (cible : numéro), ecrire (cible : numéro du champ, texte), defiler (cible : bas ou haut), retour, onglets. Rend la page et ses éléments numérotés. Pour lire une page publique, web_fetch est plus rapide.',
    { action: { type: 'string', enum: ['ouvrir', 'lire', 'cliquer', 'ecrire', 'defiler', 'retour', 'onglets'] }, cible: S('selon l\'action'), texte: S('texte à écrire'), valider: { type: 'boolean', description: 'appuie sur Entrée après avoir écrit' } }, ['action'])] : []),
  T('taches', 'Tient à jour la liste des étapes que l\'utilisateur voit, dès que le travail en a 3 ou plus. Redonne toute la liste à chaque changement, avec une seule étape en_cours.', { liste: { type: 'array', items: { type: 'object', properties: { texte: S('étape, en quelques mots'), etat: { type: 'string', enum: ['a_faire', 'en_cours', 'fait'] } }, required: ['texte', 'etat'] } } }, ['liste']),
  T('demander', 'Pose une question à l\'utilisateur, avec des boutons, et attend sa réponse. Seulement pour un choix qui lui revient vraiment.', { question: S('question courte'), choix: { type: 'array', items: { type: 'string' }, description: '2 à 4 réponses courtes, la meilleure d\'abord' }, plusieurs: { type: 'boolean', description: 'il peut en cocher plusieurs' } }, ['question', 'choix']),
  T('proposer_plan', 'En mode plan seulement : montre ton plan (Markdown) et attend son accord avant de changer quoi que ce soit.', { plan: S('ce que tu vas faire, fichier par fichier, et comment tu vérifieras') }, ['plan']),
  T('sous_agent', 'Confie une longue recherche à un second agent, qui repart de zéro : il lit, cherche et te rend un résumé, sans remplir ta mémoire. Il ne modifie rien.', { tache: S('la demande complète : il ne voit pas cette conversation') }, ['tache']),
  T('planifier', 'Crée une tâche que QwenAgent lancera tout seul à l\'heure dite.', { texte: S('la demande, comme l\'utilisateur l\'écrirait'), heure: S('HH:MM'), jours: { type: 'array', items: { type: 'integer' }, description: '1 = lundi … 7 = dimanche ; vide : une seule fois' } }, ['texte', 'heure']),
  T('skill', 'Charge les instructions complètes d\'un skill.', { name: S('nom du skill, ou nom/étape') }, ['name']),
  T('retenir', 'Enregistre une leçon pour tes prochaines sessions : erreur à ne plus refaire, préférence de l\'utilisateur, méthode qui a marché. Une phrase courte et générale.', { lecon: S('la leçon') }, ['lecon']),
];
// Outils sans permission : ils ne touchent ni aux fichiers de l'utilisateur ni au système.
const READ_ONLY = new Set(['commande', 'recherche_web', 'taches', 'demander', 'proposer_plan', 'sous_agent', 'read_file', 'list_dir', 'find_files', 'grep', 'skill', 'web_fetch', 'retenir', 'envoyer_fichier', 'tester_page']);

function allTools(sess) {
  if (sess.mode === 'chat') return BUILTIN.filter(t => ['web_fetch', 'recherche_web'].includes(t.function.name));
  if (sess.sub) return BUILTIN.filter(t => ['read_file', 'list_dir', 'find_files', 'grep', 'web_fetch', 'recherche_web'].includes(t.function.name));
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
    const finish = extra => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener('abort', stop); resolve((out + extra).trim() || '(aucune sortie)'); };
    const kill = msg => { if (WIN) execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], () => {}); else try { process.kill(-p.pid, 'SIGKILL'); } catch {} finish(msg); };
    const timer = setTimeout(() => kill(`\n[arrêté après ${timeoutS} s]`), timeoutS * 1000);
    const stop = () => kill('\n[interrompu]'); signal?.aborted ? stop() : signal?.addEventListener('abort', stop);
    const lit = d => { out += d; if (out.length > 2e6) out = out.slice(0, 5e5) + '\n…\n' + out.slice(-5e5); }; // « yes » ne doit pas remplir la mémoire
    p.stdout.on('data', lit); p.stderr.on('data', lit);
    p.on('close', code => finish(code ? `\n[code de sortie ${code}]` : ''));
    p.on('error', e => finish('\n[erreur] ' + e.message));
  });
}

const breathe = () => new Promise(setImmediate); // rend la main : l'interface répond pendant une longue recherche
// DuckDuckGo, sinon Bing : quand l'un croit parler à un robot, on n'insiste pas.
async function rechercheWeb(q, signal) {
  const lit = async u => (await fetch(u, { signal: AbortSignal.any([signal, AbortSignal.timeout(12000)].filter(Boolean)), headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', 'accept-language': 'fr,en;q=0.7' } })).text(), net = t => String(t || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const ddg = h => h.split('result__body').slice(1).filter(b => !/result--ad|badge--ad/.test(b)).map(b => { const m = b.match(/result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/); if (!m) return null; let u = net(m[1]); try { u = new URL(u, 'https://duckduckgo.com').searchParams.get('uddg') || u; } catch {} return [net(m[2]), u, net(b.match(/result__snippet[^>]*>([\s\S]*?)<\/a>/)?.[1])]; });
  const bing = h => h.split('<li class="b_algo"').slice(1).map(b => { const m = b.match(/<h2[^>]*><a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/); if (!m) return null; let u = net(m[1]); const x = u.match(/[?&]u=a1([^&]+)/); if (x) u = Buffer.from(x[1], 'base64url').toString(); return [net(m[2]), u, net(b.match(/<p[^>]*>([\s\S]*?)<\/p>/)?.[1])]; });
  for (const [u, f] of [['https://html.duckduckgo.com/html/?kl=fr-fr&q=', ddg], ['https://www.bing.com/search?setlang=fr&cc=FR&q=', bing]]) { const l = await lit(u + encodeURIComponent(q)).then(f, () => []), bons = l.filter(x => x && /^https?:/.test(x[1])).slice(0, 8); if (bons.length) return bons.map(([t, a, e], i) => `${i + 1}. ${t}\n   ${a}\n   ${e}`).join('\n'); }
  return 'Aucun résultat : les moteurs de recherche ne répondent pas, ou refusent. Essaie avec navigateur.';
}
// Une question ou un plan montré à l'utilisateur, jusqu'à sa réponse (par /api/permission).
const pose = (sess, e) => new Promise(ok => { const run = runs.get(sess.id), id = 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); run.perms.set(id, v => { run.perms.delete(id); run.emit({ type: 'repondu', id, v }); ok(v); }); run.ctrl.signal.addEventListener('abort', () => ok(null)); run.emit({ ...e, id }); });
const diffs = new Map(); // appel -> ce qu'il a changé, pour le montrer
function ecrit(sess, f, texte, id) { // garde l'ancien fichier (points de retour) et note la différence
  let avant = null; try { avant = fs.readFileSync(f, 'utf8'); } catch {} atelier.garde(sess.id, sess.messages.findLast(m => m.t)?.t || 0, f); fs.writeFileSync(f, texte);
  const d = Atelier.diff(avant, texte); let n = 0; d.blocs = d.blocs.filter(b => (n += b.l.length) < 600); if (id) diffs.set(id, { f, neuf: avant === null, ...d });
}
async function runTool(name, a, sess, signal, id) {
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
      const f = abs(a.path); fs.mkdirSync(path.dirname(f), { recursive: true }); ecrit(sess, f, a.content, id);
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
      ecrit(sess, f, txt.split(old).join(neu), id);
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
    case 'commande': return atelier.commande(a);
    case 'recherche_web': return rechercheWeb(String(a.recherche || ''), signal);
    case 'navigateur': return nav.outil(pageIci(a, sess), sess);
    case 'planifier': { const p = atelier.prevoit({ ...a, cwd: sess.cwd }); return `Tâche prévue : ${p.jours.length ? p.jours.map(j => ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'][j - 1]).join(', ') : 'le ' + p.date} à ${p.heure}.`; }
    case 'taches': { sess.taches = (Array.isArray(a.liste) ? a.liste : []).slice(0, 20).map(t => ({ texte: String(t.texte || '').slice(0, 120), etat: ['en_cours', 'fait'].includes(t.etat) ? t.etat : 'a_faire' })); runs.get(sess.id)?.emit({ type: 'taches', liste: sess.taches }); return 'Liste à jour. Continue.'; }
    case 'demander': { const choix = (Array.isArray(a.choix) ? a.choix : []).map(String).filter(Boolean).slice(0, 6), v = await pose(sess, { type: 'question', question: String(a.question || ''), choix, plusieurs: !!a.plusieurs }); return v == null || v === false ? 'Il n\'a pas répondu.' : `Réponse de l'utilisateur : ${Array.isArray(v) ? v.join(', ') : v}`; }
    case 'proposer_plan': {
      if (sess.perm !== 'plan') return 'Le mode plan n\'est pas actif : agis directement.'; const v = await pose(sess, { type: 'plan', plan: String(a.plan || '') });
      if (v && ['ask', 'edits', 'auto'].includes(v)) { sess.perm = v; runs.get(sess.id)?.emit({ type: 'mode', perm: v }); return 'Plan accepté. Exécute-le maintenant, étape par étape, avec la liste des taches.'; } return typeof v === 'string' && v ? `Pas encore accepté. Il demande : ${v}\nCorrige le plan et propose-le de nouveau.` : 'Plan refusé. Demande-lui ce qu\'il veut changer.';
    }
    case 'sous_agent': {
      const s = { id: sess.id, sub: true, mode: 'code', cwd: sess.cwd, messages: [{ role: 'user', content: String(a.tache || '') }], ctxUsed: 0 }, parent = runs.get(sess.id); let erreur = '';
      await runAgent(s, e => { if (e.type === 'tool_call') parent?.emit({ type: 'sous', id, name: e.name, args: e.args }); else if (e.type === 'error') erreur = e.text; }, { modele: parent?.modele, ctrl: { signal }, perms: new Map(), queue: [] }); return s.messages.findLast(m => m.role === 'assistant' && m.content)?.content || erreur || 'Il n\'a rien rendu.';
    }
    case 'bash': if (a.arriere_plan && !sess.stepCmds) { const f = atelier.lance(a.command, sess.cwd, sess.id); await new Promise(r => setTimeout(r, 2500)); return `Lancée en arrière-plan : ${f.id}.${f.fin ? ` Déjà finie, code ${f.code}.` : ' Tu seras prévenu à la fin.'}\n${f.out.slice(-2000).trim() || '(pas encore de sortie)'}`; } return runShell(a.command, sess.cwd, sess.stepCmds ? 1800 : Math.min(a.timeout || 120, 600), signal);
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
      const all = (lessons() ? lessons().split('\n') : []).filter(l => J.plat(l) !== J.plat(a.lecon)).concat('- ' + String(a.lecon).replace(/\s+/g, ' ').trim());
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
const sessFile = id => path.join(SESS, String(id ?? '').replace(/[^\w-]/g, '') + '.json');
const loadSess = id => readJSON(sessFile(id), null);
const saveSess = s => { if (s.sub || s.supprimee) return; s.updated = Date.now(); writeJSON(sessFile(s.id), s); };
const nu = ({ t, vu, pieces, diff, note, ...m }) => m; // sans ce qui ne sert qu'à l'affichage
const sessCache = new Map(); // fichier -> {t, meta}
function listSess() {
  return fs.readdirSync(SESS).filter(f => f.endsWith('.json')).map(f => {
    const p = path.join(SESS, f); let t = 0; try { t = fs.statSync(p).mtimeMs; } catch { return null; }
    if (sessCache.get(f)?.t !== t) { const s = readJSON(p, null); sessCache.set(f, { t, meta: s && { id: s.id, title: s.title, updated: s.updated, mode: s.mode || 'code', cwd: s.cwd, ...(s.epingle && { epingle: true }), ...(s.archive && { archive: true }) } }); }
    return sessCache.get(f).meta;
  }).filter(Boolean).sort((a, b) => b.updated - a.updated);
}

function systemPrompt(sess) {
  const date = new Date().toLocaleDateString('fr-FR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  if (sess.mode === 'chat') return `Tu es QwenAgent, l'assistant de discussion privé de l'utilisateur. Réponds dans sa langue, de façon naturelle, claire et directe. Date : ${date}.
Si on te donne un lien ou s'il faut une information récente, cherche avec recherche_web et lis la page avec web_fetch.${settings.consignes ? `\nSes consignes : ${settings.consignes.slice(0, 4000)}` : ''}`;
  if (sess.sub) return `Tu es un second agent, envoyé faire une recherche pour QwenAgent. Tu lis et tu cherches, tu ne modifies rien. Dossier : ${sess.cwd}. Date : ${date}. Va droit au but, puis rends un résumé complet et court : les faits, les chemins exacts avec les numéros de ligne, les adresses des sources. Personne ne répondra à tes questions.`;
  const skills = listSkills(), learned = lessons();
  let proj = '';
  for (const n of ['AGENTS.md', 'QWEN.md', 'CLAUDE.md']) { const f = path.join(sess.cwd, n); if (fs.existsSync(f)) { proj = `\n\nInstructions du projet (${n}) :\n` + fs.readFileSync(f, 'utf8').slice(0, 8000); break; } }
  return `Tu es QwenAgent, un agent autonome installé sur ${WIN ? 'le PC Windows' : MAC ? 'le Mac' : 'la machine Linux'} de l'utilisateur. Tes outils agissent pour de vrai sur cette machine : tu as accès à tous ses fichiers, au terminal (${WIN ? 'PowerShell : ni &&, ni commandes Unix comme ls -la, grep ou touch' : 'bash'}) et à Internet. Réponds dans la langue de l'utilisateur, en peu de mots.
Dossier de travail : ${sess.cwd}
Date : ${date}

- Agis au lieu d'expliquer : crée, modifie et lance toi-même. Ne colle pas le code dans la conversation et ne dis jamais que tu n'as pas accès.
- Va jusqu'au bout de la demande sans t'arrêter à chaque étape. Pose une question seulement si tu es vraiment bloqué, ou si un skill te dit de t'arrêter pour demander : dans ce cas, arrête-toi vraiment.
- Lis un fichier avant de le modifier, ne devine pas son contenu. edit_file pour un changement, write_file pour un nouveau fichier.
- Vérifie : lance le code et lis la sortie, ou tester_page pour une page web (tout le contenu attendu doit être visible). En cas d'erreur, trouve la cause et corrige ; ne relance pas la même commande sans rien changer.
- L'utilisateur voit chaque fichier que tu écris dans la conversation, avec un aperçu, même sur son téléphone. Pour un fichier créé par une commande, appelle envoyer_fichier.
- Site ou page : mets-le dans son propre dossier avec un index.html, des chemins relatifs et un design soigné qui marche sur téléphone. Ne lance pas de serveur, l'aperçu suffit.
- Serveur, ou commande longue : bash avec arriere_plan, puis commande pour lire la suite.
- Travail en 3 étapes ou plus : tiens la liste avec taches, et mets-la à jour au fur et à mesure. Un choix qui revient à l'utilisateur : demander.
- Chercher sur le web : recherche_web, puis web_fetch. Site où il faut agir ou être connecté, ou page que l'utilisateur regarde : navigateur.
- L'utilisateur te corrige, ou une erreur t'apprend quelque chose : appelle retenir.
- À la fin, réponds en 1 à 3 phrases, sans liste ni emoji : ce qui est fait et ce qui reste.` +
    (settings.consignes ? `\n\nConsignes de l'utilisateur, valables partout :\n${settings.consignes.slice(0, 4000)}` : '') +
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
const corps = (messages, extra) => JSON.stringify({ model: settings.modelName, messages, temperature: settings.temperature, stream: true, stream_options: { include_usage: true }, return_progress: true, chat_template_kwargs: { enable_thinking: false }, ...extra });
const envoie = (body, signal) => fetch(settings.apiUrl + '/v1/chat/completions', { method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (settings.apiKey || 'local') }, body });
// Une génération. Toujours en flux : fetch abandonne au bout de 5 min sans donnée, et l'avancement montre que ça travaille.
async function generate(messages, signal, emit, extra, onEvent, run) {
  const body = corps(messages, extra); let r;
  for (let retry = 1; ; retry--) {
    await ensureLlama(run?.modele, run); emit({ type: 'status', text: '' });
    try { r = await envoie(body, signal); break; }
    catch (e) { if (signal.aborted || !retry) throw e; log('moteur', 'injoignable, nouvel essai :', e.message); await new Promise(r => setTimeout(r, 1500)); } // le modèle a planté : on le relance une fois
  }
  if (!r.ok) throw new Error(`Moteur ${r.status} : ${(await r.text()).slice(0, 400)}`);
  for await (const ev of sse(r.body)) {
    if (ev.error) throw new Error('Moteur : ' + (ev.error.message || JSON.stringify(ev.error)).slice(0, 400));
    const p = ev.prompt_progress; if (p && p.total - (p.cache || 0) > 1500) emit({ type: 'progress', pct: Math.round((p.processed - (p.cache || 0)) / (p.total - (p.cache || 0)) * 100) });
    if (onEvent(ev) === false) break; // assez : on arrête la génération
  }
}
// Dès que l'utilisateur écrit, le modèle se réveille et lit tout ce qui précède sa phrase : le premier mot vient en 0,2 s, au lieu de 3 à 8.
// Mêmes consignes et mêmes outils que dans runAgent, sinon cette lecture ne sert à rien.
let dejaLu = null; // { cle, ctrl }
async function litAvant(b) {
  const s = b.id ? loadSess(b.id) : { mode: b.mode === 'chat' ? 'chat' : 'code', cwd: b.cwd || settings.cwd, messages: [] };
  if (!s || runs.size || (s.ctxUsed || 0) > ctxDe() * settings.compactAt) return;
  lastUse = Date.now(); await ensureLlama(settings.model); if (runs.size) return;
  const body = corps([{ role: 'system', content: systemPrompt(s) }, ...s.messages.map(nu)], { tools: allTools(s), chat_template_kwargs: { enable_thinking: !!settings.thinking }, add_generation_prompt: false, max_tokens: 1 }), cle = llama?.pid + body;
  if (dejaLu?.cle === cle) return; dejaLu?.ctrl.abort(); const l = dejaLu = { cle, ctrl: new AbortController() };
  try { await (await envoie(body, l.ctrl.signal)).text(); } catch (e) { if (dejaLu === l) dejaLu = null; if (!l.ctrl.signal.aborted) log('moteur', 'lecture d\'avance :', e.message); }
}
const estTokens = msgs => Math.round(JSON.stringify(msgs.map(nu)).length / 3.5);

async function compact(sess, emit, signal, run) {
  if (sess.messages.length < 2) return;
  emit({ type: 'status', text: 'Compactage de la conversation…' });
  const lines = sess.messages.map(m => m.role === 'tool' ? `[résultat outil] ${String(m.content).slice(0, 1500)}`
    : m.role === 'assistant' ? `[assistant] ${m.content || ''}${m.tool_calls ? ' ' + m.tool_calls.map(c => `{${c.function.name} ${c.function.arguments.slice(0, 400)}}`).join(' ') : ''}`
    : `[${m.role}] ${m.content}`);
  let transcript = lines.join('\n'); const maxChars = ctxDe() * 0.55 * 3.5;
  if (transcript.length > maxChars) transcript = '…' + transcript.slice(-maxChars);
  let summary = '';
  await generate([{ role: 'system', content: 'Tu résumes des conversations entre un utilisateur et un agent de programmation.' },
    { role: 'user', content: `Résume cette conversation pour que l'agent puisse continuer sans elle. Garde : la demande de l'utilisateur et ses préférences, les fichiers touchés (chemins exacts), les décisions, les erreurs rencontrées, ce qui est fini, ce qui reste à faire.\n\n${transcript}` }],
    signal, emit, { max_tokens: 2000 }, ev => { summary += ev.choices?.[0]?.delta?.content || ''; }, run);
  if (!summary.trim()) throw new Error('Le résumé est vide, conversation gardée telle quelle.');
  sess.messages = [{ role: 'user', content: `[Résumé de la conversation précédente]\n${summary}\n\n(Continue à partir de là.)${sess.stepText ? '\n\nConsignes de l\'étape en cours du skill, à suivre à la lettre :\n' + sess.stepText : ''}` }];
  sess.ctxUsed = estTokens(sess.messages) + 2500; if (sess.stepAt != null) sess.stepAt = 1; // le résumé compte comme un message
  saveSess(sess); emit({ type: 'compact', summary, used: sess.ctxUsed, ctx: ctxDe() });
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
  const seen = new Map(); let loops = 0, rendu = '', empty = false; // anti-boucle : appels identiques sans changement entre deux
  for (let step = 0; step < 100; step++) {
    // Messages envoyés par l'utilisateur pendant la tâche : ajoutés avant le prochain tour du modèle.
    for (const m of run.queue.splice(0)) sess.messages.push(m.note ? m : { ...m, content: `[Message de l'utilisateur envoyé pendant ta tâche]\n${m.content}` });
    if ((sess.ctxUsed || 0) > ctxDe(run.modele) * settings.compactAt) await compact(sess, emit, signal, run);
    // Réglages d'échantillonnage recommandés pour Qwen ; presence_penalty limite les répétitions sans fin.
    let content = '', usage = null, timings = null, drafted = 0; const calls = [];
    const think = !empty && (!!settings.thinking || sess.stepAt != null); // sans réflexion, il ne suit pas les étapes d'un skill
    const mute = sess.mute || empty && !(sess.stepCmds && !sess.stepRan); delete sess.mute; // un skill demande une pause : sans outils, l'agent ne peut que poser sa question
    try {
      await generate([system, ...sess.messages.map(nu)], signal, emit, { ...(mute ? {} : { tools: sess.stepTools ? tools.filter(t => sess.stepTools.includes(t.function.name)) : tools }), chat_template_kwargs: { enable_thinking: think },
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
      }, run);
    } catch (e) { if (content.trim()) { sess.messages.push({ role: 'assistant', content: content.split('</think>').pop().trim() }); saveSess(sess); } throw e; } // arrêt ou panne : on garde ce qui est déjà écrit
    const list = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${Date.now()}_${i}` }));
    sess.ctxUsed = usage ? usage.prompt_tokens + usage.completion_tokens : estTokens(sess.messages) + 3000;
    emit({ type: 'usage', used: sess.ctxUsed, ctx: ctxDe(run.modele), tps: timings?.predicted_per_second });
    // Le modèle laisse parfois fuiter une réflexion terminée par </think> dans la réponse : on garde la fin.
    const msg = { role: 'assistant', content: content.split('</think>').pop().split('<tool_call>')[0].trim() }; if (list.length) msg.tool_calls = list;
    sess.messages.push(msg); saveSess(sess);
    if (!list.length) {
      if (!msg.content && !empty) { sess.messages.pop(); empty = true; continue; } // il a réfléchi sans rien dire : on lui redemande une réponse écrite
      if (run.queue.length) { empty = false; continue; }
      if (!msg.content) { // toujours rien à dire : on montre au moins ce qui s'est passé
        const last = sess.messages.findLast(m => m.role === 'tool')?.content || '', t = (last.match(/^(Erreur|Error).*$/m) || ["Je n'ai pas réussi à finir. Envoie « continue » pour que je reprenne."])[0];
        msg.content = t; saveSess(sess); emit({ type: 'text', delta: t });
      }
      return;
    }
    const shown = [];
    for (const c of list) {
      let args; const nom = c.function.name; try { args = JSON.parse(c.function.arguments || '{}'); } catch { args = null; }
      emit({ type: 'tool_call', id: c.id, name: nom, args: args ?? c.function.arguments });
      const sig = c.function.name + '\u0000' + c.function.arguments, n = (seen.get(sig) || 0) + 1;
      if (!READ_ONLY.has(nom)) seen.clear(); // l'état a pu changer : refaire une autre action redevient utile
      seen.set(sig, n);
      // Dans une page, le même clic peut servir dix fois (« suivant », « + ») : là, c'est le même résultat deux fois de suite qui montre qu'il tourne en rond.
      let out, inutile = n > 1 && nom !== 'navigateur';
      if (inutile) out = `Tu as déjà fait exactement cet appel (${n} fois) sans rien changer entre-temps : le résultat sera identique. Change d'approche, ou réponds à l'utilisateur avec ce que tu sais.`;
      else if (args === null) out = 'Erreur : arguments JSON invalides ou coupés. Réessaie, en plusieurs morceaux si le fichier est long.';
      else if (sess.stepCmds && !stepAllows(sess, c.function.name, args)) out = `Refusé : pendant cette étape du skill, lance seulement ${sess.stepCmds.map(x => '& ' + x).join(' ou ')} avec ses paramètres, sans rien d'autre. Sinon, réponds à l'utilisateur. N'écris jamais de paroles qu'il n'a pas collées : elles seront transcrites.`;
      else if (sess.perm === 'plan' && !permisEnPlan(nom, args)) out = 'Refusé : en mode plan, tu ne changes rien. Lis, cherche, puis montre ton plan avec proposer_plan.';
      else if (!(await allowed(sess, run, emit, c.id, nom, args))) out = "L'utilisateur a refusé cette action. Demande-lui comment continuer.";
      else { try {
        const appel = { outil: nom, args, conversation: sess.id, dossier: sess.cwd }, h = sess.sub ? {} : await atelier.crochet('avant', appel, sess.cwd);
        out = h.refus ? 'Refusé par un crochet : ' + h.refus : String(await runTool(nom, args, sess, signal, c.id)); if (!h.refus && !sess.sub) out += (await atelier.crochet('apres', { ...appel, resultat: out.slice(0, 20000) }, sess.cwd)).texte;
      } catch (e) { out = 'Erreur : ' + e.message; } }
      if (nom === 'navigateur') { const r = sig + out; if (r === rendu) { inutile = true; out += '\n\n(Le même appel vient de donner exactement ce résultat : la page n\'a pas changé. Change d\'approche, ou réponds avec ce que tu sais.)'; } rendu = r; }
      loops = inutile ? loops + 1 : 0;
      if (signal.aborted) out = '[interrompu par l\'utilisateur]';
      // un script de skill peut faire afficher des fichiers et rendre la main à l'utilisateur
      if (sess.stepCmds && c.function.name === 'bash') {
        sess.stepRan ||= !/^(Erreur|Error|Refusé|Refused)/m.test(out);
        out = out.replace(/^ENVOYER (.+?)\r?$\n?/gm, (_, f) => (fs.existsSync(f) && shown.push(f), ''));
        if (/^REPONDRE/m.test(out)) { sess.mute = true; if (/^(Erreur|Error)/m.test(out)) sess.nextStep = sess.stepName; }
      }
      out = clip(out); const change = diffs.get(c.id); diffs.delete(c.id);
      emit({ type: 'tool_result', id: c.id, output: out, ...(change && { diff: change }) });
      sess.messages.push({ role: 'tool', tool_call_id: c.id, content: out, ...(change && { diff: change }) }); saveSess(sess);
      if (signal.aborted) return;
      if (loops >= 4) { emit({ type: 'error', text: "L'agent tournait en rond (mêmes commandes répétées) : je l'ai arrêté. Reformule ta demande ou donne-lui une piste." }); return; }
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
// Mode plan : regarder, chercher, demander.
const permisEnPlan = (nom, a) => READ_ONLY.has(nom) && nom !== 'retenir' || nom === 'bash' && !a?.arriere_plan && J.LECTURE.test(a?.command || '') || nom === 'navigateur' && !/cliquer|ecrire/.test(a?.action);
async function allowed(sess, run, emit, id, name, args) {
  const mode = sess.perm || settings.permission, accorde = (sess.allow || []).includes(name), demande = plus => demandeAccord(run, emit, id, name, args, sess, plus);
  if (name === 'navigateur') { // il y est connecté partout : regarder est libre, envoyer, payer ou supprimer demande toujours
    if (!/cliquer|ecrire/.test(args.action)) return !(sess.tiers && args.action === 'ouvrir') || accorde || demande({ dit: `Ouvrir ${args.cible}` }); const v = await nav.vise(args), dit = `${args.action === 'cliquer' ? 'Cliquer sur' : 'Écrire dans'} « ${v.nom} »${v.site ? ' (' + v.site + ')' : ''}`;
    return !v.grave && (accorde || mode === 'auto' && !sess.tiers) || demande({ dit, grave: v.grave });
  }
  if (READ_ONLY.has(name) && !(sess.tiers && ['web_fetch', 'recherche_web', 'retenir', 'sous_agent'].includes(name)) || accorde) return true; if (sess.tiers) return demande();
  if (name === 'bash' && !args.arriere_plan && J.LECTURE.test(args.command || '')) return true; const r = args.path ? path.relative(sess.cwd, path.resolve(sess.cwd, String(args.path))) : '..';
  return mode === 'auto' || mode === 'edits' && /^(write|edit)_file$/.test(name) && !r.startsWith('..') && !path.isAbsolute(r) || demande();
}
function demandeAccord(run, emit, id, name, args, sess, plus) {
  return new Promise(resolve => {
    run.perms.set(id, v => { run.perms.delete(id); emit({ type: 'permission_done', id, allow: !!v }); if (v === 'always') (sess.allow ||= []).push(...(/^(write|edit)_file$/.test(name) ? ['write_file', 'edit_file'] : [name])); resolve(v === true || v === 'always'); });
    run.ctrl.signal.addEventListener('abort', () => resolve(false));
    emit({ type: 'permission', id, name, args, ...plus });
  });
}

// Un message de l'utilisateur, -> [réponse, code HTTP]
async function postChat(b) {
  const text = String(b.text || '').trim(), pieces = (Array.isArray(b.pieces) ? b.pieces : []).slice(0, 20); if (!text && !pieces.length) return [{ error: 'Message vide' }, 400];
  const busy = runs.get(b.id), msg = messageDe(b, text, pieces, busy ? null : loadSess(b.id));
  if (busy && !busy.ctrl.signal.aborted) { busy.queue.push(msg); busy.emit({ type: 'user', text: msg.vu ?? msg.content, t: msg.t, pieces: msg.pieces, note: msg.note }); return [{ queued: true }]; }
  if (busy) return [{ error: 'L\'arrêt est en cours, réessaie dans un instant.' }, 409];
  const s = loadSess(b.id); if (!s) return [{ error: 'session inconnue' }, 404];
  if (b.cwd && fs.existsSync(b.cwd)) s.cwd = b.cwd;
  const avant = msg.avant; delete msg.avant; delete s.archive;
  if (!s.messages.length) s.title = titreDe(text || pieces[0].nom);
  s.messages.push(msg);
  delete s.stepTools; delete s.stepCmds;
  if (s.nextStep && (!s.nextIf || new RegExp(s.nextIf, 'i').test(text))) { // l'utilisateur a répondu à un skill en pause : l'appli charge l'étape suivante, le modèle l'oublie parfois
    const id = 'call_' + Date.now(), name = s.nextStep;
    s.messages.push({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: 'skill', arguments: JSON.stringify({ name }) } }] },
      { role: 'tool', tool_call_id: id, content: await runTool('skill', { name }, s) });
  }
  if (avant) { // « /skill » : l'appli le charge elle-même, un modèle local peut répondre sans l'avoir fait
    const [nom, a] = avant, id = 'call_' + Date.now(), out = await runTool(nom, a, s).catch(e => 'Erreur : ' + e.message);
    s.messages.push({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: nom, arguments: JSON.stringify(a) } }] }, { role: 'tool', tool_call_id: id, content: clip(out) });
  }
  saveSess(s); startRun(s); return [{ ok: true }];
}
// Ce que l'agent lira : son message, ses fichiers joints, la commande « / » développée. vu : ce que la conversation montre.
function messageDe(b, text, pieces, s) {
  const m = { role: 'user', content: text, t: Date.now() }, c = !b.note && text.startsWith('/') && commandeDe(text, s?.cwd || settings.cwd); if (b.note) { m.note = true; m.content = `[Information automatique]\n${text}`; m.vu = text; return m; }
  if (c) { m.content = c.texte; m.vu = text; if (c.avant) m.avant = c.avant; }
  if (pieces.length) { m.vu ??= text; m.pieces = pieces.map(p => ({ nom: String(p.nom), path: String(p.path), genre: p.genre })); m.content += `\n\nFichiers joints :\n` + pieces.map(p => `- ${p.path}${p.texte ? `\n  Texte lu dans l'image (tu ne vois pas l'image elle-même) :\n${String(p.texte).slice(0, 6000)}` : p.genre === 'image' ? ' (image : tu ne peux pas la voir, et aucun texte n\'y a été lu)' : ''}`).join('\n'); }
  const cites = [...new Set([...text.matchAll(/(?:^|\s)@([^\s@]+)/g)].map(x => x[1].replace(/[,;:!?)]+$/, '')))].filter(f => fs.existsSync(path.resolve(s?.cwd || settings.cwd, f))).slice(0, 12); if (cites.length) { m.vu ??= text; m.content += `\n\n[Fichiers cités avec @, à lire avant de répondre : ${cites.join(', ')}]`; }
  if (s?.perm === 'plan') { m.vu ??= text; m.content += '\n\n[Mode plan : ne change rien. Lis et cherche ce qu\'il faut, puis montre ton plan avec proposer_plan et attends l\'accord.]'; } return m;
}
// Les commandes « / » : celles de QwenAgent, ses skills, et celles que le projet ou l'utilisateur ont pour Claude Code (.claude/commands, .claude/skills).
const COMMANDES = {
  init: ['Étudier le projet et écrire AGENTS.md', 'Étudie ce projet (fichiers principaux, configuration, tests), puis écris ou complète AGENTS.md à sa racine : à quoi il sert, comment le lancer, le tester et le construire, où est quoi, et les règles que le code suit déjà. Une page au plus, seulement ce qui n\'est pas évident en lisant le code.'],
  revue: ['Relire les changements en cours', 'Relis les changements pas encore enregistrés de ce projet (git status, git diff, et les fichiers neufs). Cherche les vrais bugs : cas oubliés, erreurs avalées, données perdues, failles. Lis le code autour avant de conclure. Donne au plus 8 problèmes, du plus grave au moins grave, avec le fichier, la ligne et comment le provoquer. Ne modifie rien.'],
  commit: ['Enregistrer les changements dans Git', 'Regarde git status, git diff et les derniers messages de git log. Ajoute seulement les fichiers liés à ce travail (jamais de secrets), écris un message court dans le style des précédents, puis fais le commit. N\'envoie rien (pas de push).'],
  tests: ['Lancer les tests et corriger', 'Trouve comment ce projet lance ses tests, lance-les, puis corrige la cause de chaque échec. Ne change un test que s\'il est lui-même faux, et dis-le.'],
  explique: ['Expliquer ce projet', 'Explique ce projet à quelqu\'un qui le découvre : à quoi il sert, comment il est rangé, le chemin d\'une action du début à la fin, avec les fichiers à lire en premier.'],
};
const entete = t => { const m = t.replace(/^\uFEFF/, '').match(/^---\s*\n([\s\S]*?)\n---\s*\n?/), h = m?.[1] || ''; return { nom: h.match(/^name:\s*(.+)$/m)?.[1]?.trim(), dit: h.match(/^description:\s*(.+)$/m)?.[1]?.trim() || '', corps: m ? t.slice(m[0].length) : t }; };
function commandesDe(cwd) {
  const l = new Map(Object.entries(COMMANDES).map(([nom, [dit, texte]]) => [nom, { nom, dit, texte, de: 'QwenAgent' }])); for (const s of listSkills()) l.set(s.dir, { nom: s.dir, dit: s.description, avant: ['skill', { name: s.name }], de: 'Skill' });
  for (const [r, de] of [[cwd, 'Projet'], [HOME, 'Claude Code']]) for (const [sous, f] of [['commands', ''], ['skills', 'SKILL.md']]) { const d = path.join(r, '.claude', sous); let e = []; try { e = fs.readdirSync(d); } catch {} for (const x of e) { const p = path.join(d, x, f), nom = f ? x : x.replace(/\.md$/i, ''); if (l.has(nom) || !f && !/\.md$/i.test(x)) continue; try { l.set(nom, { nom, dit: entete(fs.readFileSync(p, 'utf8').slice(0, 3000)).dit, fichier: p, de }); } catch {} } } return l;
}
function commandeDe(text, cwd) {
  const [, nom, reste] = text.match(/^\/([\w:.-]+)\s*([\s\S]*)$/) || [], c = nom && commandesDe(cwd).get(nom); if (!c) return null; if (c.avant) return { texte: reste || `Utilise le skill ${nom}.`, avant: c.avant };
  let t = c.texte; if (c.fichier) { const corps = entete(fs.readFileSync(c.fichier, 'utf8')).corps.slice(0, 24000); t = /\$ARGUMENTS/.test(corps) ? corps.replaceAll('$ARGUMENTS', reste) : corps + (reste ? `\n\nDemande : ${reste}` : ''); return { texte: `L'utilisateur lance « ${nom} ». Suis ces instructions (fichiers à côté : ${path.dirname(c.fichier)}) :\n\n${t}` }; } return { texte: t + (reste ? `\n\nPrécision : ${reste}` : '') };
}
// Une commande en arrière-plan est finie : l'agent l'apprend, même s'il avait rendu la main.
function previens(id, texte) { postChat({ id, text: texte, note: true }).catch(e => log('prévient', e.message)); }
function newSess(mode, cwd, plus) {
  const s = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: 'Nouvelle conversation', mode, cwd, messages: [], ctxUsed: 0, created: Date.now(), ...plus };
  saveSess(s); return s;
}

// Une tâche continue même si la page se ferme (iPhone verrouillé, Wi-Fi coupé). Chaque appareil la suit par
// /api/stream : la conversation au départ, tout ce qui s'est passé depuis, puis la suite en direct.
let runSeq = 0, lastUse = Date.now(); const BOOT = Date.now().toString(36);
function startRun(s) {
  const run = { sess: s, modele: settings.model, ctrl: new AbortController(), perms: new Map(), queue: [], log: [], subs: new Set(), snap: JSON.stringify({ type: 'snapshot', session: s, t0: Date.now() }) };
  runs.set(s.id, run); runSeq++; lastUse = Date.now(); dejaLu = null; // la suite de cette conversation sera à relire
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
    if (run.queue.length) { s.messages.push(...run.queue); saveSess(s); }
    if (!run.ctrl.signal.aborted) atelier.crochet('fin', { conversation: s.id, titre: s.title, dossier: s.cwd }, s.cwd).catch(e => log('crochet', e.message));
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
// L'agent ouvre une page qu'il vient d'écrire : par l'adresse d'aperçu, et seulement dans le dossier de travail.
function pageIci(a, sess) {
  let f = String(a.cible || ''); if (a.action !== 'ouvrir' || !f || /^(?!file:)[a-z][a-z\d+.-]+:/i.test(f)) return a; try { if (/^file:/i.test(f)) f = require('url').fileURLToPath(f); } catch { return a; }
  const cwd = sess.cwd || settings.cwd, p = path.resolve(cwd, f), r = path.relative(cwd, p); if (r.startsWith('..') || path.isAbsolute(r) || !/\.(html?|svg|pdf)$/i.test(p) || !fs.existsSync(p)) return a;
  const s = shareFile(p, cwd); return { ...a, cible: `http://127.0.0.1:${s.port}${s.url}` };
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

const quiAttend = () => [...runs].filter(([, r]) => r.perms.size).map(([id]) => id);
function state() {
  return {
    settings, langue: Langue.LANGUE, version: VERSION.version, maj: majDispo, sessions: listSess(), running: [...runs.keys()], skills: listSkills(), skillsDir: SKILLS, llama: { state: llamaState, error: llamaErr },
    win: WIN, models: settings.manageServer ? listModels() : [], ctx: ctxDe(),
    mcpText: fs.readFileSync(MCP_FILE, 'utf8'),
    mcp: [...mcp].map(([name, st]) => ({ name, status: st.status, tools: st.tools.length, error: st.error.slice(-300) })),
    lessons: lessons(), attend: quiAttend(), phone: { on: !!phoneSrv, error: phoneErr, urls: liens() },
  };
}
// Sans les adresses inutilisables depuis le téléphone : 169.254 (carte débranchée), 192.168.56 (VirtualBox), 172.17 (Docker).
const lanIps = () => Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal && !/^(169\.254|192\.168\.56|172\.1[78])\./.test(i.address)).map(i => i.address);
const liens = () => lanIps().map(ip => `http://${ip}:${settings.phonePort}/?k=${settings.phoneToken}`);
const sameToken = t => { const a = Buffer.from(String(t || '')), b = Buffer.from(settings.phoneToken); return a.length === b.length && require('crypto').timingSafeEqual(a, b); };

let telVu = { qui: '', t: 0 };
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  if (req.socket.localPort === settings.port) {
    // PC : seulement cette appli, pas les autres sites ouverts dans un navigateur (les outils exécutent des commandes).
    const okHost = [`127.0.0.1:${settings.port}`, `localhost:${settings.port}`];
    if (!okHost.includes(req.headers.host) || (req.headers.origin && !okHost.some(h => req.headers.origin === 'http://' + h))) { res.writeHead(403); return res.end(); }
  } else {
    // Téléphone : il faut le code secret (lien ?k=… une fois, puis cookie).
    if (!settings.phoneAccess) { res.writeHead(403); return res.end(); }
    const qui = String(req.headers['user-agent'] || '?').replace(/[^\x20-\x7e]/g, '').slice(0, 160); if (qui !== telVu.qui || Date.now() - telVu.t > 60000) { telVu = { qui, t: Date.now() }; log('téléphone', 'arrive : ' + qui); } // Safari ou l'appli : dit d'où vient un problème de connexion
    if (url.searchParams.has('k')) {
      if (!sameToken(url.searchParams.get('k'))) { res.writeHead(401); return res.end('Code incorrect.'); }
      res.writeHead(302, { 'set-cookie': `qa_k=${settings.phoneToken}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`, location: url.pathname.replace(/^\/+/, '/') }); return res.end();
    }
    if (!sameToken((req.headers.cookie || '').match(/(?:^|;\s*)qa_k=([^;]+)/)?.[1])) { res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Accès refusé : ouvre le lien complet affiché dans QwenAgent > Réglages > Téléphone.'); }
    if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) { res.writeHead(403); return res.end(); }
  }
  lastPing = Date.now();
  try {
    const page = req.method === 'GET' && { '/': 'index.html', '/photos': 'photos.html', '/icon.png': 'icon.png', '/qwen.css': 'qwen.css', '/qwen.js': 'qwen.js', '/panneaux.js': 'panneaux.js', '/terminal.js': 'terminal.js', '/appearance.css': 'appearance.css', '/appearance.js': 'appearance.js' }[url.pathname];
    if (page) { res.writeHead(200, { 'content-type': MIME[page.split('.')[1]], 'cache-control': 'no-cache' }); return res.end(/\.(js|html)$/.test(page) ? Langue.traduit(fs.readFileSync(path.join(APP, page), 'utf8')) : fs.readFileSync(path.join(APP, page))); }
    if (url.pathname === '/api/ping') return json(res, { llama: llamaState, error: llamaErr, running: [...runs.keys()], attend: quiAttend(), fonds: atelier.enCours(), seq: runSeq, boot: BOOT, model: settings.model });
    if (url.pathname === '/api/metrics') return json(res, await Metrics.read());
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
    if (url.pathname.startsWith('/api/photos')) return req.socket.localPort !== settings.port ? json(res, { error: 'À faire sur le PC.' }, 403) : await require('./photos.js').route(url, req, res, req.method === 'POST' ? await body(req) : null, json); // jamais par le Wi-Fi
    if (url.pathname === '/api/wallpaper') { // le fond d'écran derrière le verre : une seule image, dans data/
      const f = path.join(DATA, 'wallpaper');
      const genre = b => b.subarray(0, 4).toString('hex') === '89504e47' ? 'image/png' : b.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'image/jpeg' : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : ''; // lu dans le fichier, jamais cru sur parole
      if (req.method === 'GET') { let b; try { b = fs.readFileSync(f); } catch { return json(res, { error: 'introuvable' }, 404); } res.writeHead(200, { 'content-type': genre(b), 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }); return res.end(b); }
      if (req.method === 'POST') { const l = []; let n = 0; for await (const d of req) { if ((n += d.length) > 15e6) return json(res, { error: 'Image trop grosse : 15 Mo au plus.' }, 413); l.push(d); } const b = Buffer.concat(l); if (!genre(b)) return json(res, { error: 'Image PNG, JPEG ou WebP seulement.' }, 400); fs.writeFileSync(f, b); return json(res, { ok: true }); }
    }
    if (req.method !== 'POST') return json(res, { error: 'introuvable' }, 404); // une image piégée (GET) ne doit rien déclencher
    if (url.pathname === '/api/piece') { const l = []; let n = 0; for await (const d of req) { if ((n += d.length) > 1e8) return json(res, { error: 'Fichier trop gros : 100 Mo au plus.' }, 413); l.push(d); } return json(res, await atelier.piece(url.searchParams.get('id') || 'divers', url.searchParams.get('nom'), Buffer.concat(l))); }
    const b = await body(req);
    if (url.pathname.startsWith('/api/at/')) return json(res, await atelier.route(url.pathname.slice(8), b, id => { if (runs.has(id) && /^\/api\/at\/(revient|modif\/annule)/.test(url.pathname) && url.pathname !== '/api/at/revient/combien') throw Object.assign(new Error('Attends la fin de la tâche, ou arrête-la.'), { http: 409 }); return loadSess(id); }, saveSess));
    if (url.pathname.startsWith('/api/nav/')) return json(res, await nav.route(url.pathname.slice(9), b));
    if (!WIN && url.pathname === '/api/pickfolder') return json(res, { error: 'Disponible seulement sur le PC Windows.' }, 400);
    switch (url.pathname) {
      case '/api/session/new': {
        return json(res, newSess(b.mode === 'chat' ? 'chat' : 'code', b.cwd || settings.cwd));
      }
      case '/api/session/delete': { const r = runs.get(b.id); if (r) { r.sess.supprimee = true; r.ctrl.abort(); } } fs.rmSync(sessFile(b.id), { force: true }); if (b.id) atelier.oublie(b.id); return json(res, { ok: true });
      case '/api/session/regle': { const s = loadSess(b.id); if (!s) return json(res, { error: 'session inconnue' }, 404); const r = runs.get(b.id), x = r?.sess || s, t = x.updated; for (const k of ['epingle', 'archive']) if (k in b) { if (b[k]) x[k] = true; else delete x[k]; } if (['ask', 'edits', 'plan', 'auto'].includes(b.perm)) x.perm = b.perm; saveSess(x); if (!('perm' in b)) { x.updated = t; writeJSON(sessFile(x.id), x); } return json(res, { ok: true }); }
      case '/api/session/double': { const s = loadSess(b.id); if (!s) return json(res, { error: 'session inconnue' }, 404); const i = b.t ? s.messages.findIndex(m => m.t === b.t) : s.messages.length, c = newSess(s.mode, s.cwd, { title: s.title.slice(0, 52) + ' (copie)', messages: s.messages.slice(0, i < 0 ? s.messages.length : i), ctxUsed: s.ctxUsed, ...(s.tiers && { tiers: true }), ...(s.perm && { perm: s.perm }) }); return json(res, { id: c.id }); }
      case '/api/session/cherche': { // dans le texte des conversations
        const q = J.plat(String(b.q || '')).trim(), l = []; if (q.length > 1) for (const m of listSess()) { const s = loadSess(m.id), x = s?.messages.find(m => m.role !== 'tool' && J.plat(String(m.vu ?? m.content ?? '')).includes(q)); if (x) { const t = String(x.vu ?? x.content).replace(/\s+/g, ' '), i = Math.max(0, J.plat(t).indexOf(q) - 30); l.push({ id: m.id, bout: (i ? '…' : '') + t.slice(i, i + 110) }); } if (l.length >= 40) break; } return json(res, { l });
      }
      case '/api/commandes': return json(res, { l: [...commandesDe(b.cwd && fs.existsSync(b.cwd) ? b.cwd : settings.cwd).values()].map(({ nom, dit, de }) => ({ nom, dit: dit.slice(0, 160), de })) });
      case '/api/session/rename': { const s = loadSess(b.id); if (s) { s.title = String(b.title || '').slice(0, 80) || s.title; saveSess(s); } return json(res, { ok: true }); }
      case '/api/session/cwd': { const s = loadSess(b.id); if (!fs.existsSync(b.cwd || '')) return json(res, { error: 'Dossier introuvable' }, 400); if (s) { s.cwd = b.cwd; saveSess(s); } return json(res, { ok: true }); }
      case '/api/open': { // montre un fichier dans l'Explorateur du PC
        const p = path.resolve(String(b.path || '')); if (!fs.existsSync(p)) return json(res, { error: 'Fichier introuvable' }, 404);
        montreFichier(p); return json(res, { ok: true });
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
        const byName = (x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: 'base' });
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
        settings = { ...settings, ...b }; writeJSON(SETTINGS_FILE, settings); syncPhone(); if ('maj' in b) chercheMaj();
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
      case '/api/avance': litAvant(b).catch(e => log('moteur', e.message)); return json(res, { ok: true });
      case '/api/llama/start': ensureLlama().catch(e => log('llama', e.message)); return json(res, { ok: true });
      case '/api/llama/stop': await stopLlama(); return json(res, { ok: true });
      case '/api/mcp': JSON.parse(b.text); fs.writeFileSync(MCP_FILE, b.text); loadMcp(); return json(res, { ok: true });
      case '/api/skills/open': montreFichier(path.join(SKILLS, 'debogage')); return json(res, { ok: true });
      case '/api/permission': { for (const r of runs.values()) r.perms.get(b.id)?.(b.allow); return json(res, { ok: true }); }
      case '/api/stop': runs.get(b.id)?.ctrl.abort(); return json(res, { ok: true });
      case '/api/compact': {
        if (runs.has(b.id)) return json(res, { error: 'Une tâche est en cours.' }, 409);
        const s = loadSess(b.id); lastUse = Date.now();
        await compact(s, () => {}, new AbortController().signal);
        return json(res, { ok: true, used: s.ctxUsed });
      }
      case '/api/modeles': { // ajouter des modèles : il lit le disque et télécharge, donc jamais par le Wi-Fi
        if (req.socket.localPort !== settings.port) return json(res, { error: 'À faire sur le PC.' }, 403);
        return json(res, await modeles.route(b, settings.model));
      }
      case '/api/maj': { // la mise à jour : install/maj.mjs télécharge, ferme l'appli, remplace ses fichiers et la rouvre
        if (req.socket.localPort !== settings.port) return json(res, { error: 'À faire sur le PC.' }, 403);
        if (runs.size || atelier.enCours()) return json(res, { error: 'Une tâche est en cours : attends la fin ou arrête-la avant de mettre à jour.' }, 409);
        lanceMaj(); return json(res, { ok: true });
      }
      case '/api/quit': json(res, { ok: true }); return shutdown();
      // Fenêtre de QwenAgent.exe fermée : on libère la RAM tout de suite, sauf si le téléphone en a besoin.
      case '/api/window-closed': json(res, { ok: true }); if (!settings.phoneAccess) shutdown(); return;
      case '/api/chat': {
        const [r, code] = await postChat(b); return json(res, r, code);
      }
    }
    json(res, { error: 'introuvable' }, 404);
  } catch (e) { if (!e.http) log('http', e.stack); if (!res.headersSent) json(res, { error: e.message, ...e.plus }, e.http || 500); else res.end(); }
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
    phoneSrv.on('upgrade', (req, s) => { const u = new URL(req.url, 'http://x').pathname; s.on('error', () => {}); if (!TUYAUX[u] || u === '/api/nav/hote') return void s.destroy(); if (!settings.phoneAccess || !sameToken((req.headers.cookie || '').match(/(?:^|;\s*)qa_k=([^;]+)/)?.[1]) || req.headers.origin !== 'http://' + req.headers.host) return void s.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); TUYAUX[u](req, s); });
    phoneSrv.listen(settings.phonePort, '0.0.0.0');
  } else if (!settings.phoneAccess && phoneSrv) { phoneSrv.close(); phoneSrv.closeAllConnections(); phoneSrv = null; }
}

async function shutdown() {
  for (const r of runs.values()) r.ctrl.abort();
  atelier.arrete(); nav.arrete(); modeles.arrete();
  stopAllMcp(); await stopLlama(); server.close(); phoneSrv?.close(); previewSrv?.close(); setTimeout(() => process.exit(0), 300);
}
// Personne depuis 90 s : on quitte et on libère toute la RAM (sauf si le téléphone doit pouvoir se connecter).
// 10 min sans message : le modèle est déchargé même fenêtre ouverte, il redémarre au prochain message.
setInterval(() => {
  if (runs.size) return;
  if (!settings.phoneAccess && !atelier.enCours() && !modeles.enCours() && Date.now() - lastPing > 90000) shutdown();
  else if (Date.now() - lastUse > 600000 && llamaState === 'ready') stopLlama();
}, 30000);

// ---------------------------------------------------------------- mises à jour
// Au démarrage puis toutes les 6 h, l'appli lit version.json sur GitHub. Rien d'autre ne part, et rien ne s'installe sans un clic. Réglages > Application l'arrête.
const VERSION = readJSON(path.join(APP, 'version.json'), { version: '0' }), DEPOT = process.env.QA_DEPOT || 'https://raw.githubusercontent.com/azer103/QwenAgent/main'; let majDispo = null;
const plusRecente = (a, b) => { const [x, y] = [a, b].map(v => String(v).split('.').map(Number)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
async function chercheMaj() {
  if (!settings.maj) { majDispo = null; return; }
  try { const r = await fetch(DEPOT + '/version.json', { signal: AbortSignal.timeout(15000) }), v = r.ok && await r.json(); if (v) majDispo = plusRecente(v.version, VERSION.version) ? { version: String(v.version), dit: String(v[Langue.LANGUE] || '') } : null; } catch {} // hors ligne : on réessaiera
}
function lanceMaj() {
  const f = path.join(APP, 'install/maj.mjs'), args = [f, '--port', String(settings.port)], env = { ...process.env, QA_LANGUE: Langue.LANGUE };
  if (WIN) spawn('cmd.exe', ['/d', '/c', 'start', '"QwenAgent"', `"${process.execPath}"`, ...args.map(a => `"${a}"`)], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true, env }).unref(); // dans sa propre fenêtre : on voit où il en est
  else { const o = fs.openSync(path.join(DATA, 'maj.log'), 'w'); spawn(process.execPath, args, { detached: true, stdio: ['ignore', o, o], env }).unref(); }
}

function edgePath() {
  return (WIN ? ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe']
    : MAC ? ['Google Chrome', 'Microsoft Edge', 'Chromium', 'Brave Browser'].map(n => `/Applications/${n}.app/Contents/MacOS/${n}`)
    : [...new Set([...String(process.env.PATH || '').split(':').filter(Boolean), '/usr/bin', '/snap/bin'])].flatMap(d => ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'].map(n => path.join(d, n)))).find(f => fs.existsSync(f));
}
const lance = (prog, args) => { const p = spawn(prog, args, { detached: true, stdio: 'ignore' }); p.on('error', e => log('ouvre', e.message)); p.unref(); };
const montreFichier = p => WIN ? lance('explorer.exe', ['/select,', p]) : MAC ? lance('open', ['-R', p]) : lance('xdg-open', [path.dirname(p)]);
function openWindow() {
  const url = `http://127.0.0.1:${settings.port}`, edge = edgePath();
  if (process.argv.includes('--no-window') || !WIN && !MAC && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return;
  // Fenêtre Edge « app » réduite au minimum pour économiser la RAM (une seule page locale à afficher).
  if (edge) spawn(edge, [`--app=${url}`, `--user-data-dir=${path.join(DATA, 'window')}`, '--no-first-run', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--disable-default-apps', '--disable-component-update', '--disable-breakpad', '--disable-gpu',
    '--renderer-process-limit=1', '--disable-site-isolation-trials', '--js-flags=--max-old-space-size=96',
    '--disable-features=SpareRendererForSitePerProcess,Translate,OptimizationHints,MediaRouter,msEdgeSidebarV2,msShoppingExp,EdgeCollections,AutofillServerCommunication',
    '--window-size=1280,860'], { detached: true, stdio: 'ignore' }).on('error', e => log('ouvre', e.message)).unref();
  else if (WIN) lance('cmd.exe', ['/c', 'start', '', url]); else lance(MAC ? 'open' : 'xdg-open', [url]);
}

if (!WIN) for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, shutdown); // Ctrl+C rend la mémoire du modèle
server.on('error', async e => {
  if (e.code === 'EADDRINUSE') {
    const moi = await fetch(`http://127.0.0.1:${settings.port}/api/ping`, { signal: AbortSignal.timeout(3000) }).then(r => r.json()).then(j => 'llama' in j, () => false);
    if (moi) { openWindow(); process.exit(0); }
    console.error(`QwenAgent: port ${settings.port} is used by another program. Change "port" in data/settings.json.`);
  }
  log('listen', e.stack); process.exit(1);
});
// Les terminaux et le navigateur : de sa page seulement, un autre site ouvert dans un navigateur aurait le droit d'essayer.
const TUYAUX = { '/api/term': atelier.branche, '/api/nav/vue': nav.branche, '/api/nav/hote': nav.brancheHote };
server.on('upgrade', (req, s) => { s.on('error', () => {}); const f = TUYAUX[new URL(req.url, 'http://x').pathname]; if (f && [`127.0.0.1:${settings.port}`, `localhost:${settings.port}`].includes(req.headers.host) && req.headers.origin === 'http://' + req.headers.host) f(req, s); else s.destroy(); });
setInterval(() => { for (const p of atelier.aFaire()) { const s = newSess('code', fs.existsSync(p.cwd) ? p.cwd : settings.cwd, { title: p.nom, prevue: p.id }); postChat({ id: s.id, text: p.texte }).then(() => { const x = runs.get(s.id)?.sess; if (x) x.title = p.nom; }, e => log('prévue', e.message)); } }, 30000);
server.listen(settings.port, '127.0.0.1', () => {
  log('QwenAgent prêt sur le port', settings.port);
  loadMcp(); syncPhone(); openWindow(); chercheMaj(); setInterval(chercheMaj, 6 * 36e5);
  if (settings.manageServer) ensureLlama().catch(e => log('llama', e.message));
});

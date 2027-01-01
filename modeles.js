// Les modèles ajoutés par l'utilisateur : trouvés sur Hugging Face ou déjà sur le disque, et les réglages que chacun reçoit tout seul.
// Rien n'est lancé pour chercher : l'appli lit des noms de dossiers, puis l'en-tête des seuls fichiers de modèles. Elle n'écrit que ce que l'utilisateur installe.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawn, execFile } = require('child_process'), { createHash } = require('crypto'), { Readable } = require('stream'), { pipeline } = require('stream/promises');
const WIN = process.platform === 'win32', MAC = process.platform === 'darwin', HF = process.env.QA_HF || 'https://huggingface.co', Go = 2 ** 30;
const SUITE = /-(\d{5})-of-(\d{5})(?=\.gguf$)/i, ANNEXE = /mmproj|imatrix|dflash|dspark|eagle|(^|[\\/])mtp-/i; // un modèle coupé en morceaux ; les fichiers qui ne sont pas des modèles à eux seuls
const erreur = (t, http = 400) => Object.assign(new Error(t), { http });

// ---------------------------------------------------------------- l'en-tête d'un fichier GGUF
const TAILLES = [1, 1, 2, 2, 4, 4, 4, 1, 0, 0, 8, 8, 8];
function litGguf(f) {
  const fd = fs.openSync(f, 'r'); let b = Buffer.alloc(0), i = 0, fin = 0; // fin : où en est la lecture dans le fichier
  const veut = n => { if (i + n <= b.length) return; if (n > 1e8) throw new Error('GGUF illisible'); const reste = b.subarray(i), c = Buffer.alloc(Math.max(n, 1 << 20)), lus = fs.readSync(fd, c, 0, c.length, fin); fin += lus; b = Buffer.concat([reste, c.subarray(0, lus)]); i = 0; if (b.length < n) throw new Error('GGUF illisible'); };
  const u32 = () => { veut(4); i += 4; return b.readUInt32LE(i - 4); }, u64 = () => { veut(8); i += 8; return Number(b.readBigUInt64LE(i - 8)); }, texte = () => { const n = u64(); veut(n); i += n; return b.toString('utf8', i - n, i); };
  const nombre = t => { const n = TAILLES[t]; if (!n) throw new Error('GGUF illisible'); veut(n); const p = i; i += n; return [() => b.readUInt8(p), () => b.readInt8(p), () => b.readUInt16LE(p), () => b.readInt16LE(p), () => b.readUInt32LE(p), () => b.readInt32LE(p), () => b.readFloatLE(p), () => !!b[p], 0, 0, () => Number(b.readBigUInt64LE(p)), () => Number(b.readBigInt64LE(p)), () => b.readDoubleLE(p)][t](); };
  try {
    veut(4); if (b.toString('latin1', 0, 4) !== 'GGUF') throw new Error('GGUF illisible'); i = 4; if (u32() < 2) throw new Error('GGUF illisible'); u64(); const n = u64(), m = {}; if (n > 1e5) throw new Error('GGUF illisible');
    for (let k = 0; k < n; k++) {
      const cle = texte(), t = u32(); if (t === 8) { m[cle] = texte(); continue; } if (t !== 9) { m[cle] = nombre(t); continue; }
      const de = u32(), combien = u64(); if (combien > 1e7) throw new Error('GGUF illisible'); const garde = combien < 1000 && de !== 8, l = []; // les mots du vocabulaire sont sautés
      for (let j = 0; j < combien; j++) { if (de === 8) texte(); else { const v = nombre(de); if (garde) l.push(v); } } if (garde) m[cle] = l;
    }
    return m;
  } finally { fs.closeSync(fd); }
}
// Ce que l'appli a besoin de savoir d'un modèle. kv : octets par token de conversation, sans compression.
function resume(m) {
  const a = m['general.architecture'] || '', v = k => m[a + '.' + k], couches = v('block_count') || 0, tetes = [v('attention.head_count') || 1].flat()[0] || 1, cle = v('attention.key_length') || (v('embedding_length') || 0) / tetes, val = v('attention.value_length') || cle;
  const kvs = v('attention.head_count_kv') ?? tetes, lignes = Array.isArray(kvs) ? kvs.reduce((x, y) => x + y, 0) : kvs * couches, pleine = v('full_attention_interval') || (v('attention.sliding_window') ? 2 : 1); // shortcut: une couche sur deux comptée à fenêtre glissante, à affiner si un modèle déborde
  const gabarit = m['tokenizer.chat_template'] || '';
  return { arch: a, nom: m['general.name'] || '', ctx: v('context_length') || 0, kv: lignes * (cle + val) * 2 / pleine, mtp: (v('nextn_predict_layers') || 0) > 0, outils: /\btools?\b/.test(gabarit), parle: !!gabarit && couches > 0 && !/^(dflash|eagle|clip)/.test(a) && v('pooling_type') === undefined };
}

// ---------------------------------------------------------------- ce qui va avec cet ordinateur
const bits = n => /\b(BF16|F16)\b/i.test(n) ? 16 : /\bF32\b/i.test(n) ? 32 : +(n.match(/(?:Q|FP)(\d)/i)?.[1] || 0);
const memoireCarte = h => h.marque === 'apple' ? h.ram * .66 : h.vram || 0; // en Go ; un Mac partage sa mémoire
function verdict(octets, h) { // carte : tout y tient, avec une conversation ; mixte : le reste va dans la mémoire du PC
  const go = octets / Go, v = memoireCarte(h); return go + 1.3 <= v ? 'carte' : h.marque !== 'apple' && go + 2 <= v + h.ram * .6 ? 'mixte' : 'trop';
}
function conseille(l) { // la plus précise qui tient dans la carte ; sinon une version 4 bits à cheval ; sinon la plus grosse qui y tient
  const tri = (ou, ok) => l.filter(x => x.ou === ou && ok(bits(x.nom))).sort((a, b) => b.taille - a.taille);
  return (tri('carte', b => b >= 4 && b <= 6)[0] || tri('mixte', b => b === 4).pop() || tri('carte', () => true)[0])?.nom || '';
}
const QUANT = /(?:^|[-_./])((?:UD-)?(?:i1-)?(?:IQ|TQ|Q)\d(?:_[A-Z\d]+)*|MXFP4|BF16|F16|F32)(?=$|[-_.])/gi;
function versionsDe(arbre, params = 0) { // params : le nombre de paramètres annoncé ; moins d'un bit chacun, c'est une annexe (un petit modèle qui devine pour le grand). Les fichiers d'un dépôt -> une ligne par version, ses morceaux réunis
  const g = new Map();
  for (const f of arbre) {
    if (f.type !== 'file' || !/\.gguf$/i.test(f.path) || ANNEXE.test(f.path) || !f.lfs?.oid || !/^[\w .+()@=,-]+(\/[\w .+()@=,-]+)*$/.test(f.path) || /(^|\/)\.|[. ](\/|$)/.test(f.path)) continue;
    const k = f.path.replace(SUITE, ''), x = g.get(k) || g.set(k, { fichiers: [], taille: 0, attendus: +(f.path.match(SUITE)?.[2] || 1) }).get(k); x.fichiers.push({ path: f.path, size: f.lfs.size, sha: f.lfs.oid }); x.taille += f.lfs.size;
  }
  const l = [...g].filter(([, x]) => x.fichiers.length === x.attendus && x.taille > params / 8).map(([k, x]) => ({ cle: k, nom: [...path.basename(k, '.gguf').matchAll(QUANT)].pop()?.[1] || path.basename(k, '.gguf'), taille: x.taille, fichiers: x.fichiers.sort((a, b) => a.path < b.path ? -1 : 1) }));
  for (const x of l) if (l.some(y => y !== x && y.nom === x.nom)) x.double = true; for (const x of l) if (x.double) { x.nom = path.basename(x.cle, '.gguf'); delete x.double; } // deux modèles dans le même dépôt
  return l.sort((a, b) => a.taille - b.taille);
}

// ---------------------------------------------------------------- les modèles du disque
const IGNORE = /^(\$.*|Windows|Windows\.old|WinSxS|WindowsApps|System Volume Information|Recovery|node_modules|\.git|__pycache__|site-packages|proc|sys|dev)$|\.(app|photoslibrary|musiclibrary)$/i;
function racines(home) {
  const sup = path.join(home, 'Library/Application Support');
  if (WIN) return [...'CDEFGHIJKLMNOPQRSTUVWXYZ'].map(l => l + ':\\'); if (MAC) return [home, '/Volumes', ...['Jan', 'nomic.ai', 'LM Studio'].map(x => path.join(sup, x))]; return [home, '/opt', '/mnt', '/media', '/srv', '/usr/share/ollama', '/var/lib/ollama'];
}
// Un modèle coupé ou téléchargé à moitié ne démarrerait pas : tous ses morceaux doivent être là.
function morceaux(f) { const m = path.basename(f).match(SUITE); if (!m) return [f]; const l = Array.from({ length: +m[2] }, (_, i) => path.join(path.dirname(f), path.basename(f).replace(SUITE, `-${String(i + 1).padStart(5, '0')}-of-${m[2]}`))); return l.every(x => fs.existsSync(x)) ? l : null; }
function poids(f) { let n = 0; for (const x of morceaux(f) || [f]) n += fs.statSync(x).size; return n; }
function ollama(manifeste) { // Ollama range ses modèles sans nom : le manifeste dit lequel est lequel
  try {
    const m = JSON.parse(fs.readFileSync(manifeste, 'utf8')), c = (m.layers || []).find(x => x.mediaType === 'application/vnd.ollama.image.model'), h = c?.digest?.match(/^sha256:([a-f\d]{64})$/)?.[1]; if (!h) return null;
    const p = manifeste.split(path.sep), i = p.lastIndexOf('manifests'), [org, ...nom] = p.slice(i + 2); return { path: path.join(p.slice(0, i).join(path.sep), 'blobs', 'sha256-' + h), name: `${org === 'library' ? '' : org + '/'}${nom.slice(0, -1).join('/')} ${nom.at(-1)}`.trim() };
  } catch { return null; }
}

module.exports = ({ DATA, LMS, HOME = os.homedir(), APP = __dirname, log = () => {}, readJSON, writeJSON, connus = () => [], moteurPret = () => true, metMoteur = () => {} }) => {
  const FICHIER = path.join(DATA, 'modeles.json'), MODELES = path.join(LMS, 'models'), d = { ajoutes: [], installes: [], attente: [], ...readJSON(FICHIER, {}) }, garde = () => writeJSON(FICHIER, d);
  for (const x of d.attente) if (!/pause|erreur/.test(x.etat)) x.etat = 'attend'; // l'appli a été fermée pendant un téléchargement : il reprend où il en était
  let ferme = false; setTimeout(() => avance(), 5000).unref();
  const vus = new Map();
  function fiche(f) { try { const s = fs.statSync(f), k = f + s.size + s.mtimeMs; if (!vus.has(k)) { let r = null; try { r = resume(litGguf(f)); } catch {} vus.set(k, r); } return vus.get(k); } catch { return null; } }

  // La carte et la mémoire, demandées une fois par démarrage au même programme que l'installateur.
  let pc = null, pcDe = null;
  const machine = () => pcDe ||= new Promise(ok => execFile(process.execPath, [path.join(APP, 'install/materiel.mjs'), '--json', '--model', 'petit'], { windowsHide: true, timeout: 60000 }, (e, s) => { let r; try { r = JSON.parse(s); } catch { log('modèles', 'matériel inconnu', e?.message || ''); } ok(pc = r || { vram: 0, ram: Math.round(os.totalmem() / Go), marque: '' }); }));

  // Les réglages d'un modèle que personne n'a mesuré ici : la plus longue conversation qui laisse tout dans la carte, et les accélérations que son fichier permet.
  const OCTETS = { q8_0: .53125, q4_0: .28125, f16: 1 };
  function ctxDe(f, s) {
    const g = fiche(f), max = Math.min(s.ctx, g?.ctx || Infinity); if (!g || !pc) return Math.min(max, 32768);
    const libre = (memoireCarte(pc) - 1.2) * Go - poids(f), par = g.kv * (OCTETS[s.kvType] || 1);
    return Math.min(max, [s.ctx, 131072, 65536, 32768, 16384].find(c => c <= s.ctx && c * par <= libre) || 32768);
  }
  function args(f, s, secours) { // secours : le moteur a refusé la première fois, on retire tout ce qui peut gêner
    const g = fiche(f), ctx = ctxDe(f, s), par = (g?.kv || 0) * (OCTETS[s.kvType] || 1), deborde = poids(f) + ctx * par > (memoireCarte(pc || {}) - .7) * Go, spec = ['ngram-mod', ...(s.mtp && g?.mtp ? ['draft-mtp'] : [])];
    return ['-m', f, '--fit', 'on', '--fit-target', '500', '-c', String(ctx), '-np', '1', '--jinja', '-t', String(s.threads), '--cache-ram', deborde ? '0' : '512', '--ctx-checkpoints', '6',
      ...(deborde ? ['-b', '2048', '-ub', '2048'] : s.llamaArgs ? [] : ['--no-mmap']), ...(s.llamaArgs || []),
      ...(secours ? [] : ['-fa', 'on', '-ctk', s.kvType, '-ctv', s.kvType, '--spec-type', spec.join(',')])];
  }

  // ---------------------------------------------------------------- Hugging Face
  async function hf(chemin) {
    let r; for (let i = 0; !r; i++) try { r = await fetch(HF + chemin, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'QwenAgent' } }); } catch { if (i) throw erreur('Hugging Face ne répond pas. Vérifie ta connexion.', 502); } // une coupure d'un instant : second essai
    if (r.status === 401 || r.status === 403 || r.status === 404) throw erreur('Ce modèle n\'existe pas, ou demande un compte Hugging Face.', 404); if (r.status === 429) throw erreur('Trop de recherches d\'un coup : réessaie dans quelques minutes.', 429); if (!r.ok) throw erreur(`Hugging Face répond ${r.status}.`, 502); return r.json();
  }
  const DEPOT = /^[\w-][\w.-]*\/[\w-][\w.-]*$/, CHAMPS = ['sha', 'downloads', 'likes', 'gguf', 'gated', 'tags'].map(x => 'expand[]=' + x).join('&');
  const carteDe = m => ({ id: m.id, telecharges: m.downloads || 0, aimes: m.likes || 0, params: m.gguf?.total || 0, ctx: m.gguf?.context_length || 0, outils: /\btools?\b/.test(m.gguf?.chat_template || ''), prive: !!m.gated });
  async function cherche(q) {
    q = String(q || '').trim(); const exact = q.match(/^(?:https?:\/\/)?(?:www\.)?(?:huggingface\.co|hf\.co)\/([^/?#\s]+\/[^/?#\s]+)/)?.[1] || (DEPOT.test(q) ? q : '');
    if (exact) { if (!DEPOT.test(exact)) throw erreur('Cette adresse n\'est pas celle d\'un modèle.'); const m = await hf(`/api/models/${exact}?${CHAMPS}`); if (!m.gguf) throw erreur('Ce modèle n\'a pas de fichier GGUF. Cherche son nom suivi de GGUF : quelqu\'un l\'a souvent converti.'); return { l: [carteDe(m)] }; }
    const l = await hf(`/api/models?search=${encodeURIComponent(q)}&filter=gguf&sort=downloads&direction=-1&limit=40&${CHAMPS}`);
    return { l: l.filter(m => DEPOT.test(m.id) && m.gguf?.chat_template && !(m.tags || []).some(t => /^(feature-extraction|sentence-similarity|text-to-image|text-to-speech|automatic-speech-recognition)$/.test(t))).slice(0, 20).map(carteDe) };
  }
  async function versions(depot) {
    if (!DEPOT.test(depot || '')) throw erreur('Cette adresse n\'est pas celle d\'un modèle.');
    const [arbre, h, m] = await Promise.all([hf(`/api/models/${depot}/tree/main?recursive=true`), machine(), hf(`/api/models/${depot}?${CHAMPS}`)]), l = versionsDe(arbre, m.gguf?.total).map(x => ({ ...x, ou: verdict(x.taille, h) })); if (!l.length) throw erreur('Ce dépôt n\'a pas de fichier que QwenAgent sait lancer.');
    return { l, commit: m.sha || 'main', conseil: conseille(l), vram: memoireCarte(h), carte: h.marque !== '' };
  }
  const chemin = (depot, f) => { const r = path.join(MODELES, ...depot.split('/')), p = path.resolve(r, f); if (!p.startsWith(r + path.sep)) throw erreur('Nom de fichier refusé.'); return p; };
  const taille = f => { try { return fs.statSync(f).size; } catch { return 0; } };

  async function installe(depot, cle) {
    const { l, commit } = await versions(depot), v = l.find(x => x.cle === cle); if (!v) throw erreur('Cette version n\'existe plus.', 404);
    const but = chemin(depot, v.fichiers[0].path); if (fs.existsSync(but) && morceaux(but)) throw erreur('Ce modèle est déjà installé.', 409); let x = d.attente.find(x => x.but === but);
    const manque = v.taille - v.fichiers.reduce((n, f) => n + (taille(chemin(depot, f.path)) || taille(chemin(depot, f.path) + '.part')), 0); fs.mkdirSync(MODELES, { recursive: true });
    const s = await fs.promises.statfs(MODELES).catch(() => null), libre = s ? s.bavail * s.bsize : Infinity; if (libre < manque + 2 * Go) throw erreur(`Pas assez de place : il faut ${Math.ceil(manque / 1e9 + 2)} Go libres sur le disque, il en reste ${Math.floor(libre / 1e9)}.`, 507);
    if (!x) d.attente.push(x = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), depot, but, nom: `${depot.split('/')[1].replace(/[-_.]?GGUF$/i, '')} ${v.nom}`, ecrits: [] }); if (actif?.id === x.id) return x;
    Object.assign(x, { fichiers: v.fichiers, total: v.taille, commit }); x.etat = 'attend'; x.erreur = ''; garde(); avance(); return x;
  }
  let actif = null; // { id, ctrl } : un téléchargement à la fois
  async function avance() {
    if (actif || ferme) return; const x = d.attente.find(x => x.etat === 'attend'); if (!x) return; const ctrl = new AbortController(); actif = { id: x.id, ctrl };
    try {
      if (!moteurPret()) { x.etat = 'moteur'; await Promise.race([prendMoteur(), new Promise((_, non) => ctrl.signal.addEventListener('abort', () => non(new Error('arrêté'))))]); }
      x.etat = 'telecharge'; for (const f of x.fichiers) await prend(x, f, ctrl.signal);
      d.attente = d.attente.filter(y => y !== x); d.installes = [...d.installes.filter(y => y.path !== x.but), { path: x.but, name: x.nom, fichiers: x.fichiers.map(f => chemin(x.depot, f.path)) }]; finis.push({ path: x.but, name: x.nom }); log('modèles', 'installé', x.nom);
    } catch (e) { if (ctrl.signal.aborted) { if (x.etat !== 'attend') x.etat = ferme ? 'attend' : 'pause'; } else { x.etat = 'erreur'; x.erreur = e.code === 'ENOSPC' ? 'Le disque est plein.' : e.http ? e.message : 'Le téléchargement s\'est arrêté. Reprends-le : il continue où il en était.'; log('modèles', x.nom, e.message); } }
    actif = null; garde(); avance();
  }
  const finis = []; // installés depuis que la page regarde
  // Le petit llama.cpp vérifié de l'installateur : celui qui a pris Qwen4 35B n'a que Strata, qui ne lit aucun autre modèle.
  let moteurVa = null; const prendMoteur = () => moteurVa ||= new Promise((ok, non) => {
    const p = spawn(process.execPath, [path.join(APP, 'install/leger.mjs'), '--moteur'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, QA_DATA: DATA } }); let s = ''; p.stdout.on('data', x => { s += x; }); p.stderr.on('data', x => { s = (s + x).slice(-4000); });
    p.on('error', non); p.on('close', () => { const m = s.match(/^MOTEUR (.+)$/m); try { metMoteur(JSON.parse(m[1])); ok(); } catch { log('modèles', 'moteur', s.slice(-600)); non(erreur('Le moteur n\'a pas pu être installé. Vérifie ta connexion, puis réessaie.')); } });
  }).finally(() => { moteurVa = null; });
  async function prend(x, f, signal) {
    const but = chemin(x.depot, f.path), tmp = but + '.part'; if (taille(but) === f.size) return; fs.mkdirSync(path.dirname(but), { recursive: true });
    for (let rate = 0; taille(tmp) !== f.size;) {
      const deja = taille(tmp), ici = new AbortController(), tout = AbortSignal.any([signal, ici.signal]); let muet; const veille = () => { clearTimeout(muet); muet = setTimeout(() => ici.abort(), 45000); };
      try {
        if (deja > f.size) { fs.rmSync(tmp); continue; } veille();
        const r = await fetch(`${HF}/${x.depot}/resolve/${x.commit}/${f.path.split('/').map(encodeURIComponent).join('/')}`, { signal: tout, headers: { 'user-agent': 'QwenAgent', ...(deja && { range: `bytes=${deja}-` }) } });
        if (r.status === 401 || r.status === 403) throw erreur('Ce modèle demande un compte Hugging Face.'); if (r.status === 404) throw erreur('Ce fichier n\'est plus sur Hugging Face.'); if (!r.ok) throw new Error('HTTP ' + r.status);
        await pipeline(Readable.fromWeb(r.body), async function* (s) { for await (const b of s) { veille(); yield b; } }, fs.createWriteStream(tmp, { flags: r.status === 206 ? 'a' : 'w' }), { signal: tout });
      } catch (e) { if (signal.aborted || e.http || e.code === 'ENOSPC') throw e; if (taille(tmp) > deja) rate = 0; if (++rate > 6) throw e; await new Promise(r => setTimeout(r, 1000 * rate)); if (signal.aborted) throw e; } finally { clearTimeout(muet); }
    }
    x.etat = 'verifie'; const h = createHash('sha256'); await pipeline(fs.createReadStream(tmp, { highWaterMark: 1 << 20 }), h, { signal });
    if (h.digest('hex') !== f.sha) { fs.rmSync(tmp); throw erreur('Le fichier reçu est abîmé. Reprends : il sera téléchargé de nouveau.'); } fs.renameSync(tmp, but); x.ecrits.push(f.path); garde(); x.etat = 'telecharge';
  }
  const recu = x => x.fichiers.reduce((n, f) => { const p = chemin(x.depot, f.path); return n + (taille(p) || taille(p + '.part')); }, 0);
  const coupe = x => { if (actif?.id === x.id) actif.ctrl.abort(); };

  // ---------------------------------------------------------------- chercher sur le disque
  let fouille = null;
  function detecte(ou = racines(HOME)) {
    if (fouille?.va) return; const F = fouille = { va: true, dossiers: 0, l: [], autres: 0, stop: false }, pris = new Set(connus().map(p => path.resolve(p).toLowerCase())), file = [...ou, ...(process.env.OLLAMA_MODELS ? [process.env.OLLAMA_MODELS] : [])], blobs = [], fin = Date.now() + 300000; let enVol = 0;
    const essaie = (f, name) => { try {
      const s = fs.statSync(f); if (s.size < 2e7 || WIN && !s.blocks) return; // vide : un fichier resté dans OneDrive ou iCloud, l'ouvrir le téléchargerait
      const vrai = fs.realpathSync(f), k = vrai.toLowerCase(); if (pris.has(k) || pris.has(path.resolve(f).toLowerCase())) return; pris.add(k); const g = fiche(f); if (!g && !/\.gguf$/i.test(f)) return; if (!g?.parle || !morceaux(f)) { F.autres++; return; }
      F.l.push({ path: f, name: name || /^sha256-/.test(path.basename(f)) && (g.nom || 'Ollama ' + path.basename(f).slice(7, 15)) || path.basename(f).replace(SUITE, '').replace(/\.gguf$/i, ''), size: poids(f), outils: g.outils, ou: pc ? verdict(poids(f), pc) : '' });
    } catch {} };
    const un = async dir => {
      let l; try { l = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; } F.dossiers++; const manif = /[\\/]manifests[\\/][\w-]+(\.[\w-]+)+[\\/][^\\/]+[\\/]/.test(dir); // manifests/registry.ollama.ai/library/<nom>/<version>
      for (const e of l) { const p = path.join(dir, e.name); if (e.isDirectory()) { if (!IGNORE.test(e.name) && !(MAC && e.name === 'Library' && dir === HOME)) file.push(p); } else if (/\.gguf$/i.test(e.name)) { if (!ANNEXE.test(e.name) && (!SUITE.test(e.name) || /-00001-of-/i.test(e.name))) essaie(p); } else if (/^sha256-[a-f\d]{64}$/.test(e.name)) blobs.push(p); else if (manif) { const o = ollama(p); if (o) essaie(o.path, o.name); } }
    };
    machine().then(() => new Promise(ok => { const suite = () => { if (F.stop || Date.now() > fin) file.length = 0; while (enVol < 16 && file.length) { enVol++; un(file.pop()).finally(() => { enVol--; suite(); }); } if (!enVol && !file.length) ok(); }; suite(); })).then(() => { if (!F.stop) blobs.forEach(f => essaie(f)); F.va = false; /* ceux d'Ollama dont aucun manifeste connu ne donne le nom */ F.l.sort((a, b) => b.size - a.size); });
  }

  const etat = () => ({ attente: d.attente.map(x => ({ id: x.id, nom: x.nom, etat: x.etat, erreur: x.erreur || '', total: x.total, recu: recu(x) })), finis: finis.splice(0), fouille: fouille && { va: fouille.va, dossiers: fouille.dossiers, l: fouille.l, autres: fouille.autres }, retirables: [...d.ajoutes.map(x => ({ ...x, efface: false })), ...d.installes.filter(x => fs.existsSync(x.path)).map(x => ({ path: x.path, name: x.name, efface: true }))] });
  async function route(b, modele) { // modele : celui dont l'appli se sert
    const x = b.id && d.attente.find(x => x.id === b.id);
    switch (b.fait) {
      case 'cherche': return cherche(b.q);
      case 'versions': return versions(b.depot);
      case 'installe': await installe(b.depot, b.cle); break;
      case 'pause': if (x) { x.etat = 'pause'; coupe(x); garde(); } break;
      case 'reprend': if (x && actif?.id !== x.id) { x.etat = 'attend'; x.erreur = ''; garde(); avance(); } break;
      case 'annule': if (x) { coupe(x); while (actif?.id === x.id) await new Promise(r => setTimeout(r, 50)); d.attente = d.attente.filter(y => y !== x); garde(); for (const f of x.fichiers) { const p = chemin(x.depot, f.path); for (const q of [...(x.ecrits.includes(f.path) ? [p] : []), p + '.part']) fs.rmSync(q, { force: true, maxRetries: 5 }); } /* un fichier mis là par LM Studio reste */ } break;
      case 'detecte': detecte(); break;
      case 'arrete': if (fouille) fouille.stop = true; break;
      case 'ajoute': { const l = (fouille?.l || []).filter(y => b.paths?.includes(y.path)); if (!l.length) throw erreur('Modèle introuvable', 404); if (!moteurPret()) await prendMoteur(); d.ajoutes.push(...l.map(({ path, name }) => ({ path, name }))); fouille.l = fouille.l.filter(y => !l.includes(y)); garde(); break; } // seulement ce que la recherche a trouvé
      case 'retire': { if (b.path === modele) throw erreur('QwenAgent s\'en sert : choisis d\'abord un autre modèle.', 409); const i = d.installes.find(y => y.path === b.path); if (i) for (const f of i.fichiers) fs.rmSync(f, { force: true }); d.installes = d.installes.filter(y => y !== i); d.ajoutes = d.ajoutes.filter(y => y.path !== b.path); garde(); break; }
    }
    return etat();
  }
  return { route, detecte, machine, ctxDe, args, fiche, poids, entier: f => !!morceaux(f), ajoutes: () => d.ajoutes.filter(x => fs.existsSync(x.path)), nomDe: f => [...d.installes, ...d.ajoutes].find(x => x.path === f)?.name, enCours: () => !!actif || !!fouille?.va, arrete: () => { ferme = true; if (fouille) fouille.stop = true; actif?.ctrl.abort(); } };
};
Object.assign(module.exports, { litGguf, resume, versionsDe, verdict, conseille });

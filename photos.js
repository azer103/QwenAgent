// Tri des photos : repère les photos de nu d'un dossier (iCloud ou autre), les montre floutées, et envoie à la Corbeille celles qu'il a cochées. Rien ne sort du PC.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process'), J = require('./commun.js');
const DOSSIER = path.join(__dirname, 'data', 'photos'), NOTES = path.join(DOSSIER, 'notes.json'), MODELE = path.join(DOSSIER, 'model.safetensors');
const cle = p => require('crypto').createHash('sha1').update(p).digest('hex').slice(0, 16);
const ICLOUD = [['Pictures', 'iCloud Photos', 'Photos'], ['Pictures', 'iCloud Photos'], ['iCloudPhotos', 'Photos'], ['iCloudPhotos']].map(x => path.join(os.homedir(), ...x));

// notes : chemin -> [date du fichier, taille, score, date de prise de vue] ; score null : photo illisible. la : les photos du dossier, de la plus récente à la plus ancienne.
let notes = null, la = [], par = new Map(), etat = { dossier: '', marche: false, n: 0, total: 0, erreur: '' }, proc = null, attente = new Map(), seq = 0, repos = null;
function charge() { if (notes) return; try { const x = JSON.parse(fs.readFileSync(NOTES, 'utf8')); notes = new Map(x.notes); etat.dossier = x.dossier; range(x.la); etat.n = etat.total = la.length; } catch { notes = new Map(); } etat.dossier ||= ICLOUD.find(d => fs.existsSync(d)) || ''; }
const range = l => { la = l; par = new Map(l.map(p => [cle(p), p])); };
const garde = () => { fs.mkdirSync(DOSSIER, { recursive: true }); fs.writeFileSync(NOTES + '.tmp', JSON.stringify({ dossier: etat.dossier, la, notes: [...notes] })); fs.renameSync(NOTES + '.tmp', NOTES); };

function python() {
  clearTimeout(repos); repos = setTimeout(() => { if (!etat.marche) proc?.stdin.end(); }, 300000); // plus rien depuis 5 min : il rend sa mémoire
  if (proc) return proc;
  const p = proc = spawn('python', [path.join(__dirname, 'native', 'photos.py'), MODELE], { windowsHide: true, env: { ...process.env, HF_HUB_OFFLINE: '1' } }); let reste = '';
  const fin = e => { if (proc === p) { proc = null; if (etat.marche) Object.assign(etat, { marche: false, erreur: e }); for (const f of attente.values()) f(null); attente.clear(); } };
  p.on('error', () => fin('Python n\'est pas installé.')); p.on('close', () => fin('L\'analyse s\'est arrêtée toute seule. Relance-la, elle reprendra où elle en était.')); p.stdin.on('error', () => {}); p.stderr.resume();
  p.stdout.setEncoding('utf8').on('data', d => { reste += d; const l = reste.split('\n'); reste = l.pop(); for (const x of l) recu(JSON.parse(x)); });
  return p;
}
let garde_ = 0;
function recu(o) {
  if (o.t === 'image') { attente.get(o.id)?.(o.d ? Buffer.from(o.d, 'base64') : null); attente.delete(o.id); }
  else if (o.t === 'debut') { range(o.la); Object.assign(etat, { n: o.n, total: o.total }); }
  else if (o.t === 'notes') { for (const [p, m, s, n, q] of o.l) if (n === null) notes.delete(p), etat.rates++; else notes.set(p, [m, s, n, Date.parse(q.replace(/^(\d{4}):(\d\d):(\d\d) /, '$1-$2-$3T')) || m]); etat.n += o.l.length; if (Date.now() - garde_ > 10000) { garde_ = Date.now(); garde(); } }
  else if (o.t === 'fin') { Object.assign(etat, { marche: false, erreur: o.erreur || '', arret: !!o.arret }); garde(); }
}
const envoie = o => python().stdin.write(JSON.stringify(o) + '\n');
// La vidéo d'une Live Photo montre la même chose que la photo : elle part avec.
const live = p => { const v = ['.MOV', '.mov'].map(e => p.slice(0, -path.extname(p).length) + e).find(v => fs.existsSync(v)); try { return v && Math.abs(fs.statSync(v).mtimeMs - fs.statSync(p).mtimeMs) < 5000 ? v : ''; } catch { return ''; } };

// À la Corbeille de Windows, jamais effacé pour de bon ; pas depuis une clé USB, qui n'a pas de corbeille.
const JETTE = J.LIRE + 'Add-Type -AssemblyName Microsoft.VisualBasic;foreach($p in ($i|ConvertFrom-Json)){try{if([IO.DriveInfo]::new($p).DriveType -ne "Fixed"){throw "x"};[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p,"OnlyErrorDialogs","SendToRecycleBin")}catch{}}';
async function supprime(cles) {
  const l = [...new Set(cles)].map(k => par.get(k)).filter(p => { const n = p && notes.get(p); try { const s = fs.statSync(p); return n && Math.abs(s.mtimeMs - n[0]) < 2 && s.size === n[1]; } catch { return false; } }); // changée depuis l'analyse : ce n'est plus celle qu'il a vue
  const tout = l.flatMap(p => [p, live(p)].filter(Boolean)); if (tout.length) await J.powershell(['-Command', JETTE], JSON.stringify(tout), 60000 + tout.length * 1000);
  const parties = l.filter(p => !fs.existsSync(p)), parti = new Set(parties); for (const p of parties) notes.delete(p); range(la.filter(p => !parti.has(p))); etat.total -= parties.length; etat.n -= parties.length; garde();
  return { ok: parties.length, rates: cles.length - parties.length, videos: tout.filter(p => !l.includes(p) && !fs.existsSync(p)).length };
}

async function route(url, req, res, b, json) {
  if (!b && !/^\/api\/photos(?:\/image)?$/.test(url.pathname)) return json(res, { error: 'introuvable' }, 404); // une image piégée (GET) ne doit rien déclencher
  charge();
  switch (url.pathname) {
    case '/api/photos': return json(res, { ...etat, icloud: /icloud/i.test(etat.dossier), liste: la.flatMap(p => { const n = notes.get(p); return n && n[2] >= .2 ? [{ k: cle(p), nom: path.basename(p), date: n[3], score: n[2] }] : []; }) });
    case '/api/photos/image': {
      const p = par.get(url.searchParams.get('k')); if (!p) return json(res, { error: 'photo inconnue' }, 404);
      const id = ++seq, d = await new Promise(r => { attente.set(id, r); envoie({ f: 'image', id, p, t: url.searchParams.has('grand') ? 1600 : 32 }); }); if (!d) return json(res, { error: 'photo illisible' }, 404);
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' }); return res.end(d); // aucune copie dans le cache de la fenêtre
    }
    case '/api/photos/analyse': {
      if (etat.marche) return json(res, { error: 'Une analyse est déjà en cours.' }, 409); const d = path.resolve(String(b.dossier || '')); if (!b.dossier || !fs.existsSync(d) || !fs.statSync(d).isDirectory()) return json(res, { error: 'Dossier introuvable.' }, 400);
      if (d !== etat.dossier) range([]); Object.assign(etat, { dossier: d, marche: true, n: 0, total: 0, rates: 0, erreur: '', arret: false }); envoie({ f: 'analyse', dossier: d, connus: Object.fromEntries([...notes].map(([p, n]) => [p, n.slice(0, 2)])) }); return json(res, { ok: true });
    }
    case '/api/photos/arrete': if (proc) envoie({ f: 'arrete' }); return json(res, { ok: true });
    case '/api/photos/supprime': if (etat.marche) return json(res, { error: 'Attends la fin de l\'analyse, ou arrête-la.' }, 409); return json(res, await supprime(Array.isArray(b.k) ? b.k.map(String) : []));
  }
  return json(res, { error: 'inconnu' }, 404);
}
module.exports = { route };

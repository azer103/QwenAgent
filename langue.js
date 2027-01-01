'use strict';
// L'appli en anglais. Le code reste écrit en français ; ses textes sont remplacés au chargement, d'après en.json.
// « textes » : une phrase entière, entre deux guillemets, balises ou ${}. « brut » : un bout de code tel quel, quand un mot seul serait ambigu.
// Le français si Windows, macOS ou Linux est en français, l'anglais sinon. Réglages > Général permet de choisir (langue : 'fr' ou 'en').
const fs = require('fs'), path = require('path'), Module = require('module');
const choisie = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'data/settings.json'), 'utf8')).langue; } catch {} })();
const LANGUE = ['fr', 'en'].includes(choisie) ? choisie : /^fr/i.test(systeme()) ? 'fr' : 'en';
function systeme() { // ouverte par son icône, une appli Mac ne reçoit pas la langue : on la demande
  if (process.platform === 'darwin') try { return require('child_process').execFileSync('defaults', ['read', '-g', 'AppleLocale'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch {}
  return process.env.LC_ALL || Intl.DateTimeFormat().resolvedOptions().locale;
}
let motif, T; const cache = new Map();
function enAnglais(code) {
  if (!T) { T = JSON.parse(fs.readFileSync(path.join(__dirname, 'en.json'), 'utf8')); motif = new RegExp('(?<=[\'"`>}])(' + Object.keys(T.textes).sort((a, b) => b.length - a.length).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "\\\\?'")).join('|') + ')(?=[\'"`<]|\\$\\{)', 'g'); }
  let s = cache.get(code); if (s === undefined) { s = code.replace(/\r\n/g, '\n'); for (const [a, b] of Object.entries(T.brut)) s = s.split(a).join(b); cache.set(code, s = s.replace(motif, t => T.textes[t.replace(/\\'/g, "'")])); } return s;
}
const traduit = LANGUE === 'en' ? enAnglais : t => t;
// Les fichiers du serveur aussi, à mesure que Node les charge.
function installe() { const avant = Module.prototype._compile; Module.prototype._compile = function (code, f, ...x) { return avant.call(this, path.dirname(f) === __dirname && f !== __filename ? traduit(code) : code, f, ...x); }; }
module.exports = { LANGUE, traduit, enAnglais, installe };

'use strict';
// Ce que partagent server.js, atelier.js, navigateur.js et photos.js.
const { spawn, execFile } = require('child_process'), { createHash } = require('crypto');

const plat = s => String(s).toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim();
// Une commande PowerShell qui ne fait que lire.
const LECTURE = /^\s*(?:get|test|measure|select|resolve)-[\w-]+(?![^]*[;&|<>`$(){}\n])/i;
// Un bouton qui supprime, envoie ou achète : l'accord est toujours demandé.
const GRAVE = /suppr|d[ée]sinst|uninstall|delete|remove|envoy|\bsend\b|publi|poster|\bpost\b|achet|\bbuy\b|pay(er|ez)?\b|command(er|ez)|confirm|r[ée]initial|reset|format|vider|effacer|d[ée]connex|sign ?out|log ?out|[ée]teindre|red[ée]marrer|s'abonner|subscribe|accept/i;

function powershell(args, input = '', ms = 30000) {
  return new Promise((resolve, reject) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args], { windowsHide: true, timeout: ms });
    const out = [], err = []; p.stdout.on('data', d => out.push(d)); p.stderr.on('data', d => err.push(d));
    p.on('error', reject);
    p.on('close', code => code ? reject(new Error(Buffer.concat(err).toString('utf8').trim() || (code === null ? 'délai dépassé' : 'code ' + code))) : resolve(Buffer.concat(out).toString('utf8').trim()));
    p.stdin.on('error', () => {}); p.stdin.end(input);
  });
}
const LIRE = '$i=[IO.StreamReader]::new([Console]::OpenStandardInput(),[Text.Encoding]::UTF8).ReadToEnd();[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);';

// Le côté serveur d'une WebSocket. Par des requêtes ordinaires, le navigateur gardait en mémoire chaque image envoyée : 70 Mo de plus par seconde. recoit(morceau, fini, repond, texte) ; texte : du texte, sinon du son ou une image.
// Rend de quoi écrire : un Buffer part en binaire, le reste en texte.
function webSocket(req, s, recoit) {
  s.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', 'Sec-WebSocket-Accept: ' + createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64'), '', ''].join('\r\n')); s.setNoDelay(true); s.on('error', () => {});
  const trame = (type, b) => { const l = b.length, t = Buffer.alloc(l < 126 ? 2 : l < 65536 ? 4 : 10); t[0] = 128 | type; t[1] = l < 126 ? l : l < 65536 ? 126 : 127; if (t[1] === 126) t.writeUInt16BE(l, 2); else if (t[1] === 127) t.writeBigUInt64BE(BigInt(l), 2); if (!s.destroyed) s.write(Buffer.concat([t, b])); };
  const repond = v => Buffer.isBuffer(v) ? trame(2, v) : trame(1, Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)));
  let tete = Buffer.alloc(0), n = 0, cle, k = 0, derniere, type = 0, texte = false, echo; // tete : un en-tête pas encore entier ; n : ce qui reste à lire de la trame ; echo : un « tu es là ? » à renvoyer
  s.on('data', d => {
    while (d.length && !s.destroyed) {
      if (!n) {
        tete = Buffer.concat([tete, d]); const x = tete[1] & 127, l = tete.length < 2 ? 2 : 6 + (x === 126 ? 2 : x === 127 ? 8 : 0); if (tete.length < Math.max(l, 6)) return; type = tete[0] & 15; if (type === 8) return s.end();
        n = x < 126 ? x : x === 126 ? tete.readUInt16BE(2) : Number(tete.readBigUInt64BE(2)); cle = tete.subarray(l - 4, l); k = 0; derniere = tete[0] & 128; d = tete.subarray(l); tete = Buffer.alloc(0); if (type === 1 || type === 2) texte = type === 1; echo = Buffer.alloc(0); if (type === 9 && !n) trame(10, echo); continue;
      }
      const p = d.subarray(0, n); let i = 0; for (; i < p.length && p.byteOffset + i & 3; i++) p[i] ^= cle[k + i & 3]; // chaque octet est masqué : c'est le protocole. Quatre à la fois dès que possible
      const q = p.length - i >> 2; if (q) { const u = new Int32Array(p.buffer, p.byteOffset + i, q), c = cle[k + i & 3] | cle[k + i + 1 & 3] << 8 | cle[k + i + 2 & 3] << 16 | cle[k + i + 3 & 3] << 24; for (let j = 0; j < q; j++) u[j] ^= c; }
      for (i += q * 4; i < p.length; i++) p[i] ^= cle[k + i & 3]; k += p.length; n -= p.length; d = d.subarray(p.length);
      if (type < 8) recoit(p, !n && !!derniere, repond, texte); else if (type === 9) { echo = Buffer.concat([echo, p]); if (!n) trame(10, echo); }
    }
  });
  return repond;
}

module.exports = { plat, LECTURE, GRAVE, powershell, LIRE, webSocket };

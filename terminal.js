// Un terminal. Ecran lit les séquences VT qu'envoie ConPTY et tient l'écran à jour ; il marche aussi dans Node : server.js s'en sert pour rendre son contenu à une page qui arrive, et à l'agent.
// Vue le dessine : une ligne = un <div>, donc sélectionner, copier et faire défiler sont ceux du navigateur.
(function (G) {
  'use strict';
  const LARGE = c => c >= 0x1100 && (c <= 0x115f || c >= 0x2e80 && c <= 0xa4cf && c !== 0x303f || c >= 0xac00 && c <= 0xd7a3 || c >= 0xf900 && c <= 0xfaff || c >= 0xfe30 && c <= 0xfe6f || c >= 0xff00 && c <= 0xff60 || c >= 0xffe0 && c <= 0xffe6 || c >= 0x1f300 && c <= 0x1f64f || c >= 0x1f680 && c <= 0x1f6ff || c >= 0x1f900 && c <= 0x1faff || c >= 0x20000 && c <= 0x3fffd);
  const NUL = c => c >= 0x300 && c <= 0x36f || c >= 0x200b && c <= 0x200f || c >= 0xfe00 && c <= 0xfe0f || c >= 0x20d0 && c <= 0x20ff || c >= 0x1f3fb && c <= 0x1f3ff; // s'ajoute au caractère d'avant
  const TRAITS = { '`': '◆', a: '▒', f: '°', g: '±', j: '┘', k: '┐', l: '┌', m: '└', n: '┼', o: '⎺', p: '⎻', q: '─', r: '⎼', s: '⎽', t: '├', u: '┤', v: '┴', w: '┬', x: '│', y: '≤', z: '≥', '{': 'π', '|': '≠', '}': '£', '~': '·' };
  const neuve = () => ({ t: [], a: [], sale: true }); // t : un caractère par case ('' : la suite d'un caractère large) ; a : son style

  class Ecran {
    constructor(c = 100, r = 30, max = 3000) { this.c = c; this.r = r; this.max = max; this.styles = [{}]; this.cles = new Map([['{}', 0]]); this.raz(); }
    raz() {
      this.l = Array.from({ length: this.r }, neuve); this.x = this.y = this.a = this.h = 0; this.b = this.r - 1; this.st = {}; this.autre = this.garde = null;
      this.modes = { 7: true, 25: true }; this.titre = ''; this.dossier = ''; this.jeu = ''; this.etat = ''; this.buf = ''; this.coupe = 0; this.plein = false; this.suite = false;
    }
    get base() { return this.l.length - this.r; }
    style() { const k = JSON.stringify(this.st); let i = this.cles.get(k); if (i === undefined) { i = this.styles.push({ ...this.st }) - 1; this.cles.set(k, i); } this.a = i; }
    monte(n = 1, h = this.h) { // le texte monte, une ligne neuve arrive en bas
      for (n = Math.min(n, this.r); n-- > 0;) {
        if (!h && this.b === this.r - 1 && !this.autre) { this.l.push(neuve()); if (this.l.length > this.max + this.r + 200) { this.l.splice(0, 200); this.coupe += 200; } }
        else { this.l.splice(this.base + h, 1); this.l.splice(this.base + this.b + 1, 0, neuve()); }
      }
    }
    descend(n = 1, h = this.h) { for (n = Math.min(n, this.r); n-- > 0;) { const b = this.base; this.l.splice(b + this.b, 1); this.l.splice(b + h, 0, neuve()); } }
    saute() { this.suite = false; if (this.y === this.b) this.monte(); else if (this.y < this.r - 1) this.y++; }
    efface(y, x1, x2) { const l = this.l[this.base + y], fond = this.st.f2 != null; if (!l) return; l.sale = true; if (x2 >= l.t.length - 1 && !fond) { l.t.length = l.a.length = Math.min(l.t.length, x1); return; } const s = fond ? this.fondSeul() : 0; for (let i = l.t.length; i <= x2; i++) { l.t[i] = ' '; l.a[i] = 0; } for (let i = x1; i <= x2; i++) { l.t[i] = ' '; l.a[i] = s; } }
    fondSeul() { const s = this.st, a = this.a; this.st = { f2: s.f2 }; this.style(); const r = this.a; this.st = s; this.a = a; return r; }
    pose(ch, cp) {
      if (this.jeu === '0' && TRAITS[ch]) ch = TRAITS[ch];
      if (cp > 0x2ff && NUL(cp)) { const l = this.l[this.base + this.y]; let x = this.x - (this.suite ? 0 : 1); if (l.t[x] === '') x--; if (x >= 0 && l.t[x]) { l.t[x] += ch; l.sale = true; } return; }
      const w = cp > 0x10ff && LARGE(cp) ? 2 : 1;
      if (this.suite || this.x + w > this.c) { if (this.modes[7]) { this.x = 0; this.saute(); } else this.x = this.c - w; this.suite = false; }
      const l = this.l[this.base + this.y]; while (l.t.length < this.x) { l.t.push(' '); l.a.push(0); }
      if (this.modes.i4) { l.t.splice(this.x, 0, ...Array(w).fill(' ')); l.a.splice(this.x, 0, ...Array(w).fill(0)); l.t.length = Math.min(l.t.length, this.c); l.a.length = l.t.length; }
      l.t[this.x] = ch; l.a[this.x] = this.a; if (w === 2) { l.t[this.x + 1] = ''; l.a[this.x + 1] = this.a; } l.sale = true;
      if (this.x + w >= this.c) { this.x = this.c - 1; this.suite = true; } else this.x += w; // le bord : la ligne suivante n'est prise qu'au prochain caractère
    }
    ecris(s) {
      for (let i = 0; i < s.length;) {
        const c = s.charCodeAt(i);
        if (this.etat === '') {
          if (c >= 32 && c !== 127) { const cp = s.codePointAt(i), ch = String.fromCodePoint(cp); this.pose(ch, cp); i += ch.length; continue; }
          i++;
          if (c === 27) { this.etat = 'esc'; this.buf = ''; } else if (c === 13) { this.x = 0; this.suite = false; } else if (c === 10 || c === 11 || c === 12) this.saute();
          else if (c === 8) { if (this.x) this.x--; this.suite = false; } else if (c === 9) this.x = Math.min(this.c - 1, (this.x >> 3) + 1 << 3);
        } else if (this.etat === 'esc') {
          i++; const k = s[i - 1];
          if (k === '[') this.etat = 'csi'; else if (k === ']') this.etat = 'osc'; else if ('PX^_'.includes(k)) this.etat = 'dcs'; else if ('()*+#% '.includes(k)) { this.etat = 'jeu'; this.buf = k; } else { this.etat = ''; this.esc(k); }
        } else if (this.etat === 'csi') { i++; if (c >= 0x40 && c <= 0x7e) { this.etat = ''; this.csi(s[i - 1], this.buf); } else if (c === 27) { this.etat = 'esc'; this.buf = ''; } else if (this.buf.length < 200) this.buf += s[i - 1]; }
        else if (this.etat === 'jeu') { i++; this.etat = ''; if (this.buf === '(') this.jeu = s[i - 1] === '0' ? '0' : ''; else if (this.buf === '#' && s[i - 1] === '8') for (const l of this.l.slice(this.base)) { l.t = Array(this.c).fill('E'); l.a = Array(this.c).fill(0); l.sale = true; } }
        else { i++; if (c === 7 || c === 27 && s[i] === '\\' || c === 0x9c) { if (c === 27) i++; if (this.etat === 'osc') this.osc(this.buf); this.etat = ''; } else if (c === 27 && i >= s.length) { this.fin = true; } else if (this.fin && c === 92) { this.fin = false; if (this.etat === 'osc') this.osc(this.buf); this.etat = ''; } else { this.fin = false; if (this.buf.length < 4000) this.buf += s[i - 1]; } }
      }
    }
    esc(k) {
      if (k === '7') this.garde = { x: this.x, y: this.y, st: { ...this.st }, jeu: this.jeu }; else if (k === '8') this.rend();
      else if (k === 'D') this.saute(); else if (k === 'E') { this.x = 0; this.saute(); } else if (k === 'M') { if (this.y === this.h) this.descend(); else if (this.y) this.y--; } else if (k === 'c') { this.raz(); this.plein = true; }
      else if (k === '=') this.modes.pave = true; else if (k === '>') this.modes.pave = false;
    }
    rend() { const g = this.garde; this.x = Math.min(g?.x || 0, this.c - 1); this.y = Math.min(g?.y || 0, this.r - 1); this.st = { ...g?.st }; this.jeu = g?.jeu || ''; this.suite = false; this.style(); }
    osc(b) {
      const i = b.indexOf(';'), n = b.slice(0, i), v = b.slice(i + 1);
      if (n === '0' || n === '2') this.titre = v; else if (n === '8') { const u = v.slice(v.indexOf(';') + 1); if (/^https?:/i.test(u)) this.st.u = u; else delete this.st.u; this.style(); }
      else if (n === '7') { try { this.dossier = decodeURIComponent(new URL(v).pathname).replace(/^\/([A-Za-z]:)/, '$1'); } catch {} } else if (n === '9' && v.startsWith('9;')) this.dossier = v.slice(2).replace(/^"|"$/g, '');
    }
    csi(k, b) {
      const prive = /^[?>=<]/.test(b) ? b[0] : '', p = b.slice(prive.length).split(';').map(x => parseInt(x)), n = Math.max(1, p[0] || 1), y0 = this.modes[6] ? this.h : 0;
      if (/[ !"$']$/.test(b)) return; // forme du curseur et autres réglages
      const borne = (v, a, z) => Math.max(a, Math.min(z, v)); if (k !== 'm') this.suite = false;
      if (prive === '?' && (k === 'h' || k === 'l')) { for (const m of p) this.mode(m, k === 'h'); return; }
      if (prive) return;
      switch (k) {
        case 'A': this.y = borne(this.y - n, this.y >= this.h ? this.h : 0, this.r - 1); break; case 'B': case 'e': this.y = borne(this.y + n, 0, this.y <= this.b ? this.b : this.r - 1); break;
        case 'C': case 'a': this.x = borne(this.x + n, 0, this.c - 1); break; case 'D': this.x = borne(this.x - n, 0, this.c - 1); break;
        case 'E': this.x = 0; this.y = borne(this.y + n, 0, this.r - 1); break; case 'F': this.x = 0; this.y = borne(this.y - n, 0, this.r - 1); break;
        case 'G': case '`': this.x = borne(n - 1, 0, this.c - 1); break; case 'd': this.y = borne(n - 1 + y0, 0, this.r - 1); break;
        case 'H': case 'f': this.y = borne(n - 1 + y0, 0, this.r - 1); this.x = borne((p[1] || 1) - 1, 0, this.c - 1); break;
        case 'J': { const m = p[0] || 0; if (m === 3) { if (!this.autre) { this.coupe += this.base; this.l.splice(0, this.base); } break; } if (m === 0) this.efface(this.y, this.x, this.c - 1); if (m === 1) this.efface(this.y, 0, this.x); for (let y = m === 0 ? this.y + 1 : 0; y < (m === 1 ? this.y : this.r); y++) this.efface(y, 0, this.c - 1); break; }
        case 'K': { const m = p[0] || 0; this.efface(this.y, m ? 0 : this.x, m === 1 ? this.x : this.c - 1); break; }
        case 'L': if (this.y >= this.h && this.y <= this.b) this.descend(n, this.y); break; case 'M': if (this.y >= this.h && this.y <= this.b) this.monteDans(n); break;
        case 'P': { const l = this.l[this.base + this.y]; l.t.splice(this.x, n); l.a.splice(this.x, n); l.sale = true; break; }
        case '@': { const l = this.l[this.base + this.y]; if (this.x < l.t.length) { l.t.splice(this.x, 0, ...Array(Math.min(n, this.c)).fill(' ')); l.a.splice(this.x, 0, ...Array(Math.min(n, this.c)).fill(0)); l.t.length = Math.min(l.t.length, this.c); l.a.length = l.t.length; l.sale = true; } break; }
        case 'X': this.efface(this.y, this.x, Math.min(this.c - 1, this.x + n - 1)); break;
        case 'S': this.monte(n); break; case 'T': this.descend(n); break;
        case 'r': { const h = (p[0] || 1) - 1, z = (p[1] || this.r) - 1; if (h < z && z < this.r) { this.h = h; this.b = z; this.x = 0; this.y = this.modes[6] ? h : 0; } break; }
        case 's': this.esc('7'); break; case 'u': this.rend(); break;
        case 'h': case 'l': if (p[0] === 4) this.modes.i4 = k === 'h'; break;
        case 'm': this.sgr(b); break;
      }
    }
    monteDans(n) { for (n = Math.min(n, this.r); n-- > 0;) { const b = this.base; this.l.splice(b + this.y, 1); this.l.splice(b + this.b, 0, neuve()); } }
    mode(m, on) {
      if (m === 47 || m === 1047 || m === 1049) {
        if (on && !this.autre) { if (m === 1049) this.esc('7'); this.autre = { l: this.l, h: this.h, b: this.b }; this.l = Array.from({ length: this.r }, neuve); this.h = 0; this.b = this.r - 1; }
        else if (!on && this.autre) { this.l = this.autre.l; this.autre = null; this.h = 0; this.b = this.r - 1; while (this.l.length < this.r) this.l.push(neuve()); if (m === 1049) this.rend(); }
        this.plein = true; return;
      }
      this.modes[m] = on; if (m === 6) { this.x = 0; this.y = on ? this.h : 0; }
    }
    sgr(b) {
      const q = (b || '0').split(';').map(x => x.split(':').map(v => v === '' ? 0 : parseInt(v))), st = this.st;
      for (let i = 0; i < q.length; i++) {
        const [n, ...s] = q[i], coul = () => { const v = s.length ? s : q.slice(i + 1).map(x => x[0]), l = v[0] === 5 ? 2 : v[0] === 2 ? 4 : 1; if (!s.length) i += l; const w = s.length > 4 ? [s[0], ...s.slice(2)] : v; return w[0] === 5 ? w[1] : w[0] === 2 ? '#' + [w[1], w[2], w[3]].map(x => Math.min(255, x || 0).toString(16).padStart(2, '0')).join('') : null; };
        if (!n) { for (const k of Object.keys(st)) if (k !== 'u') delete st[k]; } else if (n === 1) st.g = 1; else if (n === 2) st.d = 1; else if (n === 3) st.i = 1; else if (n === 4 || n === 21) { if (s[0] === 0) delete st.s; else st.s = 1; } else if (n === 7) st.n = 1; else if (n === 8) st.c = 1; else if (n === 9) st.r = 1;
        else if (n === 22) { delete st.g; delete st.d; } else if (n === 23) delete st.i; else if (n === 24) delete st.s; else if (n === 27) delete st.n; else if (n === 28) delete st.c; else if (n === 29) delete st.r;
        else if (n >= 30 && n <= 37) st.f = n - 30; else if (n === 38) { const v = coul(); if (v != null) st.f = v; } else if (n === 39) delete st.f; else if (n >= 40 && n <= 47) st.f2 = n - 40; else if (n === 48) { const v = coul(); if (v != null) st.f2 = v; } else if (n === 49) delete st.f2; else if (n === 58) coul(); else if (n >= 90 && n <= 97) st.f = n - 82; else if (n >= 100 && n <= 107) st.f2 = n - 92;
      }
      this.style();
    }
    // ConPTY redessine tout après un changement de taille : pas besoin de replier les lignes.
    taille(c, r) {
      const ajuste = (l, base) => { if (r > base.r) for (let i = base.r; i < r; i++) l.push(neuve()); else { let trop = base.r - r; while (trop && l.length > r && this.y < l.length - 1 - (l.length - base.r) && !l.at(-1).t.length) { l.pop(); trop--; } } while (l.length < r) l.push(neuve()); };
      const avant = this.l.length - this.r + this.y; ajuste(this.l, this); if (this.autre) ajuste(this.autre.l, this);
      this.c = c; this.r = r; this.y = Math.max(0, Math.min(r - 1, avant - this.base)); this.x = Math.min(this.x, c - 1); this.h = 0; this.b = r - 1; this.suite = false; this.plein = true;
    }
    texte(n = 200) { return this.l.map(l => l.t.join('').trimEnd()).join('\n').trimEnd().split('\n').slice(-n).join('\n'); }
    // Le même écran, réécrit en séquences VT : pour une page qui arrive en route.
    serie() {
      const code = s => { const o = [0]; if (s.g) o.push(1); if (s.d) o.push(2); if (s.i) o.push(3); if (s.s) o.push(4); if (s.n) o.push(7); if (s.c) o.push(8); if (s.r) o.push(9); for (const [k, b] of [['f', 38], ['f2', 48]]) if (s[k] != null) o.push(typeof s[k] === 'number' ? `${b};5;${s[k]}` : `${b};2;${parseInt(s[k].slice(1, 3), 16)};${parseInt(s[k].slice(3, 5), 16)};${parseInt(s[k].slice(5, 7), 16)}`); return `\x1b[${o.join(';')}m`; };
      const lignes = l => l.map(x => { let o = '', a = 0; x.t.forEach((ch, i) => { if (x.a[i] !== a) { a = x.a[i]; const u = this.styles[a].u; o += code(this.styles[a]) + `\x1b]8;;${u || ''}\x07`; } o += ch; }); return o + (a ? '\x1b[0m\x1b]8;;\x07' : ''); }).join('\r\n');
      let o = lignes(this.autre ? this.autre.l : this.l); if (this.autre) o += '\x1b[?1049h\x1b[H' + lignes(this.l);
      o += `\x1b[${this.h + 1};${this.b + 1}r\x1b[${this.y + 1};${this.x + 1}H` + code(this.st); for (const m of [1, 9, 1000, 1002, 1003, 1006, 2004]) if (this.modes[m]) o += `\x1b[?${m}h`; if (!this.modes[25]) o += '\x1b[?25l'; if (this.titre) o += `\x1b]0;${this.titre}\x07`; return o;
    }
  }

  // ---------------------------------------------------------------- dessin
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const couleur = n => typeof n === 'string' ? n : n < 16 ? `var(--t${n})` : n < 232 ? 'rgb(' + [36, 6, 1].map(d => { const v = Math.floor((n - 16) / d) % 6; return v ? v * 40 + 55 : 0; }).join() + ')' : `rgb(${[0, 0, 0].map(() => (n - 232) * 10 + 8).join()})`;
  const css = s => { let f = s.f, b = s.f2; if (s.g && typeof f === 'number' && f < 8) f += 8; if (s.n) [f, b] = [b ?? 'var(--tf)', f ?? 'var(--tt)']; return (f != null ? 'color:' + couleur(f) + ';' : '') + (b != null ? 'background:' + couleur(b) + ';' : '') + (s.g ? 'font-weight:600;' : '') + (s.d ? 'opacity:.65;' : '') + (s.i ? 'font-style:italic;' : '') + (s.s || s.r ? 'text-decoration:' + (s.s ? 'underline ' : '') + (s.r ? 'line-through' : '') + ';' : '') + (s.c ? 'visibility:hidden;' : ''); };
  const LIEN = /https?:\/\/[^\s"'<>`│┃|]+[^\s"'<>`│┃|.,;:!?)\]}]/g;
  function html(l, styles) {
    let o = ''; const n = l.t.length;
    for (let i = 0; i < n;) {
      let j = i, t = '', spe = false; const a = l.a[i];
      for (; j < n && l.a[j] === a; j++) { const ch = l.t[j]; if (ch === '') continue; const c = ch.codePointAt(0); if (c > 0x2fff || ch.length > 1 || c > 0x25ff && c < 0x2800) { spe = true; t += `\u0001${l.t[j + 1] === '' ? 2 : 1}${ch}\u0002`; } else t += ch; }
      let h = esc(t); if (spe) h = h.replace(/\u0001([12])([^\u0002]*)\u0002/g, '<b class="tw" style="width:$1ch">$2</b>'); // la police de secours n'a pas la même largeur : la case, si
      const s = styles[a]; h = s.u ? `<a href="${esc(s.u)}">${h}</a>` : h.replace(LIEN, u => `<a href="${u}">${u}</a>`); const c = css(s); o += c ? `<span style="${c}">${h}</span>` : h; i = j;
    }
    return o || '\u200b';
  }

  const FLECHES = { ArrowUp: 'A', ArrowDown: 'B', ArrowRight: 'C', ArrowLeft: 'D', Home: 'H', End: 'F' }, TOUCHES = { Insert: 2, Delete: 3, PageUp: 5, PageDown: 6, F5: 15, F6: 17, F7: 18, F8: 19, F9: 20, F10: 21, F11: 23, F12: 24 };
  function touche(e, modes) { // la séquence d'une touche, ou null : le navigateur s'en charge
    const m = 1 + (e.shiftKey ? 1 : 0) + (e.altKey ? 2 : 0) + (e.ctrlKey ? 4 : 0), k = e.key;
    if (FLECHES[k]) return m > 1 ? `\x1b[1;${m}${FLECHES[k]}` : (modes[1] ? '\x1bO' : '\x1b[') + FLECHES[k];
    if (TOUCHES[k]) return `\x1b[${TOUCHES[k]}${m > 1 ? ';' + m : ''}~`;
    if (/^F[1-4]$/.test(k)) return m > 1 ? `\x1b[1;${m}${'PQRS'[k[1] - 1]}` : '\x1bO' + 'PQRS'[k[1] - 1];
    if (k === 'Enter') return e.altKey ? '\x1b\r' : e.shiftKey ? '\n' : '\r'; if (k === 'Backspace') return (e.altKey ? '\x1b' : '') + (e.ctrlKey ? '\x17' : '\x7f'); if (k === 'Tab') return e.shiftKey ? '\x1b[Z' : '\t'; if (k === 'Escape') return '\x1b';
    if (k.length !== 1 || e.getModifierState?.('AltGraph')) return null; // AltGr+0 fait « @ » sur un clavier français : ce n'est pas un raccourci
    if (e.ctrlKey && !e.altKey) { const c = k.toUpperCase().charCodeAt(0); return c >= 64 && c <= 95 ? String.fromCharCode(c & 31) : k === ' ' ? '\0' : null; }
    return e.altKey && !e.ctrlKey ? '\x1b' + k : null;
  }

  class Vue {
    // o : envoie(texte), taille(colonnes, lignes), ouvre(adresse), change()
    constructor(el, o) {
      this.el = el; this.o = o; this.e = new Ecran(); this.vus = []; this.dernier = null; el.classList.add('term');
      el.innerHTML = '<div class="tl"></div><i class="tc" hidden></i><textarea class="ti" aria-label="Terminal" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false"></textarea>'; [this.lignes, this.cur, this.ti] = el.children; this.dec = new TextDecoder();
      const ti = this.ti, dit = s => { this.bas = true; o.envoie(s); };
      ti.onkeydown = e => {
        if (e.isComposing || e.metaKey) return; const sel = String(getSelection());
        if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'c' && (sel || e.shiftKey)) { e.preventDefault(); if (sel) { o.copie(sel); getSelection().removeAllRanges(); } return; }
        if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'v' || e.shiftKey && e.key === 'Insert') return; // coller : l'événement paste suit
        if (o.raccourci?.(e)) return; const s = touche(e, this.e.modes); if (s == null) return; e.preventDefault(); e.stopPropagation(); dit(this.ctrl && s.length === 1 ? s : s); this.pose?.();
      };
      ti.oninput = e => { if (e.isComposing) return; let v = ti.value; ti.value = ''; if (!v) return; if (this.ctrl && v.length === 1) { const c = v.toUpperCase().charCodeAt(0); if (c >= 64 && c <= 95) v = String.fromCharCode(c & 31); this.pose?.(); } dit(v.replace(/\n/g, '\r')); };
      ti.addEventListener('compositionend', () => { const v = ti.value; ti.value = ''; if (v) dit(v); });
      ti.onpaste = e => { e.preventDefault(); this.colle(e.clipboardData.getData('text')); }; ti.onfocus = () => { el.classList.add('actif'); this.ajuste(true); }; ti.onblur = () => el.classList.remove('actif');
      el.addEventListener('mouseup', e => { if (e.button || String(getSelection()) || e.target.closest('a')) return; ti.focus({ preventScroll: true }); });
      el.addEventListener('contextmenu', e => { if (e.shiftKey || matchMedia('(pointer:coarse)').matches) return; e.preventDefault(); const s = String(getSelection()); if (s) { o.copie(s); getSelection().removeAllRanges(); } else navigator.clipboard?.readText().then(t => this.colle(t), () => {}); }); // comme dans la console Windows
      el.addEventListener('click', e => { const a = e.target.closest('a'); if (!a) return; e.preventDefault(); o.ouvre(a.getAttribute('href')); });
      const souris = (e, b, fin) => { const m = this.e.modes; if (!(m[1000] || m[1002] || m[1003]) || !m[1006] || e.shiftKey) return false; const r = this.lignes.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / this.cw) + 1, y = Math.floor((e.clientY - r.top) / this.ch) + 1 - (this.lignes.childElementCount - this.e.r); if (y < 1) return false; o.envoie(`\x1b[<${b};${Math.min(x, this.e.c)};${Math.min(y, this.e.r)}${fin ? 'm' : 'M'}`); e.preventDefault(); return true; };
      el.addEventListener('mousedown', e => souris(e, e.button)); el.addEventListener('mouseup', e => souris(e, e.button, true));
      el.addEventListener('wheel', e => { if (e.ctrlKey) return; const n = e.deltaY < 0 ? 64 : 65; if (souris(e, n)) return; if (this.e.autre) { e.preventDefault(); o.envoie((e.deltaY < 0 ? '\x1b[A' : '\x1b[B').repeat(3)); } }, { passive: false });
      this.ro = new ResizeObserver(() => this.ajuste()); this.ro.observe(el);
    }
    colle(t) { if (!t) return; t = t.replace(/\r?\n/g, '\r'); this.o.envoie(this.e.modes[2004] ? `\x1b[200~${t.replace(/\x1b/g, '')}\x1b[201~` : t); this.bas = true; }
    recoit(octets) { this.e.ecris(typeof octets === 'string' ? octets : this.dec.decode(octets, { stream: true })); this.demande(); }
    demande() { this.raf ||= requestAnimationFrame(() => { this.raf = 0; this.dessine(); }); }
    vide() { this.e.raz(); this.e.plein = true; this.demande(); }
    mesure() { const s = document.createElement('span'); s.textContent = 'W'.repeat(100); s.style.cssText = 'position:absolute;visibility:hidden;white-space:pre'; this.lignes.append(s); const r = s.getBoundingClientRect(); s.remove(); this.cw = r.width / 100; this.ch = parseFloat(getComputedStyle(this.lignes).lineHeight); }
    ajuste(force) { // le nombre de cases qui tiennent, dit au terminal
      const w = this.el.clientWidth, h = this.el.clientHeight; if (w < 60 || h < 30) return; this.mesure(); if (!this.cw) return; const st = getComputedStyle(this.el), c = Math.max(20, Math.floor((w - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight) - 10) / this.cw)), r = Math.max(4, Math.floor((h - parseFloat(st.paddingTop) - parseFloat(st.paddingBottom)) / this.ch));
      if (c === this.e.c && r === this.e.r && !force && this.dit) return; this.dit = true; const change = c !== this.e.c || r !== this.e.r; if (change) this.e.taille(c, r); clearTimeout(this.tm); this.tm = setTimeout(() => this.o.taille(c, r), change ? 90 : 0); this.demande();
    }
    dessine() {
      const e = this.e, L = this.lignes, el = this.el, colle = this.bas || el.scrollHeight - el.scrollTop - el.clientHeight < 6; this.bas = false;
      if (e.l !== this.dernier || e.plein) { this.vus = []; L.textContent = ''; this.dernier = e.l; e.plein = false; e.coupe = 0; }
      for (; e.coupe > 0 && this.vus.length; e.coupe--) { this.vus.shift(); L.firstChild.remove(); } e.coupe = 0;
      for (let i = Math.max(0, this.debut === undefined ? 0 : Math.min(this.debut, this.vus.length) - e.r - 200); i < e.l.length; i++) {
        const l = e.l[i]; if (!l.d) l.d = document.createElement('div'); if (this.vus[i] !== l) { const la = L.children[i]; if (la !== l.d) la ? L.insertBefore(l.d, la) : L.append(l.d); this.vus[i] = l; }
        if (l.sale) { l.sale = false; l.d.innerHTML = html(l, e.styles); }
      }
      while (L.childElementCount > e.l.length) L.lastChild.remove(); this.vus.length = e.l.length; this.debut = e.l.length;
      if (!this.cw) this.mesure(); this.cur.hidden = !e.modes[25]; const x = e.x * this.cw, y = (e.base + e.y) * this.ch; this.cur.style.cssText = `width:${this.cw}px;height:${this.ch}px;transform:translate(${x}px,${y}px)`; this.ti.style.transform = `translate(${x}px,${y}px)`;
      if (colle) el.scrollTop = el.scrollHeight; if (e.titre !== this.titre) { this.titre = e.titre; this.o.change?.(); }
    }
    ferme() { this.ro.disconnect(); cancelAnimationFrame(this.raf); }
  }
  const M = { Ecran, Vue, touche, html }; if (typeof module !== 'undefined') module.exports = M; else G.Terminal = M;
})(typeof window === 'undefined' ? globalThis : window);

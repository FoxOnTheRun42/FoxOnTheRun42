/* FOXWERK · Werkgerät FW-27/11 · Referenz-Prototyp · gebaut aus src/ mit werkzeug/bauen.sh */
(() => {
'use strict';
/* ═══════════════════════════════════════════════════════════════════════════════════════════════
   FOXWERK · Werkgerät FW-27/11 · Referenz-Prototyp der Oberfläche (UI-Konzept wiki/konzept/ui-geraet.md)
   Gerüst und Bewegung aus Prototyp A (Werkbank), Identität aus B (Feldgerät), Raster und Druck-Wischer aus C.
   Gebaut aus src/*.js mit werkzeug/bauen.sh. Ohne Frameworks, ohne fremde Laufzeit-Bibliotheken.
   ═══════════════════════════════════════════════════════════════════════════════════════════════ */

/* ───────── Grundlagen ───────── */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const klemme = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const glatt = (a, b, x) => { const t = klemme((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2, RAD = Math.PI / 180;
const pad = (n, l = 2) => String(n).padStart(l, '0');
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NF0 = new Intl.NumberFormat('de-AT', { maximumFractionDigits: 0 });
const NF1 = new Intl.NumberFormat('de-AT', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const NF2 = new Intl.NumberFormat('de-AT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tausender = n => String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
/* Geschütztes Leerzeichen: Zahl und Einheit, Vor- und Nachname, Maßketten bleiben beisammen */
const NB = '\u00A0';
/* Drei Maße als unteilbare Kette: „187,9 × 222,6 × 167,9 mm“ bricht nie mitten in der Angabe um (Prüfung 18.10.) */
const masse3 = (m, nf = NF1) => m.map(x => nf.format(x)).join(NB + '×' + NB) + NB + 'mm';

/* Kurven: identisch mit den Tokens in style.css (--k-auftritt, --k-fahrt) */
function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = t => ((ax * t + bx) * t + cx) * t, Y = t => ((ay * t + by) * t + cy) * t, dX = t => (3 * ax * t + 2 * bx) * t + cx;
  return x => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i++) { const d = X(t) - x; const s = dX(t); if (Math.abs(d) < 1e-5 || Math.abs(s) < 1e-6) break; t -= d / s; }
    return Y(klemme(t, 0, 1));
  };
}
const KURVE = {
  auftritt: bezier(0.2, 0.7, 0, 1),   // --k-auftritt
  fahrt: bezier(0.7, 0, 0.2, 1),      // --k-fahrt (Ein- und Ausfahrten, Wischer)
  ab: t => t * t * t,
  lin: t => t
};

/* DOM-Helfer: h('div.klasse#id', {attr}, kinder…) */
function h(sel, attrs, ...kinder) {
  const m = sel.match(/^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i) || [];
  const el = document.createElement(m[1] || 'div');
  (m[2] || '').replace(/([.#])([\w-]+)/g, (_, t, n) => { if (t === '.') el.classList.add(n); else el.id = n; });
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kinder.unshift(attrs); attrs = null; }
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'vars') for (const n in v) el.style.setProperty('--' + n, v[n]);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kinder.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
const glyph = (id, cls = 'gl') => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true'); const u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#' + id); s.append(u); return s; };

/* Speicher: nur Komfort (gemerkte Wahl), alles läuft auch ohne */
const speicher = {
  lesen(k, d) { try { const v = localStorage.getItem('fw2711.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  schreiben(k, v) { try { localStorage.setItem('fw2711.' + k, JSON.stringify(v)); } catch (e) { /* privat oder gesperrt */ } },
  sitzung(k, v) { try { if (v === undefined) return sessionStorage.getItem('fw2711.' + k); sessionStorage.setItem('fw2711.' + k, v); } catch (e) { return null; } return null; }
};

/* Medien */
const MQ_RUHIG = matchMedia('(prefers-reduced-motion: reduce)');
let ruhig = MQ_RUHIG.matches;
const MQ_HANDY = matchMedia('(max-width: 760px)');
const MQ_GROB = matchMedia('(pointer: coarse)');
const handy = () => MQ_HANDY.matches;
const DPR = () => Math.min(2, window.devicePixelRatio || 1);
/* Schriftgröße auf Leinwänden: am Handy nie unter 12 px (ui-geraet.md §4.2), am Desktop nie unter 11 px */
const SG = n => (handy() ? Math.max(12, n) : Math.max(11, n));
const PARAM = new URLSearchParams(location.search);
if (PARAM.has('ruhig')) ruhig = true;
const PRUEF = PARAM.has('pruefen');
if (PRUEF) document.documentElement.classList.add('pruefen');
/* Platzhalter-Kennungen (S-xx) erscheinen nur im Prüfmodus (?pruefen); sonst steht nur „folgt“ (Prüfung 18.10., Befund 13) */
const kz = ph => (PRUEF && ph ? ' · ' + ph : '');
/* Kennungen wie E-009 oder S-10 nie mitten im Wort umbrechen */
function ohneUmbruch(text) {
  const f = document.createDocumentFragment(); let rest = String(text == null ? '' : text), m;
  const re = /([A-Z]{1,3}-\d{2,4}(?:-\d+)*|\d[\d,]*\u00A0(?:mm|cm³|km|MHz|m))/;
  while ((m = re.exec(rest))) { if (m.index) f.append(rest.slice(0, m.index)); const sp = document.createElement('span'); sp.className = 'nb'; sp.textContent = m[0]; f.append(sp); rest = rest.slice(m.index + m[0].length); }
  if (rest) f.append(rest); return f;
}

/* Farben für Leinwände (aus den CSS-Tokens gelesen, Rückfall = Werte aus style.css) */
const FARBE = {};
function farbenLesen() {
  const cs = getComputedStyle(document.documentElement);
  const g = (n, d) => (cs.getPropertyValue(n) || '').trim() || d;
  Object.assign(FARBE, {
    p: g('--p', '#eda277'), p2: g('--p-2', '#c08462'), p3: g('--p-3', '#a47050'), hell: g('--p-hell', '#ffe3cc'),
    b: g('--b', '#e8573d'), hot: g('--hot', '#ff6a2b'), kern: g('--hot-kern', '#fff1dc'), grund: g('--s-grund', '#0d0605')
  });
}
const rgb = hex => { const n = parseInt(hex.replace('#', ''), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const rgba = (hex, a) => { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${a})`; };
const P = a => rgba(FARBE.p || '#eda277', a);
const PH = a => rgba(FARBE.hell || '#ffe3cc', a);
const PB = a => rgba(FARBE.b || '#e8573d', a);
const HOT = a => rgba(FARBE.hot || '#ff6a2b', a);
const SCHRIFT = { mono: '"Martian Mono", ui-monospace, monospace', werk: '"Werkschrift", "Martian Mono", sans-serif', bodoni: '"Bodoni Moda", Georgia, serif' };

/* Zufall mit Saat (gleiche Bilder bei jedem Besuch) */
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* Geodäsie für Karte und Fernfahrt */
function grosskreis(a, b) { const R = 6371, dLa = (b[0] - a[0]) * RAD, dLo = (b[1] - a[1]) * RAD; const q = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(q)); }
function peilung(a, b) { const y = Math.sin((b[1] - a[1]) * RAD) * Math.cos(b[0] * RAD); const x = Math.cos(a[0] * RAD) * Math.sin(b[0] * RAD) - Math.sin(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.cos((b[1] - a[1]) * RAD); return (Math.atan2(y, x) / RAD + 360) % 360; }
function zwischenpunkt(a, b, f) {
  const φ1 = a[0] * RAD, λ1 = a[1] * RAD, φ2 = b[0] * RAD, λ2 = b[1] * RAD;
  const d = grosskreis(a, b) / 6371; if (d < 1e-9) return a.slice();
  const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
  const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2), y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2), z = A * Math.sin(φ1) + B * Math.sin(φ2);
  return [Math.atan2(z, Math.hypot(x, y)) / RAD, Math.atan2(y, x) / RAD];
}
const ROSE = ['N', 'NNO', 'NO', 'ONO', 'O', 'OSO', 'SO', 'SSO', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const rose = g => ROSE[Math.round(g / 22.5) % 16];
function gradMin(v, pos, neg) { const s = v >= 0 ? pos : neg; v = Math.abs(v); const g = Math.floor(v), m = Math.round((v - g) * 60); return `${g}°${pad(m)}′ ${s}`; }

/* Zeit seit Felix' Geburt (27.11.1995, 00:00 Ortszeit Klagenfurt = 23:00 UTC am Vortag; Uhrzeit unbekannt, S-10) */
const GEBURT = Date.UTC(1995, 10, 26, 23, 0, 0);
/* Betriebszeit nach Ortszeit: Kalendertage seit dem 27.11.1995 und die Uhrzeit des Tages. So stimmt sie immer mit der Uhr
   in der Messleiste überein, auch in der Sommerzeit (vorher: Millisekunden modulo 24 h, eine Stunde Abweichung). */
function betriebszeitTeile(jetzt = new Date()) {
  const heute = Date.UTC(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate()), tage = Math.round((heute - Date.UTC(1995, 10, 27)) / 864e5);
  return { tage, h: jetzt.getHours(), m: jetzt.getMinutes(), s: jetzt.getSeconds() };
}
function naechsterGeburtstag(jetzt = new Date()) {
  let j = jetzt.getFullYear(); let d = new Date(j, 10, 27);
  if (d < new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate())) d = new Date(++j, 10, 27);
  const tage = Math.round((d - new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate())) / 864e5);
  return { tage, revision: d.getFullYear() - 1995 };
}

/* Bildschirmleser: kuratierte Ansagen statt einer lauten Live-Region (aus B) */
let ansageTimer = 0;
function ansage(text) {
  const el = $('#ansage'); if (!el) return;
  clearTimeout(ansageTimer); el.textContent = '';
  ansageTimer = setTimeout(() => { el.textContent = text; }, 60);
}
/* ───────── Zeit: eine Bildschleife für alles. Schläft ohne Abonnenten und bei verdecktem Tab (aus B). ─────────
   In der echten Seite hängt sie an zeit(t, info) aus kern.js. FW_TEMPO verlangsamt alles für Prüfungen. */
const Z = { t: 0, letzt: 0, laeuft: false, id: 0 };
const schleifen = new Set();
function bildLauf(now) {
  Z.id = 0;
  if (document.hidden || !schleifen.size) { Z.laeuft = false; Z.letzt = 0; return; }
  const tempo = typeof window.FW_TEMPO === 'number' ? window.FW_TEMPO : 1;
  const dt = Z.letzt ? Math.min(50, (now - Z.letzt) * tempo) : 16 * tempo;
  Z.letzt = now; Z.t += dt;
  for (const f of Array.from(schleifen)) {
    try { f(dt, Z.t); } catch (e) { schleifen.delete(f); console.warn('[FW-27/11] Schleife entfernt:', e); }
  }
  Z.id = requestAnimationFrame(bildLauf);
}
function wecken() { if (!Z.laeuft && !document.hidden && schleifen.size) { Z.laeuft = true; Z.letzt = 0; Z.id = requestAnimationFrame(bildLauf); } }
document.addEventListener('visibilitychange', wecken);
function jeBild(f) { schleifen.add(f); wecken(); return () => schleifen.delete(f); }

function tween(dauer, fn, kurve = KURVE.auftritt) {
  return new Promise(fertig => {
    if (dauer <= 0 || ruhig) { fn(1, 1); fertig(); return; }
    let t0 = null;
    const ab = jeBild((dt, t) => {
      if (t0 === null) t0 = t - dt;
      const p = klemme((t - t0) / dauer, 0, 1);
      fn(kurve(p), p);
      if (p >= 1) { ab(); fertig(); }
    });
  });
}
function warte(ms) { return new Promise(r => setTimeout(r, ruhig ? Math.min(ms, 30) : ms)); }

/* Feder mit festen Teilschritten (6 ms): unabhängig von der Bildrate (aus A) */
class Feder {
  constructor(x = 0, k = 260, d = 24) { this.x = x; this.v = 0; this.ziel = x; this.k = k; this.d = d; }
  schritt(dt) {
    if (ruhig) { this.x = this.ziel; this.v = 0; return false; }
    const s = Math.min(dt, 40) / 1000, n = Math.max(1, Math.ceil(s / 0.006)), q = s / n;
    for (let i = 0; i < n; i++) { const a = -this.k * (this.x - this.ziel) - this.d * this.v; this.v += a * q; this.x += this.v * q; }
    const bewegt = Math.abs(this.x - this.ziel) > 0.01 || Math.abs(this.v) > 0.01;
    if (!bewegt) { this.x = this.ziel; this.v = 0; }
    return bewegt;
  }
  setze(x) { this.x = this.ziel = x; this.v = 0; }
}

/* ───────── Bereich: Lebenszyklus einer Ansicht. Alles, was hier angemeldet wird, endet mit aufloesen(). ─────────
   Entspricht dem Hallen-Vertrag des Kerns (betreten/verlassen/dispose). */
function bereich(name) {
  const aufraeumen = [];
  const B = {
    name, aktiv: true,
    an(el, typ, fn, opt) { el.addEventListener(typ, fn, opt); aufraeumen.push(() => el.removeEventListener(typ, fn, opt)); return fn; },
    jeBild(fn) { const ab = jeBild((dt, t) => { if (B.aktiv) fn(dt, t); }); aufraeumen.push(ab); return ab; },
    intervall(fn, ms) { const id = setInterval(() => { if (B.aktiv) fn(); }, ms); aufraeumen.push(() => clearInterval(id)); return id; },
    spaeter(fn, ms) { const id = setTimeout(() => { if (B.aktiv) fn(); }, ruhig ? Math.min(ms, 30) : ms); aufraeumen.push(() => clearTimeout(id)); return id; },
    leinwand(host, opt) { const L = new Leinwand(host, opt, B); aufraeumen.push(() => L.weg()); return L; },
    dazu(fn) { aufraeumen.push(fn); },
    aufloesen() { B.aktiv = false; while (aufraeumen.length) { try { aufraeumen.pop()(); } catch (e) { /* weiter aufräumen */ } } }
  };
  return B;
}

/* ───────── Leinwand: Canvas mit DPR-Deckel 2, Größenwächter, Schmutz-Flag und Sichtbarkeitspause ─────────
   opt.zeichne(ctx, L, dt, t)  · opt.dauernd: jedes Bild zeichnen (nur solange sichtbar) · sonst nur nach L.neu().
   Die Leinwand meldet sich nur an der Bildschleife an, wenn es etwas zu zeichnen gibt. */
class Leinwand {
  constructor(host, opt = {}, B) {
    this.host = host; this.opt = opt; this.B = B;
    this.c = h('canvas', { 'aria-hidden': 'true' }); this.ctx = this.c.getContext('2d');
    host.append(this.c);
    this.w = 1; this.h = 1; this.dpr = 1; this.sichtbar = true; this.t = 0; this.lauf = null; this.tot = false;
    /* opt.fps: Bildratenbremse für schwere Bühnen im Leerlauf (z. B. 30); beim Ziehen volle Rate */
    this.akku = 0; this.zieht = false;
    if (opt.fps) { this.ab = () => { this.zieht = false; }; host.addEventListener('pointerdown', this.an = () => { this.zieht = true; }); window.addEventListener('pointerup', this.ab); window.addEventListener('pointercancel', this.ab); }
    this.bild = (dt, t) => {
      if (this.tot || (this.B && !this.B.aktiv)) return this.schlaf();
      if (!this.sichtbar) return this.schlaf();
      let d = dt;
      if (this.opt.fps && !this.zieht && !ruhig) { this.akku += dt; if (this.akku + 0.5 < 1000 / this.opt.fps) return; d = this.akku; this.akku = 0; }
      if (this.w > 2 && this.h > 2) {
        this.t = t;
        const g = this.ctx; g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        /* Meldungen für das Prüfwerkzeug: gezeichnete Körper, Etiketten (mit Anker) und Sperrflächen des letzten Bilds */
        this.meldung = { zeichnung: [], etiketten: [], sperr: [], w: this.w, h: this.h }; this.c.__fwMeldung = this.meldung;
        try { this.opt.zeichne && this.opt.zeichne(g, this, d, t); } catch (e) { console.warn('[FW-27/11] Leinwand:', e); this.opt.dauernd = false; }
      }
      if (!this.opt.dauernd) this.schlaf();
    };
    this.ro = new ResizeObserver(() => this.messen()); this.ro.observe(host);
    if ('IntersectionObserver' in window) { this.io = new IntersectionObserver(e => { const x = e[e.length - 1]; this.sichtbar = x ? x.isIntersecting : true; if (this.sichtbar) this.neu(); });   /* letzter Eintrag zählt: vor dem Einhängen kommt zuerst ein veraltetes „unsichtbar“ */ this.io.observe(host); }
    this.messen(); this.neu();
  }
  messen() {
    const r = this.host.getBoundingClientRect(); const d = Math.min(this.opt.dprMax || 2, DPR());   /* schwere Bühnen: dprMax 1,5 */
    const w = Math.max(1, Math.round(r.width)), hh = Math.max(1, Math.round(r.height));
    if (w === this.w && hh === this.h && d === this.dpr) return;
    this.w = w; this.h = hh; this.dpr = d;
    this.c.width = Math.round(w * d); this.c.height = Math.round(hh * d);
    this.c.style.width = w + 'px'; this.c.style.height = hh + 'px';
    this.opt.groesse && this.opt.groesse(this); this.neu();
  }
  neu() { if (!this.tot && !this.lauf) this.lauf = jeBild(this.bild); }
  melde(art, r) { if (this.meldung && this.meldung[art]) this.meldung[art].push(r); }
  dauernd(an) { this.opt.dauernd = !!an; if (an) this.neu(); }
  schlaf() { if (this.lauf) { this.lauf(); this.lauf = null; } }
  weg() { this.tot = true; this.schlaf(); this.ro && this.ro.disconnect(); this.io && this.io.disconnect(); if (this.ab) { this.host.removeEventListener('pointerdown', this.an); window.removeEventListener('pointerup', this.ab); window.removeEventListener('pointercancel', this.ab); } }
}

/* Nachleuchten: Leinwand ausbleichen statt löschen (Phosphor) */
function ausbleichen(g, L, a) { g.save(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = `rgba(0,0,0,${a})`; g.fillRect(0, 0, L.w, L.h); g.restore(); }

/* Rollende Ziffern (Zählwerk-Anmutung) für DOM-Zahlen */
function rollzahl(el, wert, opt = {}) {
  const alt = el.dataset.wert != null ? parseFloat(el.dataset.wert) : wert;
  el.dataset.wert = wert;
  const fmt = opt.fmt || (v => NF0.format(v));
  if (ruhig || alt === wert) { el.textContent = fmt(wert); return; }
  tween(opt.dauer || 420, k => { el.textContent = fmt(lerp(alt, wert, k)); }, KURVE.auftritt);
}
/* ───────── Klang: live erzeugt (Web Audio), leise, nur nach Geste, jederzeit stumm. ─────────
   In der echten Seite übernimmt klangwerk.js (Busse, Hallräume, Leitmotiv). Hier die Gerätegeräusche als Vorlage.
   Leitmotiv: FELIX = F–E–E–H–C, FOX = F–A–C. Stille vor der Widmung ist im Code gesperrt. */
const MIDI = m => 440 * Math.pow(2, (m - 69) / 12);
const Klang = (() => {
  let ctx = null, master = null, ui = null, musik = null, an = false, rausch = null, analyser = null, stille = false, daten = null;
  function init() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    try { ctx = new AC(); } catch (e) { return false; }
    const komp = ctx.createDynamicsCompressor(); komp.threshold.value = -18; komp.ratio.value = 4; komp.attack.value = 0.004; komp.release.value = 0.2;
    master = ctx.createGain(); master.gain.value = 0.55;
    analyser = ctx.createAnalyser(); analyser.fftSize = 1024; analyser.smoothingTimeConstant = 0.6; daten = new Uint8Array(analyser.fftSize);
    master.connect(komp); komp.connect(analyser); analyser.connect(ctx.destination);
    ui = ctx.createGain(); ui.gain.value = 0.32; ui.connect(master);
    musik = ctx.createGain(); musik.gain.value = 0.8; musik.connect(master);
    const n = ctx.sampleRate * 2; rausch = ctx.createBuffer(1, n, ctx.sampleRate); const d = rausch.getChannelData(0); const r = rng(27); for (let i = 0; i < n; i++) d[i] = r() * 2 - 1;
    return true;
  }
  function geraeusch(t, dauer, typ, f, q, g, ziel = ui) {
    const s = ctx.createBufferSource(); s.buffer = rausch; s.loop = true;
    const fl = ctx.createBiquadFilter(); fl.type = typ; fl.frequency.value = f; fl.Q.value = q;
    const v = ctx.createGain(); v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(0.0001, t + dauer);
    s.connect(fl); fl.connect(v); v.connect(ziel); s.start(t, Math.random() * 1.5); s.stop(t + dauer + 0.03); return fl;
  }
  function ton(t, f, dauer, typ, g, ziel = ui, attack = 0.003) {
    const o = ctx.createOscillator(); o.type = typ; o.frequency.setValueAtTime(f, t);
    const v = ctx.createGain(); v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g, t + attack); v.gain.exponentialRampToValueAtTime(0.0001, t + dauer);
    o.connect(v); v.connect(ziel); o.start(t); o.stop(t + dauer + 0.05); return o;
  }
  /* Klavier für das Leitmotiv: drei leicht verstimmte Saiten, Hammer, Abklingen */
  function klavier(t, m, dauer, g = 0.08) {
    const f = MIDI(m);
    [[1, 0], [1.0012, -3], [0.9991, 3]].forEach(([k]) => {
      [1, 2, 3, 4.01].forEach((h, i) => { ton(t, f * h * k, dauer * (1 - i * 0.18), 'sine', g / (1 + i * 1.8) / 3, musik, 0.004); });
    });
    geraeusch(t, 0.03, 'bandpass', 2400, 1.2, g * 0.5, musik);
  }
  const fx = {
    rast() { const t = ctx.currentTime; geraeusch(t, 0.01, 'highpass', 4800, 0.8, 0.32); ton(t, 2900, 0.008, 'square', 0.018); },
    zeiger() { const t = ctx.currentTime; geraeusch(t, 0.014, 'bandpass', 3400, 1.6, 0.22); ton(t, 1760, 0.02, 'sine', 0.035); },
    reiter() { const t = ctx.currentTime; geraeusch(t, 0.03, 'bandpass', 1300, 1, 0.42); ton(t, 130, 0.06, 'sine', 0.28); geraeusch(t + 0.05, 0.025, 'bandpass', 2600, 1.2, 0.26); ton(t + 0.05, 92, 0.07, 'sine', 0.2); },
    wisch(dauer = 0.46) { const t = ctx.currentTime; const fl = geraeusch(t, dauer, 'bandpass', 900, 3, 0.16); fl.frequency.exponentialRampToValueAtTime(5200, t + dauer); ton(t, 3520, dauer * 0.9, 'sine', 0.012); },
    register() { const t = ctx.currentTime; geraeusch(t, 0.018, 'bandpass', 2200, 1.4, 0.3); ton(t, 220, 0.04, 'sine', 0.12); },
    ok() { const t = ctx.currentTime; ton(t, MIDI(77), 0.08, 'square', 0.035); ton(t + 0.08, MIDI(81), 0.08, 'square', 0.035); ton(t + 0.16, MIDI(84), 0.16, 'square', 0.035); },   // F A C
    fehler() { const t = ctx.currentTime; ton(t, 155, 0.12, 'sawtooth', 0.045); ton(t + 0.14, 146, 0.18, 'sawtooth', 0.045); },
    kiste() { const t = ctx.currentTime; geraeusch(t, 0.05, 'bandpass', 420, 2, 0.5); ton(t, 180, 0.09, 'triangle', 0.2); ton(t + 0.09, MIDI(77), 0.12, 'sine', 0.05); ton(t + 0.15, MIDI(81), 0.12, 'sine', 0.05); ton(t + 0.21, MIDI(84), 0.3, 'sine', 0.05); },
    lampe() { const t = ctx.currentTime; geraeusch(t, 0.02, 'bandpass', 2400, 2, 0.5); ton(t, 82, 0.09, 'sine', 0.24); ton(t + 0.03, 50, 0.9, 'sine', 0.035, ui, 0.1); },
    klappe() { const t = ctx.currentTime; geraeusch(t, 0.03, 'bandpass', 900, 1.5, 0.4); ton(t + 0.02, 300, 0.05, 'triangle', 0.08); geraeusch(t + 0.12, 0.02, 'highpass', 3000, 1, 0.3); },
    netz() { const t = ctx.currentTime; geraeusch(t, 0.35, 'lowpass', 280, 0.7, 0.45); ton(t, 50, 1.1, 'sine', 0.3, ui, 0.06); ton(t, 100, 0.9, 'sine', 0.06, ui, 0.06); },
    /* Muscle-Car-Zündung für den Selbsttest: drei Anlasser-Stöße, dann ein tiefes Grollen, Zeiger singen hoch */
    zuendung() {
      const t = ctx.currentTime;
      for (let i = 0; i < 3; i++) { geraeusch(t + i * 0.11, 0.08, 'lowpass', 420, 1.2, 0.35); ton(t + i * 0.11, 62 + i * 3, 0.09, 'sawtooth', 0.05); }
      const o = ton(t + 0.36, 46, 1.1, 'sawtooth', 0.08, ui, 0.08); o.frequency.exponentialRampToValueAtTime(38, t + 1.4);
      geraeusch(t + 0.36, 1.0, 'lowpass', 160, 0.8, 0.3);
      const w = ton(t + 0.4, 420, 0.9, 'sine', 0.018, ui, 0.2); w.frequency.exponentialRampToValueAtTime(1660, t + 0.95); w.frequency.exponentialRampToValueAtTime(880, t + 1.3);
    },
    aus() { const t = ctx.currentTime; const o = ton(t, 900, 0.4, 'sine', 0.05); o.frequency.exponentialRampToValueAtTime(60, t + 0.4); geraeusch(t, 0.25, 'lowpass', 500, 0.7, 0.25); },
    druck() { const t = ctx.currentTime; for (let i = 0; i < 3; i++) ton(t + i * 0.035, 420 + i * 70, 0.03, 'square', 0.012); },
    stempel() { const t = ctx.currentTime; geraeusch(t, 0.06, 'lowpass', 600, 1, 0.6); ton(t, 70, 0.12, 'sine', 0.3); },
    /* Leitmotiv am Klavier: F–E–E–H–C über F–A–C */
    leitmotiv() {
      const t = ctx.currentTime + 0.05, s = 0.62;
      [[65, 0], [69, 0.02], [72, 0.04]].forEach(([m, d]) => klavier(t + d, m - 12, 5.5, 0.05));
      [[77, 0], [76, 1], [76, 1.5], [71, 2.1], [72, 2.8]].forEach(([m, b]) => klavier(t + b * s, m, b === 2.8 ? 4.5 : 1.8, 0.075));
    },
    /* Schrittmotoren singen (Maker-Tradition M300) */
    m300() {
      const t = ctx.currentTime + 0.03, s = 0.26;
      [[77, 0, 1], [76, 1, 0.6], [76, 1.6, 0.6], [71, 2.3, 0.9], [72, 3.3, 1.8]].forEach(([m, b, d]) => {
        ton(t + b * s, MIDI(m - 12), d * s * 0.95, 'square', 0.022, ui, 0.002);
        ton(t + b * s, MIDI(m - 12) * 1.003, d * s * 0.95, 'sawtooth', 0.008, ui, 0.002);
      });
    },
    piep(f, d) { const t = ctx.currentTime; ton(t, f, d || 0.06, 'sine', 0.05, ui, 0.004); }
  };
  /* Morse: Punkt = 67 ms (18 WpM). FOX-Kennung auf F, A, C; Text auf 700 Hz */
  const MORSE = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.' };
  function morseFolge(text, punkt = 0.067) {
    const out = []; let t = 0;
    for (const ch of text.toUpperCase()) {
      if (ch === ' ') { t += punkt * 4; continue; }
      const code = MORSE[ch]; if (!code) continue;
      for (const z of code) { const d = z === '.' ? punkt : punkt * 3; out.push({ t, d, ch }); t += d + punkt; }
      t += punkt * 2;
    }
    return { folge: out, dauer: t };
  }
  return {
    get an() { return an; }, get ctx() { return ctx; }, get musik() { return musik; }, get rausch() { return rausch; },
    setAn(v) { if (v) { if (!init()) { an = false; return false; } if (ctx.resume) ctx.resume(); } an = !!v; speicher.schreiben('ton', an); if (!an) Radio.stop(); return an; },
    spiel(name, ...a) { if (!an || !ctx || stille) return; try { fx[name] && fx[name](...a); } catch (e) { /* Ton ist Zugabe */ } },
    morse(text, f = 700, punkt = 0.067) {
      const m = morseFolge(text, punkt);
      if (an && ctx && !stille) { const t0 = ctx.currentTime + 0.05; m.folge.forEach(z => { const ff = typeof f === 'function' ? f(z.ch) : f; ton(t0 + z.t, ff, z.d, 'sine', 0.06, ui, 0.005); }); }
      return m;
    },
    stille(v) { stille = !!v; if (ctx && master) master.gain.setTargetAtTime(v ? 0 : 0.55, ctx.currentTime, 0.05); },
    pegel() { if (!an || !analyser) return 0; analyser.getByteTimeDomainData(daten); let s = 0; for (let i = 0; i < daten.length; i += 4) { const v = (daten[i] - 128) / 128; s += v * v; } return Math.sqrt(s / (daten.length / 4)); },
    spektrum(out) { if (!an || !analyser) return false; const f = new Uint8Array(analyser.frequencyBinCount); analyser.getByteFrequencyData(f); const n = out.length; for (let i = 0; i < n; i++) { const a = Math.floor(Math.pow(i / n, 1.7) * f.length * 0.5), b = Math.max(a + 1, Math.floor(Math.pow((i + 1) / n, 1.7) * f.length * 0.5)); let m = 0; for (let j = a; j < b; j++) m = Math.max(m, f[j]); out[i] = m / 255; } return true; },
    signal(out) { if (!an || !analyser) return false; analyser.getByteTimeDomainData(daten); const n = out.length; for (let i = 0; i < n; i++) out[i] = (daten[Math.floor(i / n * daten.length)] - 128) / 128; return true; },
    ton, geraeusch, morseFolge
  };
})();

/* ───────── Radio: generativer Swing, Nachtjazz, Filmmusik, Morse (Synthese aus Prototyp A, neu verdrahtet) ───────── */
const Radio = (() => {
  let k = null, laeuft = false, sender = null, timer = 0, naechste = 0, schritt = 0;
  function kette() {
    if (k) return k;
    const c = Klang.ctx;
    const ein = c.createGain(); ein.gain.value = 0.8;
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 170;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3400; lp.Q.value = 0.7;
    const ws = c.createWaveShaper(); const kv = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; kv[i] = Math.tanh(x * 1.8) / Math.tanh(1.8); } ws.curve = kv;
    const senderG = c.createGain(); senderG.gain.value = 0;
    const rauschG = c.createGain(); rauschG.gain.value = 0;
    const rf = c.createBiquadFilter(); rf.type = 'bandpass'; rf.frequency.value = 1700; rf.Q.value = 0.4;
    const rq = c.createBufferSource(); rq.buffer = Klang.rausch; rq.loop = true; rq.connect(rf); rf.connect(rauschG); rq.start();
    const aus = c.createGain(); aus.gain.value = 0.85;
    ein.connect(hp); hp.connect(lp); lp.connect(ws); ws.connect(senderG); senderG.connect(aus); rauschG.connect(aus); aus.connect(Klang.musik);
    k = { ein, senderG, rauschG };
    return k;
  }
  function huelle(g, t, a, s, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(s, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + d); }
  function osz(t, typ, f, d, s, a = 0.005, filter = 0) {
    const c = Klang.ctx, o = c.createOscillator(), g = c.createGain(); o.type = typ; o.frequency.setValueAtTime(f, t); huelle(g, t, a, s, d);
    let n = o; if (filter) { const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = filter; o.connect(lp); n = lp; }
    n.connect(g); g.connect(k.ein); o.start(t); o.stop(t + d + 0.05); return o;
  }
  function geraeusch(t, typ, f, q, d, s) {
    const c = Klang.ctx, src = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); src.buffer = Klang.rausch; fl.type = typ; fl.frequency.value = f; fl.Q.value = q; huelle(g, t, 0.002, s, d);
    src.connect(fl); fl.connect(g); g.connect(k.ein); src.start(t, Math.random() * 1.5); src.stop(t + d + 0.05);
  }
  const bass = (t, m, d) => { osz(t, 'triangle', MIDI(m), d, 0.3, 0.006, 900); osz(t, 'sine', MIDI(m), d * 0.9, 0.17, 0.004); };
  const akkord = (t, ms, d) => ms.forEach((m, i) => { osz(t + i * 0.006, 'triangle', MIDI(m), d, 0.065, 0.004, 2200); osz(t + i * 0.006, 'square', MIDI(m) * 1.002, d * 0.6, 0.011, 0.004, 1600); });
  const becken = (t, a) => { geraeusch(t, 'highpass', 6800, 0.7, 0.16 + a * 0.12, 0.05 + a * 0.05); };
  const besen = t => geraeusch(t, 'bandpass', 1900, 0.6, 0.12, 0.085);
  const kick = t => { const o = osz(t, 'sine', 72, 0.16, 0.11, 0.003); o.frequency.exponentialRampToValueAtTime(44, t + 0.14); };
  function klarinette(t, m, d) {
    const c = Klang.ctx; const o = osz(t, 'square', MIDI(m), d, 0.048, 0.03, 1900);
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 5.4; lg.gain.value = MIDI(m) * 0.006; lfo.connect(lg); lg.connect(o.frequency); lfo.start(t); lfo.stop(t + d + 0.05);
  }
  function rhodes(t, m, d, s = 0.055) {
    const c = Klang.ctx, f = MIDI(m), car = osz(t, 'sine', f, d, s, 0.004);
    const mod = c.createOscillator(), mg = c.createGain(); mod.frequency.value = f; mg.gain.setValueAtTime(f * 1.6, t); mg.gain.exponentialRampToValueAtTime(f * 0.05, t + 0.6); mod.connect(mg); mg.connect(car.frequency); mod.start(t); mod.stop(t + d + 0.05);
  }
  function flaeche(t, ms, d) {
    const c = Klang.ctx; ms.forEach(m => [-7, 7].forEach(ct => {
      const o = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = MIDI(m); o.detune.value = ct; lp.type = 'lowpass'; lp.frequency.value = 950;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.02, t + d * 0.35); g.gain.linearRampToValueAtTime(0.0001, t + d * 1.05);
      o.connect(lp); lp.connect(g); g.connect(k.ein); o.start(t); o.stop(t + d * 1.1);
    }));
  }
  const SW = [{ r: 41, v: [57, 64, 67], t: 4 }, { r: 38, v: [54, 60, 64], t: 4 }, { r: 43, v: [58, 65, 69], t: 3 }, { r: 36, v: [52, 58, 62], t: 4 }];
  const RIFF = [[[72, 0, 2], [69, 2, 1], [72, 3, 2], [74, 5, 3]], [[72, 0, 2], [69, 2, 1], [66, 3, 3]], [[70, 1, 2], [67, 3, 1], [70, 4, 2], [74, 6, 2]], [[72, 0, 3], [70, 3, 1], [67, 4, 4]]];
  const MOTIV = [[[77, 0, 2], [76, 2, 1], [76, 3, 2], [71, 5, 3]], [[72, 0, 6]]];
  function swing(s, t, b8, motiv) {
    const takt = Math.floor(s / 8), i = s % 8, a = SW[takt % 4], nx = SW[(takt + 1) % 4];
    if (i % 2 === 0) { const beat = i / 2; const m = beat === 0 ? a.r : beat === 1 ? a.r + a.t : beat === 2 ? a.r + 7 : nx.r + (Math.random() < .5 ? -1 : 1); bass(t, m, b8 * 1.9); kick(t); }
    if ([0, 2, 3, 4, 6, 7].includes(i)) becken(t, i === 2 || i === 6 ? 1 : 0.3);
    if (i === 2 || i === 6) besen(t);
    if (i === 3 || (i === 7 && takt % 2)) akkord(t, a.v, b8 * 1.4);
    const phrase = (motiv && takt % 8 < 2) ? MOTIV[takt % 8] : (takt % 8 >= 4 ? RIFF[takt % 4] : null);
    if (phrase) phrase.forEach(([m, st, d]) => { if (st === i) klarinette(t, m, d * b8 * 0.95); });
  }
  const NJ = [{ r: 38, v: [53, 57, 60, 64] }, { r: 43, v: [53, 57, 59, 64] }, { r: 36, v: [52, 55, 59, 62] }, { r: 45, v: [55, 58, 61, 64] }];
  function nacht(s, t, b8) {
    const takt = Math.floor(s / 8), i = s % 8, a = NJ[takt % 4];
    if (i === 0) { a.v.forEach((m, j) => rhodes(t + j * 0.02, m, b8 * 7.5, 0.042)); bass(t, a.r, b8 * 5); }
    if (i === 6) bass(t, a.r + 7, b8 * 2);
    if (i % 2 === 0) geraeusch(t, 'lowpass', 2600, 0.5, b8 * 1.6, 0.024);
    if (i === 5 && takt % 2 === 1) rhodes(t, a.v[3] + 12, b8 * 3, 0.03);
  }
  const FM = [[41, 53, 57, 60, 64], [38, 50, 53, 57, 62], [46, 50, 53, 58, 62], [36, 48, 53, 55, 60]];
  function film(s, t, b8) {
    const takt = Math.floor(s / 8), i = s % 8, a = FM[takt % 4];
    if (i === 0) { flaeche(t, a.slice(1), b8 * 8); bass(t, a[0], b8 * 7); geraeusch(t, 'lowpass', 140, 1, 0.6, 0.05); }
    if (takt % 4 < 2) { const ph = [[77, 0, 3], [76, 3, 1], [76, 4, 2], [71, 6, 2]], ph2 = [[72, 0, 8]]; (takt % 4 === 0 ? ph : ph2).forEach(([m, st, d]) => { if (st === i) klarinette(t, m, d * b8); }); }
  }
  let morseI = 0, morseF = null;
  function planen() {
    const c = Klang.ctx; if (!c || !laeuft || !sender) return;
    while (naechste < c.currentTime + 0.15) {
      if (sender.prog === 'club') {
        if (!morseF) morseF = Klang.morseFolge('FOX  FOX  ', 0.075).folge;
        const z = morseF[morseI % morseF.length], vor = morseF[(morseI - 1 + morseF.length) % morseF.length];
        const luecke = morseI % morseF.length === 0 ? 0.6 : Math.max(0.02, z.t - (vor.t + vor.d));
        naechste += luecke; osz(naechste, 'sine', MIDI({ F: 77, O: 81, X: 84 }[z.ch] || 81), z.d, 0.08, 0.004); naechste += z.d; morseI++;
      } else {
        const beat = 60 / sender.bpm, b8 = beat / 2, sw = (sender.prog === 'swing' || sender.prog === 'foxwerk') ? 0.66 : 0.5;
        const t = naechste + ((schritt % 2) ? beat * (sw - 0.5) : 0);
        if (sender.prog === 'swing') swing(schritt, t, b8, false);
        else if (sender.prog === 'foxwerk') swing(schritt, t, b8, true);
        else if (sender.prog === 'nacht') nacht(schritt, t, b8);
        else film(schritt, t, b8);
        naechste += b8; schritt++;
      }
    }
  }
  return {
    get laeuft() { return laeuft; }, get sender() { return sender; },
    start(s) {
      if (!Klang.an || !Klang.ctx) return false;
      kette(); const c = Klang.ctx;
      sender = s; laeuft = true; schritt = 0; morseI = 0; naechste = c.currentTime + 0.12;
      k.senderG.gain.cancelScheduledValues(c.currentTime); k.senderG.gain.setTargetAtTime(0.9, c.currentTime + 0.1, 0.12);
      k.rauschG.gain.setTargetAtTime(0.012, c.currentTime, 0.05);
      clearInterval(timer); timer = setInterval(planen, 30); planen();
      Geraet.lampe('funk', true);
      return true;
    },
    stop() { laeuft = false; clearInterval(timer); timer = 0; if (k && Klang.ctx) { const c = Klang.ctx; k.senderG.gain.setTargetAtTime(0, c.currentTime, 0.05); k.rauschG.gain.setTargetAtTime(0, c.currentTime, 0.05); } if (window.Geraet) Geraet.lampe('funk', false); },
    verstimmung(v) { if (k && Klang.ctx && laeuft) { const c = Klang.ctx; k.rauschG.gain.setTargetAtTime(0.012 + v * 0.22, c.currentTime, 0.03); k.senderG.gain.setTargetAtTime(0.9 * (1 - v), c.currentTime, 0.03); } }
  };
})();
/* ───────── Daten: Platzhalter und berechnete Werte (Herkunft wie in site/data/werk.json) ─────────
   ph: Kennung der offenen Frage (S-xx) → im Prüfmodus (?pruefen) gepunktet unterstrichen.
   In der echten Seite kommt alles aus werk.json (window.Daten), nichts ist im Code fest eingebaut. */
const D = {
  geraet: { typ: 'FW-27/11', name: 'Werkgerät', hersteller: 'Familie Fox', werk: 'Klagenfurt am Wörthersee', baujahr: 1995, sn: '1995-1127-FJF', gravur: 'Für Felix gebaut' },
  reiter: [
    { id: 'tor', nr: '00', name: 'Tor', kurz: 'Tor', glyph: 'g-tor', schicht: 1995, unter: [] },
    { id: 'felix', nr: '01', name: 'Felix', kurz: 'Felix', glyph: 'g-felix', schicht: 1710, unter: [{ id: 'stammblatt', name: 'Stammblatt' }, { id: 'nachweise', name: 'Nachweise' }, { id: 'laufbahn', name: 'Laufbahn' }, { id: 'markenzeichen', name: 'Markenzeichen' }] },
    { id: 'werkstatt', nr: '02', name: 'Werkstatt', kurz: 'Werkst.', glyph: 'g-werkstatt', schicht: 1425, unter: [{ id: 'exponate', name: 'Exponate' }, { id: 'drucker', name: 'Drucker' }] },
    { id: 'ruestkammer', nr: '03', name: 'Rüstkammer', kurz: 'Rüstk.', glyph: 'g-ruest', schicht: 1140, unter: [{ id: 'konfigurator', name: 'Konfigurator' }, { id: 'schnitt', name: 'Schnitt' }] },
    { id: 'depot', nr: '04', name: 'Depot', kurz: 'Depot', glyph: 'g-depot', schicht: 855, unter: [{ id: 'inventar', name: 'Inventar' }, { id: 'kiste', name: 'Kiste' }] },
    { id: 'hangar', nr: '05', name: 'Hangar', kurz: 'Hangar', glyph: 'g-hangar', schicht: 570, unter: [{ id: 'fernfahrt', name: 'Fernfahrt' }, { id: 'heimat', name: 'Heimat' }] },
    { id: 'funkraum', nr: '06', name: 'Funk', kurz: 'Funk', glyph: 'g-funk', schicht: 285, unter: [{ id: 'auftrag', name: 'Auftrag' }] },
    { id: 'erste-schicht', nr: '0001', name: 'Erste Schicht', kurz: '0001', glyph: 'g-schicht', schicht: 1, unter: [] }
  ],
  felix: {
    name: 'Felix Johannes Fox',
    rollen: ['3D-Druck-Operator (zertifiziert)', 'Produktdesigner', 'Cosplayer', 'Vorsitzender Hackerclub Klagenfurt'],
    satz: { text: 'Unmöglich ist nur ein Entwurf.', ph: 'S-00' }
  },
  /* Felix · Stammblatt: eine Werkzeichnung mit Schriftfeld. Nur echte Fakten mit Einheit (wiki/felix.md, Auftraggeber 17.10.)
     oder markierte Platzhalter. Bewusst KEINE Charakterwerte, keine Punktzahl, keine Werte-Spalte (Klon-Checkliste K3, K16). */
  stammblatt: {
    nummer: 'FX-1995-1127', blatt: '1 / 1', ausgabe: '27.11.2026',
    kennung: [['Name', 'Felix Johannes Fox'], ['Geboren', '27.11.1995'], ['Ort', 'Klagenfurt am Wörthersee'], ['Lage', '46°37′ N · 14°18′ O'], ['Höhe ü. A.', '446 m']],
    masse: { hoehe: 1950, toleranz: 5, ku: 580, helm: [[550, 560, 'S'], [570, 580, 'M'], [590, 600, 'L'], [610, 620, 'XL']] },
    taetigkeit: [['Beruf', '3D-Druck-Operator, zertifiziert'], ['Beruf', 'Produktdesigner'], ['Cosplay', 'Mandalorianer-Rüstung'], ['Ehrenamt', 'Vorsitz Hackerclub Klagenfurt'], ['Werdegang', 'Lego Technic → 3D-Druck']],
    vorlieben: [['Fährt', 'BMW i3, schwarz'], ['Schwärmt', 'Mustang · Zeppeline'], ['Kino', 'Iron Man · Star Trek'], ['Hört', 'Swing · Jazz · Rock · Filmmusik'], ['Hörbuch', 'He Who Fights with Monsters'], ['Im Glas', 'Old Fashioned']],
    satz: { text: 'Was er anfasst, hat er vorher gemessen.' }
  },
  /* Nachweise statt Ränge (K2): Werkstück, Datum, Prüfer, Prüfstempel. Unbekanntes bleibt markiert. */
  nachweise: [
    { id: 'druck', name: '3D-Druck', zusatz: 'FDM · Harz · Großformat', glyph: 'g-duese', echt: true, werkstueck: 'Zertifikat 3D-Druck-Operator', beleg: 'Urkunde', bph: 'S-09', datum: null, pruefer: 'Prüfstelle', pph: 'S-09', text: 'Zertifizierter 3D-Druck-Operator. Vom Slicer-Profil bis zur Nachbearbeitung.' },
    { id: 'ruestung', name: 'Rüstungsbau', zusatz: 'Cosplay · Mandalorianer', glyph: 'g-ruest', echt: true, werkstueck: 'Mandalorianer-Rüstung, selbst gedruckt', beleg: '5 Fotos in der Werkstatt', bph: 'S-08', datum: null, pruefer: 'sein Bruder', pph: 'S-04', text: 'Selbst gedruckte Mandalorianer-Rüstungen: geschliffen, grundiert, lackiert, getragen.' },
    { id: 'club', name: 'Hackerclub', zusatz: 'Vorsitz · Klagenfurt', glyph: 'g-konsole', echt: true, werkstueck: 'Vorsitz des neuen Hackerclubs', beleg: 'Name und Link', bph: 'S-11', datum: null, pruefer: 'Vereinsregister', pph: 'S-11', text: 'Vorsitzender des neuen Hackerclubs in Klagenfurt.' },
    { id: 'lack', name: 'Lack und Patina', zusatz: 'Airbrush · Verwitterung', glyph: 'g-spritze', echt: true, werkstueck: 'Rüstung: Grundierung, Lack, Verwitterung', beleg: 'Fotos in der Werkstatt', bph: 'S-08', datum: null, pruefer: 'sein Bruder', pph: 'S-04', text: 'Macht aus Kunststoff Metall, aus neu alt, aus Druck Requisite.' },
    { id: 'technic', name: 'Lego Technic', zusatz: 'der Ursprung', glyph: 'g-lochbalken', echt: true, werkstueck: 'Technic und Mindstorms', beleg: 'Fotos aus der Kindheit', bph: 'S-10', datum: null, pruefer: 'Familie Fox', pph: null, text: 'Hier fing alles an: Zahnräder, Achsen, Mindstorms.' }
  ],
  laufbahn: [
    { jahr: 1995, titel: 'Baujahr', text: 'Hersteller Familie Fox · Erstzulassung 27.11. · Werk Klagenfurt' },
    { jahr: null, titel: 'Lego Technic', text: 'Zahnräder, Achsen, Pneumatik' },
    { jahr: null, titel: 'Mindstorms', text: 'die erste Programmierung' },
    { jahr: null, titel: 'Der erste Drucker', text: 'Schicht für Schicht' },
    { jahr: null, titel: 'Zertifikat', text: '3D-Druck-Operator' },
    { jahr: null, titel: 'Die erste Rüstung', text: 'Mandalorianer, selbst gedruckt' },
    { jahr: null, titel: 'Produktdesign', text: 'Konstruktion für den Verkauf' },
    { jahr: 2026, titel: 'Hackerclub', text: 'Vorsitz · Klagenfurt' },
    { jahr: 2026, titel: 'FOXWERK', text: 'lizenzierte und eigene 3D-Objekte' }
  ],
  /* Markenzeichen (vorher „Ausrüstung · getragen“): nur, was er wirklich trägt. BMW i3 und Old Fashioned stehen im Stammblatt (Prüfung 18.10., Kl-2) */
  markenzeichen: [
    { id: 'kappe', name: 'Kappe', glyph: 'g-kappe', zeile: 'gerader Schirm · Pflicht', notiz: 'Bei jeder Darstellung dabei.', quelle: 'Modell vom Auftraggeber · E-009' },
    { id: 'brille', name: 'Runde Brille', glyph: 'g-brille', zeile: 'Gold · rund · dunkle Gläser', notiz: 'Reflex nur auf dem rechten Glas.', quelle: 'Modell vom Auftraggeber · Fotomaße' },
    { id: 'sakko', name: 'Brokat-Sakko', glyph: 'g-sakko', zeile: 'FW-01 · rot-schwarz', notiz: 'Gemessene Farben:', farben: ['#26160C', '#5F190A', '#951F06', '#C42E02'], quelle: 'Farben vom Foto gemessen · FW-01' },
    { id: 'ruestung', name: 'Mandalorianer-Rüstung', glyph: 'g-ruest', zeile: 'selbst gedruckt · Fan-Arbeit', notiz: 'Selbst gedruckt, lackiert und getragen. Die Fotos hängen in der Werkstatt.', quelle: 'Zeichnung nach seinen Fotos' }
  ],
  exponate: [
    { id: 'ruestung', nr: '01', titel: 'Mandalorianer-Rüstung', status: 'Fan-Arbeit', marke: 'Fan-Arbeit · nicht verkäuflich', notiz: 'Helm, Platten, Jetpack und Blaster: selbst gedruckt, grundiert, lackiert und getragen.',
      fotos: [['Rohdruck', 'img/fotos/f1.webp', 'Der Helm im Rohdruck, weiß, mit sichtbaren Schichtlinien'], ['Jetpack', 'img/fotos/f2.webp', 'Jetpack und Blaster im weißen Rohdruck auf dem Werktisch'], ['Grundierung', 'img/fotos/f3.webp', 'Grau grundierte Rüstungsteile auf Holzlatten'], ['Einsatz', 'img/fotos/f4.webp', 'Die lackierte Rüstung im Einsatz, Blaster im Anschlag'], ['Fertig', 'img/fotos/f5.webp', 'Die fertige Rüstung mit Helm, Brustpanzer und Blaster im Freien']] },
    { id: 'mando', nr: '02', titel: 'Mandalorianer-Helm', status: 'Fan-Arbeit', marke: 'Rekonstruktion · Fan-Arbeit · nicht verkäuflich', zeile: 'nach Fotos rekonstruiert', modell: 'mando', notiz: 'Sein Helm als Schichtmodell, nach den Fotos nachgebaut. Ziehen dreht ihn.' }
  ],
  /* Visier MK I: berechnete Werte aus werk.json (tools/blender/visor_gen.py). Kein Gewicht (K7/K16): Materialbedarf als Filamentlänge
     (Volumen ÷ Querschnitt 1,75 mm = 147,3 cm³ ÷ 0,02405 cm² ≈ 61 m) */
  visier: { masse: [187.9, 222.6, 167.9], volumen: 147.3, schichten: 1113, wand: 3.2, filament: 61, material: 'PETG', dichte: 1.27 },
  helm: {
    familien: [
      { id: 'schale', name: 'Schale', varianten: [{ id: 'h1', code: 'H1', name: 'FW-H1 Grundschale', status: 'konstruktion' }], andock: [0, 1, 0] },
      { id: 'visier', name: 'Visier', varianten: [{ id: 'mk1', code: 'MK1', name: 'Visier MK I', status: 'fertig' }, { id: 'mk2', code: 'MK2', name: 'Visier MK II', status: 'konstruktion' }], andock: [0, 0.15, 1] },
      { id: 'wange', name: 'Wangen und Kinn', varianten: [{ id: 'w1', code: 'W1', name: 'Wangenplatte A', status: 'konstruktion' }], andock: [1, -0.3, 0.3] },
      { id: 'aufsatz', name: 'Aufsatz', varianten: [{ id: 'kamm', code: 'KA', name: 'Kamm', status: 'konstruktion' }, { id: 'antenne', code: 'AN', name: 'Antenne', status: 'konstruktion' }, { id: 'ohr', code: 'OH', name: 'Ohrmodul', status: 'konstruktion' }], andock: [0, 1, -0.4] },
      { id: 'nacken', name: 'Nackenschutz', varianten: [{ id: 'l3', code: 'L3', name: 'Lamelle 3-fach', status: 'konstruktion' }], andock: [0, -0.4, -1] },
      { id: 'lack', name: 'Lack', finish: true, varianten: [{ id: 'fw01', code: 'FW01', name: 'FW-01 Brokatrot Perlmutt', farbe: '#951F06', glanz: '#C42E02' }, { id: 'fw02', code: 'FW02', name: 'FW-02 Racing-Grün Perlmutt', farbe: '#0F3A2C', glanz: '#8FB47A' }, { id: 'fw00', code: 'FW00', name: 'FW-00 Schleierschwarz', farbe: '#1a1414', glanz: '#6b5e58' }, { id: 'roh', code: 'ROH', name: 'Rohdruck PETG', farbe: '#5c4a3e', glanz: '#bfa58f' }] },
      { id: 'spuren', name: 'Gebrauchsspuren', finish: true, bereich: [0, 100], standard: 35, marken: ['Werkszustand', 'Feldeinsatz'] }
    ]
  },
  veredelung: ['Rohdruck', 'Geschliffen', 'Grundiert', 'Lackiert', 'Patiniert'],
  artikel: [
    { id: 'visier-bausatz', nr: 'A-001', titel: 'Visier MK I · Bausatz', form: 'visier', status: 'Studie', stand: 'Studie', satz: 'Gedruckt, geschliffen, lackiert: so, wie es aus dem Werk kommt.', veredelung: true, material: 'PETG', ph: 'S-14' },
    { id: 'typenschild', nr: 'A-002', titel: 'Typenschild „Werkschrift“', form: 'schild', status: 'Studie', stand: 'Studie', satz: 'Dein Name, in Werkschrift geprägt.', material: '—', ph: 'S-14' },
    { id: 'untersetzer', nr: 'A-003', titel: 'Untersetzer-Set „Schicht“', form: 'untersetzer', status: 'Studie', stand: 'Studie', satz: 'Vier Stück für den Old Fashioned, mit Fugenmuster.', material: '—', ph: 'S-14' }
  ],
  heim: [46.6247, 14.3053],
  ziele: [
    { id: 'fn', name: 'Friedrichshafen', ort: [47.6542, 9.4792], warum: 'Zeppelin-Werft', kenn: 'LZ 127 · 236,6 m · Erstfahrt 1928', notiz: 'Wo die großen Luftschiffe gebaut wurden.' },
    { id: 'le', name: 'Leipzig', ort: [51.4217, 12.4206], warum: 'BMW-Werk · i3', kenn: 'BMW i3 · gebaut 2013–2022', notiz: 'Hier liefen die i3 vom Band, auch seiner.' },
    { id: 'fr', name: 'Flat Rock, Michigan', ort: [42.1014, -83.2449], warum: 'Ford-Werk · Mustang', kenn: 'Ford Mustang · seit 1964', notiz: 'Heute die Heimat des Mustang.' },
    { id: 'ny', name: 'New York, Harlem', ort: [40.8176, -73.9378], warum: 'Savoy Ballroom · Swing', kenn: 'Savoy Ballroom · 1926–1958', notiz: 'Wo der Swing getanzt wurde.' }
  ],
  orte: [
    { id: 'werk', name: 'Werkstatt', ort: [46.6247, 14.3053], notiz: 'Klagenfurt · die genaue Lage bleibt privat. Der Punkt markiert die Stadtmitte.', heim: true },
    { id: 'mini', name: 'Minimundus', ort: [46.6167, 14.2617], notiz: 'Modellbau-Park am See, Maßstab 1:25' },
    { id: 'pyr', name: 'Pyramidenkogel', ort: [46.6097, 14.1442], notiz: 'Aussichtsturm über dem See, 851 m' },
    { id: 'klu', name: 'Flughafen KLU', ort: [46.6425, 14.3377], notiz: 'Rollfeld und Hangar' }
  ],
  kanaele: [
    { id: 'email', f: 4.637, name: 'E-Mail', herkunft: '46°37′ N', ph: 'S-12' },
    { id: 'linkedin', f: 14.18, name: 'LinkedIn', herkunft: '14°18′ O', ph: 'S-12' },
    { id: 'hackerclub', f: 19.95, name: 'Hackerclub Klagenfurt', kurz: 'Hackerclub', herkunft: 'Baujahr 1995', ph: 'S-11' },
    { id: 'instagram', f: 9.27, name: 'Instagram', herkunft: 'frei', ph: 'S-12' },
    { id: 'printables', f: 23.4, name: 'Druckdateien', herkunft: 'frei', ph: 'S-12' }
  ],
  sender: [
    { id: 'swing', f: 6.40, name: 'Swing-Stunde', kurz: 'Swing', taste: 'Swing', prog: 'swing', bpm: 138, tonart: 'F-Dur', info: 'Swing in F · Klarinette und Besen' },
    { id: 'nacht', f: 8.84, name: 'Nachtjazz', kurz: 'Jazz', taste: 'Jazz', prog: 'nacht', bpm: 64, tonart: 'd-Moll', info: 'Balladen · Rhodes und Besen' },
    { id: 'film', f: 11.20, name: 'Filmmusik', kurz: 'Film', taste: 'Film', prog: 'film', bpm: 60, tonart: 'F lydisch', info: 'Streicherflächen · Leitmotiv' },
    { id: 'club', f: 19.95, name: 'Clubfrequenz', kurz: 'Club', taste: 'Club', prog: 'club', bpm: 0, tonart: 'F · A · C', info: 'Morse „FOX“ auf F · A · C' },
    { id: 'foxwerk', f: 27.11, name: 'Radio Foxwerk', kurz: '27,11', prog: 'foxwerk', bpm: 132, tonart: 'F-E-E-H-C', info: 'Swing · sein Name in Tönen', geheim: true }
  ],
  auftrag: { kategorien: ['Rüstung', 'Helm', 'Requisite', 'Ersatzteil', 'Prototyp', 'Anderes'], materialien: ['PLA', 'PETG', 'ASA', 'TPU', 'Harz'], bauraum: 256, ziel: null },
  widmung: { zeile1: 'Alles Gute zum Geburtstag, Felix.', zeile2: { text: 'Das hier wird deine Seite. Heute ist sie mein Gruß an dich.' }, kenn: '27.11.2026', schluss: 'Dein Bruder Marvin' },
  typenschild: [
    ['Hersteller', 'Familie Fox'], ['Gebaut von', 'seinem Bruder Marvin'], ['Für', 'Felix Johannes Fox'], ['Typ', 'Werkgerät FW-27/11'],
    ['Seriennummer', '1995-1127-FJF'], ['Werk', 'Klagenfurt am Wörthersee · 46°37′ N · 14°18′ O'],
    ['Schriften', 'Werkschrift (eigene) · Martian Mono · Bodoni Moda (SIL OFL)'], ['Kartendaten', 'Natural Earth (gemeinfrei)'],
    ['Leitmotiv', 'FELIX = F–E–E–H–C · FOX = F–A–C']
  ]
};
const REITER = Object.fromEntries(D.reiter.map((r, i) => [r.id, Object.assign(r, { i })]));
/* ───────── Zeichnen: Profilinstrumente, Entwurfs- und Plotterblätter mit Schriftfeld, Visier aus echten Schnittdaten, Karte, Etiketten ───────── */

/* Raster einer Messfläche */
function raster(g, x, y, w, hh, nx, ny, a = 0.07) {
  g.strokeStyle = P(a); g.lineWidth = 1; g.beginPath();
  for (let i = 1; i < nx; i++) { const xx = Math.round(x + w * i / nx) + 0.5; g.moveTo(xx, y); g.lineTo(xx, y + hh); }
  for (let i = 1; i < ny; i++) { const yy = Math.round(y + hh * i / ny) + 0.5; g.moveTo(x, yy); g.lineTo(x + w, yy); }
  g.stroke();
}
/* Maßlinie mit 45°-Fasenpfeilen (Werksnorm der Entwurfszeichnung) */
function masslinie(g, x1, y1, x2, y2, text, farbe) {
  g.save(); g.strokeStyle = farbe || P(0.6); g.fillStyle = farbe || P(0.85); g.lineWidth = 1;
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  const a = Math.atan2(y2 - y1, x2 - x1), s = 5;
  [[x1, y1], [x2, y2]].forEach(([x, y]) => { g.beginPath(); g.moveTo(x - Math.cos(a + Math.PI / 4) * s, y - Math.sin(a + Math.PI / 4) * s); g.lineTo(x + Math.cos(a + Math.PI / 4) * s, y + Math.sin(a + Math.PI / 4) * s); g.stroke(); });
  if (text) { g.translate((x1 + x2) / 2, (y1 + y2) / 2); g.rotate(Math.abs(a) > 1.2 ? a + Math.PI : a); g.font = `${SG(11)}px ${SCHRIFT.mono}`; g.textAlign = 'center'; g.fillText(text, 0, -6); }
  g.restore();
}
/* Leuchtpunkt (heiße Stiftspitze) */
/* Glimmstrich: aktuellen Pfad breit und schwach, dann scharf streichen (billiger als shadowBlur in jedem Bild) */
function glimm(g, breite = 5, a = 0.22) { g.save(); g.lineWidth += breite; g.globalAlpha *= a; g.stroke(); g.restore(); g.stroke(); }
/* Glühpunkt als vorgerendertes Bild: shadowBlur je Bild ist teuer, drawImage nicht */
let GLUT = null;
function glutBild() {
  if (GLUT) return GLUT;
  const c = document.createElement('canvas'); c.width = c.height = 48; const g = c.getContext('2d');
  const r = g.createRadialGradient(24, 24, 0, 24, 24, 24); r.addColorStop(0, HOT(0.9)); r.addColorStop(0.25, HOT(0.45)); r.addColorStop(1, HOT(0));
  g.fillStyle = r; g.fillRect(0, 0, 48, 48); GLUT = c; return c;
}
function glut(g, x, y, r = 2.2) { g.drawImage(glutBild(), x - r * 5, y - r * 5, r * 10, r * 10); g.fillStyle = HOT(1); g.fillRect(x - r, y - r, r * 2, r * 2); g.fillStyle = PH(1); g.fillRect(x - r / 2, y - r / 2, r, r); }

/* ───── Profilinstrument (Edgewise-Messwerk): Skala auf einer Trommel hinter einem schmalen Fenster, Zeiger fährt quer.
   o.quer: waagrecht (Bandinstrument). Keine Rundinstrumente neben dem Schirm (Klon-Checkliste K8). ───── */
function profil(g, L, wert, min, max, o = {}) {
  g.clearRect(0, 0, L.w, L.h);
  const quer = !!o.quer, m = 5, x0 = m, y0 = m, w = L.w - m * 2, hh = L.h - m * 2;
  if (w < 18 || hh < 18) return;
  /* Fenster: Trommel mit Wölbung (Licht oben, Schatten zu den Rändern) */
  const grd = quer ? g.createLinearGradient(0, y0, 0, y0 + hh) : g.createLinearGradient(x0, 0, x0 + w, 0);
  grd.addColorStop(0, '#060303'); grd.addColorStop(0.45, '#1a0e0a'); grd.addColorStop(0.55, '#1a0e0a'); grd.addColorStop(1, '#060303');
  g.fillStyle = grd; g.fillRect(x0, y0, w, hh);
  g.strokeStyle = P(0.32); g.lineWidth = 1; g.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, hh - 1);
  const lang = quer ? w - 16 : hh - 16, a0 = quer ? x0 + 8 : y0 + hh - 8;
  const pos = v => quer ? a0 + (v - min) / (max - min) * lang : a0 - (v - min) / (max - min) * lang;
  /* Rotbereich */
  if (o.rot != null) { g.fillStyle = PB(0.55); if (quer) g.fillRect(pos(o.rot), y0 + 2, pos(max) - pos(o.rot), 3); else g.fillRect(x0 + 2, pos(max), 3, pos(o.rot) - pos(max)); }
  /* Teilung */
  const n = o.teile || 6;
  g.strokeStyle = P(0.75); g.beginPath();
  for (let i = 0; i <= n * 2; i++) { const v = min + (max - min) * i / (n * 2), q = Math.round(pos(v)) + 0.5, l = i % 2 ? 4 : 8; if (quer) { g.moveTo(q, y0 + hh - 2); g.lineTo(q, y0 + hh - 2 - l); } else { g.moveTo(x0 + 2, q); g.lineTo(x0 + 2 + l, q); } }
  g.stroke();
  if (o.ziffern) {
    g.fillStyle = P(0.8); g.font = `${SG(11)}px ${SCHRIFT.mono}`;
    const werte = o.ziffern === true ? [min, (min + max) / 2, max] : o.ziffern;
    /* quer: die erste Ziffer steht rechts neben der Ruhelage des Zeigers, die letzte links vor dem Vollausschlag (der Faden streicht in
       Ruhe keine Ziffer durch, Prüfung 18.10., Kl-7 „Pegel-Nadel kreuzt −30“) */
    if (quer) werte.forEach((v, k) => { const s = String(Math.round(v)); if (!k) { g.textAlign = 'left'; g.fillText(s, pos(v) + 5, y0 + hh - 14); } else if (k === werte.length - 1) { g.textAlign = 'right'; g.fillText(s, pos(v) - 5, y0 + hh - 14); } else { g.textAlign = 'center'; g.fillText(s, klemme(pos(v), x0 + 12, x0 + w - 12), y0 + hh - 14); } });
    else { g.textAlign = 'right'; werte.forEach(v => g.fillText(String(Math.round(v)), x0 + w - 4, klemme(pos(v) + 4, y0 + 13, y0 + hh - 3))); }
    g.textAlign = 'left';
  }
  /* Zeiger: Faden quer über das Fenster, Spitze in Brokat */
  const q = pos(klemme(wert, min - (max - min) * 0.03, max + (max - min) * 0.03));
  /* Der Faden endet vor der Ziffernspalte: er streicht keine Ziffer durch (Prüfung 18.10.) */
  g.font = `${SG(11)}px ${SCHRIFT.mono}`;
  const zifB = o.ziffern && !quer ? Math.max(...(o.ziffern === true ? [min, max] : o.ziffern).map(v => g.measureText(String(Math.round(v))).width)) + 8 : 0;
  const zifH = o.ziffern && quer ? SG(11) + 6 : 0;
  g.save(); g.strokeStyle = PH(0.95); g.lineWidth = 1.5; g.beginPath();
  if (quer) { g.moveTo(q, y0 + 2); g.lineTo(q, y0 + hh - 2 - zifH - (o.text ? 0 : 0)); } else { g.moveTo(x0 + 1, q); g.lineTo(x0 + w - 1 - zifB, q); }
  glimm(g, 3, 0.3); g.restore();
  g.fillStyle = HOT(1); g.beginPath();
  if (quer) { g.moveTo(q, y0 + 1); g.lineTo(q - 4, y0 - 4 + 1); g.lineTo(q + 4, y0 - 4 + 1); } else { g.moveTo(x0 + 1, q); g.lineTo(x0 - 4 + 1, q - 4); g.lineTo(x0 - 4 + 1, q + 4); }
  g.closePath(); g.fill();
  /* Glas */
  const gl = quer ? g.createLinearGradient(0, y0, 0, y0 + hh) : g.createLinearGradient(x0, 0, x0 + w, 0);
  gl.addColorStop(0, 'rgba(255,240,228,.07)'); gl.addColorStop(0.3, 'rgba(255,240,228,0)'); gl.addColorStop(1, 'rgba(0,0,0,.25)');
  g.fillStyle = gl; g.fillRect(x0, y0, w, hh);
  if (o.text) { g.fillStyle = PH(0.95); g.font = `700 ${SG(o.gross || 13)}px ${SCHRIFT.werk}`; g.textAlign = quer ? 'right' : 'center'; g.fillText(o.text, quer ? x0 + w - 6 : x0 + w / 2, quer ? y0 + 17 : y0 + 16); g.textAlign = 'left'; }
  /* Etikett: links oben; o.etikettRechts setzt es vor den Wert rechts oben, wo der Zeiger in Ruhe nicht steht (Ausgang ruht links bei −30) */
  if (o.etikett) {
    g.fillStyle = P(0.8); g.font = `${SG(11)}px ${SCHRIFT.mono}`;
    if (quer && o.etikettRechts) { g.font = `700 ${SG(o.gross || 13)}px ${SCHRIFT.werk}`; const tw = o.text ? g.measureText(o.text).width : 0; g.font = `${SG(11)}px ${SCHRIFT.mono}`; g.textAlign = 'right'; g.fillText(o.etikett, x0 + w - 6 - tw - (tw ? 12 : 0), y0 + 17); g.textAlign = 'left'; }
    else g.fillText(o.etikett, quer ? pos(min) + 6 : x0 + 8, y0 + 17);
  }
}

/* ───── Schriftfeld als echte Zellen (Prüfung 18.10., Befund 4): Breiten aus measureText, „Blatt“ in eigener Zelle,
   passt sich der Leinwand an (Zellen fallen weg, bevor etwas über den Rand läuft). ───── */
function schriftfeldMessen(L, titel, zellen, xRechts, yUnten) {
  const g = L.ctx; const fsK = SG(11), fsT = SG(12), pad = 8, zh = Math.max(22, fsK + 11);
  g.font = `${fsK}px ${SCHRIFT.mono}`;
  let z = zellen.map(t => ({ t, w: Math.ceil(g.measureText(t).width) + pad * 2 }));
  g.font = `700 ${fsT}px ${SCHRIFT.werk}`;
  const tw = Math.ceil(g.measureText(titel.toUpperCase()).width) + pad * 2;
  const platz = xRechts - 18;
  while (z.length > 1 && Math.max(tw, z.reduce((a, c) => a + c.w, 0)) > platz) z.splice(z.length > 2 ? 1 : 0, 1);   /* zuerst Maßstab, dann Nummer */
  const w = Math.max(tw, z.reduce((a, c) => a + c.w, 0));
  if (w > platz) return null;
  const extra = (w - z.reduce((a, c) => a + c.w, 0)) / z.length; z.forEach(c => { c.w += extra; });
  return { x: xRechts - w, y: yUnten - zh * 2, w, h: zh * 2, zh, titel: titel.toUpperCase(), zellen: z, fsK, fsT };
}
function schriftfeldZeichnen(g, tb, a) {
  if (!tb) return;
  g.save(); g.globalAlpha *= a;
  g.strokeStyle = P(0.42); g.lineWidth = 1; g.strokeRect(tb.x + 0.5, tb.y + 0.5, tb.w - 1, tb.h - 1);
  g.beginPath(); g.moveTo(tb.x, tb.y + tb.zh + 0.5); g.lineTo(tb.x + tb.w, tb.y + tb.zh + 0.5);
  let x = tb.x; tb.zellen.forEach((c, i) => { if (i) { g.moveTo(Math.round(x) + 0.5, tb.y + tb.zh); g.lineTo(Math.round(x) + 0.5, tb.y + tb.h); } x += c.w; }); g.stroke();
  g.textBaseline = 'middle'; g.textAlign = 'left';
  g.fillStyle = PH(0.9); g.font = `700 ${tb.fsT}px ${SCHRIFT.werk}`; g.fillText(tb.titel, tb.x + 8, tb.y + tb.zh / 2 + 1);
  g.fillStyle = P(0.8); g.font = `${tb.fsK}px ${SCHRIFT.mono}`; x = tb.x; tb.zellen.forEach(c => { g.fillText(c.t, x + 8, tb.y + tb.zh * 1.5 + 1); x += c.w; });
  g.textBaseline = 'alphabetic'; g.restore();
}

/* ───── Entwurfszeichnung, die sich selbst zeichnet (für alles, was noch nicht freigegeben ist).
   Die Zeichnung wird in den Bereich OHNE Schriftfeld eingepasst, Maßlinien eingeschlossen (Prüfung 18.10., Befund 4). ───── */
function entwurfBauen(L, art, nr, etikett) {
  const w = L.w, hh = L.h, S = []; const seg = (pts, typ = 'voll') => S.push({ pts, typ });
  const m = 14; seg([[m, m], [w - m, m], [w - m, hh - m], [m, hh - m], [m, m]], 'rahmen');
  const tb = hh > 150 ? schriftfeldMessen(L, etikett || 'Entwurf', ['NR. ' + nr, 'MASSSTAB —', 'BLATT 1/1'], w - m, hh - m) : null;
  /* freier Bereich: über dem Schriftfeld (oder ganze Fläche ohne Schriftfeld) */
  const R = { x: m + 8, y: m + 8, w: w - 2 * m - 16, h: (tb ? tb.y : hh - m) - m - 16 };
  const massR = 26 + SG(11) + 4, massU = 26 + SG(11) + 2;   /* Platz für die Maßlinien rechts und unten */
  const bw = Math.max(20, Math.min(R.w - massR - 8, (R.h - massU) * 1.55)), bh = Math.max(16, Math.min(R.h - massU - 8, bw * 0.66));
  const cx = R.x + (R.w - massR) / 2, cy = R.y + (R.h - massU) / 2, f = Math.min(bw, bh) * 0.16;
  seg([[cx - bw / 2 - 12, cy], [cx + bw / 2 + 12, cy]], 'mitte'); seg([[cx, cy - bh / 2 - 12], [cx, cy + bh / 2 + 12]], 'mitte');
  const x0 = cx - bw / 2, x1 = cx + bw / 2, y0 = cy - bh / 2, y1 = cy + bh / 2;
  if (art === 'helm') {
    const k = []; for (let i = 0; i <= 40; i++) { const a = Math.PI + i / 40 * Math.PI; k.push([cx + Math.cos(a) * bw * 0.36, cy + Math.sin(a) * bh * 0.62]); }
    k.push([cx + bw * 0.36, cy + bh * 0.22], [cx + bw * 0.28, cy + bh * 0.42], [cx + bw * 0.08, cy + bh * 0.5], [cx - bw * 0.08, cy + bh * 0.5], [cx - bw * 0.28, cy + bh * 0.42], [cx - bw * 0.36, cy + bh * 0.22], [cx - bw * 0.36, cy]);
    seg(k);
  } else {
    seg([[x0 + f, y0], [x1, y0], [x1, y1 - f], [x1 - f, y1], [x0, y1], [x0, y0 + f], [x0 + f, y0]]);
    const r = bh * 0.26, kr = []; for (let i = 0; i <= 48; i++) { const a = i / 48 * TAU; kr.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } seg(kr);
    seg([[x0 + bw * 0.08, y0 + bh * 0.2], [x0 + bw * 0.2, y0 + bh * 0.2], [x0 + bw * 0.2, y1 - bh * 0.2], [x0 + bw * 0.08, y1 - bh * 0.2], [x0 + bw * 0.08, y0 + bh * 0.2]]);
    for (let k = 0; k < 7; k++) { const a = x0 + bw * 0.08 + k * bw * 0.018; seg([[a, y1 - bh * 0.2], [Math.min(a + bh * 0.5, x0 + bw * 0.2), Math.max(y1 - bh * 0.2 - bh * 0.5, y0 + bh * 0.2)]], 'schraffur'); }
  }
  S.push({ typ: 'mass', a: [x0, y1 + 22], b: [x1, y1 + 22], t: '— mm' });
  S.push({ typ: 'mass', a: [x1 + 22, y0], b: [x1 + 22, y1], t: '— mm' });
  return entwurfMessen({ S, tb, nr, art, koerper: { x0, y0, x1, y1 }, huelle: { x0: x0 - 12, y0: y0 - 12, x1: x1 + massR, y1: y1 + massU } });
}
function entwurfMessen(E) {
  let ges = 0;
  E.S.forEach(s => { if (s.pts) { s.len = 0; for (let i = 1; i < s.pts.length; i++) s.len += Math.hypot(s.pts[i][0] - s.pts[i - 1][0], s.pts[i][1] - s.pts[i - 1][1]); } else s.len = Math.max(1, Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])); ges += s.len; });
  E.ges = ges; return E;
}
function entwurfZeichnen(g, L, E, p, t, etikett, nachzug) {
  g.clearRect(0, 0, L.w, L.h);
  let rest = p * E.ges, stift = null;
  g.lineCap = 'square';
  for (const s of E.S) {
    if (rest <= 0) break;
    const teil = Math.min(1, rest / s.len); rest -= s.len;
    g.strokeStyle = s.typ === 'rahmen' ? P(0.3) : s.typ === 'mitte' ? P(0.42) : s.typ === 'schraffur' ? P(0.26) : s.typ === 'fein' ? P(0.5) : s.typ === 'brokat' ? PB(0.95) : P(0.88);
    g.lineWidth = s.typ === 'voll' || s.typ === 'brokat' ? 1.4 : 1; g.setLineDash(s.typ === 'mitte' ? [10, 3, 2, 3] : s.typ === 'strich' ? [5, 4] : []);
    if (s.typ === 'mass') { const bx = lerp(s.a[0], s.b[0], teil), by = lerp(s.a[1], s.b[1], teil); masslinie(g, s.a[0], s.a[1], bx, by, teil > 0.98 ? s.t : ''); stift = [bx, by]; continue; }
    if (s.typ === 'notiz') {
      const bx = lerp(s.a[0], s.b[0], teil), by = lerp(s.a[1], s.b[1], teil);
      g.strokeStyle = P(0.55); g.lineWidth = 1; g.beginPath(); g.moveTo(s.a[0], s.a[1]); g.lineTo(bx, by); g.stroke();
      g.fillStyle = HOT(0.9); g.fillRect(s.a[0] - 2, s.a[1] - 2, 4, 4);
      if (teil > 0.98) { g.fillStyle = PH(0.92); g.font = `${SG(11)}px ${SCHRIFT.mono}`; const rechts = s.b[0] >= s.a[0]; const tw = g.measureText(s.t).width; let tx = s.b[0] + (rechts ? 6 : -6); tx = rechts ? Math.min(tx, L.w - 6 - tw) : Math.max(tx, 6 + tw); g.textAlign = rechts ? 'left' : 'right'; g.fillText(s.t, tx, klemme(s.b[1] + 4, 14, L.h - 6)); g.textAlign = 'left'; }
      stift = [bx, by]; continue;
    }
    let lr = teil * s.len; g.beginPath(); g.moveTo(s.pts[0][0], s.pts[0][1]); stift = s.pts[0];
    for (let i = 1; i < s.pts.length; i++) {
      const a = s.pts[i - 1], b = s.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (lr >= l) { g.lineTo(b[0], b[1]); lr -= l; stift = b; } else { const u = lr / l; stift = [lerp(a[0], b[0], u), lerp(a[1], b[1], u)]; g.lineTo(stift[0], stift[1]); break; }
    }
    g.stroke();
  }
  g.setLineDash([]);
  if (p > 0.9) schriftfeldZeichnen(g, E.tb, klemme((p - 0.9) / 0.1, 0, 1));
  /* Leerlauf: der Stift zieht in Abständen eine Kontur nach (Phosphor wird aufgefrischt), kein Deko-Flimmern */
  if (nachzug && p >= 1) {
    const s = E.S[nachzug.i % E.S.length];
    if (s && s.pts && s.typ !== 'rahmen') {
      const u = klemme(nachzug.u, 0, 1); let lr = u * s.len, q = s.pts[0];
      g.save(); g.strokeStyle = PH(0.8); g.lineWidth = 1.6; g.beginPath(); g.moveTo(q[0], q[1]);
      for (let i = 1; i < s.pts.length; i++) { const a = s.pts[i - 1], b = s.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (lr >= l) { g.lineTo(b[0], b[1]); lr -= l; q = b; } else { const v = lr / l; q = [lerp(a[0], b[0], v), lerp(a[1], b[1], v)]; g.lineTo(q[0], q[1]); break; } }
      g.stroke(); g.restore(); if (u < 1) glut(g, q[0], q[1], 1.8);
    }
  }
  if (stift && p < 1) glut(g, stift[0], stift[1]);
  /* Meldung an das Prüfwerkzeug: Körper und Schriftfeld dürfen sich nicht schneiden und müssen in der Leinwand liegen */
  if (L.melde) { if (E.huelle) L.melde('zeichnung', E.huelle); if (E.tb) L.melde('sperr', { x0: E.tb.x, y0: E.tb.y, x1: E.tb.x + E.tb.w, y1: E.tb.y + E.tb.h, t: 'Schriftfeld' }); }
}

/* ───── Visier MK I: echte Schnittdaten (daten/visier.json) ───── */
const Visier = { daten: null, laden: null };
function visierLaden() {
  if (Visier.laden) return Visier.laden;
  Visier.laden = fetch('daten/visier.json').then(r => r.ok ? r.json() : Promise.reject(r.status)).then(d => {
    /* in Gleitkomma (Einheit 0,1 mm → normiert auf die halbe größte Kante) */
    const s = 1 / (Math.max(...d.mm) * 10);   /* größte Kante → ±0,5 */
    d.lagenN = d.lagen.map(l => ({ y: l.y * s, z: l.z.map(p => ({ t: p.t, p: Float32Array.from(p.p, v => v * s) })) }));
    d.laengsN = d.laengs.map(l => ({ x: l.x * s, z: l.z.map(p => ({ t: p.t, p: Float32Array.from(p.p, v => v * s) })) }));
    Visier.daten = d; return d;
  }).catch(e => { console.warn('[FW-27/11] Visier-Daten fehlen:', e); Visier.daten = null; return null; });
  return Visier.laden;
}
/* st: { ry, rx, zoom, bis (0…1 gedruckte Höhe), laengs (bool), lack: {farbe, glanz} | null, spuren 0…1, dy } */
/* Lackfarbe einer Helligkeitsstufe k (0…1): diffuse Farbe des Lacks, darüber das Glanzlicht in der Farbe des Lichts (warmweiß)
   mit einem Hauch Perle. Auf dem Weg ins Glanzlicht verliert der Lack erst Sättigung, dann gewinnt er Helligkeit: so entsteht
   bei FW-02 nie ein helles, gesättigtes Grün (Farbton 80–170°, Prüfung 18.10., W-3; nachgemessen mit werkzeug/bild.js). */
function lackStufe(lack, k) {
  const f0 = rgb(lack.farbe), gl = rgb(lack.glanz), W = [233, 220, 205];
  const c0 = f0.map(v => Math.min(255, v * 1.22)), mx = Math.max(...c0), mn = Math.min(...c0);
  let ht = 0; if (mx > mn) { const d = mx - mn; ht = mx === c0[0] ? ((c0[1] - c0[2]) / d) % 6 : mx === c0[1] ? (c0[2] - c0[0]) / d + 2 : (c0[0] - c0[1]) / d + 4; ht = (ht * 60 + 360) % 360; }
  /* Grüne Lacke (FW-02): Grundton gedämpft und Glanzlicht neutral warmweiß. Sonst entstehen an den geglätteten Kanten zwischen hellem
     Glanz und sattem Dunkelgrün Mischtöne, die als helles Grün zählen (Endlauf 19.10.: 9–12 Bildpunkte am Visier im Zustand FW-02) */
  const gruen = ht >= 70 && ht <= 180, lum = c => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  const f = gruen ? f0.map(v => lerp(v, lum(f0), 0.45)) : f0, c1 = gruen ? c0.map(v => lerp(v, lum(c0), 0.45)) : c0;
  const H = [0, 1, 2].map(i => lerp(gl[i], W[i], gruen ? 0.92 : 0.62));
  const y = lum(c1), ent = gruen ? 0.85 : 0.3, grau = c1.map(v => lerp(v, y, ent));
  const c = k < 0.78 ? f.map((v, i) => lerp(v * 0.32, c1[i], k / 0.78)) : k < 0.86 ? c1.map((v, i) => lerp(v, grau[i], (k - 0.78) / 0.08)) : grau.map((v, i) => lerp(v, H[i], (k - 0.86) / 0.14));
  return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
}
function visierZeichnen(g, L, st, t) {
  const d = st.daten || Visier.daten; if (!d) return;
  const cx = L.w / 2 + (st.dx || 0), cy = L.h / 2 + (st.dy || 0), f = Math.min(L.w, L.h) * 0.84 * (st.zoom || 1);
  const cY = Math.cos(st.ry), sY = Math.sin(st.ry), cX = Math.cos(st.rx || 0), sX = Math.sin(st.rx || 0), D0 = 3.2;
  const proj = (x, y, z) => { let X = x * cY + z * sY, Zz = -x * sY + z * cY; const Y = y * cX - Zz * sX; Zz = y * sX + Zz * cX; const k = D0 / (D0 - Zz); return [cx + X * f * k, cy - Y * f * k, Zz]; };
  const nL = d.lagenN.length, bis = st.bis == null ? 1 : st.bis, grenze = bis * nL;
  if (st.lack) {
    /* Lack-Ansicht: jede Lage als Band, schattiert nach der Normalen (Licht von vorn links), hinten nach vorn */
    const segs = [];
    const lx = Math.cos(st.licht || -0.6), lz = Math.sin(st.licht || -0.6);
    for (let k = 0; k < Math.min(nL, Math.ceil(grenze)); k++) {
      const lg = d.lagenN[k];
      for (const pl of lg.z) {
        const p = pl.p;
        for (let i = 0; i + 3 < p.length; i += 2) {
          const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
          const A = proj(ax, lg.y, az), B = proj(bx, lg.y, bz);
          let nx = bz - az, nz = -(bx - ax); const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
          const rnx = nx * cY + nz * sY, rnz = -nx * sY + nz * cY;
          const hell = Math.abs(rnx * lx + rnz * lz);
          segs.push([A[0], A[1], B[0], B[1], (A[2] + B[2]) / 2, hell, pl.t, k]);
        }
      }
    }
    segs.sort((a, b) => a[4] - b[4]);
    const lw = Math.max(1.2, f * 0.9 / nL * 1.15);
    g.lineCap = 'round'; g.lineWidth = lw;
    /* Gebündelt: Tiefe in 12 Scheiben (Maler-Reihenfolge bleibt), je Scheibe 16 Helligkeitsstufen je ein Pfad */
    const STUFEN = 16, SCHEIBEN = 12, n = segs.length, farbe = [], glas = [];
    for (let q = 0; q < STUFEN; q++) { const k = q / (STUFEN - 1); farbe.push(lackStufe(st.lack, k)); glas.push(`rgb(${18 + k * 40 | 0},${14 + k * 26 | 0},${12 + k * 20 | 0})`); }
    { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const q of segs) { x0 = Math.min(x0, q[0], q[2]); x1 = Math.max(x1, q[0], q[2]); y0 = Math.min(y0, q[1], q[3]); y1 = Math.max(y1, q[1], q[3]); } st.huelle = segs.length ? { x0: x0 - lw / 2, y0: y0 - lw / 2, x1: x1 + lw / 2, y1: y1 + lw / 2 } : null; }
    for (let sch = 0; sch < SCHEIBEN; sch++) {
      const von = Math.floor(n * sch / SCHEIBEN), bis = Math.floor(n * (sch + 1) / SCHEIBEN), eimer = new Map();
      for (let i = von; i < bis; i++) {
        const s = segs[i]; let k = s[5] * s[5];
        if (s[6] !== 1) { const sp = st.spuren || 0; const h = ((s[7] * 92821 + (s[0] * 13 | 0)) >>> 0) % 100; if (sp > 0 && h < sp * 18) k = Math.min(1, k + 0.5); }   // abgeriebene Kanten
        const key = (s[6] === 1 ? 100 : 0) + Math.round(k * (STUFEN - 1));
        let e = eimer.get(key); if (!e) eimer.set(key, e = []); e.push(s);
      }
      for (const [key, liste] of eimer) { g.strokeStyle = key >= 100 ? glas[key - 100] : farbe[key]; g.beginPath(); for (const s of liste) { g.moveTo(s[0], s[1]); g.lineTo(s[2], s[3]); } g.stroke(); }
    }
    return;
  }
  /* Phosphor-Ansicht: Lagen als Linien, Tiefe = Helligkeit, oberste Lage glüht als Fuge.
     Mischung „screen“ statt „lighter“: gestapeltes Kupfer läuft zum Elfenbein, nicht über Pfirsich zum Bernstein
     (#F8C58E lag ΔE2000 4,8 neben #FFB642; Prüfung 18.10., Kl-4, nachgemessen mit werkzeug/bild.js) */
  g.save(); g.globalCompositeOperation = 'screen'; g.lineWidth = 1;
  const stufen = [[], [], [], []], heiss = [];
  let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
  for (let k = 0; k < Math.min(nL, Math.ceil(grenze)); k++) {
    const lg = d.lagenN[k], oben = k >= Math.floor(grenze) - 1 && bis < 1;
    for (const pl of lg.z) {
      if (pl.t === 2) continue;   /* Füllung nur in der Draufsicht */
      const p = pl.p; const pts = [];
      let zs = 0; for (let i = 0; i < p.length; i += 2) { const q = proj(p[i], lg.y, p[i + 1]); pts.push(q[0], q[1]); zs += q[2]; if (q[0] < bx0) bx0 = q[0]; if (q[0] > bx1) bx1 = q[0]; if (q[1] < by0) by0 = q[1]; if (q[1] > by1) by1 = q[1]; }
      zs /= p.length / 2;
      /* Die heiße Lage wird NICHT additiv gemischt: gestapeltes Orange würde zu Bernstein (#FFB84A, Prüfung 18.10., Kl-4) */
      if (oben) { heiss.push(pts); continue; }
      const b = klemme(Math.floor((zs + 0.9) / 1.8 * 3), 0, 2) + (pl.t === 1 ? 1 : 0);
      stufen[Math.min(3, b)].push(pts);
    }
  }
  const FARB = [P(0.18), P(0.36), P(0.6), PH(0.75)];
  stufen.forEach((liste, i) => { g.strokeStyle = FARB[i]; g.beginPath(); for (const pts of liste) { for (let j = 0; j < pts.length; j += 2) j ? g.lineTo(pts[j], pts[j + 1]) : g.moveTo(pts[j], pts[j + 1]); } g.stroke(); });
  if (st.laengs) {
    g.strokeStyle = P(0.12); g.beginPath();
    for (const lg of d.laengsN) for (const pl of lg.z) { const p = pl.p; for (let i = 0; i < p.length; i += 2) { const y = p[i]; if ((y - d.lagenN[0].y) / (d.lagenN[nL - 1].y - d.lagenN[0].y) > bis) break; const q = proj(lg.x, y, p[i + 1]); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); } }
    g.stroke();
  }
  g.restore();
  if (heiss.length) { g.save(); g.strokeStyle = HOT(0.95); g.lineWidth = 1.6; g.beginPath(); for (const pts of heiss) for (let i = 0; i < pts.length; i += 2) i ? g.lineTo(pts[i], pts[i + 1]) : g.moveTo(pts[i], pts[i + 1]); glimm(g, 4, 0.22); g.restore(); }
  st.huelle = bx1 > bx0 ? { x0: bx0, y0: by0, x1: bx1, y1: by1 } : null;
}
/* Draufsicht einer Lage (Druckbett), mit Düsenweg bis zum Anteil u */
function lageZeichnen(g, L, k, u, t, daten) {
  const d = daten || Visier.daten; if (!d) return;
  const lg = d.lagenN[klemme(k, 0, d.lagenN.length - 1)];
  const cx = L.w / 2, cy = L.h / 2, f = Math.min(L.w, L.h) * 0.8;
  /* Bett: Raster 256 mm */
  g.clearRect(0, 0, L.w, L.h);
  const bett = f * (256 / Math.max(...d.mm)) * 0.5;
  g.strokeStyle = P(0.1); g.lineWidth = 1;
  for (let i = -4; i <= 4; i++) { const o = i / 4 * bett; g.beginPath(); g.moveTo(cx + o, cy - bett); g.lineTo(cx + o, cy + bett); g.moveTo(cx - bett, cy + o); g.lineTo(cx + bett, cy + o); g.stroke(); }
  g.strokeStyle = P(0.35); g.strokeRect(cx - bett + 0.5, cy - bett + 0.5, bett * 2, bett * 2);
  /* vorige Lage blass */
  if (k > 0) { const vl = d.lagenN[k - 1]; g.strokeStyle = P(0.2); g.beginPath(); for (const pl of vl.z) { if (pl.t === 2) continue; const p = pl.p; for (let i = 0; i < p.length; i += 2) { const x = cx + p[i] * f, y = cy + p[i + 1] * f; i ? g.lineTo(x, y) : g.moveTo(x, y); } } g.stroke(); }
  /* aktuelle Lage bis u */
  let ges = 0; const st = [];
  for (const pl of lg.z) { const p = pl.p; for (let i = 2; i < p.length; i += 2) { const l = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); st.push([p[i - 2], p[i - 1], p[i], p[i + 1], l, pl.t]); ges += l; } }
  let rest = u * ges, spitze = null;
  g.save(); g.lineCap = 'round';
  for (const s of st) {
    if (rest <= 0) break; const teil = Math.min(1, rest / s[4]); rest -= s[4];
    const x1 = cx + s[0] * f, y1 = cy + s[1] * f, x2 = cx + lerp(s[0], s[2], teil) * f, y2 = cy + lerp(s[1], s[3], teil) * f;
    g.lineWidth = s[5] === 2 ? 1 : 1.6; g.strokeStyle = s[5] === 1 ? PB(0.9) : s[5] === 2 ? P(0.6) : PH(0.85); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    spitze = [x2, y2];
  }
  g.restore();
  if (spitze && u < 1) glut(g, spitze[0], spitze[1], 2.6);
  return spitze;
}
/* Querschnitt bei Höhe h (0…1) als 2D-Kontur mit Wandstärke-Schraffur (Rüstkammer › Schnitt) */
function querschnittZeichnen(g, L, hAnteil, t) {
  const d = Visier.daten; if (!d) return null;
  const k = klemme(Math.round(hAnteil * (d.lagenN.length - 1)), 0, d.lagenN.length - 1), lg = d.lagenN[k];
  const cx = L.w / 2, cy = L.h / 2, f = Math.min(L.w, L.h) * 0.92;
  g.clearRect(0, 0, L.w, L.h);
  raster(g, 0, 0, L.w, L.h, 12, 8, 0.05);
  g.strokeStyle = P(0.25); g.setLineDash([8, 3, 2, 3]); g.beginPath(); g.moveTo(cx, 12); g.lineTo(cx, L.h - 12); g.moveTo(12, cy); g.lineTo(L.w - 12, cy); g.stroke(); g.setLineDash([]);
  let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
  for (const pl of lg.z) {
    const p = pl.p;
    g.save(); g.strokeStyle = pl.t === 1 ? PB(0.95) : PH(0.92); g.lineWidth = Math.max(2, f * 3.2 / (Math.max(...d.mm) * 2) * 2); g.shadowColor = P(0.9); g.shadowBlur = 6; g.lineJoin = 'round';
    g.beginPath(); for (let i = 0; i < p.length; i += 2) { const x = cx + p[i] * f, y = cy - p[i + 1] * f; i ? g.lineTo(x, y) : g.moveTo(x, y); minx = Math.min(minx, x); maxx = Math.max(maxx, x); minz = Math.min(minz, y); maxz = Math.max(maxz, y); } g.stroke(); g.restore();
  }
  if (maxx > minx) {
    const mmPro = (Math.max(...d.mm) * 2) / f;
    masslinie(g, minx, maxz + 22, maxx, maxz + 22, NF1.format((maxx - minx) * mmPro / 2) + ' mm');
  }
  return { k, n: d.lagenN.length };
}

/* ───── Weltkarte als Punktraster (Natural Earth, gemeinfrei; vorab gerastert von Prototyp A) ───── */
let WELT = null;
function weltLaden() { if (WELT) return Promise.resolve(WELT); return fetch('daten/weltpunkte.json').then(r => r.json()).then(w => { w.bits = w.rows.map(hx => { const s = BigInt('0x' + hx).toString(2).padStart(w.w, '0'); return s; }); WELT = w; return w; }).catch(() => null); }


/* ───── Plotter-Blätter: Linienzüge in Blatteinheiten (x 0…ar, y 0…1), gleichmäßig in die Leinwand eingepasst ───── */
function kreisPts(cx, cy, r, a0 = 0, a1 = TAU, n = 48, ry) { const p = []; for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); p.push([cx + Math.cos(a) * r, cy + Math.sin(a) * (ry == null ? r : ry)]); } return p; }
function plotBlatt(L, blatt, nr, etikett) {
  const m = 18;
  const tb = L.h > 260 ? schriftfeldMessen(L, etikett || 'Zeichnung', ['NR. ' + nr, 'MASSSTAB —', 'BLATT 1/1'], L.w - m, L.h - m) : null;
  const bw = L.w - m * 2 - 16, bh = (tb ? tb.y - 10 : L.h - m) - m - 12, k = Math.min(bw / blatt.ar, bh);
  const ox = m + 8 + (bw - blatt.ar * k) / 2, oy = m + 8 + (bh - k) / 2;
  const T = ([x, y]) => [ox + x * k, oy + y * k];
  const S = [{ pts: [[m, m], [L.w - m, m], [L.w - m, L.h - m], [m, L.h - m], [m, m]], typ: 'rahmen' }];
  for (const z of blatt.zuege) {
    if (z.mass) S.push({ typ: 'mass', a: T(z.a), b: T(z.b), t: z.t });
    else if (z.notiz) S.push({ typ: 'notiz', a: T(z.a), b: T(z.b), t: z.t });
    else S.push({ typ: z.typ || 'voll', pts: z.pts.map(T) });
  }
  return entwurfMessen({ S, tb, nr, art: 'blatt', huelle: { x0: ox, y0: oy, x1: ox + blatt.ar * k, y1: oy + k } });
}
const spiegel = (pts, ar) => pts.map(([x, y]) => [ar - x, y]);
const BLAETTER = {
  /* Kappe, Seitenansicht: gerader Schirm, Knopf, Nähte; Kopfschnitt aus der Einpassung (tools/double/tripo_teile.py) */
  kappe: { ar: 1.6, zuege: [
    { pts: kreisPts(0.68, 0.74, 0.32, Math.PI, TAU, 40, 0.5) },
    { pts: [[0.36, 0.74], [1.0, 0.74]] },
    { pts: [[0.98, 0.72], [1.46, 0.77], [1.46, 0.81], [0.98, 0.78]] },
    { pts: kreisPts(0.68, 0.74, 0.15, Math.PI * 1.08, TAU * 0.96, 30, 0.5), typ: 'fein' },
    { pts: kreisPts(0.68, 0.235, 0.022) },
    { pts: kreisPts(0.52, 0.46, 0.012, 0, TAU, 12) }, { pts: kreisPts(0.84, 0.46, 0.012, 0, TAU, 12) },
    { pts: [[0.68, 0.16], [0.68, 0.86]], typ: 'mitte' },
    { pts: [[0.40, 0.66], [0.98, 0.66]], typ: 'strich' },
    { mass: true, a: [0.36, 0.93], b: [1.0, 0.93], t: 'Kopfschnitt 20,0 cm' },
    { notiz: true, a: [1.30, 0.775], b: [1.38, 0.55], t: 'Schirm gerade' },
    { notiz: true, a: [0.40, 0.66], b: [0.16, 0.5], t: 'Band 13°' }
  ] },
  /* Runde Brille, Vorderansicht: Ø 46,0 · Steg 22 · Gesamtbreite 140 (Fotomaße, E-009) */
  brille: { ar: 2.4, zuege: [
    { pts: kreisPts(0.67, 0.55, 0.36) }, { pts: kreisPts(1.73, 0.55, 0.36) },
    { pts: kreisPts(0.67, 0.55, 0.33, 0, TAU, 48), typ: 'fein' }, { pts: kreisPts(1.73, 0.55, 0.33, 0, TAU, 48), typ: 'fein' },
    { pts: kreisPts(1.2, 0.5, 0.17, Math.PI * 1.08, Math.PI * 1.92, 20) },
    { pts: [[0.31, 0.47], [0.1, 0.42]] }, { pts: [[2.09, 0.47], [2.3, 0.42]] },
    { pts: kreisPts(1.04, 0.7, 0.035, 0, TAU, 14) }, { pts: kreisPts(1.36, 0.7, 0.035, 0, TAU, 14) },
    { pts: [[1.55, 0.36], [1.68, 0.29]], typ: 'brokat' },
    { pts: [[1.2, 0.12], [1.2, 0.98]], typ: 'mitte' },
    { mass: true, a: [0.31, 1.0], b: [1.03, 1.0], t: 'Ø 46,0' },
    { mass: true, a: [1.03, 0.14], b: [1.37, 0.14], t: '22' },
    { mass: true, a: [0.1, 0.03], b: [2.3, 0.03], t: '140' }
  ] },
  /* Brokat-Sakko, Vorderansicht; Muster als Schraffur, Farben gemessen (FW-01) */
  sakko: { ar: 1.0, zuege: [
    { pts: [[0.40, 0.08], [0.18, 0.15], [0.12, 0.28], [0.11, 0.92], [0.48, 0.95], [0.50, 0.55]] },
    { pts: spiegel([[0.40, 0.08], [0.18, 0.15], [0.12, 0.28], [0.11, 0.92], [0.48, 0.95], [0.50, 0.55]], 1) },
    { pts: [[0.40, 0.08], [0.36, 0.19], [0.30, 0.21], [0.41, 0.31], [0.50, 0.55]] },
    { pts: spiegel([[0.40, 0.08], [0.36, 0.19], [0.30, 0.21], [0.41, 0.31], [0.50, 0.55]], 1) },
    { pts: [[0.40, 0.08], [0.5, 0.05], [0.60, 0.08]], typ: 'fein' },
    { pts: [[0.20, 0.33], [0.21, 0.9]], typ: 'fein' }, { pts: [[0.80, 0.33], [0.79, 0.9]], typ: 'fein' },
    { pts: [[0.24, 0.70], [0.40, 0.70]] }, { pts: [[0.60, 0.70], [0.76, 0.70]] }, { pts: [[0.63, 0.41], [0.75, 0.40]] },
    { pts: kreisPts(0.5, 0.63, 0.014, 0, TAU, 12) }, { pts: kreisPts(0.5, 0.74, 0.014, 0, TAU, 12) },
    ...[0, 1, 2, 3, 4, 5].map(i => ({ pts: [[0.22 + i * 0.04, 0.6], [0.30 + i * 0.04, 0.44]], typ: 'schraffur' })),
    ...[0, 1, 2, 3, 4, 5].map(i => ({ pts: [[0.58 + i * 0.03, 0.62], [0.66 + i * 0.03, 0.46]], typ: 'schraffur' })),
    { notiz: true, a: [0.31, 0.52], b: [0.02, 0.4], t: 'Brokat FW-01' },
    { notiz: true, a: [0.5, 0.63], b: [0.9, 0.98], t: 'Grund #5F190A' }
  ] },
  /* Mandalorianer-Helm, Vorderansicht: Fan-Arbeit von Felix, Rekonstruktion nach Fotos (E-011) */
  ruestung: { ar: 1.1, zuege: [
    { pts: kreisPts(0.55, 0.42, 0.3, Math.PI, TAU, 36) },
    { pts: [[0.25, 0.42], [0.25, 0.7], [0.29, 0.8], [0.35, 0.86], [0.45, 0.88], [0.65, 0.88], [0.75, 0.86], [0.81, 0.8], [0.85, 0.7], [0.85, 0.42]] },
    { pts: [[0.32, 0.45], [0.78, 0.45], [0.78, 0.53], [0.605, 0.53], [0.605, 0.8], [0.495, 0.8], [0.495, 0.53], [0.32, 0.53], [0.32, 0.45]], typ: 'brokat' },
    { pts: kreisPts(0.22, 0.6, 0.05) }, { pts: kreisPts(0.88, 0.6, 0.05) },
    { pts: [[0.9, 0.56], [0.93, 0.3], [0.96, 0.27]] },
    { pts: kreisPts(0.55, 0.42, 0.24, Math.PI * 1.15, Math.PI * 1.85, 24), typ: 'fein' },
    { pts: [[0.55, 0.08], [0.55, 0.95]], typ: 'mitte' },
    { notiz: true, a: [0.7, 0.49], b: [1.0, 0.18], t: 'Visier' },
    { notiz: true, a: [0.3, 0.82], b: [0.04, 0.95], t: 'Maße folgen' }
  ] },
};

/* ───── Beschriftungen ohne Überlappung (Prüfung 18.10.: K-1 Konfigurator, Befund 14 Karten)
   · zuerst Lagen dicht am Anker; sonst eine Spalte am Bühnenrand mit Hinweislinie zum Anker
   · nie über `belegt` (Sperrflächen, z. B. die Hülle des Modells) und nie über ein anderes Etikett
   · ohne Platz die Kurzform (m.kurz, z. B. „A2“), ohne Platz auch dafür gar nichts: dann trägt die Legende im DOM den Text
   · jedes Etikett wird mit Anker an das Prüfwerkzeug gemeldet (L.melde) ───── */
function beschriften(g, L, marken, belegt = [], opt = {}) {
  const out = [], fs = SG(11), zh = fs + 3;
  const schneidet = (r, o) => r.x < o.x + o.w && r.x + r.w > o.x && r.y < o.y + o.h && r.y + r.h > o.y;
  const frei = r => r.x >= 4 && r.y >= 4 && r.x + r.w <= L.w - 4 && r.y + r.h <= L.h - 4 && !belegt.some(o => schneidet(r, o)) && !out.some(o => schneidet(r, o));
  const form = (m, kurz) => {
    const t = kurz ? m.kurz : m.text; g.font = m.font || `700 ${fs}px ${SCHRIFT.werk}`; let w = g.measureText(t).width;
    const sub = kurz || opt.ohneSub ? null : m.sub; if (sub) { g.font = `${fs}px ${SCHRIFT.mono}`; w = Math.max(w, g.measureText(sub).width); }
    return { t, sub, w: Math.ceil(w) + 4, h: sub ? zh * 2 : zh };
  };
  for (const m of marken) {
    let wahl = null, linie = false, f = null;
    for (const kurz of m.kurz && m.kurz !== m.text ? [false, true] : [false]) {
      f = form(m, kurz); const { w, h: hh } = f, d = m.abstand || 9;
      let nah = m.lagen || [[d, -hh - 2], [d, 6], [-d - w, -hh - 2], [-d - w, 6], [-w / 2, -hh - 10], [-w / 2, 10], [d, -hh / 2], [-d - w, -hh / 2]];
      /* opt.weg (Karten): zuerst die Lagen, die vom nächsten Nachbaranker wegzeigen; so steht „Flat Rock“ links von seinem Marker
         und „New York“ rechts von seinem, nie zwischen beiden (Prüfung 18.10., Befund 14: Etiketten den Rauten vertauscht zugeordnet) */
      if (opt.weg && !m.lagen) {
        let nb = null, nd = 1e9; for (const o of marken) { if (o === m) continue; const dd = Math.hypot(o.x - m.x, o.y - m.y); if (dd < nd) { nd = dd; nb = o; } }
        if (nb && nd < 160) { const vx = (m.x - nb.x) / (nd || 1), vy = (m.y - nb.y) / (nd || 1); nah = nah.map(q => [q, (q[0] + w / 2) * vx + (q[1] + hh / 2) * vy]).sort((a, b) => b[1] - a[1]).map(q => q[0]); }
      }
      for (const [dx, dy] of nah) { const r = { x: m.x + dx, y: m.y + dy, w, h: hh }; if (frei(r)) { wahl = r; break; } }
      if (!wahl && opt.spalte !== false) {
        const seiten = m.x > L.w / 2 ? [L.w - 6 - w, 6] : [6, L.w - 6 - w];
        for (const x of seiten) { for (let k = 0; k < 60 && !wahl; k++) { const y = Math.round(klemme(m.y - hh / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (zh / 2 + 1), 4, L.h - hh - 4)); const r = { x, y, w, h: hh }; if (frei(r)) wahl = r; } if (wahl) break; }
        if (wahl) linie = true;
      }
      if (wahl) break;
    }
    if (!wahl) continue;
    out.push(wahl);
    const px = klemme(m.x, wahl.x, wahl.x + wahl.w), py = klemme(m.y, wahl.y, wahl.y + wahl.h);
    if (linie || Math.hypot(px - m.x, py - m.y) > 16) { linie = true; g.save(); g.strokeStyle = P(0.45); g.lineWidth = 1; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(m.x, m.y); g.lineTo(px, py); g.stroke(); g.restore(); }
    g.textAlign = 'left';
    if (m.hinterlegt !== false) { g.fillStyle = 'rgba(13,6,5,.78)'; g.fillRect(wahl.x - 2, wahl.y - 1, wahl.w + 2, wahl.h + 2); }
    g.font = m.font || `700 ${fs}px ${SCHRIFT.werk}`; g.fillStyle = m.farbe || P(0.85); g.fillText(f.t, wahl.x + 2, wahl.y + zh - 3);
    if (f.sub) { g.font = `${fs}px ${SCHRIFT.mono}`; g.fillStyle = m.subFarbe || P(0.72); g.fillText(f.sub, wahl.x + 2, wahl.y + zh * 2 - 3); }
    if (L.melde) L.melde('etiketten', { x0: wahl.x, y0: wahl.y, x1: wahl.x + wahl.w, y1: wahl.y + wahl.h, ax: m.x, ay: m.y, linie, t: f.t });
  }
  for (const b of belegt) if (L.melde && b.sperr !== false) L.melde('sperr', { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h, t: b.t || 'Sperrfläche' });
  return out;
}
/* ───────── Gehäuse: Lampen, Walzenzählwerk, eingebauter Empfänger, Profilinstrumente, Daumenrad, Schutzklappe 0001 (am Reiterband) ─────────
   Gehäuse-Bewegung kostet keine Schirmfläche: sie lebt im Rahmen. Die Wange trägt den Empfänger wie eine Werkbank-Konsole mit
   eingebautem Röhrenradio: Netztaste und vier mechanisch verriegelte Stationstasten (eine rastet ein, die vorige springt heraus),
   darüber eine Bandskala, darunter zwei Profilinstrumente. Sie ist KEINE zweite Navigation (Prüfung 18.10., W-4).
   Kein Drehwahlschalter und keine Rundinstrumente neben dem Schirm (Klon-Checkliste K8). */

/* ───── Empfänger: ein Zustand für Wange, Haube und das Empfänger-Blatt. Das Radio ist eine Hardware-Funktion des Geräts,
   kein Register mehr (Prüfung 18.10., W-1: keine Bildschirmfolge STAT → INV → MAP → RADIO). ───── */
const Empfaenger = (() => {
  const S = D.sender, offen = S.filter(s => !s.geheim);
  const fz = new Feder(speicher.lesen('freq', 11.2), 110, 16); fz.ziel = fz.x;
  let zuletzt = null, lauf = null, stark = 0, aktuell = null; const hoerer = new Set();
  const VERH = { swing: [3, 2], nacht: [6, 5], film: [4, 3], club: [5, 4], foxwerk: [3, 2] };
  const naechster = f => { let best = null, d = 1e9; S.forEach(s => { const dd = Math.abs(s.f - f); if (dd < d) { d = dd; best = s; } }); return { s: best, d }; };
  function stand() {
    const { s, d } = naechster(fz.x), st = klemme(1 - d / 0.6, 0, 1);
    const empf = st > 0.2 && (!s.geheim || d < 0.25);
    aktuell = empf ? Object.assign({ verh: VERH[s.prog] }, s) : null; stark = st;
    if (Radio.laeuft) { if (s !== zuletzt && st > 0.2) { Radio.start(s); zuletzt = s; } Radio.verstimmung(1 - st); }
    if (s.geheim && d < 0.12 && !speicher.lesen('fund2711', false)) { speicher.schreiben('fund2711', true); Klang.spiel('ok'); ansage('Geheimsender gefunden: Radio Foxwerk auf 27,11 Megahertz, seinem Geburtstag.'); }
    hoerer.forEach(f => { try { f(); } catch (e) { /* Anzeige ist Zugabe */ } });
    return st;
  }
  function wecken() { if (lauf) return; lauf = jeBild(dt => { const b = fz.schritt(dt); stand(); if (!b) { lauf(); lauf = null; } }); }
  function setzeF(f, sofort) { fz.ziel = klemme(f, 0.2, 29.8); speicher.schreiben('freq', fz.ziel); if (sofort || ruhig) fz.setze(fz.ziel); wecken(); stand(); }
  function tonAn() { if (!Klang.an) { Klang.setAn(true); const k = $('#kipp-ton'); if (k) k.setAttribute('aria-pressed', 'true'); } }
  function netz(an) {
    if (an === undefined) an = !Radio.laeuft;
    if (an) { tonAn(); const { s } = naechster(fz.x); Radio.start(s); zuletzt = s; Klang.spiel('netz'); }
    else { Radio.stop(); zuletzt = null; }
    stand(); ansage(an ? 'Empfänger an: ' + (aktuell ? aktuell.name : 'Rauschen') : 'Empfänger aus');
  }
  /* Stationstaste: rastet ein, die Nadel fährt zum Sender; eine gedrückte Stationstaste schaltet den Empfänger ein (wie am Röhrenradio) */
  function station(id) { const s = S.find(x => x.id === id); if (!s) return; Klang.spiel('rast'); setzeF(s.f); if (!Radio.laeuft) netz(true); else ansage(s.name + ', ' + NF2.format(s.f) + ' Megahertz'); }
  return {
    S, offen, fz, naechster, setzeF, netz, station, stand, wecken,
    get f() { return fz.x; }, get ziel() { return fz.ziel; }, get stark() { return stark; }, get aktuell() { return aktuell; },
    hoere(f) { hoerer.add(f); return () => hoerer.delete(f); },
    oeffnen: () => {}   /* wird in 16_funk.js gesetzt (Empfänger-Blatt) */
  };
})();
const Geraet = (() => {
  const G = { duese: new Feder(0, 60, 9), pegel: new Feder(0, 120, 14), riefe: new Feder(0, 160, 20), nadel: new Feder(24, 240, 22) };

  /* Lampen */
  function lampe(name, an, art) {
    const el = $(`.lampe[data-lampe="${name}"]`); if (!el) return;
    el.classList.toggle('an', !!an);
    if (art === 'blink') el.classList.add('blinkt'); else el.classList.remove('blinkt');
    if (art === 'puls') { el.classList.remove('puls'); void el.offsetWidth; el.classList.add('puls'); }
  }
  /* Kontrollleuchte 0001: glimmt, bis die Widmung einmal gesehen wurde; danach dauerhaft an (Idee B) */
  function kontrolle() { const gesehen = speicher.lesen('widmung', false); const el = $('.lampe[data-lampe="0001"]'); if (!el) return; el.classList.toggle('an', gesehen); el.classList.toggle('glimmt', !gesehen); }

  /* Walzenzählwerk: Sekunden seit dem 27.11.1995, mit echtem Übertrag */
  const walzen = [];
  function zaehlwerkBauen() {
    const host = $('#zw-walzen'); if (!host) return;
    const n = 10;
    for (let i = 0; i < n; i++) {
      const w = h('span.walze' + (i === n - 1 ? '.rot' : '') + ((n - i) % 3 === 0 && i ? '.lu' : ''));
      const band = h('span'); for (let d = 0; d <= 10; d++) band.append(h('i', { style: { fontStyle: 'normal' } }, String(d % 10)));
      w.append(band); host.append(w); walzen.push({ band, pos: 0 });
    }
  }
  function zaehlwerk(ms) {
    if (!walzen.length) return;
    const s = (ms - GEBURT) / 1000, n = walzen.length;
    let rest = s;
    for (let i = n - 1; i >= 0; i--) {
      const stelle = Math.pow(10, n - 1 - i);
      const wert = Math.floor(rest / stelle) % 10;
      let pos = wert;
      if (i === n - 1) pos = (s % 10);                    /* letzte Walze läuft stetig */
      else { const unten = s % stelle; const schwelle = stelle - 1; if (unten > schwelle) pos = wert + (unten - schwelle); }   /* Übertrag in der letzten Sekunde */
      const w = walzen[i];
      if (Math.abs(w.pos - pos) > 0.001) { w.pos = pos; w.band.style.transform = `translateY(${-pos * 21}px)`; }
    }
  }

  /* Empfänger-Tasten: Netz, vier Stationstasten (verriegelt), Skala öffnet das Empfänger-Blatt */
  let Lband = null;
  function tastenBauen() {
    const host = $('#tasten'); if (!host) return;
    const netzT = h('button.taste.netz', { type: 'button', 'aria-pressed': 'false', 'data-taste': 'netz' }, h('i.taste-licht', { 'aria-hidden': 'true' }), h('b', { 'aria-hidden': 'true' }, '⏻'), h('span', 'Netz'));
    netzT.addEventListener('click', () => Empfaenger.netz());
    host.append(netzT);
    Empfaenger.offen.forEach(s => {
      const t = h('button.taste', { type: 'button', 'aria-pressed': 'false', 'data-sender': s.id, 'aria-label': s.name + ', ' + NF2.format(s.f) + ' Megahertz' }, h('i.taste-licht', { 'aria-hidden': 'true' }), h('b', { 'aria-hidden': 'true' }, NF1.format(s.f).replace(',0', '')), h('span', { 'aria-hidden': 'true' }, s.taste));
      t.addEventListener('click', () => Empfaenger.station(s.id));
      host.append(t);
    });
    const skala = h('button.taste.taste-skala', { type: 'button', 'aria-haspopup': 'dialog', 'data-taste': 'skala', 'aria-label': 'Empfänger öffnen: Skala, Abstimmauge, Klangbild' }, h('i.taste-licht', { 'aria-hidden': 'true' }), h('b', { 'aria-hidden': 'true' }, '↗'), h('span', { 'aria-hidden': 'true' }, 'Skala'));
    skala.addEventListener('click', () => Empfaenger.oeffnen(skala));
    host.append(skala);
    const band = $('#empf-band');
    if (band) {
      const fr = h('b.empf-freq'); band.after(fr);
      Lband = new Leinwand(band, { zeichne: (g, L) => {
        g.clearRect(0, 0, L.w, L.h);
        const x0 = 6, x1 = L.w - 6, y = L.h - 6, X = v => x0 + v / 30 * (x1 - x0);
        g.fillStyle = '#060303'; g.fillRect(0, 0, L.w, L.h); g.strokeStyle = P(0.32); g.strokeRect(0.5, 0.5, L.w - 1, L.h - 1);
        g.strokeStyle = P(0.6); g.beginPath(); for (let v = 0; v <= 30; v += 2.5) { const x = Math.round(X(v)) + 0.5, l = v % 10 === 0 ? 8 : 4; g.moveTo(x, y); g.lineTo(x, y - l); } g.stroke();
        g.fillStyle = PB(0.85); Empfaenger.offen.forEach(s => g.fillRect(Math.round(X(s.f)) - 1, 4, 2, 5));
        const nx = X(Empfaenger.f); g.save(); g.strokeStyle = HOT(1); g.lineWidth = 1.5; g.beginPath(); g.moveTo(nx, 3); g.lineTo(nx, L.h - 3); glimm(g, 3, 0.25); g.restore();
      } });
    }
    const zeige = () => {
      const an = Radio.laeuft, a = Empfaenger.aktuell;
      netzT.setAttribute('aria-pressed', an ? 'true' : 'false'); netzT.classList.toggle('an', an);
      $$('#tasten .taste[data-sender]').forEach(t => { const ein = !!a && a.id === t.dataset.sender; t.setAttribute('aria-pressed', ein ? 'true' : 'false'); t.classList.toggle('an', ein); });
      const fr = $('.empf-freq'); if (fr) fr.textContent = NF2.format(Empfaenger.f) + ' MHz' + (an ? '' : ' · aus');
      if (Lband) Lband.neu();
      const he = $('#taste-empfang'); if (he) he.classList.toggle('an', an);
    };
    Empfaenger.hoere(zeige); Empfaenger.stand();
  }
  function wahl(i) { klappe(i >= 7); }
  /* Schutzklappe 0001: sitzt seit der Abnahme-Runde 2 auf dem Reiter „Erste Schicht“ ganz rechts im Reiterband (Konzept §1: „Ganz rechts,
     hinter einer Schutzklappe, liegt die Taste 0001“). Vorher gab es die Widmung zweimal, als Reiter und als Klappe an der Wange
     (Prüfung Eigenständigkeit, Befund 10). Sie klappt beim Ansteuern hoch und bleibt offen, sobald die Widmung einmal lief. */
  function klappe(offen) { const k = $('#tab-erste-schicht'); if (k) k.classList.toggle('klappe-offen', !!offen || !!speicher.lesen('widmung', false)); }

  /* Profilinstrumente der Wange */
  let Ld = null, Lp = null;
  function instrumenteBauen() {
    const d = $('#instr-duese'), p = $('#instr-pegel');
    if (d) Ld = new Leinwand(d, { zeichne: (g, L) => profil(g, L, G.duese.x, 0, 300, { rot: 260, teile: 6, ziffern: [0, 150, 300] }) });
    if (p) Lp = new Leinwand(p, { zeichne: (g, L) => profil(g, L, G.pegel.x, -30, 6, { rot: 0, teile: 6, ziffern: [-30, -12, 6] }) });
  }

  /* Daumenrad (Handy): acht beschriftete Rasten, Riefen drehen mit Feder, Nadel gleitet */
  function radBauen(geh) {
    const host = $('#rad-tasten'); if (!host) return;
    D.reiter.forEach((r, i) => {
      const b = h('button.rad-taste' + (r.id === 'erste-schicht' ? '.r-schicht' : ''), { type: 'button', 'data-ziel': r.id, 'aria-label': r.name }, glyph(r.glyph), h('span', { 'aria-hidden': 'true' }, r.kurz));
      b.addEventListener('click', () => geh(r.id));
      host.append(b);
    });
    /* Ziehen über das Rad = Rasten weiterschalten */
    const rad = $('#daumenrad'); let start = null;
    rad.addEventListener('pointerdown', e => { if (e.target.closest('.rad-taste') && e.pointerType !== 'touch') return; start = { x: e.clientX, i: radIndex, moved: false }; });
    rad.addEventListener('pointermove', e => {
      if (!start) return; const dx = e.clientX - start.x;
      if (Math.abs(dx) > 8) start.moved = true;
      G.riefe.ziel = -radIndex * 40 + dx; laufGeh();
      const schritt = Math.round(-dx / 46), i = klemme(start.i + schritt, 0, D.reiter.length - 1);
      if (i !== start.letzt) { start.letzt = i; if (start.moved) { Klang.spiel('rast'); nadelAuf(i); } }
    });
    const los = e => { if (!start) return; const s = start; start = null; if (s.moved && s.letzt != null && s.letzt !== s.i) { geh(D.reiter[s.letzt].id); } else { G.riefe.ziel = -radIndex * 40; laufGeh(); } };
    rad.addEventListener('pointerup', los); rad.addEventListener('pointercancel', los);
  }
  let radIndex = 0;
  function nadelAuf(i) { const t = $$('.rad-taste')[i]; const host = $('#daumenrad'); if (!t || !host) return; const r = t.getBoundingClientRect(), rh = host.getBoundingClientRect(); G.nadel.ziel = r.left - rh.left + r.width / 2; laufGeh(); }
  function rad(i) {
    radIndex = i;
    $$('.rad-taste').forEach((b, k) => { if (k === i) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    G.riefe.ziel = -i * 40; nadelAuf(i);
  }

  /* Eine Gehäuse-Schleife für Federn; schläft, wenn alles ruht */
  let geh = null;
  function laufGeh() {
    if (geh) return;
    geh = jeBild(dt => {
      let bewegt = false;
      if (G.riefe.schritt(dt)) bewegt = true; const rf = $('#rad-riefen'); if (rf) rf.style.setProperty('--riefe', G.riefe.x.toFixed(1) + 'px');
      if (G.nadel.schritt(dt)) bewegt = true; const nd = $('#rad-nadel'); if (nd) nd.style.setProperty('--nx', G.nadel.x.toFixed(1) + 'px');
      if (!bewegt) { geh(); geh = null; }
    });
  }
  /* Instrumente: Düse rauscht leicht um den Sollwert, Pegel folgt dem Ton */
  let solldue = 215;
  function instrumenteLauf() {
    let t = 0;
    jeBild(dt => {
      t += dt;
      if (Math.floor(t / 66) !== Math.floor((t - dt) / 66)) {   /* ~15 Hz genügen für Zeiger */
        G.duese.ziel = solldue + Math.sin(t / 900) * 1.4 + Math.sin(t / 233) * 0.6;
        const p = Klang.pegel(); G.pegel.ziel = p > 0.0005 ? klemme(20 * Math.log10(p) + 6, -30, 6) : -30;
      }
      const a = G.duese.schritt(dt), b = G.pegel.schritt(dt);
      if ((a || Math.floor(t / 66) !== Math.floor((t - dt) / 66)) && Ld) Ld.neu();
      if ((b || Klang.an) && Lp) Lp.neu();
      zaehlwerk(Date.now());
      const de = $('#ml-duese'); if (de && Math.floor(t / 500) !== Math.floor((t - dt) / 500)) de.textContent = Math.round(G.duese.x) + ' °C';
    });
  }

  /* Selbsttest: Zeiger schlagen voll aus und federn zurück (Muscle-Car-Zündung), Lampen und Tasten laufen einmal durch */
  async function selbsttest() {
    Klang.spiel('zuendung');
    const lampen = ['netz', 'druck', 'funk', 'kiste', '0001'];
    lampen.forEach((l, i) => setTimeout(() => lampe(l, true, 'puls'), 90 * i));
    $$('#tasten .taste').forEach((t, i) => setTimeout(() => { t.classList.add('lauf'); setTimeout(() => t.classList.remove('lauf'), 160); }, 60 * i));   /* die Tasten des Empfängers laufen einmal durch */
    G.duese.ziel = 300; G.pegel.ziel = 6;
    await warte(520);
    G.duese.ziel = solldue; G.pegel.ziel = -30;
    await warte(380);
    ['druck', 'funk', 'kiste'].forEach(l => lampe(l, false)); kontrolle();
    lampe('kiste', Kiste.anzahl() > 0);
  }
  return {
    lampe, kontrolle, wahl, rad, selbsttest, klappe,
    bauen(gehZu) {
      zaehlwerkBauen(); tastenBauen(); instrumenteBauen(); radBauen(gehZu); kontrolle();
      instrumenteLauf();
      window.addEventListener('resize', () => rad(radIndex));
    },
    solltemp(v) { solldue = v; }
  };
})();
/* ───────── Oberfläche: Router mit Verlauf (pushState), Reiter mit Schieber, Register, Druck-Wischer, Messleiste ───────── */
const ANSICHTEN = {};              /* 'reiter' oder 'reiter/unter' → (seite, B, ctx) */
const UI = { reiter: null, unter: null, punkt: null, param: null, seite: null, B: null, wischt: null, letzteUnter: {} };

function pfad(r, u, p) { return [r, u, p].filter(Boolean).join('/'); }
/* Kurz- und Altrouten: #funk → #funkraum, #schicht → #erste-schicht, #werkstatt/<exponat> → #werkstatt/exponate/<exponat> */
const ALIAS = { funk: 'funkraum', schicht: 'erste-schicht', '0001': 'erste-schicht', widmung: 'erste-schicht', karte: 'hangar', shop: 'depot' };
/* Alte Register-Namen bleiben als Aliase gültig (K1/K2 vom 17.10., Markenzeichen vom 18.10.) */
const ALIAS_UNTER = { werkstoff: 'stammblatt', koennen: 'nachweise', ausruestung: 'markenzeichen' };
/* Geschenkschicht: #fuer-felix=<wörter> (Gesamtkonzept §3.9). Der Schlüssel wird nie im Verlauf stehen gelassen. */
const geschenkRoute = hash => /^#?fuer-felix=/.test(String(hash || ''));
/* Blatt-Routen öffnen ein Blatt über der aktuellen Ansicht: Typenschild (#typenschild, #impressum, #datenschutz, Altroute #abspann)
   und der Empfänger (#empfaenger, Altrouten #radio und #funkraum/radio: das Radio ist seit 18.10. eine Hardware-Funktion) */
const BLATT_ROUTEN = { typenschild: 'typenschild', impressum: 'typenschild', datenschutz: 'typenschild', abspann: 'typenschild', empfaenger: 'empfaenger', radio: 'empfaenger' };
function blattArt(hash) {
  const roh = String(hash || '').replace(/^#/, '').toLowerCase(), t = roh.split(/[/?]/);
  if ((t[0] === 'funkraum' || t[0] === 'funk') && t[1] === 'radio') return 'empfaenger';
  return BLATT_ROUTEN[t[0]] || null;
}
const blattRoute = hash => !!blattArt(hash);
/* Gültige Punkte je Register: ungültige fallen aus der Adresse (Prüfung 18.10.: #felix/gibtsnicht blieb stehen) */
const PUNKT_IDS = {
  'felix/nachweise': () => D.nachweise.map(x => x.id), 'felix/markenzeichen': () => D.markenzeichen.map(x => x.id),
  'werkstatt/exponate': () => D.exponate.map(x => x.id), 'depot/inventar': () => D.artikel.map(x => x.id), 'hangar/fernfahrt': () => D.ziele.map(x => x.id)
};
function parse(hash) {
  /* Parameter im Hash (#ruestkammer/konfigurator?c=…) gehören nicht zum Pfad, werden aber an die Ansicht gereicht (ctx.q) */
  const roh = String(hash || '').replace(/^#/, ''), qi = roh.indexOf('?');
  const q = new URLSearchParams(qi < 0 ? '' : roh.slice(qi + 1));
  const teile = (qi < 0 ? roh : roh.slice(0, qi)).split('/').filter(Boolean).map(x => { try { return decodeURIComponent(x).toLowerCase(); } catch (e) { return x.toLowerCase(); } });
  if (teile[0] && ALIAS[teile[0]]) teile[0] = ALIAS[teile[0]];
  if (teile[1] && ALIAS_UNTER[teile[1]]) teile[1] = ALIAS_UNTER[teile[1]];
  if (teile[0] && REITER[teile[0]] && teile[1] && !REITER[teile[0]].unter.some(x => x.id === teile[1]) && REITER[teile[0]].unter.length) teile.splice(1, 0, REITER[teile[0]].unter[0].id);
  let r = REITER[teile[0]] ? teile[0] : 'tor';
  const def = REITER[r];
  let u = teile[1] && def.unter.some(x => x.id === teile[1]) ? teile[1] : null;
  if (!u && def.unter.length) u = UI.letzteUnter[r] || def.unter[0].id;
  let p = u ? (teile[2] || null) : null;
  const ids = PUNKT_IDS[pfad(r, u)];
  if (p && (!ids || !ids().includes(p))) p = null;
  return { r, u, p, q: [...q.keys()].length ? q : null };
}
const hashMit = (z, q) => '#' + pfad(z.r, z.u, z.p) + (q ? '?' + q.toString() : '');

/* ───── Reiterband ───── */
const schieber = { x: new Feder(0, 300, 26), w: new Feder(60, 300, 26), lauf: null };
function reiterBauen() {
  const nav = $('#reiter');
  D.reiter.forEach((r, i) => {
    const schicht = r.id === 'erste-schicht';
    /* Erste Schicht: die Taste 0001 liegt hinter der roten Schutzklappe (eine Instanz, Befund 10); der Name nennt beides, was man sieht */
    const b = h('button.reiter-tab' + (schicht ? '.r-schicht' : ''), { type: 'button', role: 'tab', id: 'tab-' + r.id, 'aria-selected': 'false', 'aria-controls': 'ansicht', tabindex: '-1', 'data-ziel': r.id, 'aria-label': schicht ? 'Erste Schicht 0001 · Widmung' : null },
      glyph(r.glyph), h('b.lang', r.name), h('b.kurz', { 'aria-hidden': 'true' }, r.kurz), h('sup', r.nr),
      schicht ? h('i.reiter-klappe', { 'aria-hidden': 'true' }, h('span.rk-nr', '0001'), h('span.rk-text', 'Widmung')) : null);
    if (schicht && speicher.lesen('widmung', false)) b.classList.add('klappe-offen');
    b.addEventListener('click', () => { if (schicht && !b.classList.contains('klappe-offen')) Klang.spiel('klappe'); gehZu(r.id); });
    nav.append(b);
  });
  rovingTabs(nav, '.reiter-tab', b => gehZu(b.dataset.ziel));
  $('#ansicht').setAttribute('role', 'tabpanel');
}
/* Ein Tab-Stopp je Leiste, Pfeiltasten wechseln innerhalb (aus A) */
function rovingTabs(leiste, sel, aktiviere) {
  leiste.addEventListener('keydown', e => {
    const tabs = $$(sel, leiste); const i = tabs.indexOf(document.activeElement); if (i < 0) return;
    let j = null;
    if (e.key === 'ArrowRight') j = (i + 1) % tabs.length; else if (e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = tabs.length - 1;
    if (j == null) return;
    e.preventDefault(); e.stopPropagation(); tabs[j].focus(); aktiviere(tabs[j]);
  });
}
function schieberSetzen(sofort) {
  const t = $('#tab-' + UI.reiter), nav = $('#reiter'); if (!t || !nav || !t.offsetWidth) return;
  const x = t.offsetLeft + 8, w = t.offsetWidth - 16;
  schieber.x.ziel = x; schieber.w.ziel = w;
  if (sofort) { schieber.x.setze(x); schieber.w.setze(w); }
  if (!schieber.lauf) schieber.lauf = jeBild(dt => {
    const a = schieber.x.schritt(dt), b = schieber.w.schritt(dt);
    const el = $('#reiter-schieber'); el.style.transform = `translateX(${schieber.x.x.toFixed(1)}px)`; el.style.width = schieber.w.x.toFixed(1) + 'px';
    if (!a && !b) { schieber.lauf(); schieber.lauf = null; }
  });
}
let unterFuer = null;
function unterBauen() {
  const host = $('#unter'), def = REITER[UI.reiter];
  const blattnr = $('#blattnr');
  /* Blattnummer statt Brotkrumen (Prüfung 18.10., Befund 9/10): Reiter.Register, wie auf einer Werkzeichnung */
  if (blattnr) { const i = def.unter.findIndex(u => u.id === UI.unter); blattnr.textContent = ''; blattnr.append(...[h('span', 'Blatt'), h('b', def.nr + (def.unter.length ? '.' + (i + 1) : '')), def.unter.length ? h('span', 'von ' + def.unter.length) : null].filter(Boolean)); }
  /* Handy: mit Registern trägt der Kopf nur Glyphe und Nummer, die Register bekommen die Breite (Prüfung 18.10., W-5) */
  const hk = $('#handy-kopf'); if (hk) hk.classList.toggle('mit-unter', def.unter.length > 0);
  /* Gleicher Reiter: nur Zustand setzen, nicht neu bauen (der Tastaturfokus bleibt auf dem Register, Prüfung 18.10., W-1) */
  if (unterFuer === UI.reiter && host.children.length) {
    $$('.unter-tab', host).forEach(b => { const an = b.dataset.ziel === pfad(def.id, UI.unter); b.setAttribute('aria-selected', an ? 'true' : 'false'); b.tabIndex = an ? 0 : -1; });
  } else {
    unterFuer = UI.reiter; host.textContent = '';
    def.unter.forEach((u, i) => {
      const an = u.id === UI.unter;
      const b = h('button.unter-tab', { type: 'button', role: 'tab', id: 'utab-' + u.id, 'aria-selected': an ? 'true' : 'false', tabindex: an ? '0' : '-1', 'data-ziel': pfad(def.id, u.id), 'aria-controls': 'ansicht' }, h('i', pad(i + 1)), u.name);
      b.addEventListener('click', () => gehZu(pfad(def.id, u.id)));
      host.append(b);
    });
    /* Eine leere Registerleiste ist keine Tab-Liste (Tor, Erste Schicht) */
    if (def.unter.length) { host.setAttribute('role', 'tablist'); host.setAttribute('aria-label', 'Register'); } else { host.removeAttribute('role'); host.removeAttribute('aria-label'); }
    if (!host.dataset.roving) { host.dataset.roving = '1'; rovingTabs(host, '.unter-tab', b => gehZu(b.dataset.ziel)); }
  }
  /* Handy: aktives Register in Sicht rollen, Ausblendkante nur, solange rechts noch etwas kommt */
  requestAnimationFrame(() => {
    const an = $('.unter-tab[aria-selected="true"]', host); if (!an) return;
    const r = an.offsetLeft + an.offsetWidth - host.clientWidth + 40; if (r > 0) host.scrollLeft = r; else if (an.offsetLeft < host.scrollLeft) host.scrollLeft = 0;
    const kante = () => { host.classList.toggle('am-ende', host.scrollLeft + host.clientWidth >= host.scrollWidth - 4); host.classList.toggle('am-anfang', host.scrollLeft <= 4); };
    kante(); host.onscroll = kante;
  });
}

/* ───── Navigieren ───── */
function gehZu(ziel, opt = {}) {
  const neu = parse('#' + ziel);
  const altR = UI.reiter, altU = UI.unter;
  const gleicheSeite = neu.r === altR && neu.u === altU;
  if (gleicheSeite && neu.p === UI.punkt && UI.seite && !neu.q) return;
  if (opt.push !== false) { try { history.pushState({ fw: 1 }, '', hashMit(neu, neu.q)); } catch (e) { /* file:// ohne Verlauf */ } }
  if (gleicheSeite && UI.seite) { UI.punkt = neu.p; if (UI.B && UI.B.punkt) UI.B.punkt(neu.p); if (neu.q && UI.B && UI.B.param) UI.B.param(neu.q); return; }
  zeigen(neu.r, neu.u, neu.p, Object.assign({}, opt, { q: neu.q }));
}
function zeigen(r, u, p, opt = {}) {
  const altR = UI.reiter, artHaupt = r !== altR;
  /* Fokus merken: lag er in der alten Ansicht (die gleich verschwindet) oder auf body, wird er nach dem Wechsel auf den
     aktiven Reiter gesetzt (Prüfung 18.10., W-1: Ziffer, Q/E, Knopf in der Ansicht → Fokus landete auf body) */
  const ae = document.activeElement, alteSeite = UI.seite;
  const fokusWeg = altR != null && (opt.fokus || !ae || ae === document.body || (alteSeite && alteSeite.contains(ae)));
  const richtung = altR == null ? 1 : (REITER[r].i >= REITER[altR].i ? 1 : -1);
  if (UI.reiter === 'erste-schicht' && r !== 'erste-schicht') schichtVerlassen();
  UI.reiter = r; UI.unter = u; UI.punkt = p; if (u) UI.letzteUnter[r] = u;
  /* Reiter und Gehäuse nachführen */
  $$('.reiter-tab').forEach(b => { const an = b.dataset.ziel === r; b.setAttribute('aria-selected', an ? 'true' : 'false'); b.tabIndex = an ? 0 : -1; });
  $('#ansicht').setAttribute('aria-labelledby', 'tab-' + r);
  schieberSetzen(!altR);
  unterBauen();
  $('#schirm').dataset.reiter = r;
  const def = REITER[r];
  $('#hk-glyph').setAttribute('href', '#' + def.glyph); $('#hk-name').textContent = def.name.toUpperCase(); $('#hk-nr').textContent = def.nr;
  Geraet.wahl(def.i); Geraet.rad(def.i);
  messleisteSchicht(def.schicht);
  /* Alte Ansicht sofort stilllegen (keine doppelte Bühne), Bild bleibt bis zum Ende des Wischers stehen */
  if (UI.B) UI.B.aufloesen();
  const seite = h('div.seite'); h('div.seiten-huelle', seite); const B = bereich(pfad(r, u));   /* Hülle = Kompositor-Maske des Druck-Wischers */
  B.gehZu = gehZu; B.unter = u; B.punkt = null; B.reiter = r;
  const bau = ANSICHTEN[pfad(r, u)] || ANSICHTEN[r];
  wechsel(seite, artHaupt ? 'haupt' : 'register', richtung, opt.sofort);
  UI.param = opt.q || null;
  try { bau && bau(seite, B, { p, r, u, q: opt.q || null }); } catch (e) { console.error('[FW-27/11] Ansicht', pfad(r, u), e); }
  UI.seite = seite; UI.B = B;
  /* Scrollbare Bereiche ohne Bedienelement per Tastatur erreichbar machen (axe scrollable-region-focusable) */
  B.spaeter(() => {
    const fokusbar = 'button, a[href], input, textarea, select, [tabindex="0"]';
    [seite, ...seite.querySelectorAll('*')].forEach(el => {
      const st = getComputedStyle(el); if (!/(auto|scroll)/.test(st.overflowY + st.overflowX)) return;
      if (el.scrollHeight <= el.clientHeight + 2 && el.scrollWidth <= el.clientWidth + 2) return;
      if (el.querySelector(fokusbar)) return;
      const t = el.querySelector('h2, h3'); el.tabIndex = 0; el.setAttribute('role', el === seite ? 'region' : 'group');
      el.setAttribute('aria-label', t ? t.textContent : def.name + (u ? ', ' + def.unter.find(x => x.id === u).name : ''));
    });
  }, 600);
  ansage(def.name + (u ? ', ' + def.unter.find(x => x.id === u).name : ''));
  if (artHaupt) Klang.spiel('reiter'); else Klang.spiel('register');
  if (fokusWeg && !opt.keinFokus) fokusAufReiter();
}
/* Fokus auf das sichtbare Bedienelement des aktiven Bereichs: Register (wenn vorhanden und der Fokus von dort kam), Reiter, Rad-Taste */
function fokusAufReiter(register) {
  const sicht = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const k = [register && $('.unter-tab[aria-selected="true"]'), $('#tab-' + UI.reiter), $('.rad-taste[aria-current="page"]')].find(sicht);
  if (k) k.focus({ preventScroll: true });
}
function ansichtNeu() { zeigen(UI.reiter, UI.unter, UI.punkt); }
/* Druck-Wischer (Haupt-Reiter, aus C): die heiße Fuge fährt über den Schirm; auf der einen Seite schon das Neue, auf der anderen noch das Alte.
   Jede Seite steckt in einer Hülle mit overflow:hidden. Hülle und Seite verschieben sich gegenläufig, also nur transform:
   der Kompositor schneidet, keine Seite wird je Bild neu gezeichnet (vorher clip-path per JS = Neuzeichnen beider Seiten).
   Register: die neue Ansicht wird von unten nach oben aufgedruckt (Modus „Drucken“ aus dem Gesamtkonzept). */
function wechsel(neu, art, richtung, sofort) {
  const ansicht = $('#ansicht'), wisch = $('#fx-wisch');
  if (UI.wischt) UI.wischt();   /* laufenden Wechsel abschließen */
  const alt = UI.seite, hn = neu.parentElement || neu, ha = alt ? (alt.parentElement !== ansicht ? alt.parentElement : alt) : null;
  ansicht.append(hn);
  if (!alt || ruhig || sofort) { if (ha) ha.remove(); return; }
  if (art !== 'haupt') { ha.remove(); neu.classList.add('druck-ein'); hn.classList.add('druck-fuge'); setTimeout(() => neu.classList.remove('druck-ein'), 400); setTimeout(() => hn.classList.remove('druck-fuge'), 960); return; }
  if (wisch.parentElement !== ansicht) ansicht.append(wisch);
  alt.classList.add('alt'); neu.classList.add('neu');
  const H = ansicht.clientHeight;
  wisch.classList.add('an'); wisch.classList.toggle('hoch', richtung < 0);
  const linie = wisch.firstElementChild;
  let fertig = false;
  hn.classList.add('wischt'); ha.classList.add('wischt');
  const ende = () => {
    if (fertig) return; fertig = true; UI.wischt = null;
    ha.remove(); neu.classList.remove('neu'); hn.classList.remove('wischt'); hn.style.transform = ''; neu.style.transform = '';
    /* Fuge kühlt ab: von Weißglut über Brokat, dann erlischt sie (--t-abkuehlen) */
    linie.style.transition = 'opacity .6s cubic-bezier(.2,.7,0,1), background-color .3s, box-shadow .6s'; linie.style.opacity = '0'; linie.style.background = 'var(--b)'; linie.style.boxShadow = '0 0 8px var(--b)';
    setTimeout(() => { wisch.classList.remove('an'); linie.style.transition = ''; linie.style.opacity = ''; linie.style.background = ''; linie.style.boxShadow = ''; }, 620);
    Geraet.lampe('druck', false);
  };
  UI.wischt = ende;
  Geraet.lampe('druck', true);
  Klang.spiel('wisch', 0.46);
  linie.style.opacity = '1';
  tween(460, k => {
    if (fertig) return;
    const y = richtung > 0 ? k * H : (1 - k) * H;
    linie.style.transform = `translateY(${y.toFixed(1)}px)`;
    /* oberhalb der Fuge nur das Neue, unterhalb nur das Alte (bzw. umgekehrt beim Rückwärtsblättern) */
    const vn = richtung > 0 ? y - H : y, va = richtung > 0 ? y : y - H;
    hn.style.transform = `translateY(${vn.toFixed(1)}px)`; neu.style.transform = `translateY(${(-vn).toFixed(1)}px)`;
    ha.style.transform = `translateY(${va.toFixed(1)}px)`; alt.style.transform = `translateY(${(-va).toFixed(1)}px)`;
  }, KURVE.fahrt).then(ende);
}

/* ───── Messleiste: nur Werte, kein Lineal mit wanderndem Zeiger mehr (las sich wie Zahl plus Balken, Prüfung 18.10., Kl-3) ───── */
function messleisteSchicht(s) {
  rollzahl($('#ml-schicht'), s, { fmt: v => pad(Math.round(v), 4), dauer: 520 });
}
const TAGE = ['SO', 'MO', 'DI', 'MI', 'DO', 'FR', 'SA'];
function uhr() {
  const d = new Date();
  $('#ml-datum').textContent = `${TAGE[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
  $('#ml-uhr').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const hk = $('#hk-uhr'); if (hk) hk.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/* ───── Kiste: ein Begriff für den Warenkorb, Zähler dauerhaft in der Messleiste, Lampe pulst (aus A) ───── */
const Kiste = (() => {
  let inhalt = speicher.lesen('kiste', []);
  if (!Array.isArray(inhalt)) inhalt = [];
  const sichern = () => speicher.schreiben('kiste', inhalt);
  function anzeigen(puls) {
    const n = inhalt.length;
    rollzahl($('#ml-kiste'), n);
    $('#ml-kiste-g').textContent = 'Pos.';   /* Positionen, keine Gewichtssumme (Klon-Checkliste K7) */
    const hk = $('#hk-kiste'); if (hk) hk.textContent = n ? 'Kiste ' + n : '';   /* Handy: Messleiste entfällt, Kiste steht im Kopf */
    Geraet.lampe('kiste', n > 0, puls ? 'puls' : null);
    if (puls) { const m = $('.ml-kiste'); m.classList.remove('puls'); void m.offsetWidth; m.classList.add('puls'); }
  }
  function flug(von, text) {
    if (ruhig || !von) return Promise.resolve();
    const ziel = handy() ? $('.lampe[data-lampe="kiste"] i') : $('#ml-kiste');
    if (!ziel) return Promise.resolve();
    const a = von.getBoundingClientRect(), b = ziel.getBoundingClientRect();
    const f = h('div.flieger', text); document.body.append(f);
    const x0 = a.left + a.width / 2, y0 = a.top + a.height / 2, x1 = b.left + b.width / 2, y1 = b.top + b.height / 2;
    const fw = f.offsetWidth, fh = f.offsetHeight;
    return tween(620, (k, p) => {
      const x = lerp(x0, x1, k), y = lerp(y0, y1, k) - Math.sin(p * Math.PI) * 90, s = lerp(1, 0.3, k);
      f.style.transform = `translate(${(x - fw / 2).toFixed(1)}px,${(y - fh / 2).toFixed(1)}px) scale(${s.toFixed(3)})`; f.style.opacity = p > 0.85 ? (1 - p) / 0.15 : 1;
    }, KURVE.fahrt).then(() => f.remove());
  }
  return {
    anzahl: () => inhalt.length, liste: () => inhalt.slice(),
    async dazu(art, veredelung, quelle) {
      inhalt.push({ id: art.id, titel: art.titel, nr: art.nr, veredelung: veredelung || null }); sichern();
      Klang.spiel('kiste'); await flug(quelle, art.titel); anzeigen(true);
      ansage(art.titel + ' liegt in der Kiste. ' + inhalt.length + (inhalt.length === 1 ? ' Position.' : ' Positionen.'));
    },
    weg(i) { inhalt.splice(i, 1); sichern(); anzeigen(false); },
    leeren() { inhalt = []; sichern(); anzeigen(false); },
    anzeigen
  };
})();

/* ───── Blatt: Detail am Handy und Typenschild. Zurück-Taste schließt es (eigener Verlaufseintrag). ───── */
const Blatt = (() => {
  let offen = false, vorher = null, schleier = null, eigenerEintrag = false, beimZu = null, art = null;
  const sichtbar = el => el && el.isConnected && el !== document.body && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  function ruecksprung() {
    const kandidaten = [vorher, zurueck && $(zurueck), zurueck === '#empfaenger' && $('#taste-empfang'), $('#typenschild'), $('.reiter-tab[aria-selected="true"]'), $('.rad-taste[aria-current="page"]'), $('.lackschild')];
    return kandidaten.find(sichtbar) || null;
  }
  let zurueck = null;
  function oeffnen(titel, inhalt, opt = {}) {
    if (offen) schliessen(true);
    const bl = $('#blatt'); zurueck = opt.zurueck || null; art = opt.art || null;
    bl.className = 'blatt' + (opt.klasse ? ' ' + opt.klasse : '');
    $('#blatt-titel').textContent = titel;
    const km = $('#blatt-kopf-mitte'); km.textContent = ''; if (opt.kopf) km.append(opt.kopf);
    const host = $('#blatt-inhalt'); host.textContent = ''; host.scrollTop = 0; host.append(inhalt);
    /* scrollbarer Blattinhalt ohne Bedienelement: per Tastatur erreichbar (axe scrollable-region-focusable, Handy-Detailblatt) */
    ['tabindex', 'role', 'aria-label'].forEach(a => host.removeAttribute(a));
    setTimeout(() => { if (!offen || host.scrollHeight <= host.clientHeight + 2 || host.querySelector('button, a[href], input, textarea, select, [tabindex="0"]')) return; host.tabIndex = 0; host.setAttribute('role', 'group'); host.setAttribute('aria-label', titel); }, 400);
    vorher = opt.ausloeser || document.activeElement; beimZu = opt.zu || null;
    schleier = h('div.blatt-schleier'); schleier.addEventListener('click', () => schliessen()); bl.before(schleier);   /* im selben Stapelkontext wie das Blatt */
    bl.hidden = false; offen = true;
    if (opt.verlauf !== false) { try { history.pushState({ fw: 1, blatt: 1 }, '', opt.hash || location.hash); eigenerEintrag = true; } catch (e) { eigenerEintrag = false; } }
    /* Fokus ohne Scrollen: vorher verschob focus() den ganzen Raum um 8 px (Prüfung 18.10., Kl-8) */
    setTimeout(() => $('#blatt-zu').focus({ preventScroll: true }), 30);
    Klang.spiel('register');
  }
  function schliessen(ausVerlauf) {
    if (!offen) return; offen = false;
    $('#blatt').hidden = true; if (schleier) schleier.remove(); schleier = null;
    if (beimZu) { const f = beimZu; beimZu = null; try { f(); } catch (e) { /* aufräumen darf nie stören */ } }
    const ziel = ruecksprung(); if (ziel && ziel.focus) ziel.focus({ preventScroll: true });
    if (eigenerEintrag && ausVerlauf !== true) { eigenerEintrag = false; try { history.back(); } catch (e) { /* egal */ } }
    eigenerEintrag = false; art = null;
  }
  function falle(e) {
    if (!offen) return;
    if (e.key === 'Escape') { e.preventDefault(); schliessen(); return; }
    if (e.key !== 'Tab') return;
    const f = $$('#blatt button, #blatt a[href], #blatt input, #blatt textarea, #blatt [tabindex="0"]').filter(x => !x.disabled && x.offsetParent);
    if (!f.length) return; const a = f[0], z = f[f.length - 1];
    if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  }
  document.addEventListener('keydown', falle, true);
  /* Nach unten wischen schließt am Handy (Griff und Kopf mit touch-action: none, sonst bricht der Browser die Geste ab) */
  let sy = null;
  document.addEventListener('pointerdown', e => { if (offen && e.target.closest('.blatt-kopf, .blatt-griff') && !e.target.closest('button')) sy = e.clientY; });
  document.addEventListener('pointerup', e => { if (sy != null && e.clientY - sy > 70) schliessen(); sy = null; });
  document.addEventListener('pointercancel', () => { sy = null; });
  return { oeffnen, schliessen, get offen() { return offen; }, get art() { return art; }, set eintrag(v) { eigenerEintrag = v; } };
})();
/* ───────── Bausteine: Tafel, Liste mit Zeiger, Regler, Datenzeilen, Knöpfe, Bühnen ───────── */
function tafel(titel, meta, ...inhalt) {
  const kopf = titel ? h('div.tafel-kopf', h('h2', titel), meta ? h('span', meta) : null) : null;
  return h('section.tafel', kopf, ...inhalt);
}
function knopf(text, opt = {}) {
  const b = h('button.knopf' + (opt.voll ? '.knopf-voll' : ''), { type: opt.typ || 'button', 'aria-describedby': opt.beschr || null }, opt.glyph ? glyph(opt.glyph) : null, text, opt.taste ? h('kbd', { 'aria-hidden': 'true' }, opt.taste) : null);
  if (opt.klick) b.addEventListener('click', opt.klick);
  return b;
}
function daten(paare) {
  const dl = h('dl.daten');
  paare.forEach(([k, v, ph]) => {
    const leer = v == null || v === '—' || v === '';
    if (leer) return;
    /* Zeilenzahl für die 2-Spalten-Variante .daten-paar (Etikett über Wert): je Spalte gleich viele Paare */
  dl.style.setProperty('--zeilen', 2 * Math.ceil(paare.length / 2));
  /* Unbekanntes als „folgt“; die Kennung (S-xx) nur im Prüfmodus (Prüfung 18.10., Befund 13) */
    dl.append(h('dt', k), h('dd', h('span' + (leer ? '.frei' : '') + (ph ? '.ph' : ''), { title: ph && PRUEF ? 'offen: ' + ph : null }, leer ? 'folgt' + kz(ph) : (typeof v === 'string' ? ohneUmbruch(v) : v))));
  });
  return dl;
}
function platzhalter(text = 'Platzhalter · mit Felix freigeben', ph) { return h('span.platzhalter' + (ph ? '.ph' : ''), text + kz(ph)); }

/* Liste mit Zeiger: role=listbox, aria-activedescendant, ↑↓ Pos1 Ende, Enter öffnet.
   Auswahlmarke = Fasenrahmen + Brokat-Nadel, gefedert, mit Phosphor-Nachbild an der alten Stelle. */
let listeNr = 0;
function liste(B, opt) {
  const id = 'l' + (++listeNr);
  const ul = h('ul.liste', { role: 'listbox', tabindex: '0', 'aria-label': opt.label || 'Liste', id });
  const zeiger = h('li.zeiger', { 'aria-hidden': 'true', role: 'presentation' });
  ul.append(zeiger);
  const zeilen = opt.eintraege.map((e, i) => {
    const li = h('li.zeile' + (opt.klasse ? '.' + opt.klasse : '') + (e.zu ? '.zu' : ''), { role: 'option', id: id + '-' + i, 'aria-selected': 'false' }, ...opt.zeile(e, i));
    if (opt.spalten) li.style.gridTemplateColumns = opt.spalten;
    li.addEventListener('click', () => { setze(i, true); if (opt.oeffnen && (handy() || opt.immerOeffnen)) opt.oeffnen(i, li); });
    li.addEventListener('dblclick', () => opt.oeffnen && opt.oeffnen(i, li));
    ul.append(li); return li;
  });
  const huelle = h('div.liste-huelle');
  if (opt.kopf) { const k = h('div.liste-kopf', { 'aria-hidden': 'true' }, ...opt.kopf.map(s => h('span', s))); if (opt.spalten) k.style.gridTemplateColumns = opt.spalten; huelle.append(k); }
  huelle.append(ul);
  const fy = new Feder(0, 420, 32); let lauf = null, index = -1;
  function bewege() {
    if (lauf) return;
    lauf = B.jeBild(dt => { const b = fy.schritt(dt); zeiger.style.transform = `translateY(${fy.x.toFixed(1)}px)`; if (!b) { lauf(); lauf = null; } });
  }
  function setze(i, nutzer) {
    i = klemme(i, 0, zeilen.length - 1); if (i === index) return;
    const alt = index; index = i;
    zeilen.forEach((z, k) => z.setAttribute('aria-selected', k === i ? 'true' : 'false'));
    ul.setAttribute('aria-activedescendant', zeilen[i].id);
    const z = zeilen[i]; const y = z.offsetTop, hh = z.offsetHeight;
    zeiger.style.height = hh + 'px';
    if (alt < 0 || ruhig) { fy.setze(y); zeiger.style.transform = `translateY(${y}px)`; }
    else {
      fy.ziel = y; bewege();
      const nb = h('li.nachbild', { 'aria-hidden': 'true', role: 'presentation', style: { top: zeilen[alt].offsetTop + 'px', height: zeilen[alt].offsetHeight + 'px' } }); ul.append(nb); setTimeout(() => nb.remove(), 520);
      zeiger.classList.remove('tick'); void zeiger.offsetWidth; zeiger.classList.add('tick');
      Klang.spiel('zeiger');
    }
    /* sichtbar halten */
    const sc = ul.closest('.links, .seite, .rechts');
    if (sc && nutzer !== 'init') { const r = z.getBoundingClientRect(), rs = sc.getBoundingClientRect(); if (r.bottom > rs.bottom) sc.scrollTop += r.bottom - rs.bottom + 8; else if (r.top < rs.top) sc.scrollTop -= rs.top - r.top + 8; }
    /* Deep Link auf den Eintrag: die Auswahl ersetzt den Verlaufseintrag (Zurück läuft nicht durch jede Zeile) */
    if (opt.punkt && nutzer && nutzer !== 'init') { const id = opt.punkt.id(opt.eintraege[i]); try { history.replaceState({ fw: 1 }, '', '#' + opt.punkt.basis + '/' + id); } catch (e) { /* file:// */ } UI.punkt = id; }
    opt.wahl && opt.wahl(i, nutzer);
  }
  if (opt.punkt) B.punkt = id => { const i = opt.eintraege.findIndex(e => opt.punkt.id(e) === id); if (i >= 0) setze(i, true); };
  B.an(ul, 'keydown', e => {
    let j = null;
    if (e.key === 'ArrowDown') j = index + 1; else if (e.key === 'ArrowUp') j = index - 1; else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = zeilen.length - 1;
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); opt.oeffnen && opt.oeffnen(index, zeilen[index]); return; }
    if (j == null) return; e.preventDefault(); e.stopPropagation(); setze(j, true);
  });
  /* Erst setzen, wenn die Liste Maße hat */
  requestAnimationFrame(() => setze(opt.start || 0, 'init'));
  const ro = new ResizeObserver(() => { if (index >= 0) { const z = zeilen[index]; fy.setze(z.offsetTop); zeiger.style.transform = `translateY(${z.offsetTop}px)`; zeiger.style.height = z.offsetHeight + 'px'; } });
  ro.observe(ul); B.dazu(() => ro.disconnect());
  return { el: huelle, ul, setze, get index() { return index; }, zeilen };
}

/* Rastenregler (Veredelung): role=slider, ←→ (ohne Registerwechsel), Ziehen mit Rasten */
function regler(B, opt) {
  const n = opt.namen.length;
  const schiene = h('div.regler-schiene', { role: 'slider', tabindex: '0', 'aria-label': opt.label, 'aria-valuemin': '0', 'aria-valuemax': String(n - 1) });
  const rasten = opt.namen.map((_, i) => { const r = h('i.regler-raste', { style: { left: (i / (n - 1) * 100) + '%' } }); schiene.append(r); return r; });
  const griff = h('i.regler-griff'); schiene.append(griff);
  const namen = h('div.regler-namen', { 'aria-hidden': 'true' }, ...opt.namen.map((s, i) => { const sp = h('span', { style: { left: (i / (n - 1) * 100) + '%' } }, s); sp.addEventListener('click', () => setze(i, true)); return sp; }));
  const el = h('div.regler', schiene, namen);
  const fx = new Feder(opt.start || 0, 300, 24); let lauf = null, wert = -1;
  function zeichne() { griff.style.left = (fx.x / (n - 1) * 100).toFixed(2) + '%'; }
  function setze(i, nutzer) {
    i = klemme(Math.round(i), 0, n - 1); if (i === wert) return; wert = i;
    schiene.setAttribute('aria-valuenow', String(i)); schiene.setAttribute('aria-valuetext', opt.namen[i]);
    rasten.forEach((r, k) => r.classList.toggle('erreicht', k <= i));
    $$('span', namen).forEach((s, k) => s.classList.toggle('an', k === i));
    fx.ziel = i;
    if (!lauf) lauf = B.jeBild(dt => { const b = fx.schritt(dt); zeichne(); if (!b) { lauf(); lauf = null; } });
    if (nutzer) Klang.spiel('rast');
    opt.wahl && opt.wahl(i, nutzer);
  }
  B.an(schiene, 'keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); setze(wert + 1, true); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); setze(wert - 1, true); }
    else if (e.key === 'Home') { e.preventDefault(); setze(0, true); } else if (e.key === 'End') { e.preventDefault(); setze(n - 1, true); }
  });
  let zieht = false;
  const pos = e => { const r = schiene.getBoundingClientRect(); return klemme((e.clientX - r.left) / r.width, 0, 1) * (n - 1); };
  B.an(schiene, 'pointerdown', e => { zieht = true; schiene.setPointerCapture(e.pointerId); setze(pos(e), true); });
  B.an(schiene, 'pointermove', e => { if (zieht) setze(pos(e), true); });
  B.an(schiene, 'pointerup', () => { zieht = false; });
  fx.setze(opt.start || 0); setze(opt.start || 0, false); zeichne();
  return { el, setze, get wert() { return wert; } };
}

/* Drehbare Bühne für das Visier (Ziehen dreht, langsames Eigendrehen, Druckaufbau von unten) */
function visierBuehne(B, host, opt = {}) {
  const st = Object.assign({ ry: -0.55, rx: 0.32, zoom: 0.9, bis: 0, laengs: true, lack: null, spuren: 0 }, opt.st || {});
  const L = B.leinwand(host, { dauernd: true, dprMax: 1.5, fps: 30, zeichne: (g, Lw, dt) => {
    g.clearRect(0, 0, Lw.w, Lw.h);
    if (!zieht && !ruhig && opt.dreht !== false) st.ry += dt * 0.00018;
    if (st.bis < 1) st.bis = Math.min(1, st.bis + dt / (opt.druckdauer || 2400));
    if (ruhig) st.bis = 1;
    if (Visier.daten) visierZeichnen(g, Lw, st, Lw.t); else { g.fillStyle = P(0.7); g.font = `${SG(11)}px ${SCHRIFT.mono}`; g.fillText('SCHNITTDATEN WERDEN GELADEN …', 14, Lw.h / 2); }
    opt.nachher && opt.nachher(g, Lw, st);
  } });
  visierLaden().then(() => L.neu());
  let zieht = false, x0 = 0, ry0 = 0;
  host.classList.add('ziehen');
  B.an(host, 'pointerdown', e => { if (e.pointerType === 'touch') return; zieht = true; x0 = e.clientX; ry0 = st.ry; host.setPointerCapture(e.pointerId); });
  B.an(host, 'pointermove', e => { if (zieht) st.ry = ry0 + (e.clientX - x0) * 0.01; });
  B.an(host, 'pointerup', () => { zieht = false; });
  return { st, L };
}

/* Entwurfsbühne: Zeichnung zeichnet sich selbst, Stift glüht. Im Leerlauf zieht der Stift alle paar Sekunden eine Kontur nach
   (Phosphor wird aufgefrischt; Prüfung 18.10., Befund 11). Reduzierte Bewegung: Endzustand, kein Nachziehen. */
function entwurfBuehne(B, host, art, nr, etikett) {
  let E = null, p = 0, nz = null, geplant = false;
  const L = B.leinwand(host, { dauernd: true, fps: 30, groesse: Lw => { E = entwurfBauen(Lw, art, nr, etikett); }, zeichne: (g, Lw, dt, t) => {
    if (!E) E = entwurfBauen(Lw, art, nr, etikett);
    p = ruhig ? 1 : Math.min(1, p + dt / 2600);
    if (nz) { nz.u += dt / 900; if (nz.u > 1.2) nz = null; }
    entwurfZeichnen(g, Lw, E, p, t, etikett, nz);
    if (p >= 1 && !nz) {
      Lw.dauernd(false);
      if (!ruhig && !geplant) { geplant = true; B.spaeter(() => { geplant = false; nz = { i: 1 + Math.floor(Math.random() * (E.S.length - 1)), u: 0 }; Lw.dauernd(true); }, 3200 + Math.random() * 1600); }
    }
  } });
  return L;
}
/* ───────── 00 Tor: Kennungsschirm. Das veröffentlichte Poster (Doppelgänger im Gegenlicht) als Lichtebenen,
   live gemischt wie im Lichtwerk; Zweistrahl-Phosphor: Brokatlicht → Brokat-Phosphor, Bernsteinlicht → Kupfer-Phosphor.
   Umschalter Phosphor ↔ Lack mit Druck-Wischer (Idee A). ───────── */
const KENNUNG_VS = `#version 300 es
in vec2 p; out vec2 v; void main(){ v = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
const KENNUNG_FS = `#version 300 es
precision highp float;
uniform sampler2D tR, tA, tH, tT, tG;
uniform vec4 uS; uniform float uSG; uniform vec4 uW; uniform float uWG;
uniform vec2 uScale, uOffset, uRes, uGlint;
uniform float uExpo, uTime, uFlare, uAlt, uNeu, uWisch, uLinie, uIA, uDpr;
in vec2 v; out vec4 o;
vec3 dec(sampler2D t, vec2 uv, float s){ return pow(texture(t, uv).rgb, vec3(2.2)) * s; }
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
vec3 tm(vec3 x){ return pow(aces(x * uExpo), vec3(1. / 2.2)); }
float hash(vec2 q){ return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 uv = v * uScale + uOffset;
  /* Ebenen mit Gewicht 0 werden nicht gelesen (Software-Raster: jede Abtastung zählt) */
  vec3 r = uW.x > 0. ? dec(tR, uv, uS.x) * uW.x : vec3(0.), a = uW.y > 0. ? dec(tA, uv, uS.y) * uW.y : vec3(0.);
  vec3 h = uW.z > 0. ? dec(tH, uv, uS.z) * uW.z : vec3(0.), t = uW.w > 0. ? dec(tT, uv, uS.w) * uW.w : vec3(0.);
  vec3 g = uWG > 0. ? dec(tG, uv, uSG) * uWG : vec3(0.);
  vec3 fl = vec3(0.);
  if (uFlare > 0.) {
    vec2 q = (uv - uGlint) * vec2(uIA, 1.);
    float streak = exp(-abs(q.y) * 1400.) * exp(-abs(q.x) * 3.2), halo = exp(-dot(q, q) * 9000.), core = exp(-dot(q, q) * 160000.);
    fl = (vec3(1., .82, .62) * core * 6. + vec3(1., .6, .35) * halo * .6 + vec3(.62, .7, 1.) * streak * 1.4) * uFlare;
  }
  vec3 lack = tm(r + a + h + t + g + fl);
  vec2 dd = v - .5;
  float vig = mix(.62, 1., smoothstep(.95, .25, length(dd * vec2(1., 1.25))));
  lack *= vig;
  float y = 1. - v.y;
  float m = y < uWisch ? uNeu : uAlt;
  vec3 col = lack;
  if (m > 0.) {
    /* Zweistrahl-Phosphor (nur wo er gezeigt wird) */
    float eR = dot(tm(r), vec3(.333)), eW = dot(tm(a + h + t), vec3(.333)), eG = dot(tm(g + fl), vec3(.333));
    float L = dot(lack / vig, vec3(.2126, .7152, .0722));
    vec3 KUPFER = vec3(.929, .635, .467), BROKAT = vec3(.91, .34, .24), HELL = vec3(1., .89, .8);
    vec3 ph = BROKAT * pow(eR, 1.1) * 1.05 + KUPFER * pow(eW, .95) * 1.1;
    /* Lichter nur gedämpft ins Elfenbein, die Glanzebene der Brille kaum: keine weiß leuchtenden Ringe (Regel #44, Prüfung 18.10., Befund 2) */
    ph = mix(ph, HELL, smoothstep(.55, 1., L) * .4) + HELL * eG * .22;
    ph = max(ph, vec3(.045, .02, .014));
    float zeile = mod(gl_FragCoord.y, 3. * uDpr) < uDpr ? .7 : 1.;
    ph *= zeile;
    ph *= mix(.55, 1., smoothstep(1.05, .2, length(dd * vec2(1., 1.2))));
    col = mix(lack, ph, m);
  }
  if (uLinie > 0.) {
    float dpx = (y - uWisch) * uRes.y;
    col += vec3(1., .42, .17) * (exp(-dpx * dpx / (6. * uDpr * uDpr)) * 1.4 + step(dpx, 0.) * exp(dpx / (22. * uDpr)) * .22) * uLinie;
  }
  col += (hash(v * uRes + fract(uTime * 7.) * 91.) - .5) * .03;
  o = vec4(col, 1.);
}`;
class Kennung {
  constructor(canvas, opt = {}) {
    this.c = canvas; this.opt = opt; this.fokus = opt.fokus || [0.495, 0.42];
    this.modus = opt.modus != null ? opt.modus : 1; this.alt = this.modus; this.neu = this.modus; this.wisch = 1; this.linie = 0;
    this.mx = 0; this.my = 0; this.zx = 0; this.zy = 0; this.glintT = -1e9; this.bereit = false; this.tot = false; this.lauf = null;
    this.scale = [1, 1]; this.offset = [0, 0]; this.W = 1; this.H = 1; this.dpr = 1; this.IA = 1.6;
    this.dprMax = opt.dprMax || 1.5; this.standbild = opt.standbild !== false;
    /* Phase: „tor“ (Einschalten, nur das Gegenlicht im Nebel), „lauf“ (Hereinlauf-Film → Poster), „live“ (Poster mit Zeigerlicht) */
    this.phase = opt.phase || 'live'; this.filmWunsch = !!opt.film; this.film = null; this.hl = null; this.beiMarke = null;
  }
  async start() {
    const gl = this.c.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) return this.rueckfall();
    this.gl = gl;
    /* Software-Rendering (SwiftShader, llvmpipe): DPR-Deckel 1, sonst kostet jedes Bild eine teure Rücklesung (Prüfung 18.10., W-10) */
    try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); const ren = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''; this.software = /swiftshader|llvmpipe|software|basic render/i.test(String(ren)); if (this.software) this.dprMax = 1; } catch (e) { /* egal */ }
    const sh = (typ, src) => { const s = gl.createShader(typ); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    try {
      const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, KENNUNG_VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, KENNUNG_FS)); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
      this.pr = pr; gl.useProgram(pr);
    } catch (e) { console.warn('[FW-27/11] Kennung-Shader:', e); return this.rueckfall(); }
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const lp = gl.getAttribLocation(this.pr, 'p'); gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 0, 0);
    this.u = {}; ['tR', 'tA', 'tH', 'tT', 'tG', 'uS', 'uSG', 'uW', 'uWG', 'uScale', 'uOffset', 'uRes', 'uGlint', 'uExpo', 'uTime', 'uFlare', 'uAlt', 'uNeu', 'uWisch', 'uLinie', 'uIA', 'uDpr'].forEach(n => { this.u[n] = gl.getUniformLocation(this.pr, n); });
    let meta = { passes: {}, glint_px: [0.4667, 0.386] };
    try { meta = await (await fetch('img/passes.json')).json(); } catch (e) { /* Standardwerte */ }
    const sc = n => (meta.passes[n] ? meta.passes[n].scale : 1);
    this.S = [sc('red'), sc('amber'), sc('halo'), sc('top'), sc('glint')]; this.glint = meta.glint_px || [0.4667, 0.386];
    this.filmMeta = meta.film || null;
    try {
      const namen = ['red', 'amber', 'halo', 'top', 'glint'];
      const bilder = await Promise.all(namen.map(n => new Promise((ok, fehl) => { const im = new Image(); im.decoding = 'async'; im.onload = () => ok(im); im.onerror = fehl; im.src = 'img/' + n + '.webp'; })));
      if (this.tot) return;
      this.IA = bilder[0].naturalWidth / bilder[0].naturalHeight;
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      this.tex = bilder.map((im, i) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); return t; });
      ['tR', 'tA', 'tH', 'tT', 'tG'].forEach((n, i) => gl.uniform1i(this.u[n], i));
      if (this.filmWunsch) this.filmLaden();
    } catch (e) { console.warn('[FW-27/11] Lichtebenen fehlen:', e); return this.rueckfall(); }
    this.c.addEventListener('webglcontextlost', e => { e.preventDefault(); this.rueckfall(); });
    this.bereit = true; this.messen(); this.wach();
    return true;
  }
  /* Ohne WebGL2: Standbild, Phosphor per Filter */
  async rueckfall() {
    if (this.rf) return; this.rf = true; this.bereit = true;
    const im = new Image(); im.src = 'img/hero-standbild.jpg';
    await new Promise(ok => { im.onload = ok; im.onerror = ok; });
    this.im = im; this.IA = im.naturalWidth / (im.naturalHeight || 1) || 1.6;
    const neu = this.c.cloneNode(); this.c.replaceWith(neu); this.c = neu; this.g2 = neu.getContext('2d');
    this.messen(); this.wach();
  }
  messen() {
    const el = !this.live && this.sb && this.sb.isConnected ? this.sb : this.c;
    const r = el.getBoundingClientRect(); const d = Math.min(this.dprMax, window.devicePixelRatio || 1);
    this.dpr = d; this.Wc = Math.max(1, r.width); this.Hc = Math.max(1, r.height);
    this.W = Math.max(1, Math.round(r.width * d)); this.H = Math.max(1, Math.round(r.height * d));
    let neu = false;
    if (this.c.width !== this.W || this.c.height !== this.H) { this.c.width = this.W; this.c.height = this.H; neu = true; }
    const ca = this.W / this.H, IA = this.IA;
    this.scale = ca > IA ? [1, IA / ca] : [ca / IA, 1];
    const F = [this.fokus[0], 1 - this.fokus[1]];
    this.offset = [klemme(F[0] - this.scale[0] / 2, 0, 1 - this.scale[0]), klemme(F[1] - this.scale[1] / 2, 0, 1 - this.scale[1])];
    /* Größenänderung leert die Leinwand: sofort neu malen, nicht erst im nächsten Bild (sonst flackert die Montage schwarz) */
    if (this.vEl) this.filmAusschnitt();
    if (neu && this.hl) { this.hl.gemalt = false; return; }
    if (neu && this.bereit) { if (this.g2) this.malen2D(); else if (this.gl) { this.zeigeLive(); this.malen(0, performance.now()); this.sbGueltig = false; } }
    /* Unveränderte Größe: nichts zeichnen (jedes WebGL-Bild kostet ohne GPU eine Rücklesung); nur laufendes Zeigerlicht weckt */
    if (Math.abs(this.zx - this.mx) > 0.002 || Math.abs(this.zy - this.my) > 0.002 || this.linie !== 0) this.wach();
    else if (neu && this.gl && this.standbild && this.live !== false) this.standbildPlanen();
  }
  /* Bildpunkt (x rechts, y unten, 0…1) → CSS-Pixel in der Leinwand, und zurück */
  nachSchirm(u, vU) { return [(u - this.offset[0]) / this.scale[0] * this.Wc, (1 - ((1 - vU) - this.offset[1]) / this.scale[1]) * this.Hc]; }
  nachBild(x, y) { return [x / this.Wc * this.scale[0] + this.offset[0], 1 - this.offset[1] - (1 - y / this.Hc) * this.scale[1]]; }
  zeiger(x, y) { this.zx = klemme(x, -1, 1); this.zy = klemme(y, -1, 1); this.wach(); }
  /* Der Reflex läuft als 2D-Ebene über dem Bild (Tor), damit er den WebGL-Kanal nicht alle 7 s weckt (Prüfung 18.10., W-10) */
  glintPunkt() { const g = this.glint || [0.4667, 0.386]; return this.nachSchirm(g[0], g[1]); }   /* glint_px: x rechts, y von oben */
  setzeModus(m, animiert = true) {
    if (m === this.modus && this.wisch >= 1) return Promise.resolve();
    this.sbGueltig = false;   /* Standbild zeigt den alten Modus */
    this.alt = this.wisch >= 1 ? this.modus : (this.wisch > 0.5 ? this.neu : this.alt);
    this.neu = m; this.modus = m;
    if (!animiert || ruhig) { this.alt = m; this.wisch = 1; this.linie = 0; this.wach(); return Promise.resolve(); }
    this.wisch = 0; this.linie = 1; this.wach();
    return tween(820, k => { this.wisch = k; this.linie = k < 1 ? 1 : 0; this.wach(); }, KURVE.fahrt).then(() => { this.alt = m; this.linie = 0; this.wach(); });
  }
  wach() { if (this.phase === 'lauf') return; if (!this.lauf && !this.tot && this.bereit && !this.ruht) { this.zeigeLive(); this.lauf = jeBild((dt, t) => this.bild(dt, t)); } }
  /* Bildkanal 00 lebt dauerhaft: beim Verlassen des Tors nur pausieren, beim Betreten umhängen, nie neu anlegen.
     Standbild: Kommt das Bild zur Ruhe, wird es einmal in eine 2D-Leinwand kopiert. Bei der Rückkehr hängt nur dieses
     Standbild im Schirm; der WebGL-Kanal wird erst lebendig, wenn sich das Bild ändert (Zeigerlicht, Reflex, Phosphor ↔ Lack).
     Ohne GPU (Software-Compositing) kostet jedes WebGL-Bild eine Rücklesung auf dem Hauptthread; so bleibt der Wechsel frei. */
  pausieren() {
    if (this.hl) { this.ruht = true; this.laufEnde(); }   /* Tor verlassen, während der Film läuft: Film hält an, kein Zeichnen im Wischer */
    if (this.phase === 'tor') { this.phase = 'live'; this.sbGueltig = false; if (this.vEl) { this.vEl.classList.remove('zuschalten'); this.vEl.classList.add('weg'); } }   /* mitten im Booten verlassen: zurück zeigt das Poster */
    this.ruht = true; if (this.lauf) { this.lauf(); this.lauf = null; }
    if (this.planung) { (window.cancelIdleCallback || clearTimeout)(this.planung); this.planung = 0; }
    if (this.live && this.sbGueltig) this.zeigeStandbild();   /* der Wischer schiebt dann ein 2D-Standbild hinaus */
  }
  fortsetzen(host) {
    this.ruht = false;
    if (this.gl && this.sbGueltig && this.sb) { if (this.c.parentElement) this.c.remove(); if (host && this.sb.parentElement !== host) host.prepend(this.sb); this.filmEinhaengen(); this.live = false; this.messen(); return; }
    if (host && this.c.parentElement !== host && !(this.sb && this.sb.parentElement === host)) host.prepend(this.c);
    this.filmEinhaengen(); this.live = true; this.messen(); this.wach();
  }
  /* Übernahme der Leinwand aus dem Einschalten (Erstbesuch): derselbe Kontext, dieselben Texturen, nur umgehängt (Prüfung 18.10., K-2) */
  uebernehmen(host, opt = {}) {
    this.c.className = 'kennung-c'; this.c.removeAttribute('id'); this.c.setAttribute('aria-hidden', 'true');
    Object.assign(this.c.style, { position: '', inset: '', width: '', height: '' });
    if (opt.fokus) this.fokus = opt.fokus; if (opt.dprMax) this.dprMax = this.software ? 1 : opt.dprMax; this.standbild = true;
    host.prepend(this.c); this.filmEinhaengen(); this.live = true; this.messen(); this.wach();
  }
  /* Standbild höchstens einmal je Ruhephase, im Leerlauf und nach 1,2 s Ruhe; nie während Einschalten, Montage oder Wischer */
  standbildPlanen() {
    if (this.planung || this.sbGueltig) return;
    const los = () => { this.planung = 0; if (this.tot || this.ruht || this.lauf || !this.live || this.sbGueltig) return; this.malen(0, performance.now()); this.standbildNehmen(); };
    const ric = window.requestIdleCallback;
    this.planung = setTimeout(() => { this.planung = ric ? ric(los, { timeout: 2500 }) : setTimeout(los, 0); }, 1200);
  }
  standbildNehmen() {
    if (this.g2 || !this.gl) return;
    if (!this.sb) { this.sb = document.createElement('canvas'); this.sb.className = 'kennung-c'; this.sb.setAttribute('aria-hidden', 'true'); }
    if (this.sb.width !== this.W || this.sb.height !== this.H) { this.sb.width = this.W; this.sb.height = this.H; }
    try { this.sb.getContext('2d').drawImage(this.c, 0, 0); this.sbGueltig = true; } catch (e) { this.sbGueltig = false; }
  }
  zeigeStandbild() { if (!this.sbGueltig || !this.sb || !this.c.parentElement) return; this.c.replaceWith(this.sb); this.live = false; }
  zeigeLive() { if (this.live !== false) return; if (this.sb && this.sb.parentElement) this.sb.replaceWith(this.c); this.live = true; this.sbGueltig = false; }
  bild(dt) {
    if (this.tot) { this.lauf && this.lauf(); this.lauf = null; return; }
    const k = 1 - Math.exp(-dt / 1000 * 3.2);
    this.mx += (this.zx - this.mx) * k; this.my += (this.zy - this.my) * k;
    const jetzt = performance.now();
    const ruhend = Math.abs(this.zx - this.mx) < 0.002 && Math.abs(this.zy - this.my) < 0.002 && this.linie === 0;
    if (this.g2) this.malen2D(); else this.malen(0, jetzt);
    if (ruhend) { this.lauf(); this.lauf = null; this.sbGueltig = false; if (this.gl && !this.tot && this.standbild) this.standbildPlanen(); }
  }
  /* Licht je Phase: „tor“ nur das Gegenlicht im Nebel (wie das Tor der Hero-Sektion), sonst das Poster mit Zeigerlicht */
  licht() {
    const mx = this.mx, my = this.my;
    if (this.phase === 'tor') return { r: 0, a: 0, h: 0.14 * (1 - 0.18 * my), t: 0, g: 0, ex: 0.9 };
    /* Glanzebene (Brillenränder) stark gedämpft: keine weiß leuchtenden Ringe (Regel #44, Prüfung 18.10., Befund 2) */
    return { r: 1 - 0.42 * mx, a: 1 + 0.42 * mx, h: 0.6 * (1 - 0.18 * my), t: 0.8, g: 0.014, ex: 0.9 };
  }
  /* ───── Hereinlauf: der produzierte Film (Felix kommt aus dem Nebel, T0 … T_ende der Hero-Sektion), danach das Poster.
     Der Film läuft als DOM-Video über der Leinwand: die Abstimmung des Lichtwerks (Gamma, Skala, Reflex, ACES) ist ins Video
     gebacken (img/hereinlauf.*), die Vignette liegt als Ebene darüber. So spielt der Kompositor den Film, der Hauptthread bleibt frei
     (#48). Die Leinwand zeichnet das Poster genau einmal, verdeckt mitten im Film; zur Enthüllung blendet der Film darauf ab. ───── */
  hereinlauf(opt = {}) {
    if (!this.gl || this.g2 || ruhig || this.tot) return Promise.resolve(false);
    if (this.hl) this.laufEnde();
    this.filmLaden();
    const F = this.film, jetzt = performance.now(), T0 = F.T0, TE = F.TE, vor = opt.vorlauf ?? 1.25;
    return new Promise(fertig => {
      this.hl = { T0, TE, Ts: T0 - vor, t0: jetzt, start: jetzt, T: T0 - vor, i: 0, fertig, gemalt: false, ohneFilm: false, abgeblendet: false,
        marken: [[TE, 'enthuellung'], [TE + 0.7, 'rolle'], [TE + 1.4, 'ende']] };
      if (this.lauf) { this.lauf(); this.lauf = null; }
      this.phase = 'lauf'; this.ruht = false; this.mx = this.my = this.zx = this.zy = 0;   /* Zeigerlicht erst wieder über dem Poster */
      if (this.planung) { (window.cancelIdleCallback || clearTimeout)(this.planung); this.planung = 0; }
      /* Vorlauf: das Licht geht aus, indem Bild 0 des Films (schwarz) über das Bild zieht */
      const w = this.vEl; w.classList.remove('weg', 'zuschalten'); if (w.parentElement) w.parentElement.classList.remove('warmlauf'); w.style.transition = 'none'; w.style.opacity = '0'; void w.offsetWidth;
      w.style.transition = `opacity ${Math.max(0.2, vor - 0.3).toFixed(2)}s var(--k-fahrt)`; w.style.opacity = '1';
      this.laufUhr = jeBild(() => this.laufSchritt());
    });
  }
  /* Einschalten (#61): der Schirm geht aus, das Bild fährt schwarz in das Gerät */
  bildAus() { this.zx = this.zy = this.mx = this.my = 0; if (this.lauf) { this.lauf(); this.lauf = null; } this.filmLaden(); const w = this.vEl; w.classList.remove('weg', 'zuschalten'); w.style.transition = 'opacity .3s var(--k-fahrt)'; w.style.opacity = '1'; }
  /* Kanal zuschalten: das Bild wird Lage für Lage von unten aufgebaut (die Fuge fährt mit), die Röhre wärmt auf und der Fokus
     zieht scharf (Unschärfe und Helligkeit auf der Leinwand, nur Kompositor). Zu sehen ist das Gegenlicht im Nebel. */
  kanalZuschalten() {
    const w = this.vEl, host = w && w.parentElement; if (!w || ruhig) return Promise.resolve();
    w.style.transition = 'none'; w.style.opacity = '1'; w.classList.add('zuschalten');
    if (host) { host.classList.remove('warmlauf'); void host.offsetWidth; host.classList.add('warmlauf'); }
    return new Promise(ok => setTimeout(ok, 1700));
  }
  laufSchritt() {
    const L = this.hl; if (!L) return;
    const F = this.film, jetzt = performance.now();
    let T = L.halt != null ? L.halt : L.Ts + (jetzt - L.t0) / 1000;
    /* Die Uhr wartet kurz vor T0, bis Bild 0 dekodiert bereitliegt (kein Standbild, kein Sprung); nach 5 s läuft sie ohne Film weiter */
    if (!L.ohneFilm && L.halt == null && T > L.T0 - 0.3 && !(F.bereit && F.v.readyState >= 2)) {
      if (!F.fehler && jetzt - L.start < 5000) { L.t0 += (T - (L.T0 - 0.3)) * 1000; T = L.T0 - 0.3; } else L.ohneFilm = true;
    }
    L.T = T;
    if (!L.ohneFilm && L.halt == null) this.filmZeit(T >= L.T0 - 0.3 && T < L.TE ? T - L.T0 : null);
    /* Poster einmal zeichnen, verdeckt unter dem Film (nichts anderes bewegt sich in diesem Augenblick) */
    if (!L.gemalt && T >= L.T0 + 2.4 && this.bereit) { L.gemalt = true; this.alt = this.neu = this.modus = 0; this.wisch = 1; this.linie = 0; this.zeigeLive(); this.malen(0, jetzt); }
    /* Enthüllung: der Film blendet auf das Poster ab; die Belichtung schießt kurz über (1,25 → 0,9 in der Hero-Sektion) */
    if (!L.abgeblendet && T >= L.TE) {
      L.abgeblendet = true;
      if (!L.gemalt && this.bereit) { L.gemalt = true; this.zeigeLive(); this.malen(0, jetzt); }
      const w = this.vEl; w.style.transition = 'opacity var(--t-lang) var(--k-fahrt)'; w.style.opacity = '0';
      const host = w.parentElement; if (host) { host.classList.remove('belichtet'); void host.offsetWidth; host.classList.add('belichtet'); }
    }
    while (L.i < L.marken.length && T >= L.marken[L.i][0]) { const m = L.marken[L.i++][1]; if (m === 'ende') { this.laufEnde(); return; } if (this.beiMarke) this.beiMarke(m); }
  }
  laufEnde() {
    const L = this.hl; if (!L) return;
    this.hl = null; this.phase = 'live';
    if (this.laufUhr) { this.laufUhr(); this.laufUhr = null; }
    this.filmZeit(null);
    const w = this.vEl; if (w) { w.style.transition = 'none'; w.style.opacity = '0'; w.classList.add('weg'); }
    if (!L.gemalt && this.bereit && !this.ruht) { this.zeigeLive(); this.malen(0, performance.now()); }
    if (this.beiMarke) this.beiMarke('ende');
    L.fertig(true);
    if (Math.abs(this.zx) > 0.002 || Math.abs(this.zy) > 0.002) this.wach();
    else if (this.standbild) setTimeout(() => this.standbildPlanen(), 2500);   /* nach der Bemaßung, im Leerlauf */
  }
  /* Film als Blob laden: Blob-URLs sind frei suchbar, auch ohne Range-Anfragen am Server (wie site/js/lichtwerk.js) */
  filmLaden() {
    if (this.film) return;
    const m = this.filmMeta || {};
    const w = this.vEl = h('div.kennung-film.weg', { 'aria-hidden': 'true' });
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.disablePictureInPicture = true;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('tabindex', '-1');
    w.append(v, h('i.kennung-vignette'));
    const mp4 = v.canPlayType('video/mp4; codecs="avc1.640028"'), webm = v.canPlayType('video/webm; codecs="vp9"');
    const src = 'img/' + ((webm === 'probably' && mp4 !== 'probably') || (!mp4 && webm) ? (m.datei_webm || 'hereinlauf.webm') : (m.datei || 'hereinlauf.mp4'));
    const F = this.film = { v, bereit: false, fehler: false, T0: m.T0 ?? 7.008, TE: m.T_ende ?? 11.8 };
    v.addEventListener('loadeddata', () => { F.bereit = true; }, { once: true });
    v.addEventListener('error', () => { F.fehler = true; });
    fetch(src).then(r => { if (!r.ok) throw new Error(r.status); return r.blob(); })
      .then(b => { v.src = URL.createObjectURL(b); v.load(); })
      .catch(() => { v.src = src; v.load(); });
    this.filmEinhaengen(); this.filmAusschnitt();
  }
  /* Film liegt immer direkt über der Leinwand (im Torbild, später im Poster) */
  filmEinhaengen() { const w = this.vEl, host = (this.c.parentElement || (this.sb && this.sb.parentElement)); if (w && host && w.parentElement !== host) (this.sb && this.sb.parentElement === host ? this.sb : this.c).after(w); }
  /* gleicher Bildausschnitt wie die Leinwand (object-position aus Skala und Versatz) */
  filmAusschnitt() {
    const v = this.film && this.film.v; if (!v) return;
    const px = this.scale[0] < 0.999 ? this.offset[0] / (1 - this.scale[0]) : 0.5, py = this.scale[1] < 0.999 ? (1 - this.offset[1] - this.scale[1]) / (1 - this.scale[1]) : 0.5;
    v.style.objectPosition = `${(px * 100).toFixed(2)}% ${(py * 100).toFixed(2)}%`;
  }
  /* Filmzeit t ab Filmbeginn (negativ = Vorlauf auf Bild 0) oder null = anhalten. Kleine Abweichungen gleicht die
     Abspielgeschwindigkeit weich aus, gesprungen wird erst ab 0,35 s (Tab-Wechsel), wie in der Hero-Sektion. */
  filmZeit(t) {
    const F = this.film; if (!F) return;
    const v = F.v;
    if (t === null) { if (!v.paused) v.pause(); v.playbackRate = 1; return; }
    if (!F.bereit || v.readyState < 2) return;
    if (t < 0) { if (!v.paused) v.pause(); if (v.currentTime > 0.001 && !v.seeking) v.currentTime = 0; return; }
    const d = v.currentTime - t;
    if (Math.abs(d) > 0.35 && !v.seeking) { try { v.currentTime = t; } catch (e) { /* noch nicht suchbar */ } v.playbackRate = 1; }
    else v.playbackRate = Math.abs(d) > 0.03 ? Math.min(1.12, Math.max(0.88, 1 - d * 0.9)) : 1;
    if (v.paused && !v.ended) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
  }
  malen(sw, jetzt) {
    const gl = this.gl, u = this.u, z = this.licht();
    gl.viewport(0, 0, this.W, this.H);
    gl.uniform4f(u.uS, this.S[0], this.S[1], this.S[2], this.S[3]); gl.uniform1f(u.uSG, this.S[4]);
    gl.uniform4f(u.uW, z.r, z.a, z.h, z.t); gl.uniform1f(u.uWG, z.g + sw * 0.25);
    gl.uniform2f(u.uScale, this.scale[0], this.scale[1]); gl.uniform2f(u.uOffset, this.offset[0], this.offset[1]);
    gl.uniform2f(u.uRes, this.W, this.H); gl.uniform2f(u.uGlint, this.glint[0], 1 - this.glint[1]);
    gl.uniform1f(u.uExpo, z.ex); gl.uniform1f(u.uTime, jetzt / 1000); gl.uniform1f(u.uFlare, sw);
    gl.uniform1f(u.uAlt, this.alt); gl.uniform1f(u.uNeu, this.neu); gl.uniform1f(u.uWisch, this.wisch); gl.uniform1f(u.uLinie, this.linie);
    gl.uniform1f(u.uIA, this.IA); gl.uniform1f(u.uDpr, this.dpr);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  malen2D() {
    const g = this.g2, im = this.im; if (!im) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    const sw = im.naturalWidth, shh = im.naturalHeight;
    const sx = this.offset[0] * sw, sy = (1 - this.offset[1] - this.scale[1]) * shh, w = this.scale[0] * sw, hh = this.scale[1] * shh;
    const y = this.wisch * this.H;
    const zeichne = (m, y0, y1) => { if (y1 <= y0) return; g.save(); g.beginPath(); g.rect(0, y0, this.W, y1 - y0); g.clip(); g.filter = m ? 'sepia(1) saturate(1.5) hue-rotate(-14deg) brightness(.92) contrast(1.1)' : 'none'; g.drawImage(im, sx, sy, w, hh, 0, 0, this.W, this.H); g.restore(); };
    zeichne(this.neu, 0, y); zeichne(this.alt, y, this.H);
    if (this.linie) { g.fillStyle = '#ff6a2b'; g.fillRect(0, y - 1, this.W, 2); }
  }
  weg() { if (this.film) this.film.v.pause(); if (this.laufUhr) { this.laufUhr(); this.laufUhr = null; } this.tot = true; if (this.lauf) { this.lauf(); this.lauf = null; } try { const ext = this.gl && this.gl.getExtension('WEBGL_lose_context'); ext && ext.loseContext(); } catch (e) { /* egal */ } }
}


/* ───── Bemaßung statt Zielerfassung (Klon-Checkliste K7/K14): eine ruhige Werkzeichnung NEBEN der Figur ─────
   Maßkette „Bauhöhe 1 950“ rechts außerhalb der Silhouette (läuft über den Bildrand bis zur Standfläche),
   Hinweislinie mit Positionsnummer 1 an der Kappe (KU 58, Passform der Helmlinie), Positionsnummer 3 am Stehkragen.
   Nichts liegt auf Gesicht oder Brille: Sperrzone ist die Silhouette aus img/maske.webp (daten/silhouette.json).
   Die Stückliste (1 Kappe · 2 Brille · 3 Stehkragen) steht unter dem Bild. */
let SILH = null;
function silhouetteLaden() { if (SILH) return Promise.resolve(SILH); return fetch('daten/silhouette.json').then(r => r.json()).then(j => (SILH = j)).catch(() => null); }

function bemassungZeichnen(svg, K, S, opt = {}) {
  const NS = 'http://www.w3.org/2000/svg'; svg.textContent = '';
  const el = (n, a, txt) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; return e; };
  const W = K.Wc, H = K.Hc, klein = W < 520, zw = klein ? 1.1 : 1;
  if (!S || W < 60 || H < 60) return;
  const N = S.zeilen;
  /* Ausdehnung der Figur in einer Bildschirmzeile (CSS-px der Leinwand) */
  const zeile = y => { const v = K.nachBild(0, y)[1]; const j = Math.floor(v * N); if (j < 0 || j >= N || S.l[j] == null) return null; return [K.nachSchirm(S.l[j], v)[0], K.nachSchirm(S.r[j], v)[0]]; };
  const rechtsMax = (y0, y1) => { let m = -1e9; for (let y = Math.max(0, y0); y <= Math.min(H, y1); y += 3) { const z = zeile(y); if (z) m = Math.max(m, z[1]); } return m; };
  /* Sperrflächen außerhalb der Figur: die Kennzeile des Bildkanals oben links (Prüfung 18.10.: „1 KU 58“ lag am Handy darauf) */
  const sperr = opt.sperr || [];
  const frei = (x0, y0, x1, y1, ab = 10) => { if (x0 < 6 || x1 > W - 6 || y0 < 6 || y1 > H - 6) return false; if (sperr.some(r => x0 < r.x1 + 6 && x1 > r.x0 - 6 && y0 < r.y1 + 6 && y1 > r.y0 - 6)) return false; for (let y = y0 - ab; y <= y1 + ab; y += 2) { const z = zeile(y); if (z && x1 + ab > z[0] && x0 - ab < z[1]) return false; } return true; };
  const jt = S.l.findIndex(v => v != null); const yTop = K.nachSchirm(0.5, jt / N)[1];
  /* Sperrzone für das Prüfwerkzeug (unsichtbar, werkzeug/pruefen.js prüft Texte dagegen) */
  const sp = el('g', { class: 'sperr', visibility: 'hidden' });
  for (let y = Math.max(0, Math.floor(yTop)); y < H; y += 12) { const z = zeile(y + 6); if (z) sp.append(el('rect', { x: z[0].toFixed(1), y: String(y), width: (z[1] - z[0]).toFixed(1), height: '12' })); }
  svg.append(sp);
  const teile = [];
  const linie = (d, cls, verz) => { const p = el('path', { d, class: cls }); p.style.setProperty('--v', verz + 's'); svg.append(p); teile.push(p); return p; };
  const text = (x, y, t, cls, a = {}) => { const e = el('text', Object.assign({ x: x.toFixed(1), y: y.toFixed(1), class: cls }, a), t); svg.append(e); teile.push(e); return e; };
  const schraeg = (x, y) => `M${(x - 5).toFixed(1)},${(y + 5).toFixed(1)}L${(x + 5).toFixed(1)},${(y - 5).toFixed(1)}`;   /* 45°-Maßbegrenzung der Werksnorm */
  /* 1 · Maßkette Bauhöhe */
  let xL = rechtsMax(yTop, H) + 34, yEnde = H + 2;
  if (xL > W - 30) {
    xL = W - 30;
    for (let y = yTop + 4; y < H; y += 2) { const z = zeile(y); if (z && z[1] + 18 > xL) { yEnde = y - 16; break; } }
  }
  if (yEnde - yTop > 90 && xL > W * 0.5) {
    const zR = zeile(yTop + 2), xH0 = (zR ? zR[1] : xL - 60) + 7;
    linie(`M${xH0.toFixed(1)},${yTop.toFixed(1)}H${(xL + 9).toFixed(1)}`, 'hilfs', 0.05);
    let d = `M${xL.toFixed(1)},${yTop.toFixed(1)}V${Math.min(yEnde, H + 2).toFixed(1)} ` + schraeg(xL, yTop);
    if (yEnde < H) d += ` M${(xL - 4.5).toFixed(1)},${(yEnde - 8).toFixed(1)}L${xL.toFixed(1)},${yEnde.toFixed(1)}L${(xL + 4.5).toFixed(1)},${(yEnde - 8).toFixed(1)}`;   /* Maß läuft weiter bis zur Standfläche */
    linie(d, 'mass', 0.3);
    const rechts = xL + 22 <= W - 4, tx = rechts ? xL + 7 : xL - 7, ym = yTop + Math.min(120, (yEnde - yTop) * 0.36);
    const tz = text(tx, ym, '1 950', 'zahl', { transform: `rotate(-90 ${tx.toFixed(1)} ${ym.toFixed(1)})`, 'text-anchor': 'middle', dy: rechts ? '0.95em' : '-0.25em' });
    tz.dataset.ziel = '1950';
  }
  /* 2 · Hinweislinien mit Positionsnummer (Fuchsschräge statt Kreis) */
  const hinweis = (v, nr, zeilen, verz) => {
    const y = K.nachSchirm(0.5, v)[1], z = zeile(y); if (!z) return false;
    /* Hinweislinie beginnt AUSSERHALB der Figur (Prüfung 18.10., Kl-5): kein Punkt auf dem Körper, kein Statusbild mit Körperanzeigen */
    const xa = z[0] - 7, ya = y;
    const tw = Math.max(...zeilen.map((t, i) => t.length * (i ? 7.2 : 8.4) * zw)) + 30;
    for (const [dx, dy] of [[-28, -24], [-28, 24], [-20, -42], [-40, 6]]) {
      const xk = xa + dx, yk = ya + dy;
      if (!frei(xk - tw, yk - 18, xk + 2, yk + (zeilen[1] ? 19 : 4))) continue;
      linie(`M${xa.toFixed(1)},${ya.toFixed(1)}L${xk.toFixed(1)},${yk.toFixed(1)}H${(xk - tw).toFixed(1)}`, 'hinweis', verz);
      const pkt = el('circle', { cx: xa.toFixed(1), cy: ya.toFixed(1), r: '2.2', class: 'punkt' }); svg.append(pkt); teile.push(pkt);
      const bx = xk - tw + 1;
      /* Positionsnummer im Kästchen mit Fuchsschräge; das Kästchen umschließt die Ziffer mit Luft (der Rahmen lag vorher auf der Ziffernhöhe) */
      const box = el('path', { d: `M${bx + 4},${yk - 20}H${bx + 19}V${yk - 5}L${bx + 15},${yk - 1}H${bx}V${yk - 16}Z`, class: 'posnr' }); svg.append(box); teile.push(box);
      text(bx + 9.5, yk - 6.5, nr, 'nr', { 'text-anchor': 'middle' });
      if (zeilen[0] !== nr) text(bx + 25, yk - 5.5, zeilen[0], 'wert');
      if (zeilen[1]) text(bx + 25, yk + 14, zeilen[1], 'klein');
      return true;
    }
    return false;
  };
  const vKappe = jt / N + 0.075;
  /* Nur Positionsnummer und das eine Maß, das zählt (KU 58 für die Helmlinie); die Benennungen stehen in der Stückliste (#56) */
  hinweis(vKappe, '1', ['KU 58'], 0.55) || hinweis(vKappe, '1', ['1'], 0.55);
  hinweis(0.6, '3', ['3'], 0.75);
  /* Auftritt: Hilfslinie, Maßlinie und Hinweise ziehen sich nacheinander, die Maßzahl zählt hoch */
  if (!ruhig && opt.animiert) {
    teile.forEach(t => t.classList.add('zieht'));
    requestAnimationFrame(() => requestAnimationFrame(() => teile.forEach(t => t.classList.add('an'))));
    const tz = svg.querySelector('[data-ziel]'); if (tz) { tz.textContent = '0'; setTimeout(() => tween(1000, k => { tz.textContent = tausender(Math.round(1950 * k)); }, KURVE.auftritt), 380); }
  }
}

function betriebszeit() {
  const b = betriebszeitTeile();
  return `${tausender(b.tage)} T · ${pad(b.h)}:${pad(b.m)}:${pad(b.s)}`;
}

/* ───── Kalenderblatt statt Level und Fortschrittsbalken (K3): nächste Revision am 27.11., Tage als Walzen-Zählwerk ───── */
const WOCHENTAG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
function kalenderblatt(B) {
  const nb = naechsterGeburtstag(), datum = new Date(1995 + nb.revision, 10, 27);
  const stellen = 3, HW = 30;
  const walzen = h('span.zaehl-walzen', { 'aria-hidden': 'true' });
  const baender = Array.from({ length: stellen }, () => { const band = h('span'); for (let d = 0; d <= 10; d++) band.append(h('i', String(d % 10))); walzen.append(h('span.walze.gross', band)); return band; });
  const stelle = v => {
    for (let i = 0; i < stellen; i++) {
      const p = Math.pow(10, stellen - 1 - i); let pos = Math.floor(v / p) % 10;
      if (p === 1) pos = v % 10; else { const unten = v % p; if (unten > p - 1) pos += unten - (p - 1); }
      baender[i].style.transform = `translateY(${(-pos * HW).toFixed(2)}px)`;
    }
  };
  stelle(ruhig ? nb.tage : 0);
  const blatt = h('div.kalender', { 'aria-hidden': 'true' }, h('i.kal-ring'), h('i.kal-ring'), h('span.kal-monat', 'November'), h('b.kal-tag', '27'), h('span.kal-wtag', WOCHENTAG[datum.getDay()]));
  const zeile = nb.tage === 0 ? 'heute · ' + nb.revision + ' Jahre' : (nb.tage === 1 ? 'Tag bis zur Revision' : 'Tage bis zur Revision');
  const box = h('div.termin', blatt, h('div.termin-text', h('span.kennung', nb.tage === 0 ? 'Geburtstag · ' + datum.getFullYear() : 'Nächste Revision · ' + datum.getFullYear()), walzen, h('span.termin-zeile', zeile),
    h('span.sr', nb.tage === 0 ? 'Heute ist der 27. November.' : `Noch ${nb.tage} Tage bis zum 27. November ${datum.getFullYear()}.`)));
  /* Walzen übertragen von 000 auf den Wert, nachdem das Blatt gefallen ist */
  if (!ruhig) B.spaeter(() => tween(1400, k => stelle(nb.tage * k), KURVE.auftritt), 520);
  return box;
}

/* Bildkanal 00: EINE Kennung für die ganze Sitzung, auch beim Erstbesuch (ui-geraet.md §9: höchstens 2 WebGL-Kontexte,
   Rückkehr ohne Long Task). Beim Erstbesuch übernimmt das Tor die Leinwand aus dem Einschalten (20_start.js, montage). */
/* Staub im Gegenlicht (Tor und Einschalten): steigt mit warmer Luft im Lichtkegel auf, reine Kompositor-Animation */
function staubErzeugen(n = 34) {
  const zuf = (a, b) => a + Math.random() * (b - a);
  return h('div.staub', { 'aria-hidden': 'true' }, ...Array.from({ length: n }, () => h('i', { vars: {
    x: zuf(24, 80).toFixed(1) + '%', y: zuf(6, 72).toFixed(1) + '%', s: zuf(1, 2.6).toFixed(1) + 'px', a: zuf(0.3, 0.8).toFixed(2),
    d: zuf(9, 19).toFixed(1) + 's', v: (-zuf(0, 19)).toFixed(1) + 's', dx: zuf(-24, 24).toFixed(0) + 'px', dy: (-zuf(40, 120)).toFixed(0) + 'px' } })));
}
let KANAL = null;
ANSICHTEN.tor = (seite, B) => {
  const ziel = speicher.lesen('torModus', 0), modus = UI.montage ? 0 : ziel;
  const poster = h('section.tafel.poster', { 'aria-label': 'Felix im Gegenlicht' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'bemassung'); svg.setAttribute('aria-hidden', 'true');
  const umsch = h('div.umschalter', { role: 'group', 'aria-label': 'Darstellung' });
  const bP = h('button', { type: 'button', 'aria-pressed': ziel === 1 ? 'true' : 'false' }, glyph('g-phosphor'), 'Phosphor');
  const bL = h('button', { type: 'button', 'aria-pressed': ziel === 0 ? 'true' : 'false' }, glyph('g-lack'), 'Lack');
  umsch.append(bP, bL);
  /* Reflex auf dem rechten Glas: Licht im Bild als 2D-Ebene (kein WebGL-Wecken) */
  const reflex = h('i.reflex', { 'aria-hidden': 'true' });
  /* Staub im Gegenlicht: feine Teilchen steigen im Lichtkegel hinter dem Kopf auf (Leerlauf mit physikalischer Ursache, #45).
     Nur Kompositor (CSS-Animation), der WebGL-Kanal schläft weiter. Reduzierte Bewegung: kein Staub. */
  const staub = staubErzeugen();
  /* Hero-Text: der einzige Text über dem Film (#56). Der Name wird Lage für Lage gedruckt, die Fuge fährt mit und kühlt ab;
     die Rollen setzt der Druckkopf mit der Brokat-Nadel Zeichen für Zeichen. */
  const zeile = (t, i) => h('span.hz', { vars: { i } }, h('span.hz-t', t), h('i.fuge', { 'aria-hidden': 'true' }));
  const name = h('h2.held-name#tor-name', zeile('Felix Johannes', 0), ' ', zeile('Fox', 1));
  const rolle = h('div.held-rz', h('p.held-rolle', D.felix.rollen.join(' · ')), h('i.held-kopf', { 'aria-hidden': 'true' }));
  const held = h('div.held', name, rolle);
  poster.append(svg, staub, reflex, held);
  const stueck = h('p.stueckliste', ...[['1', 'Kappe'], ['2', 'Brille'], ['3', 'Stehkragen']].map(([n, t]) => h('span', h('b', n), t)));
  const nochmal = h('button.knopf.film-taste', { type: 'button', 'aria-label': 'Hereinlauf noch einmal zeigen' }, glyph('g-play'), 'Hereinlauf');
  const leiste = h('div.poster-leiste', stueck, h('div.poster-tasten', ruhig ? null : nochmal, umsch));
  const kanal = h('div.kanal', poster, leiste);
  const bz = h('div.wert-gross', { 'aria-live': 'off' }, betriebszeit());
  const werkstatt = knopf('Gruß öffnen', { voll: true, glyph: 'g-pfeil', klick: () => B.gehZu('erste-schicht') }); werkstatt.dataset.haupt = '';
  /* Ausweis: eine Instanz je Angabe. Name und Rollen stehen im Bild, Steckbrief im Stammblatt, „Auftrag funken“ in der Haube,
     die Laufzeit im Walzenzählwerk der Haube; die Betriebszeit erscheint nur, wenn das Zählwerk ausgeblendet ist. */
  const ausweis = h('section.ausweis', { 'aria-label': 'Für Felix' },
    h('div.ausweis-kopf', h('span.marke.leise', 'Für Felix · 27.11.2026')),
    h('p.satz', 'Alles Gute zum Geburtstag, Felix.'),
    h('div.knoepfe.tor-handlung', werkstatt),
    h('div.betrieb.nur-schmal', h('span.kennung', 'Betriebszeit seit 27.11.1995 · 00:00'), bz),
    kalenderblatt(B));
  seite.append(h('div.s-tor', kanal, ausweis));
  B.intervall(() => { bz.textContent = betriebszeit(); }, 1000);
  /* Kanal anlegen (einmal), aus dem Einschalten übernehmen oder nur umhängen und fortsetzen */
  const ausMontage = UI.montage && torKennung && !torKennung.tot;
  const neu = !ausMontage && (!KANAL || KANAL.tot);
  if (ausMontage) KANAL = torKennung;
  else if (neu) KANAL = new Kennung(h('canvas.kennung-c', { 'aria-hidden': 'true' }), { modus, fokus: [0.495, 0.43] });   /* Film lädt erst mit „Hereinlauf“ */
  const K = KANAL; UI.kennung = K;
  if (neu) poster.prepend(K.c);
  B.dazu(() => { K.pausieren(); K.beiMarke = null; if (UI.kennung === K) UI.kennung = null; });
  const reflexSetzen = () => { if (!K.bereit) return; const [x, y] = K.glintPunkt(); reflex.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; };
  const sperrflaechen = () => { const rp = poster.getBoundingClientRect(); return [held].map(e => e.getBoundingClientRect()).filter(r => r.width > 0).map(r => ({ x0: r.left - rp.left, y0: r.top - rp.top, x1: r.right - rp.left, y1: r.bottom - rp.top })); };
  const zeichnen = animiert => { if (!B.aktiv) return; K.messen(); bemassungZeichnen(svg, K, SILH, { animiert, sperr: sperrflaechen() }); reflexSetzen(); };
  /* Phasen im Bild: film (nur Film, keine Schrift) → held (Hero-Text druckt) → fertig (Bemaßung zieht sich, Staub, Reflex) */
  const phase = p => { poster.dataset.phase = p; };
  const heldDrucken = () => { held.classList.remove('druckt', 'setzt'); void held.offsetWidth; held.classList.add('druckt'); };
  const rolleSetzen = () => { held.classList.add('setzt'); };
  const fertig = animiert => {
    phase('fertig'); nochmal.disabled = false;
    silhouetteLaden().then(() => zeichnen(animiert));
    const m = speicher.lesen('torModus', 0); if (m !== K.modus) K.setzeModus(m);
  };
  K.beiMarke = m => {
    if (!B.aktiv) return;
    if (m === 'enthuellung') { phase('held'); heldDrucken(); }
    else if (m === 'rolle') rolleSetzen();
    else if (m === 'ende') { if (!held.classList.contains('druckt')) { heldDrucken(); rolleSetzen(); } fertig(true); }
  };
  const filmZeigen = () => {
    phase('film'); nochmal.disabled = true; held.classList.remove('druckt', 'setzt'); svg.textContent = '';
    return K.hereinlauf({ vorlauf: 0.9 }).then(lief => { if (!lief && B.aktiv) { heldDrucken(); rolleSetzen(); fertig(true); } });
  };
  /* Betreten ohne Film: Hero-Text druckt (Betreten des Tors), dann zieht sich die Bemaßung */
  const betreten = () => { phase('held'); heldDrucken(); B.spaeter(rolleSetzen, 700); B.spaeter(() => fertig(true), 1300); };
  if (ausMontage) {
    /* Erstbesuch: der Film läuft schon seit dem Einschalten (20_start.js); das Tor übernimmt dieselbe Leinwand */
    phase('film'); nochmal.disabled = true;   /* Booten, Kanal zuschalten, dann der Hereinlauf (20_start.js, montage) */
    UI.torNachMontage = () => { UI.torNachMontage = null; if (!B.aktiv) return; K.uebernehmen(poster, { fokus: [0.495, 0.43], dprMax: 1.5 }); };
    UI.torOhneFilm = () => { if (B.aktiv && poster.dataset.phase !== 'fertig') betreten(); };
  } else if (neu) { phase('held'); requestAnimationFrame(() => { Promise.all([K.start(), silhouetteLaden()]).then(() => { if (B.aktiv) betreten(); }); }); }
  else { K.setzeModus(modus, false); K.fortsetzen(poster); requestAnimationFrame(() => { if (B.aktiv) betreten(); }); }   /* sofort eingehängt: kein leeres Bild im Wischer */
  let erst = true;
  const ro = new ResizeObserver(() => { if (erst) { erst = false; return; } if ((K.bereit && K.c.isConnected || K.sb && K.sb.isConnected) && poster.dataset.phase === 'fertig') zeichnen(false); }); ro.observe(poster); B.dazu(() => ro.disconnect());
  B.an(poster, 'pointermove', e => { if (!poster.contains(K.c) && !(K.sb && poster.contains(K.sb))) return; const r = poster.getBoundingClientRect(); K.zeiger((e.clientX - r.left) / r.width * 2 - 1, (e.clientY - r.top) / r.height * 2 - 1); });
  B.an(poster, 'pointerleave', () => K.zeiger(0, 0));
  const setze = m => { bP.setAttribute('aria-pressed', m === 1 ? 'true' : 'false'); bL.setAttribute('aria-pressed', m === 0 ? 'true' : 'false'); speicher.schreiben('torModus', m); if (K.phase !== 'lauf') K.setzeModus(m); Klang.spiel('wisch', 0.8); ansage(m ? 'Phosphor' : 'Lack, Originalfarben'); };
  B.an(bP, 'click', () => setze(1)); B.an(bL, 'click', () => setze(0));
  B.an(nochmal, 'click', () => { if (K.phase === 'lauf') return; filmZeigen(); ansage('Hereinlauf'); });
  /* Der Reflex zieht alle 7 s über das rechte Glas: Licht im Bild, keine Markierung darauf. Reduzierte Bewegung: kein Reflex. */
  if (!ruhig) B.intervall(() => { if (poster.dataset.phase !== 'fertig') return; reflexSetzen(); reflex.classList.remove('blitzt'); void reflex.offsetWidth; reflex.classList.add('blitzt'); }, 7000);
  /* Prüfhilfen (werkzeug): Zustand des Hereinlaufs; Uhr auf T anhalten (Film bildgenau gesucht) für den Übergangstest */
  window.__fwFilmStand = T => new Promise(ok => {
    const L = K.hl, F = K.film; if (!L) return ok(false);
    L.halt = T; const t = Math.min(Math.max(T - L.T0, 0), F.v.duration - 0.01);
    if (!F || !F.bereit) return ok(true);
    F.v.pause(); F.v.currentTime = t; F.v.addEventListener('seeked', () => { requestAnimationFrame(() => requestAnimationFrame(() => ok(true))); }, { once: true });
  });
  window.__fwFilmWeiter = T => { const L = K.hl; if (!L) return false; L.halt = null; L.Ts = T; L.t0 = performance.now(); return true; };
  window.__fwFilm = () => { const F = K.film, L = K.hl; return { phase: K.phase, bild: poster.dataset.phase, T: L ? +L.T.toFixed(3) : null, ct: F ? +F.v.currentTime.toFixed(3) : null, rs: F ? F.v.readyState : null, rate: F ? F.v.playbackRate : null, bereit: F ? F.bereit : null, deckung: K.vEl ? +getComputedStyle(K.vEl).opacity : null }; };
};
/* ───────── 01 Felix: Stammblatt (Werkzeichnung mit Schriftfeld), Nachweise (Prüfprotokolle), Laufbahn, Ausrüstung ─────────
   Klon-Checkliste K3/K16: keine Charakterwerte, keine Punktzahl, keine Werte-Spalte, keine Ränge, kein Level.
   Gezeigt werden echte Fakten mit Einheit (Bauhöhe 1 950 mm, Kopfumfang 580 mm) oder markierte Platzhalter. */

/* ───── Messbühne des Stammblatts: Zollstock klappt Glied für Glied auf (Niete nur an den Gelenken), der Höhenreißer fährt
   auf 1 950 mm, Einzelheit Z zeigt das Toleranzband, das Maßband zieht sich auf KU 58 aus. ───── */
function messungZeichnen(g, L, st) {
  g.clearRect(0, 0, L.w, L.h);
  const M = D.stammblatt.masse, e = st.e;
  const bandH = 86, y0 = 26, y1 = L.h - bandH - 18, rw = 20, rx = 20;
  if (y1 - y0 < 120) return;
  const sk = (y1 - y0) / 2000, ym = mm => y1 - mm * sk;
  /* Standfläche */
  g.strokeStyle = P(0.5); g.lineWidth = 1; g.beginPath(); g.moveTo(rx - 12, y1 + 0.5); g.lineTo(rx + rw + 30, y1 + 0.5); g.stroke();
  g.strokeStyle = P(0.2); g.beginPath(); for (let x = rx - 10; x < rx + rw + 30; x += 6) { g.moveTo(x, y1 + 1); g.lineTo(x - 5, y1 + 6); } g.stroke();
  /* Zollstock: 10 Glieder à 200 mm, Gelenke öffnen nacheinander (abwechselnd gefaltet wie ein echter Gliedermaßstab) */
  const Ls = 200 * sk; let px = rx + rw / 2, py = y1, a = -Math.PI / 2; const glieder = [];
  for (let i = 0; i < 10; i++) {
    if (i > 0) { const u = klemme((e - 60 - (i - 1) * 70) / 380, 0, 1); a += (i % 2 ? 1 : -1) * Math.PI * (1 - KURVE.auftritt(u)); }
    const qx = px + Math.cos(a) * Ls, qy = py + Math.sin(a) * Ls; glieder.push([px, py, qx, qy, a]); px = qx; py = qy;
  }
  for (let i = glieder.length - 1; i >= 0; i--) {
    const [ax, ay, bx, by, ag] = glieder[i], nx = -Math.sin(ag) * rw / 2, ny = Math.cos(ag) * rw / 2;
    g.beginPath(); g.moveTo(ax + nx, ay + ny); g.lineTo(bx + nx, by + ny); g.lineTo(bx - nx, by - ny); g.lineTo(ax - nx, ay - ny); g.closePath();
    g.fillStyle = i % 2 ? '#1d100b' : '#26150e'; g.fill(); g.strokeStyle = P(0.6); g.lineWidth = 1; g.stroke();
    g.strokeStyle = P(0.75); g.beginPath();
    for (let mm = 10; mm < 200; mm += 10) { const f = mm / 200, tx = lerp(ax, bx, f), ty = lerp(ay, by, f), l = mm % 100 === 0 ? 0.62 : mm % 50 === 0 ? 0.42 : 0.2; g.moveTo(tx + nx, ty + ny); g.lineTo(tx + nx - nx * 2 * l, ty + ny - ny * 2 * l); }
    g.stroke();
    if (Ls > 26) { g.save(); g.translate(lerp(ax, bx, 0.5) - nx * 0.28, lerp(ay, by, 0.5) - ny * 0.28); g.rotate(ag); g.fillStyle = PH(0.85); g.font = `${SG(11)}px ${SCHRIFT.mono}`; g.textAlign = 'center'; g.fillText(String(i * 20 + 10), 0, 4); g.restore(); }
  }
  /* Niete nur an den Gelenken (Drehpunkte, Feedback #5) */
  for (let i = 1; i < glieder.length; i++) { const [ax, ay] = glieder[i]; g.fillStyle = '#3a2a22'; g.strokeStyle = P(0.75); g.beginPath(); g.arc(ax, ay, 3, 0, TAU); g.fill(); g.stroke(); g.fillStyle = PH(0.8); g.fillRect(ax - 0.6, ay - 0.6, 1.2, 1.2); }
  /* Höhenreißer */
  const v = st.reisser.x, offen = e > 820;
  if (offen) {
    const yr = ym(v), ax0 = rx - 4, ax1 = rx + rw + 52;
    g.fillStyle = '#2a1a13'; g.strokeStyle = PH(0.9); g.fillRect(ax0, yr - 5, rw + 8, 10); g.strokeRect(ax0 + 0.5, yr - 4.5, rw + 7, 9);
    g.save(); g.strokeStyle = PH(0.95); g.lineWidth = 1.4; g.beginPath(); g.moveTo(rx + rw + 4, yr); g.lineTo(ax1, yr); glimm(g, 4, 0.25); g.restore();
    g.fillStyle = HOT(1); g.beginPath(); g.moveTo(ax1, yr); g.lineTo(ax1 + 7, yr - 4); g.lineTo(ax1 + 7, yr + 4); g.closePath(); g.fill();
    /* Lot am Reißer: pendelt aus, wenn der Reißer steht, und bleibt im Luftzug der Werkstatt leicht in Bewegung (Leerlauf, Befund 11) */
    if (st.lot) {
      const lx = ax1 - 10, lyE = y1 - 14, len = lyE - (yr + 6); if (len > 40) {
        const a = st.lot.th, bx = lx + Math.sin(a) * len, by = yr + 6 + Math.cos(a) * len;
        g.strokeStyle = P(0.5); g.lineWidth = 1; g.beginPath(); g.moveTo(lx, yr + 5); g.lineTo(bx, by); g.stroke();
        g.save(); g.translate(bx, by); g.rotate(a); g.fillStyle = '#2a1a13'; g.strokeStyle = PH(0.85); g.beginPath(); g.moveTo(-4, 0); g.lineTo(4, 0); g.lineTo(4, 7); g.lineTo(0, 13); g.lineTo(-4, 7); g.closePath(); g.fill(); g.stroke(); g.restore();
      }
    }
    const tx = ax1 + 14;
    g.fillStyle = PH(1); g.font = `700 ${SG(26)}px ${SCHRIFT.werk}`; g.fillText(tausender(Math.round(v)), tx, yr + 9);
    const w1 = g.measureText(tausender(Math.round(v))).width;
    g.fillStyle = P(0.85); g.font = `700 ${SG(12)}px ${SCHRIFT.werk}`; g.fillText('MM', tx + w1 + 6, yr + 9);
    g.fillStyle = P(0.8); g.font = `${SG(11)}px ${SCHRIFT.mono}`;
    const tol = '± 5 MM · TAGESZEITABHÄNGIG', zweizeilig = tx + g.measureText(tol).width > L.w - 8;
    if (zweizeilig) { g.fillText('± 5 MM', tx, yr + 28); g.fillText('TAGESZEITABHÄNGIG', tx, yr + 44); } else g.fillText(tol, tx, yr + 30);
    /* Einzelheit Z: Ausschnitt 1 935–1 965 mm, Toleranzband 1 945–1 955 */
    const u = klemme((e - 1500) / 420, 0, 1);
    const zx0 = tx, zy0 = yr + (zweizeilig ? 62 : 48), zx1 = L.w - 12, zy1 = Math.min(y1 - 6, zy0 + 170);
    if (u > 0 && zy1 - zy0 > 80 && zx1 - zx0 > 120) {
      g.save(); g.globalAlpha = KURVE.auftritt(u);
      const f = 8, zw = zx1 - zx0, zh = zy1 - zy0;
      g.strokeStyle = P(0.55); g.beginPath(); g.moveTo(zx0 + f, zy0); g.lineTo(zx1, zy0); g.lineTo(zx1, zy1 - f); g.lineTo(zx1 - f, zy1); g.lineTo(zx0, zy1); g.lineTo(zx0, zy0 + f); g.closePath(); g.stroke();
      g.strokeStyle = P(0.35); g.setLineDash([3, 3]); g.beginPath(); g.moveTo(rx + rw + 6, ym(1950) + 6); g.lineTo(zx0 - 2, zy0 + 12); g.stroke(); g.setLineDash([]);
      const zk = (zh - 34) / 30, zyy = mm => zy1 - 12 - (mm - 1935) * zk, sx = zx0 + 18;
      const faktor = [5, 10, 20, 25, 50].reduce((b, c) => Math.abs(c - zk / sk) < Math.abs(b - zk / sk) ? c : b, 10);
      g.fillStyle = P(0.85); g.font = `700 ${SG(11)}px ${SCHRIFT.werk}`;
      { const frei = zw - 20, t = ['EINZELHEIT Z · ' + faktor + ' : 1', 'Z · ' + faktor + ' : 1', 'Z'].find(x => g.measureText(x).width <= frei) || 'Z'; g.fillText(t, zx0 + 12, zy0 + 17); }   /* am schmalen Handy kürzer, nichts läuft aus der Leinwand */
      /* Toleranzband, schraffiert */
      g.save(); g.beginPath(); g.rect(sx, zyy(1955), zw - 46, zyy(1945) - zyy(1955)); g.clip(); g.strokeStyle = PB(0.55); g.beginPath();
      for (let x = sx - zh; x < zx1; x += 6) { g.moveTo(x, zyy(1945)); g.lineTo(x + (zyy(1945) - zyy(1955)), zyy(1955)); } g.stroke(); g.restore();
      g.strokeStyle = PB(0.85); g.beginPath(); g.moveTo(sx, zyy(1955) + 0.5); g.lineTo(sx + zw - 46, zyy(1955) + 0.5); g.moveTo(sx, zyy(1945) + 0.5); g.lineTo(sx + zw - 46, zyy(1945) + 0.5); g.stroke();
      g.strokeStyle = P(0.7); g.beginPath();
      for (let mm = 1935; mm <= 1965; mm++) { const yy = Math.round(zyy(mm)) + 0.5, l = mm % 10 === 0 ? 12 : mm % 5 === 0 ? 8 : 4; g.moveTo(sx, yy); g.lineTo(sx + l, yy); } g.stroke();
      g.fillStyle = P(0.8); g.font = `${SG(11)}px ${SCHRIFT.mono}`;
      for (const mm of [1940, 1960]) g.fillText(tausender(mm), sx + 16, zyy(mm) + 4);   /* 1 950 zeigt der Reißer */
      g.fillStyle = PB(0.95); g.textAlign = 'right'; g.fillText('+5', zx1 - 8, zyy(1955) - 3); g.fillText('−5', zx1 - 8, zyy(1945) + 13); g.textAlign = 'left';
      const yz = zyy(klemme(v, 1935, 1965));
      g.save(); g.strokeStyle = HOT(1); g.lineWidth = 1.6; g.beginPath(); g.moveTo(sx - 4, yz); g.lineTo(sx + zw - 70, yz); glimm(g, 4, 0.3); g.restore();
      g.restore();
    }
  }
  /* Maßband: Kopfumfang, Helmgrößen der Helmlinie (E-011) */
  const yb = L.h - 34, bx0 = 48, bx1 = L.w - 14, X = mm => bx0 + (mm - 540) / 90 * (bx1 - bx0);
  const ub = klemme((e - 1700) / 650, 0, 1), ende = bx0 + KURVE.fahrt(ub) * (bx1 - bx0);
  g.fillStyle = '#22130d'; g.strokeStyle = P(0.6);
  g.beginPath(); g.moveTo(14, yb - 22); g.lineTo(bx0, yb - 22); g.lineTo(bx0, yb + 4); g.lineTo(bx0 - 6, yb + 10); g.lineTo(14, yb + 10); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = P(0.85); g.font = `700 ${SG(11)}px ${SCHRIFT.werk}`; g.fillText('KU', 20, yb - 2);
  if (ub > 0) {
    g.save(); g.beginPath(); g.rect(bx0, yb - 40, ende - bx0, 70); g.clip();
    g.fillStyle = '#1d100b'; g.fillRect(bx0, yb - 14, bx1 - bx0, 14); g.strokeStyle = P(0.5); g.strokeRect(bx0 + 0.5, yb - 13.5, bx1 - bx0 - 1, 13);
    g.strokeStyle = P(0.75); g.beginPath(); for (let mm = 540; mm <= 630; mm += 5) { const x = Math.round(X(mm)) + 0.5, l = mm % 10 === 0 ? 8 : 4; g.moveTo(x, yb - 14); g.lineTo(x, yb - 14 + l); } g.stroke();
    g.fillStyle = P(0.8); g.font = `${SG(11)}px ${SCHRIFT.mono}`; g.textAlign = 'center';
    for (let mm = 550; mm <= 620; mm += 10) g.fillText(String(mm / 10), X(mm), yb + 16);
    /* Größenbänder */
    const kuAn = st.ku.x;
    M.helm.forEach(([a0, a1, n]) => {
      const an = kuAn >= a0 && kuAn < a1 && ub >= 1 && !st.ku.bewegt;
      g.fillStyle = an ? PB(0.9) : P(0.12); g.fillRect(X(a0) + 1, yb - 32, X(a1) - X(a0) - 2, 12);
      g.fillStyle = an ? PH(1) : P(0.75); g.font = `700 ${SG(11)}px ${SCHRIFT.werk}`; g.fillText(n, (X(a0) + X(a1)) / 2, yb - 22);
    });
    g.textAlign = 'left'; g.restore();
    if (ub >= 1) { const xk = X(kuAn); g.save(); g.strokeStyle = HOT(1); g.lineWidth = 1.6; g.beginPath(); g.moveTo(xk, yb - 16); g.lineTo(xk, yb + 2); glimm(g, 4, 0.3); g.restore(); g.fillStyle = HOT(1); g.beginPath(); g.moveTo(xk, yb + 2); g.lineTo(xk - 4, yb + 8); g.lineTo(xk + 4, yb + 8); g.closePath(); g.fill(); }
  }
}

ANSICHTEN['felix/stammblatt'] = (seite, B) => {
  const S = D.stammblatt, M = S.masse;
  /* Höhenreißer kritisch gedämpft (d = 2√k): er fährt auf 1 950 mm und schwingt nicht über (vorher zeigte er kurz 2 057 mm) */
  const st = { e: ruhig ? 1e9 : 0, reisser: new Feder(ruhig ? M.hoehe : 0, 70, 17), ku: new Feder(ruhig ? M.ku : 540, 140, 24), lot: { th: 0, w: 0 } };
  const host = h('div.buehne.sb-buehne');
  let stoss = 0;
  const L = B.leinwand(host, { dauernd: true, fps: 30, zeichne: (g, Lw, dt) => {
    st.e += dt;
    if (st.e > 820) st.reisser.ziel = M.hoehe;
    if (st.e > 2350) st.ku.ziel = M.ku;
    const a = st.reisser.schritt(dt), b = st.ku.schritt(dt); st.ku.bewegt = b;
    if (Math.floor(st.e / 140) !== Math.floor((st.e - dt) / 140) && st.e > 820 && a) Klang.spiel('zeiger');
    /* Lot: gedämpftes Pendel (Periode ≈ 2,4 s), der fahrende Reißer stößt es an, danach kleine Luftstöße */
    if (!ruhig) { const s2 = Math.min(dt, 50) / 1000, om = TAU / 2.4; if (a) st.lot.w += (st.reisser.v > 0 ? -1 : 1) * 0.0009 * Math.min(40, Math.abs(st.reisser.v)) * s2 * 60;
      if ((stoss -= dt) < 0) { stoss = 2600 + Math.random() * 2400; if (!a) st.lot.w += (Math.random() - 0.5) * 0.05; }
      st.lot.w += (-om * om * st.lot.th - 0.35 * st.lot.w) * s2; st.lot.th = klemme(st.lot.th + st.lot.w * s2, -0.12, 0.12); }
    messungZeichnen(g, Lw, st);
    if (ruhig && st.e > 3400 && !a && !b) Lw.dauernd(false);
  } });
  const nachmessen = knopf('Nachmessen', { glyph: 'g-messschieber', klick: () => { st.e = 0; st.reisser.setze(0); st.ku.setze(540); L.dauernd(true); Klang.spiel('rast'); ansage('Bauhöhe wird gemessen'); } });
  const block = (cls, titel, zone, ...inhalt) => h('section.sb-block.' + cls, h('div.sb-kopf', h('h3', titel), h('span.zone', { 'aria-hidden': 'true' }, zone)), ...inhalt);
  const zonen = (n, art) => h('div.zr.zr-' + art, { 'aria-hidden': 'true' }, ...Array.from({ length: n }, (_, i) => h('span', art === 'o' || art === 'u' ? String(i + 1) : 'ABCD'[i])));
  const feld = h('div.schriftfeld', { role: 'group', 'aria-label': 'Schriftfeld' },
    h('div.sf-zelle.sf-benennung', h('span', 'Benennung'), h('b', 'Felix Johannes Fox')),
    h('div.sf-zelle', h('span', 'Sachnummer'), h('b', S.nummer)),
    h('div.sf-zelle', h('span', 'Blatt'), h('b', S.blatt)),
    h('div.sf-zelle', h('span', 'Maßstab'), h('b', '1 : 1')),
    h('div.sf-zelle', h('span', 'Allg.-Toleranz'), h('b', 'ISO 2768-m')),
    h('div.sf-zelle', h('span', 'Gezeichnet'), h('b', 'Familie Fox')),
    h('div.sf-zelle', h('span', 'Geprüft'), h('b.ph', { title: 'offen: S-04' }, 'sein Bruder')));
  const blatt = h('section.zeichnung', { 'aria-labelledby': 'sb-titel' },
    zonen(6, 'o'), zonen(6, 'u'), zonen(4, 'l'), zonen(4, 'r'),
    h('div.zeichnung-feld',
      h('header.sb-titelblock', h('span.kennung', 'Stammblatt · ' + S.nummer + ' · Werksnorm FW 27.11'), h('h2.titel#sb-titel', 'Felix Johannes' + NB + 'Fox'), h('p.satz.ph', { title: 'offen: ' + S.satz.ph }, S.satz.text)),
      block('sb-kennung', 'Kennung', 'A2', daten(S.kennung)),
      block('sb-taetig', 'Tätigkeit', 'B2', daten(S.taetigkeit)),
      h('section.sb-block.sb-mass', h('div.sb-kopf', h('h3', 'Abmessungen'), nachmessen, h('span.zone', { 'aria-hidden': 'true' }, 'A5')), host,
        h('div.sr', daten([['Bauhöhe', tausender(M.hoehe) + ' mm ± ' + M.toleranz + ' mm, tageszeitabhängig'], ['Kopfumfang', M.ku + ' mm, KU ' + M.ku / 10 + ', Helmgröße M der Helmlinie']]))),
      block('sb-vorlieben', 'Vorlieben', 'C2', daten(S.vorlieben)),
      feld));
  seite.append(h('div.s-stammblatt', blatt));
};

/* ───── Nachweise: Prüfprotokoll mit Werkstück, Beleg, Datum, Prüfer und Prüfstempel. Keine Ränge, kein „n von 5“ (K2). ───── */
function nachweisZeichnen(g, L, k, nr, p, zitter, cursor) {
  g.clearRect(0, 0, L.w, L.h);
  const m = 14, x0 = m + (zitter || 0), y0 = m, w = L.w - m * 2, hh = L.h - m * 2, f = 14, kompakt = L.w < 460;
  /* Blattkontur mit Fasen wird geplottet */
  const kontur = [[x0 + f, y0], [x0 + w, y0], [x0 + w, y0 + hh - f], [x0 + w - f, y0 + hh], [x0, y0 + hh], [x0, y0 + f], [x0 + f, y0]];
  let ges = 0; const seg = []; for (let i = 1; i < kontur.length; i++) { const l = Math.hypot(kontur[i][0] - kontur[i - 1][0], kontur[i][1] - kontur[i - 1][1]); seg.push(l); ges += l; }
  let rest = klemme(p / 0.2, 0, 1) * ges, spitze = null;
  g.strokeStyle = P(0.55); g.lineWidth = 1; g.beginPath(); g.moveTo(kontur[0][0], kontur[0][1]);
  for (let i = 1; i < kontur.length && rest > 0; i++) { const u = Math.min(1, rest / seg[i - 1]); rest -= seg[i - 1]; const q = [lerp(kontur[i - 1][0], kontur[i][0], u), lerp(kontur[i - 1][1], kontur[i][1], u)]; g.lineTo(q[0], q[1]); spitze = q; }
  g.stroke(); if (p < 0.2 && spitze) glut(g, spitze[0], spitze[1]);
  const tipp = (text, x, y, von, bis, font, farbe) => { const u = klemme((p - von) / (bis - von), 0, 1); if (u <= 0) return; const n = Math.round(text.length * u); g.font = font; g.fillStyle = farbe; g.fillText(text.slice(0, n), x, y); if (u < 1) { const tw = g.measureText(text.slice(0, n)).width; g.fillStyle = HOT(0.95); g.fillRect(x + tw + 2, y - 10, 7, 12); } };
  const sx = x0 + 20;
  /* Prüfstempel oben rechts: Lage zuerst, damit die Zeilen ihm ausweichen */
  const r = kompakt ? 40 : 52, scx = x0 + w - r - 18, scy = y0 + r + 16;
  /* Bei kurzen Bühnen (720er-Schirm) rückt das Protokoll zusammen, damit keine Zeile auf der Blattkante steht */
  const eng = hh < 270, yT = eng ? 26 : 32, yN = eng ? 42 : 52, yL = eng ? 51.5 : 64.5, yZ = eng ? 70 : 90, zh = eng ? 13 : 16, zg = eng ? 7 : 10;
  tipp('PRÜFPROTOKOLL', sx, y0 + yT, 0.14, 0.26, `700 ${SG(kompakt ? 13 : 15)}px ${SCHRIFT.werk}`, PH(0.95));
  /* Normzeile: die längste Fassung, die links neben dem Stempel Platz hat (am schmalen Handy lief sie 5–20 px aus der Leinwand) */
  g.font = `${SG(11)}px ${SCHRIFT.mono}`;
  const normFrei = (scx - r - 12) - sx, norm = ['WERKSNORM FW 27.11 · BLATT N-' + pad(nr), 'FW 27.11 · BLATT N-' + pad(nr), 'BLATT N-' + pad(nr)].find(t => g.measureText(t).width <= normFrei) || 'N-' + pad(nr);
  tipp(norm, sx, y0 + yN, 0.2, 0.32, `${SG(11)}px ${SCHRIFT.mono}`, P(0.78));
  if (p > 0.28) { g.strokeStyle = P(0.25); g.beginPath(); g.moveTo(sx, y0 + yL); g.lineTo(x0 + w - 18, y0 + yL); g.stroke(); }
  /* Kennungen (S-xx) nur im Prüfmodus, ohne Warnfarbe (Prüfung 18.10., Befund 9/13) */
  const zeilen = [['FACH', k.name], ['INHABER', 'F. J. Fox · Baujahr 1995'], ['WERKSTÜCK', k.werkstueck], ['BELEG', k.beleg + kz(k.bph)], ...(k.datum ? [['DATUM', k.datum]] : []), ['PRÜFER', k.pruefer + kz(k.pph)]];
  let letzt = null;
  const lx = kompakt ? 92 : 112, fz = SG(12);
  let y = y0 + yZ;
  zeilen.forEach(([a, b], i) => {
    g.font = `700 ${fz}px ${SCHRIFT.werk}`;
    const neben = y - 14 < scy + r + 8 ? scx - r - 12 : x0 + w - 18;   /* neben dem Stempel schmaler */
    const breite = neben - (sx + lx), worte = b.toUpperCase().split(' '), reihen = [''];
    worte.forEach(wd => { const t = reihen[reihen.length - 1] ? reihen[reihen.length - 1] + ' ' + wd : wd; if (g.measureText(t).width > breite && reihen[reihen.length - 1]) reihen.push(wd); else reihen[reihen.length - 1] = t; });
    tipp(a, sx, y, 0.32 + i * 0.045, 0.38 + i * 0.045, `${SG(11)}px ${SCHRIFT.mono}`, P(0.65));
    reihen.forEach((t, j) => tipp(t, sx + lx, y + j * zh, 0.34 + i * 0.045, 0.46 + i * 0.045, `700 ${fz}px ${SCHRIFT.werk}`, /FOLGT|S-\d/.test(t) ? P(0.75) : PH(0.9)));
    if (i === zeilen.length - 1) { g.font = `700 ${fz}px ${SCHRIFT.werk}`; letzt = [sx + lx + g.measureText(reihen[reihen.length - 1]).width + 3, y + (reihen.length - 1) * zh]; }
    y += zg + reihen.length * zh;
  });
  /* Leerlauf: der Schreibkopf wartet am Zeilenende (Cursorblock blinkt), Prüfung 18.10., Befund 11 */
  if (cursor && letzt && p >= 1) { g.fillStyle = HOT(0.9); g.fillRect(letzt[0], letzt[1] - 10, 7, 12); }
  /* Unterschrift des Prüfers: wird mit der Feder gezogen */
  const yu = Math.max(y + 22, y0 + hh - 46);
  if (yu + 24 < y0 + hh - 4) {
    const u = klemme((p - 0.7) / 0.18, 0, 1);
    g.strokeStyle = P(0.35); g.beginPath(); g.moveTo(sx, yu + 6.5); g.lineTo(sx + Math.min(260, w - 60), yu + 6.5); g.stroke();
    g.fillStyle = P(0.65); g.font = `${SG(11)}px ${SCHRIFT.mono}`; g.fillText('PRÜFER · UNTERSCHRIFT', sx, yu + 22);
    /* Unterschrift nur, wenn geprüft wurde (Datum liegt vor). Sonst ehrlich: „Unterschrift folgt“ (Prüfung 18.10., Klein 10) */
    if (u > 0 && k.datum) { g.save(); const tw = 240; g.beginPath(); g.rect(sx, yu - 24, tw * u, 34); g.clip(); g.fillStyle = PH(0.95); g.font = `italic ${SG(20)}px ${SCHRIFT.bodoni}`; g.fillText(k.pruefer, sx + 4, yu + 2); g.restore(); }
    else if (u > 0) { g.save(); g.globalAlpha = u; g.fillStyle = P(0.7); g.font = `${SG(11)}px ${SCHRIFT.mono}`;  g.restore(); }
  }
  /* Nachweis-Stempel: Umschrift NACHWEIS / FOXWERK, in der Mitte „BELEGT“ (ein Beleg liegt vor) oder „OFFEN“. Kein „GEPRÜFT“,
     solange Datum und Prüfer fehlen (Ehrlichkeitsregel). */
  const us = klemme((p - 0.8) / 0.12, 0, 1);
  if (us > 0) {
    const sc = lerp(1.7, 1, KURVE.auftritt(us));
    g.save(); g.translate(scx, scy); g.rotate(-0.16); g.scale(sc, sc); g.globalAlpha = klemme(us * 1.6, 0, 1);
    const farbe = k.echt ? PB(0.95) : P(0.7);
    g.strokeStyle = farbe; g.fillStyle = farbe; g.lineWidth = 2; g.shadowColor = PB(0.6); g.shadowBlur = k.echt ? 6 : 0;
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); g.lineWidth = 1; g.beginPath(); g.arc(0, 0, r - 7, 0, TAU); g.stroke();
    g.font = `700 ${SG(11)}px ${SCHRIFT.werk}`; g.textAlign = 'center';
    const bogen = (txt, rr, richtung) => { const schritt = 0.2 * (54 / r), n = txt.length; [...txt].forEach((ch, i) => { const a = richtung > 0 ? (i - (n - 1) / 2) * schritt : ((n - 1) / 2 - i) * schritt; g.save(); g.rotate(a); g.translate(0, -rr * richtung); g.fillText(ch, 0, richtung > 0 ? 3 : 4); g.restore(); }); };
    bogen(k.datum ? 'GEPRÜFT' : 'NACHWEIS', r - 14, 1); bogen('FOXWERK', r - 14, -1);
    g.font = `700 ${SG(kompakt ? 13 : 15)}px ${SCHRIFT.werk}`; g.fillText(k.echt ? 'BELEGT' : 'OFFEN', 0, 5);
    g.restore(); g.textAlign = 'left';
  }
}
ANSICHTEN['felix/nachweise'] = (seite, B, ctx) => {
  const K = D.nachweise;
  const titel = h('h2.titel'), unterz = h('p.unterzeile'), text = h('p.text'), marke = h('span.marke.leise');
  const host = h('div.buehne.nachweis');
  let aktiv = 0, p = 0, gestempelt = false, zitter = 0, cursor = false;
  const L = B.leinwand(host, { dauernd: true, zeichne: (g, Lw, dt, t) => {
    p = ruhig ? 1 : Math.min(1, p + dt / 3200);
    if (p > 0.88 && !gestempelt) { gestempelt = true; zitter = 3; Klang.spiel('stempel'); }
    zitter *= Math.exp(-dt / 60);
    nachweisZeichnen(g, Lw, K[aktiv], aktiv + 1, p, zitter > 0.2 ? Math.sin(t / 16) * zitter : 0, cursor);
    if (p >= 1 && zitter < 0.2) Lw.dauernd(false);
  } });
  if (!ruhig) B.intervall(() => { if (p >= 1) { cursor = !cursor; L.neu(); } }, 530);
  const start = Math.max(0, K.findIndex(x => x.id === ctx.p));
  const li = liste(B, {
    label: 'Nachweise', klasse: 'nw-zeile', spalten: '30px 1fr auto', kopf: ['', 'Fach · Werkstück', 'Stand'], eintraege: K, start, punkt: { basis: 'felix/nachweise', id: x => x.id },
    zeile: k => [glyph(k.glyph), h('span', h('span.z-titel', k.name), h('span.z-unter', k.werkstueck)), h('span.z-stand' + (k.echt ? '.belegt' : ''), k.echt ? 'belegt' : 'offen')],
    wahl: i => {
      aktiv = i; const k = K[i];
      titel.textContent = k.name; unterz.textContent = `Nachweis ${pad(i + 1)} · ${k.zusatz}`; text.textContent = k.text;
      marke.textContent = k.echt ? 'Beleg liegt vor' : 'offen';
      p = 0; gestempelt = false; cursor = false; L.dauernd(true);
    }
  });
  seite.append(h('div.s-werkstoff.s-nachweise',
    h('div.links', tafel('Nachweise', null, li.el), h('p.feld-hilfe', 'Belegt heißt: ein Werkstück oder eine Urkunde liegt vor. Geprüft und unterschrieben wird, sobald Datum und Prüfer feststehen.')),
    h('div.kw-detail',
      h('div.kw-kopf', h('div', titel, unterz), marke),
      tafel('Prüfprotokoll', null, host),
      h('div.kw-fuss.nur-text', text))));
  const t = host.parentElement; t.style.display = 'grid'; t.style.gridTemplateRows = 'auto minmax(0,1fr)';
};

/* Laufbahn als Reihenfolge-Kette ohne Jahresskala (Prüfung 18.10., Kl-1/Befund 13): undatierte Stationen stehen in ihrer
   Reihenfolge, nicht auf einem erfundenen Jahr. Positionsnummern wie auf einer Zeichnung, Texte in der Liste darunter.
   Leerlauf: die Düse druckt am Ende weiter (FOXWERK läuft). */
/* Laufbahn als Druckweg (Prüfung 18.10., Kl-1 und Befund 13): keine Jahresskala, nur die Reihenfolge. Die Stationen stehen in einem
   Raster; die Druckraupe zieht als Linie über jede Reihe (statt einer Tafellinie), am Reihenende fährt die Düse ohne Extrusion
   (gestrichelt, Leerfahrt G0) zum Anfang der nächsten Reihe. Belegte Jahre stehen nur im Text, nie auf der Leinwand: so kann sich
   am Handy nichts überlagern (vorher „2026“ zweimal übereinander). Leerlauf: die Düse bügelt die letzte Reihe nach (Ironing). */
ANSICHTEN['felix/laufbahn'] = (seite, B) => {
  const LB = D.laufbahn;
  const lb = h('ol.lb-liste', ...LB.map((s, i) => h('li.lb-punkt' + (s.jahr ? '.belegt' : ''), h('em', pad(i + 1) + (s.jahr ? ' · ' + s.jahr : '')), h('b', s.titel), h('span', s.text))));
  const weg = h('div.lb-weg', lb);
  let p = ruhig ? 1 : 0, idle = 0, bahn = null;
  /* Bahn aus den Lagen der Stationen: Reihen nach oberer Kante, Raupe von der ersten bis zur letzten Station, Leerfahrten dazwischen */
  const bahnMessen = L => {
    const r0 = weg.getBoundingClientRect(), pts = [...lb.children].map(li => { const r = li.getBoundingClientRect(); return { x0: r.left - r0.left, x1: r.right - r0.left, y: Math.round(r.top - r0.top) + 9.5 }; });   /* Raupe 9 px unter der Zellkante: die Rauten liegen ganz in der Leinwand */
    if (!pts.length) return null;
    const reihen = []; pts.forEach((q, i) => { const r = reihen[reihen.length - 1]; if (r && Math.abs(r.y - q.y) < 4) r.st.push(i); else reihen.push({ y: q.y, st: [i] }); });
    const S = [], stationen = [];
    reihen.forEach((r, k) => {
      const a = pts[r.st[0]], z = pts[r.st[r.st.length - 1]], xa = a.x0 + 2, xe = z.x1 - 2;
      if (k) { const v = S[S.length - 1]; const xr = Math.min(L.w - 3, v.b[0] + 1); S.push({ g0: true, a: v.b, b: [xr, v.b[1]] }, { g0: true, a: [xr, v.b[1]], b: [xr, r.y] }, { g0: true, a: [xr, r.y], b: [xa, r.y] }); }
      const s0 = S.length; S.push({ a: [xa, r.y], b: [xe, r.y] });
      r.st.forEach(i => stationen.push({ i, x: pts[i].x0 + 9, y: r.y, seg: s0 }));
    });
    /* Zeitlänge: Leerfahrten zählen nur ein Drittel (die Düse fährt ohne Extrusion schnell) */
    let ges = 0; S.forEach(s => { s.len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]); s.t0 = ges; ges += s.len * (s.g0 ? 0.33 : 1); s.t1 = ges; });
    stationen.forEach(st => { const s = S[st.seg]; st.t = s.t0 + (st.x - s.a[0]) / Math.max(1, s.len) * (s.t1 - s.t0); });
    return { S, stationen, ges, letzte: S[S.length - 1] };
  };
  const L = B.leinwand(weg, { dauernd: !ruhig, fps: 30, groesse: () => { bahn = null; }, zeichne: (g, Lw, dt) => {
    if (!bahn) bahn = bahnMessen(Lw); if (!bahn) return;
    if (!ruhig) { p = Math.min(1, p + dt / 3600); if (p >= 1) idle += dt; }
    g.clearRect(0, 0, Lw.w, Lw.h);
    const kopfT = KURVE.fahrt(p) * bahn.ges; let kopf = null;
    g.save(); g.lineCap = 'butt';
    for (const s of bahn.S) {
      if (kopfT <= s.t0) break;
      const u = klemme((kopfT - s.t0) / Math.max(1e-6, s.t1 - s.t0), 0, 1), bx = lerp(s.a[0], s.b[0], u), by = lerp(s.a[1], s.b[1], u);
      if (s.g0) { g.setLineDash([3, 5]); g.strokeStyle = P(0.32); g.lineWidth = 1; }
      else { g.setLineDash([]); g.strokeStyle = P(0.62); g.lineWidth = 2; }
      g.beginPath(); g.moveTo(s.a[0], s.a[1]); g.lineTo(bx, by); g.stroke();
      kopf = { x: bx, y: by, g0: s.g0 };
    }
    g.setLineDash([]);
    /* hinter der Düse kühlt die Raupe ab: die letzten 90 px glühen */
    if (kopf && !kopf.g0 && p < 1) { const grd = g.createLinearGradient(kopf.x - 90, 0, kopf.x, 0); grd.addColorStop(0, HOT(0)); grd.addColorStop(1, HOT(0.9)); g.strokeStyle = grd; g.lineWidth = 2; g.beginPath(); g.moveTo(Math.max(kopf.x - 90, 0), kopf.y); g.lineTo(kopf.x, kopf.y); g.stroke(); }
    g.restore();
    /* Stationen: Raute auf der Raupe; belegt (Jahr bekannt) in Brokat, sonst gestrichelt */
    for (const st of bahn.stationen) {
      const erreicht = kopfT >= st.t - 0.5, s = LB[st.i];
      g.save(); g.translate(st.x, st.y); g.rotate(Math.PI / 4);
      g.fillStyle = erreicht ? (s.jahr ? PB(0.95) : '#120806') : '#0d0605'; g.strokeStyle = erreicht ? PH(0.95) : P(0.3); g.lineWidth = 1.2;
      if (!s.jahr) g.setLineDash([2, 2]);
      g.fillRect(-5, -5, 10, 10); g.strokeRect(-5, -5, 10, 10); g.restore();
    }
    /* Düse: während des Drucks an der Raupe; danach bügelt sie die letzte Reihe ohne Extrusion nach */
    if (p < 1 && kopf) glut(g, kopf.x, kopf.y, 2.6);
    else if (!ruhig) {
      const s = bahn.letzte, st = bahn.stationen[bahn.stationen.length - 1], xa = st ? st.x + 14 : s.a[0], u = (1 - Math.cos(idle / 2800 * Math.PI)) / 2, x = lerp(xa, s.b[0] - 2, u);
      g.save(); g.strokeStyle = HOT(0.35); g.lineWidth = 2; g.beginPath(); g.moveTo(Math.max(xa, x - 40), s.b[1]); g.lineTo(x, s.b[1]); g.stroke(); g.restore();
      glut(g, x, s.b[1], 2);
    }
    if (ruhig) Lw.dauernd(false);
  } });
  L.c.classList.add('lb-zug');
  seite.append(h('div.s-laufbahn', tafel('Laufbahn', 'Reihenfolge · zwei Jahre belegt', weg)));
};

/* Markenzeichen: Liste + Plotterblatt. Jedes Stück wird als Konstruktionszeichnung geplottet, mit Maßen, wo sie bekannt sind. */
ANSICHTEN['felix/markenzeichen'] = (seite, B, ctx) => {
  const A = D.markenzeichen;
  const titel = h('h2.titel'), unterz = h('p.unterzeile'), notiz = h('p.text'), dHost = h('div'), farbHost = h('div');
  const host = h('div.buehne.plot');
  let aktiv = 0, E = null, p = 0, nz = null, geplant = false;
  const L = B.leinwand(host, { dauernd: true, fps: 30, groesse: Lw => { E = plotBlatt(Lw, BLAETTER[A[aktiv].id], 'A-' + pad(aktiv + 1), A[aktiv].name); }, zeichne: (g, Lw, dt, t) => {
    if (!E) E = plotBlatt(Lw, BLAETTER[A[aktiv].id], 'A-' + pad(aktiv + 1), A[aktiv].name);
    p = ruhig ? 1 : Math.min(1, p + dt / 3400);
    if (nz) { nz.u += dt / 900; if (nz.u > 1.2) nz = null; }
    entwurfZeichnen(g, Lw, E, KURVE.auftritt(p), t, A[aktiv].name, nz);
    /* Leerlauf: der Plotterstift zieht in Abständen eine Kontur nach (Prüfung 18.10., Befund 11) */
    if (p >= 1 && !nz) { Lw.dauernd(false); if (!ruhig && !geplant) { geplant = true; B.spaeter(() => { geplant = false; if (E) { nz = { i: 1 + Math.floor(Math.random() * (E.S.length - 1)), u: 0 }; Lw.dauernd(true); } }, 3400 + Math.random() * 1600); } }
  } });
  const start = Math.max(0, A.findIndex(x => x.id === ctx.p));
  const li = liste(B, {
    label: 'Markenzeichen', klasse: 'aus-zeile', spalten: '30px 1fr', eintraege: A, start, punkt: { basis: 'felix/markenzeichen', id: x => x.id },
    zeile: a => [glyph(a.glyph), h('span', h('span.z-titel', a.name), h('span.z-unter', a.zeile))],
    wahl: i => {
      aktiv = i; const a = A[i];
      titel.textContent = a.name; unterz.textContent = `Stück ${pad(i + 1)} · ${a.zeile}`; notiz.textContent = a.notiz;
      dHost.textContent = ''; farbHost.textContent = ''; dHost.append(daten([['Quelle', a.quelle + kz(a.ph)]]));
      if (a.farben) farbHost.append(h('div.farbreihe.gross', { 'aria-label': 'Gemessene Farben ' + a.farben.join(', ') }, ...a.farben.map((f, k) => h('span', h('i', { style: { background: f } }), h('b', ['Schatten', 'Grund', 'Muster', 'Glanz'][k]), f))));
      E = null; p = 0; nz = null; L.dauernd(true);
    }
  });
  seite.append(h('div.s-werkstoff.s-ausruestung2',
    h('div.links', tafel('Markenzeichen', null, li.el)),
    h('div.kw-detail',
      h('div.kw-kopf', h('div', titel, unterz)),
      tafel('Konstruktionszeichnung', null, host),
      h('div.kw-fuss', h('div', notiz, farbHost), dHost))));
  const t = host.parentElement; t.style.display = 'grid'; t.style.gridTemplateRows = 'auto minmax(0,1fr)';
};
/* ───────── 02 Werkstatt: Exponate (nur echte Arbeiten; ohne Freigabe als Zeichnung) und der Drucker mit echten Schnittdaten ───────── */
/* ───── Mandalorianer-Helm: 3D-Platzhalter als Schichtkonturen (Rekonstruktion nach Fotos, schematisch) ─────
   Fan-Arbeit, nicht verkäuflich (E-011 Punkt 4). Kuppel, kastiges Gesicht, ausgestellte Wangen, Ohrkapseln, T-Visier
   als Aussparung. Wird von unten Schicht für Schicht gedruckt; die aktuelle Lage glüht. Ziehen dreht. */
let MANDO = null;
function mandoBauen() {
  if (MANDO) return MANDO;
  const lagen = [], N = 54, y0 = -0.62, y1 = 0.6, M = 84;
  /* Querschnitt je Höhe: Kuppel oben, kastiges Gesicht (hoher Superellipsen-Exponent), unten ausgestellte Wangen */
  const halb = y => y > 0.12 ? [Math.sqrt(Math.max(0, 0.25 - (y - 0.12) ** 2)) / 0.5 * 0.5, Math.sqrt(Math.max(0, 0.25 - (y - 0.12) ** 2)) / 0.5 * 0.53, 2.2]
    : y > -0.38 ? [0.5, 0.53 - Math.max(0, -y - 0.05) * 0.08, 3.4]
    : [0.5 + (-0.38 - y) * 1.05, 0.5 + (-0.38 - y) * 0.3, 3.4];
  const visier = (x, y, z) => z > 0.15 && ((Math.abs(x) < 0.34 && y > 0.0 && y < 0.11) || (Math.abs(x) < 0.07 && y > -0.36 && y <= 0.0));
  for (let j = 0; j <= N; j++) {
    const y = y0 + j / N * (y1 - y0), [a, b, n] = halb(y); if (a < 0.02) continue;
    const pts = [];
    for (let i = 0; i <= M; i++) {
      const th = i / M * TAU, s = Math.sin(th), c = Math.cos(th);
      const x = a * Math.sign(s) * Math.pow(Math.abs(s), 2 / n), z = b * Math.sign(c) * Math.pow(Math.abs(c), 2 / n);
      pts.push(visier(x, y, z) ? null : [x, y, z]);
    }
    lagen.push({ y, pts });
  }
  const T = [[-0.34, 0.11], [0.34, 0.11], [0.34, 0.0], [0.07, 0.0], [0.07, -0.36], [-0.07, -0.36], [-0.07, 0.0], [-0.34, 0.0], [-0.34, 0.11]];
  const kontur = T.map(([x, y]) => { const [a, b, n] = halb(y); const q = Math.min(1, Math.abs(x) / a); return [x, y, b * Math.pow(Math.max(0, 1 - Math.pow(q, n)), 1 / n)]; });
  MANDO = { lagen, kontur };
  return MANDO;
}
function mandoZeichnen(g, L, st) {
  const H = mandoBauen();
  g.clearRect(0, 0, L.w, L.h);
  const cx = L.w / 2, cy = L.h / 2 + 4, f = Math.min(L.w * 0.5, (L.h - 16) / 1.36);
  const cY = Math.cos(st.ry), sY = Math.sin(st.ry), cX = Math.cos(st.rx), sX = Math.sin(st.rx), D0 = 3;
  const proj = (x, y, z) => { let X = x * cY + z * sY, Zz = -x * sY + z * cY; const Y = y * cX - Zz * sX; Zz = y * sX + Zz * cX; const k = D0 / (D0 - Zz); return [cx + X * f * k, cy - Y * f * k, Zz]; };
  /* Hüllquader (gestrichelt): Maße folgen mit den Druckdateien */
  g.save(); g.setLineDash([4, 4]); g.strokeStyle = P(0.16); g.lineWidth = 1;
  const E = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(([x, y, z]) => proj(x * 0.7, -0.01 + y * 0.61, z * 0.62));
  g.beginPath(); for (const [i, j] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) { g.moveTo(E[i][0], E[i][1]); g.lineTo(E[j][0], E[j][1]); } g.stroke(); g.restore();
  const bis = Math.floor(st.bis * H.lagen.length);
  g.save(); g.globalCompositeOperation = 'screen'; g.lineWidth = 1;   /* „screen“: kein Bernstein durch Aufaddieren (Kl-4) */
  for (let k = 0; k < Math.min(bis, H.lagen.length); k++) {
    const lage = H.lagen[k], heiss = k === bis - 1 && st.bis < 1;
    let vorn = new Path2D(), hinten = new Path2D(), an = false, letzt = null;
    for (const q of lage.pts) {
      if (!q) { an = false; continue; }
      const p = proj(q[0], q[1], q[2]), ziel = p[2] > -0.05 ? vorn : hinten;
      if (!an || letzt !== ziel) { ziel.moveTo(p[0], p[1]); an = true; letzt = ziel; } else ziel.lineTo(p[0], p[1]);
    }
    g.strokeStyle = P(0.16); g.stroke(hinten);
    g.strokeStyle = heiss ? HOT(1) : (k % 5 === 0 ? PH(0.72) : P(0.5)); g.stroke(vorn);
  }
  /* Ohrkapseln */
  if (st.bis > 0.55) for (const sx of [-1, 1]) for (let r = 0.04; r < 0.11; r += 0.033) { g.strokeStyle = P(0.55); g.beginPath(); for (let i = 0; i <= 28; i++) { const a = i / 28 * TAU, p = proj(sx * 0.53, -0.04 + Math.sin(a) * r, Math.cos(a) * r); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); } g.stroke(); }
  g.restore();
  /* T-Visier: dunkle Aussparung mit Brokat-Kante, damit die Form sofort als Mandalorianer-Helm lesbar ist (Prüfung 18.10.) */
  if (st.bis > 0.62) {
    const vorn = proj(0, 0.05, 0.6)[2] > -0.05;
    g.save(); g.beginPath(); H.kontur.forEach((q, i) => { const p = proj(q[0], q[1], q[2] + 0.004); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }); g.closePath();
    if (vorn) { g.fillStyle = 'rgba(6,3,2,.92)'; g.fill(); }
    g.strokeStyle = PB(vorn ? 0.95 : 0.35); g.lineWidth = 1.5; glimm(g, 4, vorn ? 0.3 : 0); g.restore();
  }
  return { lagen: H.lagen.length, gedruckt: Math.min(bis, H.lagen.length) };
}

function exponatDetail(B, e, host, opt = {}) {
  const buehne = h('div.buehne.detail-buehne' + (opt.gross ? '.gross' : ''));
  const kopf = e.modell ? 'Rekonstruktion · 3D' : e.fotos ? 'Bauprotokoll' : 'Entwurfszeichnung';
  const meta = e.modell ? 'schematisch' : e.fotos ? e.marke : '';
  const stufen = e.stufen ? h('ol.bauprotokoll', { 'aria-label': 'Bauprotokoll' }, ...e.stufen.map(([n, f], i) => h('li' + (f ? '.belegt' : ''), { style: { animationDelay: (0.2 + i * 0.12) + 's' } }, h('i', { 'aria-hidden': 'true' }), h('b', n), h('span', f || '')))) : null;
  const kennz = e.modell ? h('p.kennzeichnung', h('b', 'Rekonstruktion'), h('b', 'Fan-Arbeit'), h('b', 'nicht verkäuflich')) : null;
  let fuss = null;
  if (e.modell) {
    const zaehl = h('b', '—');
    fuss = h('div.buehne-fuss', h('span', 'Schicht ', zaehl), h('span.nur-zeiger', 'Ziehen dreht'));
    /* Start ¾ von vorn (T-Visier sichtbar); nach dem Druck pendelt der Helm ruhig um diese Ansicht, Ziehen dreht frei */
    const st = { ry: 0.5, rx: 0.16, bis: ruhig ? 1 : 0 };
    let zieht = false, x0 = 0, ry0 = 0, basis = 0.5, zeit = 0;
    B.leinwand(buehne, { dauernd: !ruhig, dprMax: 1.5, fps: 30, zeichne: (g, L, dt) => {
      if (st.bis >= 1 && !zieht && !ruhig) { zeit += dt; st.ry = basis + Math.sin(zeit / 14000 * TAU) * 0.55; }
      st.bis = ruhig ? 1 : Math.min(1, st.bis + dt / 3200);
      const r = mandoZeichnen(g, L, st); zaehl.textContent = pad(r.gedruckt, 2) + ' / ' + r.lagen;
    } });
    buehne.classList.add('ziehen');
    B.an(buehne, 'pointerdown', ev => { if (ev.pointerType === 'touch') return; zieht = true; x0 = ev.clientX; ry0 = st.ry; buehne.setPointerCapture(ev.pointerId); });
    B.an(buehne, 'pointermove', ev => { if (zieht) st.ry = ry0 + (ev.clientX - x0) * 0.01; });
    B.an(buehne, 'pointerup', () => { if (zieht) { zieht = false; basis = st.ry; zeit = 0; } });
  } else if (e.fotos) {
    /* Echte Fotos als Bauprotokoll: die Stufen sind Tasten, das Bild wechselt */
    const bild = h('img.foto', { alt: e.fotos[0][2], src: e.fotos[0][1], decoding: 'async' });
    const tasten = e.fotos.map(([n, src, alt], i) => { const b = h('button.foto-stufe' + (i ? '' : '.an'), { type: 'button', 'aria-pressed': i ? 'false' : 'true' }, h('i', { 'aria-hidden': 'true' }), n); B.an(b, 'click', () => { tasten.forEach(x => { x.classList.toggle('an', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); bild.src = src; bild.alt = alt; Klang.spiel && Klang.spiel('klick'); }); return b; });
    buehne.classList.add('foto-buehne'); buehne.append(bild);
    fuss = h('div.foto-leiste', { role: 'group', 'aria-label': 'Bauprotokoll' }, ...tasten);
  } else entwurfBuehne(B, buehne, 'teil', e.nr, 'Entwurf · Exponat ' + e.nr);
  host.append(
    h('div.detail-kopf', h('div', h('h2.titel', e.titel), h('p.unterzeile', e.modell ? `Nr. ${e.nr} · nach Fotos rekonstruiert` : `Nr. ${e.nr} · ${e.status}`)), null),
    (t => { if (kennz) { const k = $('.tafel-kopf', t); k.querySelector('span') && k.querySelector('span').remove(); k.append(kennz); } return t; })(tafel(kopf, meta, buehne, fuss, stufen)),   /* Kennzeichnung im Tafelkopf: spart eine Reihe */
    h('div.kw-fuss', h('p.text', e.notiz || '')));
  const t = buehne.parentElement; t.style.display = 'grid';
  t.style.gridTemplateRows = ['auto', 'minmax(0,1fr)', fuss ? 'auto' : null, stufen ? 'auto' : null].filter(Boolean).join(' ');
}
ANSICHTEN['werkstatt/exponate'] = (seite, B, ctx) => {
  const detail = h('div.detail');
  let sub = null;
  const zeige = i => { if (sub) sub.aufloesen(); sub = bereich('exponat'); B.dazu(() => sub && sub.aufloesen()); detail.textContent = ''; exponatDetail(sub, D.exponate[i], detail); detail.classList.remove('druck-ein'); void detail.offsetWidth; detail.classList.add('druck-ein'); };
  const li = liste(B, {
    label: 'Exponate', spalten: '28px 1fr auto', kopf: ['Nr', 'Exponat', 'Status'], eintraege: D.exponate, start: Math.max(0, D.exponate.findIndex(x => x.id === ctx.p)), punkt: { basis: 'werkstatt/exponate', id: x => x.id },
    zeile: (e, i) => [h('span.z-nr', e.nr), h('span', h('span.z-titel', e.titel), h('span.z-unter', e.zeile || e.marke)), h('span.z-wert.z-status', { style: { color: 'var(--p-2)' } }, e.status.toUpperCase())],
    wahl: i => { if (!handy()) zeige(i); },
    oeffnen: (i, li) => { if (!handy()) return; const host = h('div.detail'); const sb = bereich('blatt'); exponatDetail(sb, D.exponate[i], host, { gross: true }); Blatt.oeffnen(D.exponate[i].titel, host, { zu: () => sb.aufloesen(), ausloeser: li }); }
  });
  seite.append(h('div.s-liste-detail', h('div.links', tafel('Exponate', null, li.el, h('p.feld-hilfe', { style: { marginTop: '12px' } }, 'Nur echte Arbeiten. Werksentwürfe wie das Visier MK I stehen in der Rüstkammer.'))), detail));
  if (handy() && ctx.p) setTimeout(() => li.zeilen[li.index] && li.zeilen[li.index].click(), 80);
};

/* ───── Typenschild „FELIX“ (Depot A-002 „Dein Name, in Werkschrift geprägt“): echte Lagen, parametrisch erzeugt.
   Platte 96 × 42 × 3 mm mit zwei 45°-Fasen, darauf FELIX in Werkschrift, 1,2 mm hoch. Die Schriftkonturen entstehen per
   Marching Squares aus der gerasterten Werkschrift. Damit druckt der Drucker nicht mehr dasselbe Visier wie Rüstkammer und Depot
   (Prüfung 18.10., Befund 12). ───── */
const Schild = { daten: null, laden: null };
function schildLaden() {
  if (Schild.laden) return Schild.laden;
  const fl = document.fonts && document.fonts.load ? document.fonts.load('700 120px "Werkschrift"').catch(() => null) : Promise.resolve();
  Schild.laden = fl.then(() => { try { Schild.daten = schildBauen(); } catch (e) { console.warn('[FW-27/11] Typenschild-Lagen:', e); Schild.daten = null; } return Schild.daten; });
  return Schild.laden;
}
function schildBauen() {
  const W = 96, T = 42, DICKE = 3, SCHRIFT_H = 1.2, LH = 0.2, fase = 6, PX = 6;
  /* Schrift rastern */
  const c = document.createElement('canvas'); c.width = W * PX; c.height = T * PX; const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.textBaseline = 'middle';
  const txt = 'FELIX'; let fs = 22 * PX; const sp = 0.16;
  g.font = `700 ${fs}px "Werkschrift", "Martian Mono", sans-serif`;
  const breite = () => [...txt].reduce((a, ch) => a + g.measureText(ch).width, 0) + sp * fs * (txt.length - 1);
  const ziel = (W - 20) * PX; fs *= Math.min(1, ziel / breite()); g.font = `700 ${fs}px "Werkschrift", "Martian Mono", sans-serif`;
  let x = (c.width - breite()) / 2; for (const ch of txt) { g.fillText(ch, x, c.height / 2 + fs * 0.04); x += g.measureText(ch).width + sp * fs; }
  const bild = g.getImageData(0, 0, c.width, c.height).data, S2 = 2, nx = Math.floor(c.width / S2), ny = Math.floor(c.height / S2);
  const G = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny) ? 0 : (bild[((j * S2) * c.width + i * S2) * 4] > 127 ? 1 : 0);
  /* Marching Squares → Kanten, dann zu Linienzügen verketten */
  const adj = new Map(), schl = (x2, y2) => x2 * 100000 + y2, punkt = new Map();
  const kante = (a, b) => { const ka = schl(a[0], a[1]), kb = schl(b[0], b[1]); punkt.set(ka, a); punkt.set(kb, b); (adj.get(ka) || adj.set(ka, []).get(ka)).push(kb); (adj.get(kb) || adj.set(kb, []).get(kb)).push(ka); };
  for (let j = -1; j < ny; j++) for (let i = -1; i < nx; i++) {
    const k = G(i, j) * 8 + G(i + 1, j) * 4 + G(i + 1, j + 1) * 2 + G(i, j + 1); if (k === 0 || k === 15) continue;
    const O = [2 * i + 1, 2 * j], R = [2 * i + 2, 2 * j + 1], U = [2 * i + 1, 2 * j + 2], Li = [2 * i, 2 * j + 1];
    const T2 = { 1: [Li, U], 2: [U, R], 3: [Li, R], 4: [O, R], 5: [O, Li, U, R], 6: [O, U], 7: [O, Li], 8: [O, Li], 9: [O, U], 10: [O, R, Li, U], 11: [O, R], 12: [Li, R], 13: [U, R], 14: [Li, U] }[k];
    for (let q = 0; q < T2.length; q += 2) kante(T2[q], T2[q + 1]);
  }
  const besucht = new Set(), zuege = [];
  for (const [start] of adj) {
    for (const n0 of adj.get(start)) {
      if (besucht.has(start + ':' + n0)) continue;
      const zug = [start]; let prev = start, cur = n0; besucht.add(start + ':' + n0); besucht.add(n0 + ':' + start);
      while (cur !== start && zug.length < 20000) { zug.push(cur); const nx2 = adj.get(cur).find(n => n !== prev && !besucht.has(cur + ':' + n)); if (nx2 == null) break; besucht.add(cur + ':' + nx2); besucht.add(nx2 + ':' + cur); prev = cur; cur = nx2; }
      zug.push(cur); if (zug.length > 6) zuege.push(zug.filter((_, i) => i % 2 === 0 || i === zug.length - 1).map(kk => punkt.get(kk)));
    }
  }
  const mm = ([x2, y2]) => [x2 / 2 * S2 / PX - W / 2, y2 / 2 * S2 / PX - T / 2];
  const schrift = zuege.map(z => z.map(mm));
  /* Platte: Umriss mit zwei 45°-Fasen, zweiter Umfang 0,8 mm innen, Füllung unter 45° (Richtung wechselt je Lage) */
  const umriss = d => [[-W / 2 + fase + d * 0.41, -T / 2 + d], [W / 2 - d, -T / 2 + d], [W / 2 - d, T / 2 - fase - d * 0.41], [W / 2 - fase - d * 0.41, T / 2 - d], [-W / 2 + d, T / 2 - d], [-W / 2 + d, -T / 2 + fase + d * 0.41]];
  const zu = poly => [...poly, poly[0]];
  const fuellung = (richt, abst) => {
    const poly = umriss(1.6), out = [], dx = richt > 0 ? 1 : -1;
    for (let o = -W; o <= W; o += abst) {
      /* Gerade y = dx·x + o gegen das konvexe Polygon (Cyrus-Beck) */
      const p0 = [-W, -W * dx + o], d = [2 * W, 2 * W * dx]; let t0 = 0, t1 = 1, ok = true;
      for (let i = 0; i < poly.length && ok; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], n = [b[1] - a[1], a[0] - b[0]]; const num = n[0] * (a[0] - p0[0]) + n[1] * (a[1] - p0[1]), den = n[0] * d[0] + n[1] * d[1]; if (Math.abs(den) < 1e-9) { if (num < 0) ok = false; continue; } const tt = num / den; if (den < 0) t0 = Math.max(t0, tt); else t1 = Math.min(t1, tt); if (t0 > t1) ok = false; }
      if (ok && t1 - t0 > 1e-4) out.push([[p0[0] + d[0] * t0, p0[1] + d[1] * t0], [p0[0] + d[0] * t1, p0[1] + d[1] * t1]]);
    }
    return out.map((z, i) => i % 2 ? z.reverse() : z);
  };
  const gesamt = DICKE + SCHRIFT_H, s = 1 / W, lagen = [];
  const F = arr => Float32Array.from(arr.flat().map(v => v * s));
  const nBasis = Math.round(DICKE / LH), nSchrift = Math.round(SCHRIFT_H / LH);
  for (let i = 0; i < nBasis + nSchrift; i++) {
    const y = ((i + 0.5) * LH - gesamt / 2) * s, z = [];
    if (i < nBasis) { z.push({ t: 1, p: F(zu(umriss(0))) }, { t: 0, p: F(zu(umriss(0.8))) }); fuellung(i % 2 ? 1 : -1, i < 3 || i >= nBasis - 3 ? 1.2 : 3.6).forEach(l => z.push({ t: 2, p: F(l) })); }
    else schrift.forEach(zz => z.push({ t: 1, p: F(zz) }));
    lagen.push({ y, z });
  }
  return { mm: [W, gesamt, T], lagenN: lagen, laengsN: [], schichten: lagen.length, masse: [W, T, gesamt] };
}

ANSICHTEN['werkstatt/drucker'] = (seite, B) => {
  const bett = h('div.buehne'), raum = h('div.buehne');
  const iDuese = h('div.instr-schirm'), iBett = h('div.instr-schirm');
  const wSchicht = h('b', '00 / 00'), wZ = h('b', '0,00 mm'), fort = h('i', { style: { width: '0%' } });
  /* Der Auftrag läuft schon, wenn man hereinkommt (Einstieg in Lage 9, damit die Platte sofort lesbar ist).
     Reduzierte Bewegung: der fertige Druck steht, gestartet wird nur per Taste (Prüfung 18.10., W-7). */
  let k = ruhig ? 1e9 : 8, u = ruhig ? 1 : 0, pause = ruhig, fertigSeit = 0;
  const st = { ry: -0.5, rx: 0.78, zoom: 1.05, bis: 0, laengs: false, daten: null };
  const Lb = B.leinwand(bett, { dauernd: !ruhig, dprMax: 1.5, fps: 30, zeichne: (g, L, dt, t) => {
    const d = Schild.daten; if (!d) return;
    const nL = d.lagenN.length; k = Math.min(k, nL - 1);
    if (!pause) { if (fertigSeit) { if ((fertigSeit += dt) > 3000) { fertigSeit = 0; k = 0; u = 0; } } else { u += dt / 1150; if (u >= 1) { if (k < nL - 1) { u = 0; k++; } else { u = 1; fertigSeit = 1; } } } }
    lageZeichnen(g, L, k, u, t, d);
    const real = Math.min(nL, Math.round(k + u));
    wSchicht.textContent = pad(real, 2) + ' / ' + nL; wZ.textContent = NF2.format(real * 0.2) + ' mm'; fort.style.width = ((k + u) / nL * 100).toFixed(1) + '%';
    st.bis = (k + u) / nL;
    g.fillStyle = P(0.85); g.font = `${SG(11)}px ${SCHRIFT.mono}`; g.fillText((fertigSeit ? 'FERTIG · ' : '') + 'LAGE ' + pad(Math.min(nL, k + 1)) + ' / ' + nL + (L.w > 300 ? ' · 0,2 MM' : ''), 12, L.h - 12);
  } });
  const Lr = B.leinwand(raum, { dauernd: !ruhig, dprMax: 1.5, fps: 30, zeichne: (g, L, dt) => {
    g.clearRect(0, 0, L.w, L.h); if (!Schild.daten) return; st.daten = Schild.daten;
    if (!ruhig) st.ry = -0.5 + Math.sin((L.t || 0) / 9000) * 0.35;
    g.strokeStyle = P(0.12); g.lineWidth = 1; g.strokeRect(10.5, 10.5, L.w - 21, L.h - 21);
    visierZeichnen(g, L, st, L.t);
    g.fillStyle = P(0.85); g.font = `${SG(11)}px ${SCHRIFT.mono}`; g.fillText('Z ' + wZ.textContent.toUpperCase(), 14, L.h - 14);
  } });
  schildLaden().then(() => { Lb.neu(); Lr.neu(); });
  let td = 0;
  const Ld = B.leinwand(iDuese, { zeichne: (g, L) => profil(g, L, 215 + (ruhig ? 0 : Math.sin(td / 700) * 1.2), 0, 300, { quer: true, rot: 260, teile: 6, ziffern: [0, 150, 300], text: '215 °C', etikett: 'DÜSE' }) });
  const Lbt = B.leinwand(iBett, { zeichne: (g, L) => profil(g, L, 60 + (ruhig ? 0 : Math.sin(td / 1300) * 0.4), 0, 120, { quer: true, rot: 100, teile: 6, ziffern: [0, 40, 80, 120], text: '60 °C', etikett: 'BETT' }) });
  if (!ruhig) B.jeBild(dt => { td += dt; if (Math.floor(td / 120) !== Math.floor((td - dt) / 120)) { Ld.neu(); Lbt.neu(); } });
  if (!ruhig) { Geraet.lampe('druck', true, 'blink'); B.dazu(() => Geraet.lampe('druck', false)); }
  const bPause = knopf(ruhig ? 'Druck starten' : 'Druck anhalten', { glyph: ruhig ? 'g-play' : 'g-stop', klick: () => {
    pause = !pause; const nL = Schild.daten ? Schild.daten.lagenN.length : 1; if (!pause && k >= nL - 1 && u >= 1) { k = 0; u = 0; fertigSeit = 0; }
    bPause.lastChild.textContent = pause ? 'Fortsetzen' : 'Druck anhalten'; bPause.querySelector('use').setAttribute('href', pause ? '#g-play' : '#g-stop');
    Geraet.lampe('druck', !pause, pause ? null : 'blink'); Lb.dauernd(!pause); Lr.dauernd(!pause); Lb.neu(); Lr.neu(); ansage(pause ? 'Druck angehalten' : 'Druck läuft');
  } });
  const bMel = knopf('M300 · Melodie', { glyph: 'g-ton', klick: () => { if (!Klang.an) { ansage('Ton ist aus. Schalter TON einschalten.'); bMel.classList.add('druck-ein'); return; } Klang.spiel('m300'); } });
  const tele = h('div.telemetrie',
    h('div.band-paar', iDuese, iBett),
    tafel('Druckauftrag', 'A-002', daten([['Werkstück', 'Typenschild'], ['Schicht', wSchicht], ['Platte', '96' + NB + '×' + NB + '42' + NB + '×' + NB + '3' + NB + 'mm'], ['Schrift', 'FELIX · 1,2' + NB + 'mm']]),
      h('div', { style: { marginTop: '10px' } }, h('div.fortschritt', fort)),
      h('p.feld-hilfe.druck-hinweis', 'Die Schrittmotoren spielen seinen Namen: F–E–E–H–C.')),
    h('div.knoepfe.klebt', bPause, bMel));
  seite.append(h('div.s-drucker',
    tafel('Druckbett · Draufsicht', 'Lage für Lage', bett),
    tafel('Bauraum', 'Typenschild „FELIX“', raum),
    tele));
};
/* ───────── 03 Rüstkammer: Helm-Konfigurator aus Bauteilen (E-011) und Live-Schnitt durch das Visier ─────────
   Ehrlich: Nur das Visier MK I ist konstruiert (echte Schnittdaten). Alle anderen Teile docken an der Schnittstellen-Norm FW-H1
   an und stehen als „in Konstruktion“ da, bis die Helmlinie fertig ist. Keine Platzhalter-Kuppel. */
const KONFIG = { wahl: { schale: 'h1', visier: 'mk1', wange: 'w1', aufsatz: 'kamm', nacken: 'l3', lack: 'fw01' }, spuren: 35, ku: 58, fam: 1 };
/* Andockpunkte der Norm (normiert wie die Visierdaten, ±0,5 = größte Visierkante) */
const ANDOCK = {
  schale: { p: [0, 0.62, -0.18], v: [0, 1, 0], kz: 'A1', box: [[0, 0.5, -0.2], [1.06, 0.62, 1.12]] },
  visier: { p: [0, 0.04, 0.3], v: [0, 0.15, 1], kz: 'A2' },
  wange: { p: [0.44, -0.22, 0.06], v: [1, -0.3, 0.3], kz: 'A3', box: [[0.47, -0.2, -0.02], [0.14, 0.42, 0.44]], spiegel: true },
  aufsatz: { p: [0, 0.74, -0.42], v: [0, 1, -0.4], kz: 'A4', box: [[0, 0.9, -0.3], [0.12, 0.2, 0.62]] },
  nacken: { p: [0, -0.38, -0.5], v: [0, -0.4, -1], kz: 'A5', box: [[0, -0.36, -0.62], [0.86, 0.3, 0.2]] }
};
/* Hüllquader eines Teils in Konstruktion: gestrichelte Kanten, Eckwinkel (Montagelehre statt Platzhalter-Kuppel) */
function huelleZeichnen(g, proj, mitte, gr, aktiv, a) {
  const [mx, my, mz] = mitte, [sx, sy, sz] = gr.map(v => v / 2);
  const E = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(([x, y, z]) => proj(mx + x * sx, my + y * sy, mz + z * sz));
  const K = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  g.save(); g.globalAlpha = a; g.strokeStyle = aktiv ? HOT(0.5) : P(0.16); g.lineWidth = 1;
  g.beginPath(); for (const [i, j] of K) { g.moveTo(E[i][0], E[i][1]); g.lineTo(E[j][0], E[j][1]); } g.stroke(); g.strokeStyle = aktiv ? HOT(1) : P(0.7);
  g.beginPath(); for (const [i, j] of K) { const ux = (E[j][0] - E[i][0]) * 0.14, uy = (E[j][1] - E[i][1]) * 0.14; g.moveTo(E[i][0], E[i][1]); g.lineTo(E[i][0] + ux, E[i][1] + uy); g.moveTo(E[j][0], E[j][1]); g.lineTo(E[j][0] - ux, E[j][1] - uy); } g.stroke();
  g.restore();
}
function famWahl(f) { const fam = D.helm.familien.find(x => x.id === f); if (!fam || !fam.varianten) return null; return fam.varianten.find(v => v.id === KONFIG.wahl[f]) || fam.varianten[0]; }
function konfigCode() { const v = famWahl('visier'), l = famWahl('lack'); return `FW-H1 · ${v.name.replace('Visier ', 'VISIER ').toUpperCase()} · LACK ${l.name.split(' ')[0]} · SPUREN ${pad(KONFIG.spuren)} · KU ${KONFIG.ku || 58} · NR. 0001`; }
/* Konfigurationscode für den Link: #ruestkammer/konfigurator?c=H1-MK1-W1-KA-L3-FW01-S35-58
   Reihenfolge egal, unbekannte Teile werden ignoriert; das alte Format MK1-FW01-G-Z35-VR-LB-58 (Gesamtkonzept §3.2) wird gelesen. */
function konfigUrlCode() { return [...['schale', 'visier', 'wange', 'aufsatz', 'nacken', 'lack'].map(f => famWahl(f).code), 'S' + pad(KONFIG.spuren), String(KONFIG.ku || 58)].join('-'); }
function konfigLesen(code) {
  if (!code) return null;
  const erkannt = [], fremd = [];
  String(code).toUpperCase().split(/[-_.\s]+/).filter(Boolean).forEach(t => {
    const fam = D.helm.familien.find(f => f.varianten && f.varianten.some(v => v.code === t));
    if (fam) { KONFIG.wahl[fam.id] = fam.varianten.find(v => v.code === t).id; if (fam.id === 'lack') KONFIG.lackAn = true; erkannt.push(t); return; }
    let m = /^[SZ](\d{1,3})$/.exec(t); if (m) { KONFIG.spuren = klemme(Math.round(+m[1] / 5) * 5, 0, 100); erkannt.push(t); return; }
    m = /^(5[0-9]|6[0-4])$/.exec(t); if (m) { KONFIG.ku = +m[1]; erkannt.push(t); return; }
    fremd.push(t);
  });
  return { erkannt, fremd };
}
function konfigInDenHash() { try { history.replaceState({ fw: 1 }, '', '#ruestkammer/konfigurator?c=' + konfigUrlCode()); } catch (e) { /* file:// */ } }

/* Konfigurator (Prüfung 18.10.: K-1, W-2, Befunde 1, 5, 6):
   · Bauteilliste nur mit den fünf Teilen; Lack und Gebrauchsspuren sind ein eigener Schritt „Finish“ unter der Bühne
   · Etiketten werden NACH dem Modell gezeichnet und meiden seine Hülle; voll beschriftet ist nur das gewählte Teil, die übrigen
     tragen ihre Andocknummer (A1–A5), die Legende steht im Bühnenfuß
   · Datenschild als Schriftfeld wie im Stammblatt: kein Gewicht, kein „n von 5“; Materialbedarf als Filamentlänge
   · Handy: Bühne zuerst (am hohen Handy klebend), Bauteile als Chips darunter, Handlungsleiste klebt am Fuß */
ANSICHTEN['ruestkammer/konfigurator'] = (seite, B, ctx) => {
  const F = D.helm.familien, TEILE = F.filter(f => !f.finish), LACK = F.find(f => f.id === 'lack');
  if (KONFIG.fam >= TEILE.length) KONFIG.fam = 1;
  const ausLink = konfigLesen(ctx.q && ctx.q.get('c'));
  if (ausLink) { konfigInDenHash(); B.spaeter(() => ansage('Konfiguration aus dem Link: ' + konfigCode() + (ausLink.fremd.length ? '. Nicht erkannt: ' + ausLink.fremd.join(', ') : '')), 400); }
  B.param = q => { if (konfigLesen(q.get('c'))) { konfigInDenHash(); ansichtNeu(); } };
  const mobil = handy();
  const varHost = h('div.varianten');
  const buehne = h('div.buehne.montage'); buehne.dataset.haupt = '';
  const legende = h('div.buehne-fuss.legende');
  const schild = h('div.schriftfeld.sf-schild', { role: 'group', 'aria-label': 'Datenschild' }), code = h('p.code'), linkCode = h('b', { 'data-konfig-code': '' });
  let andockT = 1, rastT = 1, explosion = 0, explZiel = 0;
  const st = { ry: -0.75, rx: 0.3, zoom: 0.6, bis: 1, laengs: true, lack: null, spuren: 0.35, dy: 0 };
  const lackSetzen = () => { const l = famWahl('lack'); st.lack = KONFIG.lackAn ? { farbe: l.farbe, glanz: l.glanz } : null; st.spuren = KONFIG.spuren / 100; };
  const L = B.leinwand(buehne, { dauernd: true, dprMax: 1.5, fps: 30, zeichne: (g, Lw, dt, t) => {
    g.clearRect(0, 0, Lw.w, Lw.h);
    if (!ruhig && !zieht) st.ry += dt * 0.00012;
    const warAngedockt = andockT >= 1; andockT = ruhig ? 1 : Math.min(1, andockT + dt / 900);
    if (!warAngedockt && andockT >= 1) rastT = 0; rastT = ruhig ? 1 : Math.min(1, rastT + dt / 600); explosion = ruhig ? explZiel : explosion + (explZiel - explosion) * (1 - Math.exp(-dt / 160));
    const cx = Lw.w / 2, cy = Lw.h / 2 + 6, f = Math.min(Lw.w, Lw.h) * 0.84 * st.zoom;
    const cY = Math.cos(st.ry), sY = Math.sin(st.ry), cX = Math.cos(st.rx), sX = Math.sin(st.rx), D0 = 3.2;
    const proj = (x, y, z) => { let X = x * cY + z * sY, Zz = -x * sY + z * cY; const Y = y * cX - Zz * sX; Zz = y * sX + Zz * cX; const k = D0 / (D0 - Zz); return [cx + X * f * k, cy - Y * f * k, Zz]; };
    /* Bodenring der Norm */
    g.strokeStyle = P(0.14); g.lineWidth = 1; g.beginPath();
    for (let i = 0; i <= 72; i++) { const a = i / 72 * TAU; const q = proj(Math.cos(a) * 0.72, -0.62, Math.sin(a) * 0.72); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); } g.stroke();
    /* Hüllquader der Teile in Konstruktion (fahren bei Explosion entlang ihrer Andockbahn aus) */
    const gewaehlt = TEILE[KONFIG.fam] && TEILE[KONFIG.fam].id;
    for (const id in ANDOCK) {
      const a = ANDOCK[id], v = famWahl(id); if (!a.box || (v && v.status === 'fertig')) continue;
      const aktiv = gewaehlt === id, ex = explosion * 0.32;
      const m0 = [a.box[0][0] + a.v[0] * ex, a.box[0][1] + a.v[1] * ex, a.box[0][2] + a.v[2] * ex];
      huelleZeichnen(g, proj, m0, a.box[1], aktiv, aktiv ? 1 : 0.8);
      if (a.spiegel) huelleZeichnen(g, proj, [-m0[0], m0[1], m0[2]], a.box[1], aktiv, aktiv ? 1 : 0.8);
    }
    /* Andockpunkte und Bahnen */
    const marken = [];
    for (const id in ANDOCK) {
      const a = ANDOCK[id], fam = F.find(x => x.id === id), v = famWahl(id), fertig = v && v.status === 'fertig', aktiv = gewaehlt === id;
      const p0 = proj(...a.p), weit = proj(a.p[0] + a.v[0] * 0.5, a.p[1] + a.v[1] * 0.5, a.p[2] + a.v[2] * 0.5);
      g.save(); g.setLineDash([4, 4]); g.strokeStyle = fertig ? PB(0.7) : P(0.32); g.beginPath(); g.moveTo(p0[0], p0[1]); g.lineTo(weit[0], weit[1]); g.stroke(); g.restore();
      g.save(); g.translate(p0[0], p0[1]); g.rotate(Math.PI / 4); g.strokeStyle = aktiv ? HOT(1) : fertig ? PH(0.95) : P(0.6); g.fillStyle = fertig ? PB(0.9) : '#0d0605';
      const sz = aktiv && !ruhig ? 6 + Math.sin(t / 180) * 1.2 : aktiv ? 6 : 4.5; g.fillRect(-sz, -sz, sz * 2, sz * 2); g.strokeRect(-sz, -sz, sz * 2, sz * 2); g.restore();
      marken.push({ x: weit[0], y: weit[1], aktiv, text: aktiv ? `${a.kz} ${fam.name.toUpperCase()}` : a.kz, kurz: a.kz, sub: aktiv ? (fertig ? v.name.toUpperCase() : 'IN KONSTRUKTION') : null, farbe: aktiv ? PH(1) : P(0.85), subFarbe: fertig ? PB(0.95) : P(0.75) });
    }
    /* Visier fährt entlang seiner Andockbahn ein und rastet (Feder-Überschwinger) */
    const v = ANDOCK.visier.v, e = KURVE.auftritt(andockT), ueber = andockT < 1 ? Math.sin(andockT * Math.PI) * 0.02 : 0;
    const off = (1 - e) * 0.9 + explosion * 0.35 - ueber;
    st.dx = 0; st.dy = 0; st.huelle = null;
    const vis = famWahl('visier');
    if (vis.status === 'fertig') {
      const q0 = proj(0, 0, 0), q1 = proj(v[0] * off, v[1] * off, v[2] * off);
      st.dx = q1[0] - q0[0]; st.dy = q1[1] - q0[1] + 6;
      g.save(); visierZeichnen(g, Lw, st, t); g.restore();
      /* Einrasten: die Fasen-Klammer um den Andockpunkt schließt sich (45°, wie die Positionsrauten), die Fuge kühlt von --hot über Brokat ab */
      if (rastT < 1) {
        const p0 = proj(...ANDOCK.visier.p), e = KURVE.auftritt(Math.min(1, rastT / 0.4)), r = 8 + (1 - e) * 22, k = klemme((rastT - 0.25) / 0.75, 0, 1);
        g.save(); g.translate(p0[0], p0[1]); g.rotate(Math.PI / 4); g.lineWidth = 1.5; g.strokeStyle = k < 0.5 ? HOT(1) : PB(1 - (k - 0.5) * 2);
        for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(r, r - 6); g.lineTo(r, r); g.lineTo(r - 6, r); g.stroke(); }
        g.restore();
      }
    } else {
      const p0 = proj(...ANDOCK.visier.p); g.fillStyle = P(0.85); g.font = `${SG(11)}px ${SCHRIFT.mono}`; g.textAlign = 'center'; g.fillText('VISIER MK II · ZEICHNUNG FOLGT', klemme(p0[0], 120, Lw.w - 120), klemme(p0[1] - 30, 20, Lw.h - 10)); g.textAlign = 'left';
    }
    /* Etiketten zuletzt, außerhalb der Hülle des Modells (das gewählte Teil zuerst, damit es den besten Platz bekommt) */
    const sperr = st.huelle ? [{ x: st.huelle.x0 - 4, y: st.huelle.y0 - 4, w: st.huelle.x1 - st.huelle.x0 + 8, h: st.huelle.y1 - st.huelle.y0 + 8, t: 'Modell' }] : [];
    marken.sort((a, b) => (b.aktiv ? 1 : 0) - (a.aktiv ? 1 : 0));
    beschriften(g, Lw, marken, sperr, { ohneSub: Lw.w < 330 });
    g.textAlign = 'left';
  } });
  visierLaden().then(() => L.neu());
  let zieht = false, x0 = 0, ry0 = 0;
  buehne.classList.add('ziehen');
  B.an(buehne, 'pointerdown', e => { if (e.pointerType === 'touch') return; zieht = true; x0 = e.clientX; ry0 = st.ry; buehne.setPointerCapture(e.pointerId); });
  B.an(buehne, 'pointermove', e => { if (zieht) st.ry = ry0 + (e.clientX - x0) * 0.01; });
  B.an(buehne, 'pointerup', () => { zieht = false; });

  const baustand = () => { const fertig = TEILE.filter(f => famWahl(f.id).status === 'fertig').map(f => famWahl(f.id).name), offen = TEILE.length - fertig.length; return (fertig.length ? fertig.join(', ') + ' fertig' : 'nichts fertig') + ' · ' + offen + ' in Konstruktion'; };
  const zelle = (k, v, ph, breit) => h('div.sf-zelle' + (breit ? '.sf-benennung' : ''), h('span', k), h('b' + (v == null ? '.frei' : ''), v == null ? '—' : v));
  function schildNeu() {
    const vis = famWahl('visier'), fertig = vis.status === 'fertig', V = D.visier;
    const n = fertig ? Math.ceil(V.masse[0] / 256) * Math.ceil(V.masse[1] / 256) * Math.ceil(V.masse[2] / 256) : null;
    schild.textContent = '';
    schild.append(
      zelle('Benennung', 'Helm FW-H1 · Konfiguration 0001', null, true),
      zelle('Visier', vis.name), zelle('Lack', famWahl('lack').name.replace(' Perlmutt', '')),
      zelle('Spuren', KONFIG.spuren + NB + '%'), zelle('Kopfumfang', 'KU ' + (KONFIG.ku || 58)),
      zelle('Größe Visier', fertig ? masse3(V.masse, NF1) : null, 'E-011', true),
      zelle('Volumen', fertig ? NF1.format(V.volumen) + NB + 'cm³' : null, 'E-011'), zelle('Filament', fertig ? '≈' + NB + V.filament + NB + 'm ' + V.material : null, 'E-011'),
      zelle('Schichten', fertig ? NF0.format(V.schichten) + ' × 0,2' : null, 'E-011'), zelle('Bauraum 256³', n === 1 ? '1 Druckplatte' : n ? n + ' Teile' : null));
    code.textContent = konfigCode(); linkCode.textContent = konfigUrlCode();
    legendeNeu(); baustandEl.textContent = baustand();
  }
  function legendeNeu() {
    legende.textContent = '';
    TEILE.forEach(f => { const v = famWahl(f.id); legende.append(h('span' + (TEILE[KONFIG.fam] === f ? '.an' : ''), h('b', ANDOCK[f.id].kz), ' ' + f.name + (v.status === 'fertig' ? ' · ' + v.name : ''))); });
  }
  function varianten() {
    const fam = TEILE[KONFIG.fam]; varHost.textContent = '';
    varHost.append(h('div.tafel-kopf', h('h3', fam.name), h('span', 'Andockpunkt ' + ANDOCK[fam.id].kz)));
    const grp = h('div.chips', { role: 'radiogroup', 'aria-label': fam.name });
    fam.varianten.forEach(v => {
      const inp = h('input', { type: 'radio', name: 'var-' + fam.id, value: v.id, checked: KONFIG.wahl[fam.id] === v.id ? true : null });
      const lab = h('label.chip', inp, v.name, v.status === 'konstruktion' ? h('span.chip-zusatz', '· Entwurf') : null);
      inp.addEventListener('change', () => { KONFIG.wahl[fam.id] = v.id; Klang.spiel('rast'); if (fam.id === 'visier') andockT = 0; zeilen(); schildNeu(); konfigInDenHash(); ansage(fam.name + ': ' + v.name); });
      grp.append(lab);
    });
    varHost.append(grp);
    if (fam.varianten.every(v => v.status === 'konstruktion')) varHost.append(h('p.feld-hilfe', 'Teil der Foxwerk-Helmlinie (E-011). Erscheint hier, sobald es druckbar konstruiert ist.'));
  }
  /* Bauteile: Liste am Desktop, Chips am Handy */
  let li = null; const teilChips = h('div.chips.teil-chips', { role: 'radiogroup', 'aria-label': 'Bauteile' });
  function zeilen() { if (li) li.zeilen.forEach((z, i) => { const sp = $('.z-unter', z); if (sp) sp.textContent = famWahl(TEILE[i].id).name; }); }
  const waehle = i => { KONFIG.fam = i; varianten(); legendeNeu(); L.neu(); };
  if (!mobil) li = liste(B, {
    label: 'Bauteile', klasse: 'fam-zeile', spalten: '22px 1fr auto', eintraege: TEILE, start: KONFIG.fam,
    zeile: f => { const v = famWahl(f.id), fertig = v.status === 'fertig'; return [h('span', h('i.status-punkt' + (fertig ? '.fertig' : ''))), h('span', h('span.z-titel', f.name), h('span.z-unter', v.name)), h('span.z-nr', ANDOCK[f.id].kz)]; },
    wahl: i => waehle(i)
  });
  else TEILE.forEach((f, i) => { const inp = h('input', { type: 'radio', name: 'teil', value: f.id, checked: i === KONFIG.fam ? true : null }); inp.addEventListener('change', () => { waehle(i); Klang.spiel('rast'); }); teilChips.append(h('label.chip', inp, h('b.chip-nr', ANDOCK[f.id].kz), f.name)); });
  /* Finish: Lackfächer, Gebrauchsspuren, Lack/Zeichnung */
  const faecher = h('div.lackfaecher', { role: 'radiogroup', 'aria-label': 'Lack' });
  LACK.varianten.forEach(v => {
    const inp = h('input', { type: 'radio', name: 'lack', value: v.id, checked: KONFIG.wahl.lack === v.id ? true : null });
    inp.addEventListener('change', () => { KONFIG.wahl.lack = v.id; KONFIG.lackAn = true; lackAn.setAttribute('aria-pressed', 'true'); lackAn.lastChild.textContent = 'Zeichnung zeigen'; lackSetzen(); Klang.spiel('wisch', 0.5); schildNeu(); konfigInDenHash(); ansage('Lack: ' + v.name); });
    faecher.append(h('label.fach-lack', { title: v.name }, inp, h('i', { 'data-lackmuster': v.code, style: { background: `linear-gradient(160deg,${lackStufe(v, 0.93)},${lackStufe(v, 0.6)} 45%,${lackStufe(v, 0.25)})` } }), h('span', v.code.replace('FW', 'FW-'))));
  });
  const lackAn = h('button.knopf', { type: 'button', 'aria-pressed': KONFIG.lackAn ? 'true' : 'false' }, glyph('g-lack'), KONFIG.lackAn ? 'Zeichnung zeigen' : 'Lack zeigen');
  lackAn.addEventListener('click', () => { KONFIG.lackAn = !KONFIG.lackAn; lackAn.setAttribute('aria-pressed', KONFIG.lackAn ? 'true' : 'false'); lackAn.lastChild.textContent = KONFIG.lackAn ? 'Zeichnung zeigen' : 'Lack zeigen'; lackSetzen(); Klang.spiel('wisch', 0.5); });
  const spurOut = h('output', pad(KONFIG.spuren) + NB + '%');
  const spur = h('input', { type: 'range', min: '0', max: '100', step: '5', value: String(KONFIG.spuren), 'aria-label': 'Gebrauchsspuren', 'aria-valuetext': KONFIG.spuren + ' Prozent' });
  spur.addEventListener('input', () => { KONFIG.spuren = +spur.value; spurOut.textContent = pad(KONFIG.spuren) + NB + '%'; spur.setAttribute('aria-valuetext', KONFIG.spuren + ' Prozent'); lackSetzen(); schildNeu(); });
  spur.addEventListener('change', konfigInDenHash); spur.addEventListener('keydown', e => e.stopPropagation());
  const expl = knopf('Explosion', { glyph: 'g-ruest', klick: () => { explZiel = explZiel ? 0 : 1; expl.setAttribute('aria-pressed', explZiel ? 'true' : 'false'); Klang.spiel('wisch', 0.4); } });
  expl.setAttribute('aria-pressed', 'false'); expl.classList.add('knopf-klein'); lackAn.classList.add('knopf-klein');
  /* Tasten dort, wo sie wirken: „Explosion“ im Kopf der Montage, „Lack zeigen“ im Kopf des Finish (spart eine Reihe) */
  const finish = h('section.tafel.finish', h('div.tafel-kopf', h('h3', 'Finish'), lackAn),
    h('div.finish-reihe', faecher, h('div.finish-spur', h('span.kennung', 'Gebrauchsspuren'), h('div.mess.mess-spur', spur, spurOut), h('div.regler-enden', h('span', 'Werkszustand'), h('span', 'Feldeinsatz')))));
  const kopieren = knopf('Link kopieren', { glyph: 'g-kopie', klick: async () => { try { await navigator.clipboard.writeText(location.href); kopieren.lastChild.textContent = 'Kopiert'; ansage('Link zur Konfiguration kopiert'); } catch (er) { kopieren.lastChild.textContent = 'Kopieren nicht erlaubt'; } } });
  const schildBox = h('section.datenschild', h('div.tafel-kopf', h('h2', 'Datenschild'), h('span', 'FW-H1')), schild,
    h('div.link-code', h('span.kennung', 'Link'), linkCode, kopieren));
  const handlung = h('div.knoepfe.klebt', knopf('Anfragen', { voll: true, glyph: 'g-anfrage', klick: () => { AUFTRAG_VOR.text = `Helm-Konfiguration: ${konfigCode()}`; AUFTRAG_VOR.kategorie = 'Helm'; B.gehZu('funkraum/auftrag'); } }),
    knopf('In die Kiste', { glyph: 'g-kiste-plus', klick: e => Kiste.dazu({ id: 'helm-' + Date.now(), titel: 'Helm FW-H1 · ' + famWahl('visier').name, nr: 'H-001 · ' + konfigUrlCode() }, famWahl('lack').name, e.currentTarget) }));
  /* Baustand in eigener Zeile unter dem Kopf (vorher im Tafelkopf gekürzt: „Visier MK I fertig · …“) */
  const baustandEl = h('p.baustand');
  const bauteile = h('section.tafel.bauteile', h('div.tafel-kopf', h('h2', 'Bauteile'), h('span', 'Norm FW-H1')), baustandEl, li ? li.el : teilChips);
  const montage = h('section.tafel.montage-tafel', h('div.tafel-kopf', h('h2', 'Montage'), h('span.nur-zeiger', 'Ziehen dreht'), expl), buehne, legende);
  lackSetzen(); schildNeu(); varianten();
  seite.append(h('div.s-konfig' + (mobil ? '.mobil' : ''),
    h('div.links', bauteile, h('section.tafel', varHost), null),
    h('div.mitte', montage, finish),
    h('div.rechts', schildBox, handlung)));
  andockT = 0; rastT = 1;
};

ANSICHTEN['ruestkammer/schnitt'] = (seite, B) => {
  const raum = h('div.buehne'), schnitt = h('div.buehne');
  let hAnt = 0.5, auto = true, info = null;
  const wZ = h('b', '—'), wLage = h('b', '—');
  const st = { ry: -0.5, rx: 0.42, zoom: 0.86, bis: 1, laengs: false };
  const Lr = B.leinwand(raum, { dauernd: !ruhig, dprMax: 1.5, fps: 30, zeichne: (g, L, dt, t) => {
    g.clearRect(0, 0, L.w, L.h); if (!Visier.daten) return;
    if (auto && !ruhig) hAnt = 0.5 + 0.42 * Math.sin(t / 2600);
    if (!ruhig) st.ry += dt * 0.0001;
    g.save(); g.globalAlpha = 0.28; st.bis = 1; visierZeichnen(g, L, st, t); g.restore();
    st.bis = hAnt; visierZeichnen(g, L, st, t);
    /* Schnittebene als Fuge */
    const cx = L.w / 2, cy = L.h / 2, f = Math.min(L.w, L.h) * 0.84 * st.zoom, y = -0.5 + hAnt;
    const cY = Math.cos(st.ry), sY = Math.sin(st.ry), cX = Math.cos(st.rx), sX = Math.sin(st.rx);
    const proj = (x, yy, z) => { let X = x * cY + z * sY, Zz = -x * sY + z * cY; const Y = yy * cX - Zz * sX; Zz = yy * sX + Zz * cX; const k = 3.2 / (3.2 - Zz); return [cx + X * f * k, cy - Y * f * k]; };
    g.save(); g.strokeStyle = HOT(0.55); g.setLineDash([6, 4]); g.beginPath();
    [[-0.62, -0.62], [0.62, -0.62], [0.62, 0.62], [-0.62, 0.62], [-0.62, -0.62]].forEach(([x, z], i) => { const q = proj(x, y * 0.98, z); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.stroke(); g.restore();
    info = querschnittInfo();
    if (info) { wZ.textContent = NF1.format(hAnt * D.visier.masse[1]) + ' mm'; wLage.textContent = pad(info.k + 1) + ' / ' + info.n; if (auto) rng.value = String(Math.round(hAnt * 100)); }
    Ls.neu();
  } });
  const Ls = B.leinwand(schnitt, { zeichne: (g, L, dt, t) => { querschnittZeichnen(g, L, hAnt, t); } });
  function querschnittInfo() { const d = Visier.daten; if (!d) return null; return { k: klemme(Math.round(hAnt * (d.lagenN.length - 1)), 0, d.lagenN.length - 1), n: d.lagenN.length }; }
  visierLaden().then(() => { Lr.neu(); Ls.neu(); });
  const rng = h('input', { type: 'range', min: '0', max: '100', value: '50', 'aria-label': 'Höhe der Schnittebene' });
  rng.addEventListener('input', () => { auto = false; hAnt = +rng.value / 100; rng.setAttribute('aria-valuetext', NF1.format(hAnt * D.visier.masse[1]) + ' Millimeter'); Lr.neu(); });
  rng.addEventListener('pointerdown', () => { auto = false; }); rng.addEventListener('keydown', e => { e.stopPropagation(); auto = false; });
  const autoKnopf = knopf('Abtasten', { glyph: 'g-play', klick: () => { auto = true; Lr.dauernd(true); } });
  seite.append(h('div.s-schnitt',
    tafel('Visier MK I · Live-Schnitt', 'Fuge = Schnittebene', raum),
    h('div', { style: { display: 'grid', gridTemplateRows: 'minmax(180px,1fr) auto auto', gap: '12px', minHeight: 0 } },
      tafel('Querschnitt', 'Wand 3,2 mm', schnitt),
      h('section.tafel', h('div.mess.mess-z', h('b', 'Z'), rng, h('output', wZ), autoKnopf)),
      tafel('Lage', '', daten([['Lage', wLage], ['Schichthöhe', '0,2 mm'], ['Perimeter', '8 × 0,4 mm']])))));
  [raum, schnitt].forEach(b => { const t = b.parentElement; t.style.display = 'grid'; t.style.gridTemplateRows = 'auto minmax(0,1fr)'; });
};
/* ───────── 04 Depot: Inventar mit Veredelungsregler, Kiste → Funkspruch. Es wird nichts verkauft, was es nicht gibt. ───────── */
const VEREDELUNG_LACK = [
  { farbe: '#5c4a3e', glanz: '#c4aa92', spuren: 0, satz: 'So kommt es vom Druckbett: jede Schicht sichtbar.' },
  { farbe: '#6a5647', glanz: '#dcc6b2', spuren: 0, satz: 'Geschliffen: Schichtkanten gebrochen, Oberfläche ruhig.' },
  { farbe: '#3b3837', glanz: '#a29d98', spuren: 0, satz: 'Grundiert: einheitlich, bereit für den Lack.' },
  { farbe: '#951f06', glanz: '#e0552a', spuren: 0, satz: 'Gedruckt, geschliffen, lackiert: so, wie es aus dem Werk kommt.' },
  { farbe: '#7a1a07', glanz: '#c8452f', spuren: 0.75, satz: 'Patiniert: Kanten abgerieben, als wäre es schon im Einsatz gewesen.' }
];
/* Zeichnungen der Fächer (eigene Linien, 1,5 px, Fasen; keine Stock-Icons) */
const FACH_ZEICHNUNG = {
  visier: 'M14 20Q48 4 82 20L78 38Q48 52 18 38Z M24 25H72 M48 8V46',
  schild: 'M18 14H80V38L74 44H18Z M28 25H66 M28 32H54 M23 19h.1 M75 19h.1 M23 39h.1 M69 39h.1',
  untersetzer: 'M22 36L44 26L70 36L48 46Z M22 30L44 20L70 30 M22 24L44 14L70 24',
  kiste: 'M18 22L30 12H82V40L70 50H18Z M18 22H70V50 M70 22L82 12 M40 30h12v9H40Z',
  frei: 'M18 14H80V44H18Z'
};
/* Setzkasten: Raster aus Fächern statt Inventarliste (eigene Grammatik, Klon-Checkliste K9).
   role=listbox mit aria-activedescendant; Pfeiltasten in alle vier Richtungen, Pos1/Ende, Enter öffnet. */
function setzkasten(B, opt) {
  const id = 'sk' + (++listeNr);
  const ul = h('ul.setzkasten', { role: 'listbox', tabindex: '0', 'aria-label': opt.label, id });
  const faecher = opt.eintraege.map((a, i) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 96 56'); svg.setAttribute('class', 'fach-bild'); svg.setAttribute('aria-hidden', 'true');
    const pf = document.createElementNS('http://www.w3.org/2000/svg', 'path'); pf.setAttribute('d', FACH_ZEICHNUNG[a.form] || FACH_ZEICHNUNG.frei); svg.append(pf);
    const li = h('li.fach' + (a.zu ? '.zu' : ''), { role: 'option', id: id + '-' + i, 'aria-selected': 'false' },
      h('span.fach-front', { 'aria-hidden': 'true' }), svg,
      h('span.fach-nr', a.nr), h('span.fach-titel', a.titel), h('span.fach-stand' + (a.zu ? '.zu' : ''), a.stand), h('i.fach-griff', { 'aria-hidden': 'true' }));
    li.addEventListener('click', () => { setze(i, true); if (opt.oeffnen && handy()) opt.oeffnen(i, li); });
    ul.append(li); return li;
  });
  for (let k = 0; k < (opt.frei || 0); k++) ul.append(h('li.fach.leer', { role: 'presentation', 'aria-hidden': 'true' }, h('span.fach-nr', 'A-00' + (faecher.length + k + 1)), h('span.fach-titel', 'Fach frei'), h('span.fach-stand', 'folgt')));
  let index = -1;
  function setze(i, nutzer) {
    i = klemme(i, 0, faecher.length - 1); if (i === index) return;
    const alt = index; index = i;
    faecher.forEach((f, k) => f.setAttribute('aria-selected', k === i ? 'true' : 'false'));
    ul.setAttribute('aria-activedescendant', faecher[i].id);
    if (alt >= 0 && !ruhig) { Klang.spiel('rast'); faecher[alt].classList.remove('zu-schub'); void faecher[alt].offsetWidth; faecher[alt].classList.add('zu-schub'); }
    opt.wahl && opt.wahl(i, nutzer);
  }
  const spalten = () => { const t = getComputedStyle(ul).gridTemplateColumns; return Math.max(1, t.split(' ').filter(Boolean).length); };
  B.an(ul, 'keydown', e => {
    const n = spalten(); let j = null;
    if (e.key === 'ArrowRight') j = index + 1; else if (e.key === 'ArrowLeft') j = index - 1; else if (e.key === 'ArrowDown') j = index + n; else if (e.key === 'ArrowUp') j = index - n;
    else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = faecher.length - 1;
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); opt.oeffnen && opt.oeffnen(index, faecher[index]); return; }
    if (j == null || j < 0 || j >= faecher.length) return; e.preventDefault(); e.stopPropagation(); setze(j, true);
  });
  requestAnimationFrame(() => setze(opt.start || 0, 'init'));
  return { el: ul, setze, get index() { return index; }, faecher };
}

function artikelDetail(B, a, host, opt = {}) {
  const buehne = h('div.buehne.detail-buehne' + (opt.gross ? '.gross' : ''));
  const satz = h('p.text', a.satz);
  let ver = 3, vb = null;
  const stufeEt = h('span', 'Veredelung ', h('b', D.veredelung[ver]));
  const fuss = h('div.buehne-fuss', h('span', 'Artikel ', h('b', a.nr)), stufeEt, h('span', a.form === 'visier' ? 'echte Lagen · Ziehen dreht' : 'Zeichnung'));
  if (a.form === 'visier') vb = visierBuehne(B, buehne, { st: { lack: VEREDELUNG_LACK[ver], spuren: 0, zoom: 0.78, bis: 0.15, ry: -0.7, rx: 0.28 }, druckdauer: 1600 });
  else entwurfBuehne(B, buehne, 'teil', a.nr, a.zu ? 'Verschlossen' : 'Studie · ' + a.nr);
  const reg = a.veredelung ? regler(B, { label: 'Veredelung', namen: D.veredelung, start: ver, wahl: (i, nutzer) => {
    ver = i; stufeEt.lastChild.textContent = D.veredelung[i];
    satz.textContent = VEREDELUNG_LACK[i].satz;
    if (vb) { vb.st.lack = VEREDELUNG_LACK[i]; vb.st.spuren = VEREDELUNG_LACK[i].spuren; if (nutzer) vb.st.bis = Math.min(vb.st.bis, 0.999); }
    if (nutzer) ansage('Veredelung ' + D.veredelung[i]);
  } }) : null;
  const V = D.visier, istVisier = a.form === 'visier';
  /* Datenblock: Maße, Volumen, Schichten, Material, Lieferzeit. Kein Gewicht im Depot (K4). */
  const dat = daten([
    ['Größe', istVisier ? masse3(V.masse, NF1) : null, a.ph],
    ['Volumen', istVisier ? NF1.format(V.volumen) + NB + 'cm³' : null, a.ph],
    ['Schichten', istVisier ? NF0.format(V.schichten) + ' × 0,2 mm' : null, a.ph],
    ['Material', a.material !== '—' ? a.material : null, 'S-13'],
       /* „Studie“ steht schon in Marke und Unterzeile; die lange Zeile brach bei 1280×720 unter die klebende Leiste */
    ['Lieferzeit', null, 'S-14']
  ]);
  const kiste = knopf('In die Kiste', { voll: true, glyph: 'g-kiste-plus', klick: e => Kiste.dazu(a, a.veredelung ? D.veredelung[ver] : null, e.currentTarget) });
  const frage = knopf('Anfragen', { glyph: 'g-anfrage', klick: () => { AUFTRAG_VOR.text = `Anfrage zu ${a.titel} (${a.nr})${a.veredelung ? ', Veredelung: ' + D.veredelung[ver] : ''}.`; AUFTRAG_VOR.kategorie = a.form === 'visier' ? 'Helm' : 'Anderes'; Blatt.offen && Blatt.schliessen(); B.gehZu('funkraum/auftrag'); } });
  if (a.zu) { kiste.disabled = true; kiste.title = 'Verschlossen'; }
  const leiste = h('div.knoepfe' + (opt.gross ? '.sticky-cta' : ''), { style: { justifyContent: 'flex-end' } }, kiste, frage);
  const wert = h('section.tafel.wertkasten' + (opt.gross ? '' : '.klebt'), h('div', h('div.wert-gross.wert-text', 'Auf Anfrage')), opt.gross ? null : leiste);
  host.append(
    h('div.detail-kopf', h('div', h('h2.titel', a.titel), h('p.unterzeile', a.nr + ' · ' + a.status)), h('span.marke.leise', a.zu ? 'Verschlossen' : 'Studie')),
    h('div.pruef-tisch' + (opt.gross ? '.gross' : ''),
      h('div.pt-buehne', buehne, fuss, reg ? reg.el : h('p.feld-hilfe', a.zu ? 'Inhalt und Lizenz werden geprüft. Bis dahin bleibt die Kiste zu.' : 'Personalisierbar · Daten folgen.')),
      h('div.pt-daten', satz, dat)),
    wert, ...(opt.gross ? [leiste] : []));
  if (opt.gross) buehne.style.height = '280px';
}
ANSICHTEN['depot/inventar'] = (seite, B, ctx) => {
  const detail = h('div.detail');
  let sub = null;
  const zeige = i => { if (sub) sub.aufloesen(); sub = bereich('artikel'); B.dazu(() => sub && sub.aufloesen()); detail.textContent = ''; artikelDetail(sub, D.artikel[i], detail); detail.classList.remove('druck-ein'); void detail.offsetWidth; detail.classList.add('druck-ein'); };
  const start = Math.max(0, D.artikel.findIndex(a => a.id === ctx.p));
  const oeffneBlatt = (i, li) => { const host = h('div.detail'); const sb = bereich('blatt'); artikelDetail(sb, D.artikel[i], host, { gross: true }); Blatt.oeffnen(D.artikel[i].titel, host, { zu: () => sb.aufloesen(), ausloeser: li }); };
  const sk = setzkasten(B, {
    label: 'Lager: Fächer', eintraege: D.artikel, start, frei: 0,
    wahl: (i, nutzer) => { if (!handy()) zeige(i); if (nutzer && nutzer !== 'init') { try { history.replaceState({ fw: 1 }, '', '#depot/inventar/' + D.artikel[i].id); } catch (e) { /* egal */ } UI.punkt = D.artikel[i].id; } },
    oeffnen: (i, li) => { if (handy()) oeffneBlatt(i, li); }
  });
  B.punkt = p => { const i = D.artikel.findIndex(a => a.id === p); if (i >= 0) sk.setze(i, true); };
  seite.append(h('div.s-depot',
    h('div.links', tafel('Lager', 'Regal A', sk.el), null),
    detail));
  if (handy() && ctx.p) setTimeout(() => oeffneBlatt(start), 60);
};
ANSICHTEN['depot/kiste'] = (seite, B) => {
  const inhalt = Kiste.liste();
  if (!inhalt.length) {
    const z = h('div.buehne.kiste-zeichnung');
    entwurfBuehne(B, z, 'teil', 'K-0', 'Kiste · leer');
    seite.append(h('div.kiste-leer', h('div', z, h('h2.titel', { style: { fontSize: '22px', marginTop: '14px' } }, 'Die Kiste ist leer'), h('p.text', { style: { margin: '8px auto 16px' } }, 'Leg im Lager etwas hinein. Aus der Kiste wird eine Anfrage, kein Kauf.'), knopf('Zum Lager', { voll: true, glyph: 'g-depot', klick: () => B.gehZu('depot/inventar') }))));
    return;
  }
  const li = liste(B, {
    label: 'Inhalt der Kiste', klasse: 'art-zeile', spalten: '1fr 96px 44px', kopf: ['Position', 'Stufe', ''], eintraege: inhalt,
    /* Entfernen: × mit dem Zeiger, Entf/Rücktaste auf der gewählten Zeile. Kein Knopf in der Zeile (eine Option darf kein
       Bedienelement enthalten, axe nested-interactive). */
    zeile: (x, i) => { const weg = h('span.zeile-weg', { 'aria-hidden': 'true', title: x.titel + ' entfernen' }, glyph('g-x')); weg.addEventListener('click', e => { e.stopPropagation(); entfernen(i); }); return [h('span', h('span.z-titel', x.titel), h('span.z-unter', x.nr || '')), h('span.z-wert', x.veredelung || '—'), weg]; }
  });
  function entfernen(i) { const x = inhalt[i]; if (!x) return; Kiste.weg(i); ansage(x.titel + ' entfernt'); ansichtNeu(); }
  const lb = li.el.querySelector('[role="listbox"]') || li.el;
  B.an(lb, 'keydown', e => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); entfernen(li.index); } });
  lb.setAttribute('aria-description', 'Entf entfernt die gewählte Position');
  const anfrage = knopf('Als Funkspruch anfragen', { voll: true, glyph: 'g-senden', klick: () => { AUFTRAG_VOR.text = 'Anfrage aus der Kiste:\n' + inhalt.map((x, i) => `${i + 1}. ${x.titel}${x.veredelung ? ' (' + x.veredelung + ')' : ''}`).join('\n'); AUFTRAG_VOR.kategorie = 'Anderes'; B.gehZu('funkraum/auftrag'); } });
  seite.append(h('div.s-liste-detail',
    h('div.links', tafel('Kiste', inhalt.length + (inhalt.length === 1 ? ' Position' : ' Positionen'), li.el)),
    h('div', { style: { display: 'grid', alignContent: 'start', gap: '14px' } },
      tafel('Frachtzettel', 'wird zur Anfrage', daten([['Positionen', String(inhalt.length)], ['Wert', null, 'S-14'], ['Lieferzeit', null, 'S-14'], ['Versand', null, 'S-14']])),
      h('p.text', 'Es wird nichts verkauft oder abgebucht. Die Kiste wird als Funkspruch an Felix geschickt, er meldet sich mit Preis und Termin.'),
      h('p.feld-hilfe', 'Position entfernen: × in der Zeile oder Entf auf der gewählten Zeile.'),
      h('div.knoepfe', anfrage, knopf('Kiste leeren', { glyph: 'g-x', klick: () => { Kiste.leeren(); B.gehZu('depot/inventar'); } })))));
};
/* ───────── 05 Hangar: seine Leidenschaften als Fernfahrt (Zeppelin auf dem Großkreis, aus A) und die Heimat als Lagekarte ───────── */
const LZ127_KMH = 117;   /* Reisegeschwindigkeit LZ 127 „Graf Zeppelin“ */
function zeppelin(g, x, y, a, s, farbe) {
  g.save(); g.translate(x, y); g.rotate(a); g.scale(s, s);
  g.strokeStyle = farbe; g.fillStyle = 'rgba(13,6,5,.85)'; g.lineWidth = 1.2 / s;
  g.beginPath(); g.ellipse(0, 0, 14, 3.6, 0, 0, TAU); g.fill(); g.stroke();
  for (let i = -9; i <= 9; i += 4.5) { const hh = 3.6 * Math.sqrt(1 - (i / 14) ** 2); g.beginPath(); g.moveTo(i, -hh); g.lineTo(i, hh); g.stroke(); }
  g.beginPath(); g.moveTo(-11, -2.5); g.lineTo(-15.5, -5.5); g.lineTo(-13.5, -1.5); g.moveTo(-11, 2.5); g.lineTo(-15.5, 5.5); g.lineTo(-13.5, 1.5); g.stroke();
  g.fillStyle = farbe; g.fillRect(2, 3.4, 4, 1.4);
  g.restore();
}
ANSICHTEN['hangar/fernfahrt'] = (seite, B, ctx) => {
  const karte = h('div.buehne'); const detail = h('div');
  let wahl = Math.max(0, D.ziele.findIndex(z => z.id === ctx.p)), pfadT = 0, peil = 0;
  const heim = D.heim;
  /* Karte oben (Seitenverhältnis der Daten), darunter der Fahrtschreiber mit Kompass */
  const bereichKarte = L => { const hh = Math.min(L.h * 0.74, (L.w - 24) / 2.35 + 24); return { x: 0, y: 0, w: L.w, h: hh }; };
  const proj = (R, lat, lon, W) => {
    const lon0 = W.lon0, lon1 = W.lon0 + W.w * W.sx, lat1 = W.lat1, lat0 = W.lat1 - W.h * W.sy, c = Math.cos(44 * RAD);
    const k = Math.min((R.w - 24) / ((lon1 - lon0) * c), (R.h - 24) / (lat1 - lat0));
    const mw = (lon1 - lon0) * c * k, mh = (lat1 - lat0) * k, ox = R.x + (R.w - mw) / 2, oy = R.y + (R.h - mh) / 2;
    return [ox + (lon - lon0) * c * k, oy + (lat1 - lat) * k];
  };
  let punkte = null, RK = null, ebene = null;
  const Lk = B.leinwand(karte, { dauernd: !ruhig, dprMax: 1.5, fps: 30, groesse: () => { punkte = null; }, zeichne: (g, L, dt, t) => {
    if (!WELT) return;
    if (!punkte) { RK = bereichKarte(L); punkte = []; const [hx, hy] = proj(RK, heim[0], heim[1], WELT); WELT.bits.forEach((zeile, j) => { for (let i = 0; i < WELT.w; i++) if (zeile[i] === '1') { const lon = WELT.lon0 + (i + 0.5) * WELT.sx, lat = WELT.lat1 - (j + 0.5) * WELT.sy; const [x, y] = proj(RK, lat, lon, WELT); punkte.push([x, y, Math.atan2(y - hy, x - hx)]); } }); }
    g.clearRect(0, 0, L.w, L.h);
    /* Gradnetz */
    g.strokeStyle = P(0.07); g.lineWidth = 1; g.beginPath();
    for (let lon = -90; lon <= 20; lon += 10) { const a = proj(RK, 62, lon, WELT), b = proj(RK, 26, lon, WELT); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
    for (let lat = 30; lat <= 60; lat += 10) { const a = proj(RK, lat, -96, WELT), b = proj(RK, lat, 26, WELT); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
    g.stroke();
    /* Peilstrahl kreist um Klagenfurt, Landpunkte glimmen nach */
    if (!ruhig) peil = (peil + dt * 0.0011) % TAU;
    const [hx, hy] = proj(RK, heim[0], heim[1], WELT);
    if (!ebene || ebene.width !== L.c.width) {
      ebene = document.createElement('canvas'); ebene.width = L.c.width; ebene.height = L.c.height;
      const e = ebene.getContext('2d'); e.setTransform(L.dpr, 0, 0, L.dpr, 0, 0); e.fillStyle = P(0.26); for (const [x, y] of punkte) e.fillRect(x - 1.1, y - 1.1, 2.2, 2.2);
    }
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(ebene, 0, 0); g.restore();
    if (!ruhig) for (const [x, y, a] of punkte) {
      const d = ((peil - (a + Math.PI * 2)) % TAU + TAU) % TAU; if (d > 1.6) continue;
      g.fillStyle = P(0.55 * (1 - d / 1.6)); g.fillRect(x - 1.1, y - 1.1, 2.2, 2.2);
    }
    /* Peilstrahl als ausklingender Fächer (keine harte, unbeschriftete Linie quer über die Karte, Prüfung 18.10., Kl-7) */
    if (!ruhig) { g.save(); g.beginPath(); g.rect(RK.x, RK.y, RK.w, RK.h); g.clip(); const r = Math.min(Math.hypot(L.w, L.h), RK.w * 0.45); for (let k = 0; k < 10; k++) { const a = peil - k * 0.03; g.strokeStyle = P(0.16 * (1 - k / 10)); g.beginPath(); g.moveTo(hx, hy); g.lineTo(hx + Math.cos(a) * r, hy + Math.sin(a) * r); g.stroke(); } g.restore(); }
    /* Großkreis zum gewählten Ziel, Zeppelin fährt ihn ab */
    const z = D.ziele[wahl]; pfadT = ruhig ? 1 : Math.min(1, pfadT + dt / 1800);
    const N = 90, pts = []; for (let i = 0; i <= N; i++) { const q = zwischenpunkt(heim, z.ort, i / N); pts.push(proj(RK, q[0], q[1], WELT)); }
    const bis = Math.floor(KURVE.fahrt(pfadT) * N);
    g.save(); g.setLineDash([5, 4]); g.strokeStyle = P(0.25); g.beginPath(); pts.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.stroke(); g.restore();
    g.save(); g.strokeStyle = PH(0.9); g.lineWidth = 1.6; g.beginPath(); for (let i = 0; i <= bis; i++) i ? g.lineTo(pts[i][0], pts[i][1]) : g.moveTo(pts[i][0], pts[i][1]); glimm(g, 4, 0.25); g.restore();
    const fahrt = ruhig ? 1 : pfadT < 1 ? KURVE.fahrt(pfadT) : (t / 9000) % 1;   /* reduzierte Bewegung: der Zeppelin steht am Ziel */
    const fi = klemme(Math.floor(fahrt * N), 0, N - 1), q0 = pts[fi], q1 = pts[fi + 1];
    zeppelin(g, q0[0], q0[1], Math.atan2(q1[1] - q0[1], q1[0] - q0[0]), 1.1, PH(0.95));
    /* Ziele und Heimat */
    const marken = [];
    D.ziele.forEach((zz, i) => {
      const [x, y] = proj(RK, zz.ort[0], zz.ort[1], WELT); const an = i === wahl;
      g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillStyle = an ? PB(1) : '#0d0605'; g.strokeStyle = an ? PH(1) : P(0.85); g.fillRect(-4, -4, 8, 8); g.strokeRect(-4, -4, 8, 8); g.restore();
      marken.push({ x, y, text: zz.name.split(',')[0].toUpperCase(), farbe: an ? PH(1) : P(0.85) });
    });
    if (!ruhig) { const puls = (t / 1400) % 1; g.strokeStyle = HOT(0.8 * (1 - puls)); g.beginPath(); g.arc(hx, hy, 4 + puls * 22, 0, TAU); g.stroke(); }
    glut(g, hx, hy, 2.6);
    /* Etiketten mit Hinweislinie zum Marker; am schmalen Glas ohne Koordinatenzeile (Prüfung 18.10., Befund 14) */
    marken.unshift({ x: hx, y: hy, text: 'KLAGENFURT', sub: L.w < 560 ? null : '46°37′ N · 14°18′ O', farbe: PH(1) });
    const anker = [{ x: hx - 5, y: hy - 5, w: 10, h: 10, sperr: false }, ...D.ziele.map(zz => { const [x, y] = proj(RK, zz.ort[0], zz.ort[1], WELT); return { x: x - 5, y: y - 5, w: 10, h: 10, sperr: false }; })];
    beschriften(g, L, marken, [{ x: q0[0] - 16, y: q0[1] - 6, w: 32, h: 12, sperr: false }, ...anker], { spalte: true, weg: true });
    /* Fahrtschreiber: Kompass mit Peilung, Strecke mit Zeppelin, Fahrzeit bei 117 km/h */
    const y0 = RK.h + 6, hh = L.h - y0 - 6; if (hh < 60) return;
    g.strokeStyle = P(0.14); g.beginPath(); g.moveTo(10, y0 + 0.5); g.lineTo(L.w - 10, y0 + 0.5); g.stroke();
    const km = grosskreis(heim, z.ort), pg = peilung(heim, z.ort), rr = Math.min(hh * 0.38, 46, L.w * 0.08), kx = 18 + rr, ky = y0 + hh / 2 + 2;
    g.strokeStyle = P(0.4); g.beginPath(); g.arc(kx, ky, rr, 0, TAU); g.stroke();
    for (let i = 0; i < 32; i++) { const a = i / 32 * TAU, l = i % 8 === 0 ? 7 : i % 2 === 0 ? 4 : 2; g.beginPath(); g.moveTo(kx + Math.sin(a) * rr, ky - Math.cos(a) * rr); g.lineTo(kx + Math.sin(a) * (rr - l), ky - Math.cos(a) * (rr - l)); g.stroke(); }
    g.fillStyle = P(0.8); g.font = `700 ${SG(11)}px ${SCHRIFT.werk}`; g.textAlign = 'center'; g.fillText('N', kx, ky - rr - 5);
    const pa = lerp(0, pg, KURVE.auftritt(Math.min(1, pfadT * 1.6))) * RAD;
    g.save(); g.strokeStyle = HOT(1); g.lineWidth = 2; g.beginPath(); g.moveTo(kx - Math.sin(pa) * rr * 0.3, ky + Math.cos(pa) * rr * 0.3); g.lineTo(kx + Math.sin(pa) * (rr - 6), ky - Math.cos(pa) * (rr - 6)); glimm(g, 5, 0.3); g.restore();
    g.fillStyle = '#140906'; g.strokeStyle = P(0.85); g.beginPath(); g.arc(kx, ky, 3.4, 0, TAU); g.fill(); g.stroke();
    const sx0 = kx + rr + (L.w < 420 ? 20 : 34), sx1 = L.w - (L.w < 420 ? 14 : 24), sy = ky + 4;
    /* Texte in der Breite der Strecke: lange Fassung, sonst kürzere (nichts läuft aus der Leinwand, Prüfung 18.10.) */
    const passend = (...t) => t.find(x => g.measureText(x).width <= sx1 - sx0) || t[t.length - 1];
    g.textAlign = 'left'; g.font = `${SG(11)}px ${SCHRIFT.mono}`; g.fillStyle = P(0.75);
    g.fillText(passend('PEILUNG ' + NF1.format(pg) + '° ' + rose(pg) + ' · GROSSKREIS ' + NF0.format(km) + ' KM', 'PEILUNG ' + NF1.format(pg) + '° ' + rose(pg), NF1.format(pg) + '° ' + rose(pg)), sx0, y0 + 20);
    g.strokeStyle = P(0.4); g.beginPath(); g.moveTo(sx0, sy + 0.5); g.lineTo(sx1, sy + 0.5); g.stroke();
    const schritt = km > 2000 ? 1000 : km > 600 ? 100 : 50;
    const kmFrei = g.measureText(NF0.format(km) + ' km').width + 34;   /* Skalenziffern weichen der Streckenangabe am Ende aus */
    for (let d = 0; d <= km; d += schritt) { const x = lerp(sx0, sx1, d / km), gross = d % (schritt * 5) === 0; g.strokeStyle = P(gross ? 0.6 : 0.25); g.beginPath(); g.moveTo(x, sy - (gross ? 7 : 4)); g.lineTo(x, sy); g.stroke(); if (gross && x < sx1 - kmFrei) { g.fillStyle = P(0.6); g.textAlign = 'center'; g.fillText(NF0.format(d), x, sy + 18); } }
    g.textAlign = 'right'; g.fillStyle = PH(0.9); g.fillText(NF0.format(km) + ' km', sx1, sy + 18);
    const zx = lerp(sx0, sx1, fahrt);
    g.save(); g.strokeStyle = PH(0.9); g.lineWidth = 2; g.beginPath(); g.moveTo(sx0, sy + 0.5); g.lineTo(zx, sy + 0.5); g.stroke(); g.restore();
    zeppelin(g, zx, sy - 12, 0, 1.25, PH(0.95));
    const std = km * fahrt / LZ127_KMH;
    const tStd = `${Math.floor(std)}:${pad(Math.round((std % 1) * 60))}`;
    g.textAlign = 'left'; g.fillStyle = P(0.85); g.fillText(passend(`KM ${NF0.format(km * fahrt)} · T + ${Math.floor(std)} H ${pad(Math.round((std % 1) * 60))} MIN · LZ 127 BEI ${LZ127_KMH} KM/H`, `KM ${NF0.format(km * fahrt)} · T+${tStd} H`, `T+${tStd} H`), sx0, sy + 38);
    g.textAlign = 'left';
  } });
  weltLaden().then(() => Lk.neu());
  function detailNeu() {
    const z = D.ziele[wahl], km = grosskreis(heim, z.ort), pg = peilung(heim, z.ort);
    detail.textContent = '';
    detail.append(h('div.detail-kopf', h('div', h('h2.titel', { style: { fontSize: '24px' } }, z.name), h('p.unterzeile', z.warum)), h('span.marke.leise', 'Fernziel ' + pad(wahl + 1))),
      h('p.satz', { style: { margin: '10px 0' } }, z.notiz),
      (dl => { dl.classList.add('daten-paar'); return dl; })(daten([['Großkreis', NF0.format(km) + ' km'], ['Peilung', NF1.format(pg) + '° · ' + rose(pg)], ['Mit LZ 127', '≈ ' + NF0.format(km / LZ127_KMH) + ' h Fahrt'], ['Lage', gradMin(z.ort[0], 'N', 'S') + ' · ' + gradMin(z.ort[1], 'O', 'W')]])),
      h('p.kennung', { style: { marginTop: '10px' } }, ohneUmbruch(z.kenn)));
  }
  const li = liste(B, {
    label: 'Fernziele', klasse: 'ziel-zeile', spalten: '1fr auto', eintraege: D.ziele, start: wahl,
    zeile: z => [h('span', h('span.z-titel', z.name), h('span.z-unter', z.warum)), h('span.z-wert', NF0.format(grosskreis(heim, z.ort)) + ' km')],
    punkt: { basis: 'hangar/fernfahrt', id: z => z.id },
    wahl: i => { wahl = i; pfadT = 0; detailNeu(); Lk.neu(); }
  });
  seite.append(h('div.s-karte', tafel('Fernfahrt', 'Natural Earth', karte), h('div.rechts', tafel('Sehnsuchtsorte', null, li.el), h('section.tafel', detail))));
  const t = karte.parentElement; t.style.display = 'grid'; t.style.gridTemplateRows = 'auto minmax(0,1fr)';
  detailNeu();
};

/* Heimat: Lagekarte mit Höhenlinien (Marching Squares über ein weiches Geländemodell), Wörthersee schematisch */
const SEE = [[46.6235, 14.035], [46.6268, 14.06], [46.6292, 14.09], [46.6318, 14.12], [46.6302, 14.15], [46.6288, 14.185], [46.6283, 14.215], [46.6268, 14.24], [46.6222, 14.259], [46.6168, 14.254], [46.6135, 14.225], [46.6118, 14.19], [46.6152, 14.165], [46.6122, 14.14], [46.6128, 14.105], [46.6105, 14.07], [46.6128, 14.04]];
const HUEGEL = [[46.6097, 14.1442, 400, 0.022], [46.585, 14.27, 180, 0.03], [46.586, 14.34, 160, 0.025], [46.69, 14.3, 520, 0.03], [46.68, 14.12, 300, 0.035], [46.6, 14.06, 220, 0.03]];
function gelaende(lat, lon) { let z = 440; for (const [a, b, hh, s] of HUEGEL) { const d2 = ((lat - a) / s) ** 2 + ((lon - b) / (s * 1.45)) ** 2; z += hh * Math.exp(-d2); } return z; }
ANSICHTEN['hangar/heimat'] = (seite, B) => {
  /* Etiketten stehen unter der Karte, nie auf den Höhenlinien */
  const karte = h('div.buehne'); const ablesung = h('b', '—');
  const fuss = h('div.buehne-fuss', h('span', 'Klagenfurt am Wörthersee · schematisch'), h('span.nur-zeiger', 'Zeiger ', ablesung), h('span', 'Werkstattlage privat'));
  const B0 = { lat0: 46.56, lat1: 46.70, lon0: 14.0, lon1: 14.42 };
  /* Ausschnitt an das Seitenverhältnis anpassen: Gelände ist berechnet, also darf der Breitenbereich wachsen */
  const ausschnitt = Lw => { const c = Math.cos(46.63 * RAD), breite = (B0.lon1 - B0.lon0) * c, hoch = breite * Lw.h / Lw.w / 2; B0.lat0 = 46.63 - Math.max(0.07, hoch); B0.lat1 = 46.63 + Math.max(0.07, hoch); };
  let linien = null, peil = 0, wahl = 0;
  const pj = (L, lat, lon) => { const c = Math.cos(46.63 * RAD); const k = Math.min(L.w / ((B0.lon1 - B0.lon0) * c), L.h / (B0.lat1 - B0.lat0)); const mw = (B0.lon1 - B0.lon0) * c * k, mh = (B0.lat1 - B0.lat0) * k; return [(L.w - mw) / 2 + (lon - B0.lon0) * c * k, (L.h - mh) / 2 + (B0.lat1 - lat) * k]; };
  const inv = (L, x, y) => { const c = Math.cos(46.63 * RAD); const k = Math.min(L.w / ((B0.lon1 - B0.lon0) * c), L.h / (B0.lat1 - B0.lat0)); const mw = (B0.lon1 - B0.lon0) * c * k, mh = (B0.lat1 - B0.lat0) * k; return [B0.lat1 - (y - (L.h - mh) / 2) / k, B0.lon0 + (x - (L.w - mw) / 2) / (c * k)]; };
  function hoehenlinien(L) {
    const nx = 90, ny = 56, seg = [];
    const Z = []; for (let j = 0; j <= ny; j++) { Z.push([]); for (let i = 0; i <= nx; i++) Z[j].push(gelaende(B0.lat1 - j / ny * (B0.lat1 - B0.lat0), B0.lon0 + i / nx * (B0.lon1 - B0.lon0))); }
    for (let stufe = 480; stufe < 1000; stufe += 40) {
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const a = Z[j][i], b = Z[j][i + 1], c = Z[j + 1][i + 1], d = Z[j + 1][i];
        const k = (a > stufe ? 8 : 0) | (b > stufe ? 4 : 0) | (c > stufe ? 2 : 0) | (d > stufe ? 1 : 0); if (k === 0 || k === 15) continue;
        const ip = (p, q) => (stufe - p) / (q - p);
        const P0 = [i + ip(a, b), j], P1 = [i + 1, j + ip(b, c)], P2 = [i + ip(d, c), j + 1], P3 = [i, j + ip(a, d)];
        const T = { 1: [P3, P2], 2: [P2, P1], 3: [P3, P1], 4: [P0, P1], 5: [P0, P3, P2, P1], 6: [P0, P2], 7: [P0, P3], 8: [P0, P3], 9: [P0, P2], 10: [P0, P1, P3, P2], 11: [P0, P1], 12: [P3, P1], 13: [P2, P1], 14: [P3, P2] }[k];
        for (let s = 0; s < T.length; s += 2) {
          const q = T.slice(s, s + 2).map(([x, y]) => pj(L, B0.lat1 - y / ny * (B0.lat1 - B0.lat0), B0.lon0 + x / nx * (B0.lon1 - B0.lon0)));
          seg.push([q[0][0], q[0][1], q[1][0], q[1][1], stufe % 200 === 0]);
        }
      }
    }
    return seg;
  }
  const L = B.leinwand(karte, { dauernd: !ruhig, dprMax: 1.5, fps: 30, groesse: Lw => { ausschnitt(Lw); linien = null; }, zeichne: (g, Lw, dt, t) => {
    if (!linien) { ausschnitt(Lw); linien = hoehenlinien(Lw); }
    g.clearRect(0, 0, Lw.w, Lw.h);
    raster(g, 0, 0, Lw.w, Lw.h, 14, 9, 0.04);
    g.lineWidth = 1;
    g.strokeStyle = P(0.16); g.beginPath(); for (const s of linien) if (!s[4]) { g.moveTo(s[0], s[1]); g.lineTo(s[2], s[3]); } g.stroke();
    g.strokeStyle = P(0.34); g.beginPath(); for (const s of linien) if (s[4]) { g.moveTo(s[0], s[1]); g.lineTo(s[2], s[3]); } g.stroke();
    /* See: Schraffur in 45° */
    g.save(); g.beginPath(); SEE.forEach(([la, lo], i) => { const [x, y] = pj(Lw, la, lo); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath();
    g.fillStyle = 'rgba(237,162,119,.05)'; g.fill(); g.strokeStyle = P(0.7); g.stroke(); g.clip();
    g.strokeStyle = P(0.2); g.beginPath(); for (let x = -Lw.h; x < Lw.w; x += 6) { g.moveTo(x, Lw.h); g.lineTo(x + Lw.h, 0); } g.stroke(); g.restore();
    const [sx, sy] = pj(Lw, 46.635, 14.075); g.font = `700 ${SG(11)}px ${SCHRIFT.werk}`; g.fillStyle = P(0.85); g.textAlign = 'center'; g.fillText('WÖRTHERSEE', sx, sy - 6); g.textAlign = 'left';
    const belegt = [{ x: sx - 46, y: sy - 18, w: 92, h: 16 }];
    /* Peilstrahl um die Werkstatt */
    const [hx, hy] = pj(Lw, D.orte[0].ort[0], D.orte[0].ort[1]);
    if (!ruhig) {
      peil = (peil + dt * 0.0012) % TAU;
      const r = Math.hypot(Lw.w, Lw.h);
      for (let k = 0; k < 18; k++) { const a = peil - k * 0.025; g.strokeStyle = P(0.2 * (1 - k / 18)); g.beginPath(); g.moveTo(hx, hy); g.lineTo(hx + Math.cos(a) * r, hy + Math.sin(a) * r); g.stroke(); }
    }
    for (let r = 40; r < Math.max(Lw.w, Lw.h); r += 80) { g.strokeStyle = P(0.08); g.beginPath(); g.arc(hx, hy, r, 0, TAU); g.stroke(); }
    const marken = [];
    D.orte.forEach((o, i) => {
      if (!o.ort) return;   /* Ort noch unbekannt: nichts erfinden */
      const [x, y] = pj(Lw, o.ort[0], o.ort[1]), an = i === wahl;
      if (o.heim) { if (!ruhig) { const puls = (t / 1400) % 1; g.strokeStyle = HOT(0.8 * (1 - puls)); g.beginPath(); g.arc(x, y, 4 + puls * 20, 0, TAU); g.stroke(); } glut(g, x, y, 2.8); }
      else { g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillStyle = an ? PB(1) : '#0d0605'; g.strokeStyle = an ? PH(1) : P(0.85); g.fillRect(-4, -4, 8, 8); g.strokeRect(-4, -4, 8, 8); g.restore(); }
      marken.push({ x, y, text: (o.heim ? 'KLAGENFURT' : o.name.toUpperCase()), farbe: an ? PH(1) : P(0.85) });
    });
    /* Marker sind Sperrflächen für fremde Etiketten: kein Etikett verdeckt einen anderen Ort */
    const anker = marken.map(m => ({ x: m.x - 5, y: m.y - 5, w: 10, h: 10, sperr: false }));
    beschriften(g, Lw, marken, [...belegt, ...anker], { weg: true });
    g.textAlign = 'left';
  } });
  B.an(karte, 'pointermove', e => { const r = karte.getBoundingClientRect(); const [la, lo] = inv(L, e.clientX - r.left, e.clientY - r.top); if (la > B0.lat0 && la < B0.lat1 && lo > B0.lon0 && lo < B0.lon1) ablesung.textContent = gradMin(la, 'N', 'S') + ' · ' + gradMin(lo, 'O', 'W'); });
  const det = h('div');
  const detNeu = () => { const o = D.orte[wahl], km = o.ort ? grosskreis(D.heim, o.ort) : null; det.textContent = ''; det.append(h('h3.titel', { style: { fontSize: '20px' } }, o.name), h('p.text', { style: { margin: '6px 0 10px' } }, o.notiz), daten([['Lage', o.heim ? 'Klagenfurt' : o.ort ? gradMin(o.ort[0], 'N', 'S') + ' · ' + gradMin(o.ort[1], 'O', 'W') : null, o.ph], ['Abstand', o.heim ? 'Ausgangspunkt' : km != null ? NF1.format(km) + ' km' : null, o.ph]])); };
  const li = liste(B, { label: 'Orte', klasse: 'ziel-zeile', spalten: '1fr auto', eintraege: D.orte, zeile: o => [h('span', h('span.z-titel', o.name), h('span.z-unter', o.heim ? 'Klagenfurt · Lage privat' : o.notiz)), h('span.z-wert', o.heim ? '◆' : o.ort ? NF1.format(grosskreis(D.heim, o.ort)) + ' km' : '—')], wahl: i => { wahl = i; detNeu(); L.neu(); } });
  seite.append(h('div.s-karte', tafel('Heimat', 'Lagekarte · Höhenlinien', karte, fuss), h('div.rechts', tafel('Orte', null, li.el), h('section.tafel', det))));
  const t = karte.parentElement; t.style.display = 'grid'; t.style.gridTemplateRows = 'auto minmax(0,1fr) auto';
  detNeu();
};
/* ───────── 06 Funk: Auftrag (echtes Formular, Probefunk), Kanäle mit Senderskala, Radio ───────── */
const AUFTRAG_VOR = { text: null, kategorie: null };

/* Hüllquader gegen den Bauraum: beide Quader werden mit ihren 16 projizierten Ecken in die Leinwand eingepasst, das Textband
   unten bleibt frei; verdeckte Kanten gestrichelt (Prüfung 18.10., Befund 3 und Kl-7: oben abgeschnitten, las sich als Sanduhr) */
function huellquader(g, L, X, Y, Zz, bau) {
  g.clearRect(0, 0, L.w, L.h);
  raster(g, 0, 0, L.w, L.h, 12, 8, 0.045);
  const a = 30 * RAD, iso0 = (x, y, z) => [(x - z) * Math.cos(a), (x + z) * Math.sin(a) - y];
  const ecken = (x, y, z) => [[0, 0, 0], [x, 0, 0], [x, 0, z], [0, 0, z], [0, y, 0], [x, y, 0], [x, y, z], [0, y, z]].map(p => [p[0] - x / 2, p[1], p[2] - z / 2]);
  const alle = [...ecken(bau, bau, bau), ...ecken(X, Y, Zz)].map(p => iso0(...p));
  const bx0 = Math.min(...alle.map(p => p[0])), bx1 = Math.max(...alle.map(p => p[0])), by0 = Math.min(...alle.map(p => p[1])), by1 = Math.max(...alle.map(p => p[1]));
  const band = SG(11) + 14, mR = 46, mL = 16, mO = 14, mU = band + 22;   /* rechts Platz für die senkrechte Maßzahl, unten für Maßlinie und Textband */
  const s = Math.min((L.w - mL - mR) / (bx1 - bx0), (L.h - mO - mU) / (by1 - by0));
  const ox = mL + ((L.w - mL - mR) - (bx1 - bx0) * s) / 2 - bx0 * s, oy = mO + ((L.h - mO - mU) - (by1 - by0) * s) / 2 - by0 * s;
  const iso = (x, y, z) => { const q = iso0(x, y, z); return [ox + q[0] * s, oy + q[1] * s]; };
  const KANTEN = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]], VERDECKT = new Set(['0-1', '3-0', '0-4']);
  const kiste = (x, y, z, farbe, lw, strich) => {
    const e = ecken(x, y, z).map(p => iso(...p));
    g.save(); g.strokeStyle = farbe; g.lineWidth = lw;
    KANTEN.forEach(([i, j]) => { g.setLineDash(strich || (VERDECKT.has(i + '-' + j) ? [3, 3] : [])); g.globalAlpha = !strich && VERDECKT.has(i + '-' + j) ? 0.5 : 1; g.beginPath(); g.moveTo(e[i][0], e[i][1]); g.lineTo(e[j][0], e[j][1]); g.stroke(); });
    g.restore(); return e;
  };
  kiste(bau, bau, bau, P(0.35), 1, [4, 4]);
  const e = kiste(X, Y, Zz, PH(0.95), 1.6);
  g.save(); g.fillStyle = 'rgba(232,87,61,.08)'; g.beginPath(); [4, 5, 6, 7].forEach((i, k) => k ? g.lineTo(e[i][0], e[i][1]) : g.moveTo(e[i][0], e[i][1])); g.closePath(); g.fill(); g.restore();
  masslinie(g, e[3][0], e[3][1] + 14, e[2][0], e[2][1] + 14, X + ' mm');
  masslinie(g, e[1][0] + 14, e[1][1], e[5][0] + 14, e[5][1], Y + ' mm');
  g.fillStyle = P(0.75); g.font = `${SG(11)}px ${SCHRIFT.mono}`; g.fillText(L.w > 300 ? 'BAURAUM ' + bau + '³ MM · GESTRICHELT' : 'BAURAUM ' + bau + '³ MM', 12, L.h - 10);
  if (L.melde) { const q = alle.map(p => [ox + p[0] * s, oy + p[1] * s]); L.melde('zeichnung', { x0: Math.min(...q.map(p => p[0])), y0: Math.min(...q.map(p => p[1])), x1: Math.max(...q.map(p => p[0])), y1: Math.max(...q.map(p => p[1])) }); L.melde('sperr', { x0: 0, y0: L.h - band, x1: L.w, y1: L.h, t: 'Textband' }); }
}

/* Morse-Schreibstreifen: Papier läuft mit 60 px/s unter dem Stift; Striche und Punkte werden gesetzt, darunter der Buchstabe */
function morsestreifen(g, L, s, jetzt, vorschub = 0) {
  g.clearRect(0, 0, L.w, L.h);
  const y0 = Math.round(L.h * 0.22), y1 = Math.round(L.h * 0.74), kx = Math.round(L.w * 0.74), v = 60;
  const off = (s ? Math.max(0, (jetzt - s.t0) / 1000 * v) : 0) + vorschub;
  g.fillStyle = 'rgba(255,227,204,.05)'; g.fillRect(0, y0, L.w, y1 - y0);
  g.strokeStyle = P(0.35); g.beginPath(); g.moveTo(0, y0 + 0.5); g.lineTo(L.w, y0 + 0.5); g.moveTo(0, y1 + 0.5); g.lineTo(L.w, y1 + 0.5); g.stroke();
  /* Vorschublöcher wandern mit dem Papier */
  g.fillStyle = P(0.22); for (let x = kx - (off % 14) - 14 * 40; x < L.w; x += 14) if (x > -4) g.fillRect(x, y0 + 4, 3, 3);
  const ym = Math.round((y0 + y1) / 2 + 2);
  if (s) {
    let letzt = null;
    for (const e of s.folge) {
      const zeit = (jetzt - s.t0) / 1000; if (e.t > zeit) break;
      const a = kx - (off - e.t * v), b = Math.min(kx - vorschub, kx - (off - (e.t + e.d) * v));
      if (b < -10) continue;
      g.fillStyle = PB(0.95); g.fillRect(a, ym - 3, Math.max(2, b - a), 6);
      if (e.i !== letzt) { g.fillStyle = P(0.85); g.font = `${SG(11)}px ${SCHRIFT.mono}`; g.fillText(e.ch, a, y1 - 6); }
      letzt = e.i;
    }
  }
  /* Schreibstift: glüht, solange getastet wird */
  const an = s && !s.fertig && s.folge.some(e => { const z = (jetzt - s.t0) / 1000; return z >= e.t && z <= e.t + e.d; });
  g.fillStyle = '#2a1a13'; g.strokeStyle = PH(0.85); g.beginPath(); g.moveTo(kx - 6, y0 - 14); g.lineTo(kx + 6, y0 - 14); g.lineTo(kx + 6, y0 - 2); g.lineTo(kx, y0 + 4); g.lineTo(kx - 6, y0 - 2); g.closePath(); g.fill(); g.stroke();
  if (an) glut(g, kx, ym, 2.4);
  g.fillStyle = P(0.8); g.font = `${SG(11)}px ${SCHRIFT.mono}`; g.fillText(s ? (s.fertig ? 'GESENDET · ' + s.nr : 'SENDET · 18 WPM') : 'BEREIT · PAPIER EINGELEGT', 10, L.h - 6);
}
ANSICHTEN['funkraum/auftrag'] = (seite, B) => {
  const A = D.auftrag, bau = A.bauraum;
  const vor = { text: AUFTRAG_VOR.text, kat: AUFTRAG_VOR.kategorie }; AUFTRAG_VOR.text = null; AUFTRAG_VOR.kategorie = null;
  const fehler = id => h('span.feld-fehler', { id: id + '-f', 'aria-live': 'off' });
  const tText = h('textarea', { id: 'a-text', name: 'text', rows: '4', required: true, 'aria-describedby': 'a-text-f', placeholder: 'z. B. Helm nach eigener Skizze, Ersatzteil für …' }); if (vor.text) tText.value = vor.text;
  const kats = h('div.chips', { role: 'radiogroup', 'aria-labelledby': 'a-kat-l' }, ...A.kategorien.map((k, i) => h('label.chip', h('input', { type: 'radio', name: 'kategorie', value: k, checked: (vor.kat ? vor.kat === k : i === 0) ? true : null }), k)));
  const mats = h('div.chips', { role: 'radiogroup', 'aria-labelledby': 'a-mat-l' }, ...A.materialien.map((k, i) => h('label.chip', h('input', { type: 'radio', name: 'material', value: k, checked: i === 1 ? true : null }), k)));
  const masse = { X: 180, Y: 220, Z: 170 };
  const quader = h('div.buehne'); const auswertung = h('p.text', { 'aria-live': 'polite' });
  const Lq = B.leinwand(quader, { zeichne: (g, L) => huellquader(g, L, masse.X, masse.Y, masse.Z, bau) });
  const bewerte = () => { const n = Math.ceil(masse.X / bau) * Math.ceil(masse.Y / bau) * Math.ceil(masse.Z / bau); auswertung.textContent = n === 1 ? 'Passt auf 1 Druckplatte.' : n <= 4 ? `Wird in ${n} Teilen gedruckt.` : 'Größer als der Bauraum: Aufteilung besprechen wir.'; Lq.neu(); };
  const messer = ['X', 'Y', 'Z'].map(k => {
    const out = h('output', masse[k] + ' mm');
    const r = h('input', { type: 'range', min: '10', max: '800', step: '5', value: String(masse[k]), 'aria-label': 'Größe ' + k + ' in Millimeter', name: 'mass' + k });
    r.addEventListener('input', () => { masse[k] = +r.value; out.textContent = masse[k] + ' mm'; bewerte(); });
    r.addEventListener('keydown', e => e.stopPropagation());
    return h('div.mess', h('b', k), r, out);
  });
  const name = h('input', { type: 'text', id: 'a-name', name: 'name', autocomplete: 'name', required: true, 'aria-describedby': 'a-name-f' });
  const rueck = h('input', { type: 'text', id: 'a-rueck', name: 'rueckkanal', autocomplete: 'on', required: true, 'aria-describedby': 'a-rueck-h a-rueck-f', placeholder: 'name@beispiel.at oder +43 …' });   /* kein inputmode=email: Telefonnummern bleiben bequem */
  const status = h('div', { role: 'status', 'aria-live': 'polite' });
  const senden = knopf('Funkspruch senden', { voll: true, glyph: 'g-senden', typ: 'submit' });
  const form = h('form', { novalidate: true, 'aria-label': 'Auftrag funken' },
    h('div.feld', h('label', { for: 'a-text' }, 'Was soll gebaut werden'), tText, fehler('a-text')),
    h('div.feld', h('span.feld-name#a-kat-l', 'Kategorie'), kats),
    h('div.feld', h('span.feld-name', 'Größe · Hüllquader'), ...messer),
    h('div.feld', h('span.feld-name#a-mat-l', 'Material'), mats),
    h('div.form-reihe',
      h('div.feld', h('label', { for: 'a-name' }, 'Name'), name, fehler('a-name')),
      h('div.feld', h('label', { for: 'a-rueck' }, 'Rückkanal'), rueck, h('span.feld-hilfe#a-rueck-h', 'E-Mail oder Telefon, damit Felix antworten kann'), fehler('a-rueck'))),
    h('div.knoepfe', senden, h('span.feld-hilfe', { style: { alignSelf: 'center' } }, 'Noch ohne Empfangsstelle: Es läuft ein ehrlicher Probefunk' + kz('S-12') + '.')),
    status);
  /* Fernschreiber: Papierstreifen läuft unter dem Schreibstift durch, Morsezeichen werden mit Tinte gesetzt */
  const streifenHost = h('div.buehne.morse-buehne.klein-ok');   /* Papierstreifen: bewusst flach */ const streifen = h('div.streifen', { 'aria-hidden': 'true' }, 'Bereit · 18 WpM');
  let sendet = null, gesendet = null, vorschub = 0, vorschubZiel = 0;
  /* Leerlauf: der Streifen rückt alle paar Sekunden um ein Loch vor (Papiervorschub), Prüfung 18.10., Befund 11 */
  const Lo = B.leinwand(streifenHost, { zeichne: (g, L, dt) => {
    vorschub = Math.min(vorschubZiel, vorschub + dt * 0.05);
    if (sendet) morsestreifen(g, L, sendet, Z.t, vorschub); else if (gesendet) morsestreifen(g, L, gesendet, gesendet.t0 + gesendet.dauer, vorschub); else morsestreifen(g, L, null, 0, vorschub);
    if (!sendet && vorschub >= vorschubZiel) L.dauernd(false);
  } });
  if (!ruhig) B.intervall(() => { if (!sendet) { vorschubZiel += 14; Lo.dauernd(true); } }, 4200);
  const rechts = h('div.rechts',
    tafel('Hüllquader', 'Bauraum ' + bau + '³ mm' + kz('S-13'), quader, auswertung),
    tafel('Fernschreiber', '18 WpM', streifenHost, streifen));
  [quader].forEach(b => { const t = b.parentElement; t.style.display = 'grid'; t.style.gridTemplateRows = 'auto minmax(150px,1fr) auto'; b.style.minHeight = '150px'; });
  seite.append(h('div.s-auftrag', form, rechts));
  bewerte();
  const pruefen = () => {
    const f = [];
    const setze = (el, msg) => { el.setAttribute('aria-invalid', msg ? 'true' : 'false'); $('#' + el.id + '-f').textContent = msg || ''; if (msg) f.push(el); };
    setze(tText, tText.value.trim().length < 6 ? 'Beschreib kurz, was gebaut werden soll.' : '');
    setze(name, name.value.trim().length < 2 ? 'Wie heißt du?' : '');
    const v = rueck.value.trim(), mail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), tel = /^[+\d][\d\s/()-]{5,}$/.test(v) && (v.match(/\d/g) || []).length >= 6;
    setze(rueck, !v ? 'Ohne Rückkanal kann Felix nicht antworten.' : (!mail && !tel ? 'Bitte eine gültige E-Mail-Adresse oder Telefonnummer.' : ''));
    return f;
  };
  B.an(form, 'submit', async e => {
    e.preventDefault(); if (sendet) return;
    const fehlt = pruefen();
    if (fehlt.length) { fehlt[0].focus(); status.textContent = `${fehlt.length} ${fehlt.length === 1 ? 'Feld braucht' : 'Felder brauchen'} noch Angaben.`; Klang.spiel('fehler'); return; }
    const nr = 'FW-26-' + pad((speicher.lesen('auftragNr', 41) + 1), 4); speicher.schreiben('auftragNr', +nr.slice(-4));
    const m = Klang.morse(nr.replace(/-/g, ' '), 700);
    { let k = -1, ende = -1; m.folge.forEach(x => { if (k < 0 || x.t - ende > 0.12) k++; x.i = k; ende = x.t + x.d; }); }   /* Buchstabe je Element */
    sendet = { t0: Z.t, folge: m.folge, nr }; senden.disabled = true; Geraet.lampe('funk', true, 'blink'); Lo.dauernd(true);
    status.textContent = 'Funkspruch ' + nr + ' wird gemorst …';
    const codes = { '.': '·', '-': '—' }; let txt = '';
    for (const ch of nr.replace(/-/g, ' ')) { if (ch === ' ') { txt += '   '; continue; } }
    const dauer = ruhig ? 50 : m.dauer * 1000 + 300;
    sendet.dauer = m.dauer * 1000 + 300;
    const t0 = performance.now();
    const tick = B.intervall(() => { const z = (performance.now() - t0) / 1000; let txt = '', li = -1; m.folge.forEach(x => { if (x.t <= z && x.i !== li) { txt += x.ch; li = x.i; } }); streifen.textContent = 'Gesendet: ' + txt; }, 120);
    await warte(dauer); clearInterval(tick);
    if (!B.aktiv) return;
    Geraet.lampe('funk', Radio.laeuft); sendet.fertig = true; senden.disabled = false; gesendet = sendet; sendet = null; Lo.neu();
    streifen.textContent = 'Gesendet: ' + nr;
    Klang.spiel('stempel');
    const text = `Auftrag ${nr}\nKategorie: ${form.kategorie.value}\nMaterial: ${form.material.value}\nGröße: ${masse.X} × ${masse.Y} × ${masse.Z} mm\n\n${tText.value.trim()}\n\n${name.value.trim()} · ${rueck.value.trim()}`;
    const kopie = knopf('Text kopieren', { glyph: 'g-kopie', klick: async () => { try { await navigator.clipboard.writeText(text); kopie.lastChild.textContent = 'Kopiert'; } catch (er) { kopie.lastChild.textContent = 'Kopieren nicht erlaubt'; } } });
    status.textContent = '';
    status.append(h('div', { style: { display: 'grid', gap: '10px', marginTop: '6px' } }, h('span.stempel', 'Probefunk · ' + nr), h('p.text', 'Funkgerät noch nicht angeschlossen: Es wurde nichts gesendet. Sobald Felix’ Adresse feststeht' + kz('S-12') + ', geht der Funkspruch wirklich hinaus.'), h('div.knoepfe', kopie)));
    status.scrollIntoView({ block: 'nearest' });
    ansage('Probefunk ' + nr + '. Es wurde nichts gesendet.');
  });
};

/* Senderskala (Kanäle und Radio): 0–30 MHz, Skalenglas mit warmem Licht. Sendernamen stehen in Reihen über ihrer Marke,
   rücken bei Platzmangel in die nächste Reihe oder zur Seite (mit Hinweislinie), nehmen am schmalen Glas den Kurznamen
   und halten Abstand zur Nadel. Nichts überlagert sich (geprüft mit werkzeug/pruefen.js). */
function skalaZeichnen(g, L, f, marken) {
  g.clearRect(0, 0, L.w, L.h);
  const fs = SG(11), zh = fs + 7, x0 = 22, x1 = L.w - 22, y = L.h - 28, X = v => x0 + v / 30 * (x1 - x0);
  const nx = X(f), lg = g.createRadialGradient(nx, y - 10, 4, nx, y - 10, Math.max(120, L.w * 0.3)); lg.addColorStop(0, 'rgba(255,170,110,.12)'); lg.addColorStop(1, 'rgba(255,170,110,0)'); g.fillStyle = lg; g.fillRect(0, 0, L.w, L.h);
  g.strokeStyle = P(0.4); g.lineWidth = 1; g.beginPath(); g.moveTo(x0, y + 0.5); g.lineTo(x1, y + 0.5); g.stroke();
  g.font = `${fs}px ${SCHRIFT.mono}`; g.textAlign = 'center';
  for (let v = 0; v <= 30; v += 0.5) { const x = X(v), gross = v % 5 === 0, mitt = v % 1 === 0; g.strokeStyle = P(gross ? 0.75 : mitt ? 0.4 : 0.2); g.beginPath(); g.moveTo(x, y - (gross ? 12 : mitt ? 7 : 4)); g.lineTo(x, y); g.stroke(); if (gross) { g.fillStyle = P(0.8); g.fillText(String(v), x, y + 18); } }
  const anzeige = L.w >= 520, oben = anzeige ? 26 : 6;
  const reihen = Math.max(1, Math.floor((y - 24 - oben) / zh)), kurz = L.w < 600;
  g.font = `700 ${fs}px ${SCHRIFT.werk}`;
  const belegt = Array.from({ length: reihen }, () => []), nadel = [nx - 5, nx + 5];
  const frei = (r, a, b) => b < L.w - 4 && a > 4 && !(a < nadel[1] && b > nadel[0]) && belegt[r].every(([c, d]) => b + 6 < c || a - 6 > d);
  const sichtbar = marken.filter(m => !m.geheim || Math.abs(f - m.f) < 0.8).sort((a, b) => Math.abs(f - a.f) - Math.abs(f - b.f));   /* der nächste Sender zuerst */
  const plaetze = [];
  for (const m of sichtbar) {
    const x = X(m.f), nah = Math.abs(f - m.f) < 0.45;
    const namen = [(m.geheim ? '◆ ' : '') + (kurz && m.kurz ? m.kurz : m.name), m.kurz ? (m.geheim ? '◆ ' : '') + m.kurz : null].filter(Boolean).map(t => t.toUpperCase());
    let gesetzt = null;
    for (const txt of namen) {
      const w = g.measureText(txt).width;
      for (let r = 0; r < reihen && !gesetzt; r++) for (const c of [x, nx - 9 - w / 2, nx + 9 + w / 2, x - w / 2 - 6, x + w / 2 + 6]) {
        const a = klemme(c - w / 2, 6, L.w - w - 6), b = a + w;
        if (Math.abs((a + b) / 2 - x) > Math.max(80, w)) continue;
        if (frei(r, a, b)) { gesetzt = { m, txt, a, b, r, x, nah }; belegt[r].push([a, b]); break; }
      }
      if (gesetzt) break;
    }
    if (gesetzt) plaetze.push(gesetzt);
  }
  for (const p of plaetze) {
    const ty = y - 24 - p.r * zh, mx = klemme(p.x, p.a + 3, p.b - 3);
    g.fillStyle = p.nah ? PH(1) : P(0.82); g.textAlign = 'left'; g.fillText(p.txt, p.a, ty);
    g.strokeStyle = p.nah ? HOT(0.9) : PB(0.6); g.beginPath(); g.moveTo(mx + 0.5, ty + 4); if (Math.abs(mx - p.x) > 1) g.lineTo(p.x + 0.5, Math.min(y - 14, ty + 12)); g.lineTo(p.x + 0.5, y - 13); g.stroke();
    g.fillStyle = p.nah ? HOT(1) : PB(0.85); g.fillRect(p.x - 1, y - 13, 2, 13);
  }
  g.save(); g.strokeStyle = HOT(1); g.lineWidth = 2; g.beginPath(); g.moveTo(nx, 6); g.lineTo(nx, L.h - 6); glimm(g, 5, 0.22); g.restore();
  L.c.dataset.nadel = nx.toFixed(1); L.c.dataset.nadelBis = (y - 13).toFixed(1);   /* für die Überdeckungsprüfung */
  if (anzeige) { g.fillStyle = PH(1); g.font = `700 ${SG(13)}px ${SCHRIFT.werk}`; g.textAlign = nx > L.w - 130 ? 'left' : 'right'; g.fillText(NF2.format(f) + ' MHZ', nx > L.w - 130 ? 10 : L.w - 10, 18); }
  g.textAlign = 'left';
}
function abstimmauge(g, L, staerke, t) {
  g.clearRect(0, 0, L.w, L.h);
  const cx = L.w / 2, cy = L.h / 2, r = Math.min(L.w, L.h) * 0.44;
  g.fillStyle = '#0b0504'; g.beginPath(); g.arc(cx, cy, r + 3, 0, TAU); g.fill();
  g.strokeStyle = P(0.35); g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, r + 3, 0, TAU); g.stroke();
  /* halber Öffnungswinkel des Schattens; das Auge flackert leicht mit dem Empfang (Röhre, Prüfung 18.10., Befund 11) */
  const keil = (1 - staerke) * 1.45 + 0.16 + (ruhig ? 0 : (Math.sin(t / 90) * 0.02 + Math.sin(t / 371) * 0.035) * (0.3 + staerke));
  const a0 = -Math.PI / 2 + keil, a1 = -Math.PI / 2 - keil + TAU;
  g.save();
  const grd = g.createRadialGradient(cx, cy, r * 0.3, cx, cy, r); grd.addColorStop(0, P(0.75)); grd.addColorStop(0.5, P(0.42)); grd.addColorStop(1, P(0.1));
  g.fillStyle = grd;
  g.beginPath(); g.arc(cx, cy, r, a0, a1); g.arc(cx, cy, r * 0.34, a1, a0, true); g.closePath(); g.fill();
  g.strokeStyle = PH(0.95); g.lineWidth = 1.4;
  [a0, a1].forEach(a => { g.beginPath(); g.moveTo(cx + Math.cos(a) * r * 0.34, cy + Math.sin(a) * r * 0.34); g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.stroke(); });
  g.restore();
  g.fillStyle = '#060303'; g.beginPath(); g.arc(cx, cy, r * 0.3, 0, TAU); g.fill();
  g.strokeStyle = P(0.5); g.beginPath(); g.arc(cx, cy, r * 0.3, 0, TAU); g.stroke();
}
/* Spektrum: Segmentbalken mit fallenden Spitzen (echtes Signal, wenn das Radio läuft) */
const SPEKTRUM = { werte: new Float32Array(28), spitzen: new Float32Array(28) };
function spektrumZeichnen(g, L, dt, t, stark) {
  g.clearRect(0, 0, L.w, L.h);
  const n = SPEKTRUM.werte.length, roh = new Float32Array(n);
  if (!(Radio.laeuft && Klang.spektrum(roh))) for (let i = 0; i < n; i++) roh[i] = Math.max(0, (Math.random() * 0.18 + 0.05) * (1 - i / n * 0.5) * (0.4 + (1 - stark) * 0.6) + (Radio.laeuft ? 0 : Math.sin(t / 400 + i * 0.7) * 0.03));
  const bw = (L.w - 16) / n, segH = 5, segs = Math.floor((L.h - 22) / (segH + 2));
  for (let i = 0; i < n; i++) {
    const v = SPEKTRUM.werte[i] = Math.max(roh[i], SPEKTRUM.werte[i] - dt / 600);
    SPEKTRUM.spitzen[i] = Math.max(v, SPEKTRUM.spitzen[i] - dt / 1800);
    const x = 8 + i * bw, an = Math.round(v * segs);
    for (let k = 0; k < segs; k++) { const yy = L.h - 18 - k * (segH + 2) - segH; g.fillStyle = k < an ? (k > segs * 0.8 ? PB(0.95) : P(0.35 + k / segs * 0.6)) : P(0.06); g.fillRect(x + 1, yy, bw - 3, segH); }
    const sp = Math.round(SPEKTRUM.spitzen[i] * segs); if (sp > 0) { g.fillStyle = PH(0.95); g.fillRect(x + 1, L.h - 18 - sp * (segH + 2) - 2, bw - 3, 2); }
  }
  g.fillStyle = P(0.6); g.font = `${SG(11)}px ${SCHRIFT.mono}`; g.fillText('60 HZ', 8, L.h - 3); g.textAlign = 'right'; g.fillText('8 KHZ', L.w - 8, L.h - 3); g.textAlign = 'left';
}
/* QSL-Karte: Funkerbrauch, die Bestätigung einer Verbindung. Hier als Visitenkarte des Kanals. */
function qslKarte(k) {
  const morse = '··−·  −−−  −··−';
  return h('div.qsl', { 'aria-label': 'QSL-Karte ' + k.name },
    h('div.qsl-kopf', h('b', { 'data-logo': '' }, 'FOXWERK'), h('span', 'QSL · Bestätigung der Verbindung')),
    h('dl.qsl-daten', h('dt', 'An'), h('dd', 'dich'), h('dt', 'Station'), h('dd', 'FW-27/11 · Klagenfurt'), h('dt', 'Kanal'), h('dd', k.name), h('dt', 'Frequenz'), h('dd', NF2.format(k.f) + ' MHz'), h('dt', 'Lage'), h('dd', '46°37′ N · 14°18′ O'), h('dt', 'Verbindung'), h('dd.ph', 'folgt' + kz(k.ph))),
    h('div.qsl-fuss', h('span.qsl-morse', { 'aria-hidden': 'true' }, morse), h('i', '73 de FOXWERK')));
}
ANSICHTEN['funkraum/kanaele'] = (seite, B) => {
  const K = D.kanaele; let wahl = 0; const fz = new Feder(K[0].f, 90, 14);
  const skala = h('div.skala'), auge = h('div.buehne.klein-ok', { style: { width: '84px', height: '84px' } });
  const det = h('div');
  /* Leerlauf: auf dem Sender rauscht die Nadel minimal (Empfang schwankt), ohne Sender steht sie (Prüfung 18.10., Befund 11) */
  const rauschen = t => ruhig ? 0 : (Math.sin(t / 170) * 0.035 + Math.sin(t / 53) * 0.018) * klemme(1 - Math.abs(fz.x - K[wahl].f) / 0.3, 0, 1);
  const Ls = B.leinwand(skala, { dauernd: !ruhig, fps: 30, zeichne: (g, L, dt, t) => { fz.schritt(dt); skalaZeichnen(g, L, fz.x + rauschen(t), K); } });
  const La = B.leinwand(auge, { dauernd: !ruhig, fps: 30, zeichne: (g, L, dt, t) => abstimmauge(g, L, klemme(1 - Math.abs(fz.x - K[wahl].f) / 1.2, 0, 1), t) });
  const detNeu = () => {
    const k = K[wahl]; det.textContent = '';
    det.append(h('div.detail-kopf', h('div', h('h2.titel', { style: { fontSize: '24px' } }, k.name), h('p.unterzeile', NF2.format(k.f) + ' MHz · aus ' + k.herkunft)), auge),
      daten([['Kanal', k.name], ['Frequenz', NF2.format(k.f) + NB + 'MHz'], ['Herleitung', k.herkunft], ['Verbindung', null, k.ph]]),
      h('div.knoepfe', { style: { marginTop: '12px' } }, knopf('Kennung senden', { glyph: 'g-funk', klick: () => { Klang.morse('FOX', ch => MIDI({ F: 77, O: 81, X: 84 }[ch]), 0.075); Geraet.lampe('funk', true, 'puls'); setTimeout(() => Geraet.lampe('funk', Radio.laeuft), 1800); ansage('Kennung FOX gesendet: F, A, C'); } }), knopf('Auftrag funken', { voll: true, glyph: 'g-anfrage', klick: () => B.gehZu('funkraum/auftrag') })),
      h('p.feld-hilfe', { style: { marginTop: '10px' } }, 'Stationskennung: FOX in Morse, jeder Buchstabe auf seinem Ton (F · A · C).'), qslKarte(k));
    if (ruhig) { Ls.neu(); La.neu(); }
  };
  const li = liste(B, { label: 'Kanäle', klasse: 'ziel-zeile', spalten: '1fr auto', eintraege: K,
    zeile: k => [h('span', h('span.z-titel', k.name), h('span.z-unter', 'Link folgt' + kz(k.ph))), h('span.z-wert', NF2.format(k.f))],
    wahl: i => { wahl = i; fz.ziel = K[i].f; if (ruhig) fz.setze(K[i].f); detNeu(); } });
  seite.append(h('div.s-kanaele', h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px', minHeight: 0 } }, tafel('Senderskala', '0–30 MHz', skala), tafel('Kanäle', 'aus seinen Koordinaten', li.el)), h('section.tafel', det)));
  detNeu();
};

/* ───── Empfänger-Blatt: die Röhrenradio-Front des eingebauten Empfängers (Wange, Haube oder #empfaenger).
   Seit 18.10. kein Register mehr (Prüfung W-1): Skalenglas, großes Abstimmauge, Auf Sendung, Klangbild (Spektrum und
   Ausgangspegel als Profilinstrument), Stationstasten; die Netztaste sitzt in der Kopfzeile. Kein Phasenbild, keine Sinuswelle. ───── */
function empfaengerOeffnen(opt = {}) {
  const E = Empfaenger, B = bereich('empfaenger');
  const skala = h('div.skala.skala-gross', { role: 'slider', tabindex: '0', 'aria-label': 'Frequenz', 'aria-valuemin': '0', 'aria-valuemax': '30' });
  const auge = h('div.buehne.auge-gross.klein-ok'), spekHost = h('div.buehne.klein-ok'), pegelHost = h('div.instr-schirm.pegel-band');
  const name = h('h3.titel', '—'), info = h('p.unterzeile', '—'), empfang = h('b', '—'), dTempo = h('b', '—'), dTon = h('b', '—');
  const netz = knopf('Einschalten', { voll: true, glyph: 'g-play' }); netz.classList.add('netz-taste'); netz.dataset.haupt = '';
  const tastenLeiste = h('div.stationstasten', { role: 'radiogroup', 'aria-label': 'Stationstasten' });
  const tasten = E.offen.map(s => {
    const t = h('button.station', { type: 'button', role: 'radio', 'aria-checked': 'false', tabindex: '-1', 'data-sender': s.id }, h('i.station-licht', { 'aria-hidden': 'true' }), h('b', s.taste), h('span', NF2.format(s.f)));
    t.addEventListener('click', () => E.station(s.id)); tastenLeiste.append(t); return t;
  });
  B.an(tastenLeiste, 'keydown', e => {
    const i = tasten.indexOf(document.activeElement); if (i < 0) return;
    let j = null; if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % tasten.length; else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + tasten.length) % tasten.length; else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = tasten.length - 1;
    if (j == null) return; e.preventDefault(); e.stopPropagation(); tasten[j].focus(); tasten[j].click();
  });
  const zeige = () => {
    const a = E.aktuell, an = Radio.laeuft;
    if (a) { name.textContent = a.name; info.textContent = NF2.format(a.f) + ' MHz · ' + a.info; dTempo.textContent = a.bpm ? a.bpm + ' BPM' : 'Morse 16 WpM'; dTon.textContent = a.tonart; }
    else { name.textContent = 'Rauschen'; info.textContent = NF2.format(E.f) + ' MHz · kein Sender'; dTempo.textContent = '—'; dTon.textContent = '—'; }
    empfang.textContent = Math.round(E.stark * 100) + ' %';
    netz.lastChild.textContent = an ? 'Ausschalten' : 'Einschalten'; netz.querySelector('use').setAttribute('href', an ? '#g-stop' : '#g-play'); netz.setAttribute('aria-pressed', an ? 'true' : 'false');
    skala.setAttribute('aria-valuenow', E.f.toFixed(2)); skala.setAttribute('aria-valuetext', name.textContent + ', ' + NF2.format(E.f) + ' Megahertz');
    tasten.forEach(t => { const ein = !!a && a.id === t.dataset.sender; if (t.getAttribute('aria-checked') !== String(ein)) { t.setAttribute('aria-checked', ein ? 'true' : 'false'); t.tabIndex = ein ? 0 : -1; } });
    if (!tasten.some(t => t.tabIndex === 0) && tasten[0]) tasten[0].tabIndex = 0;
    Ls.neu(); La.neu(); Lsp.neu(); Lp.neu();
  };
  const Ls = B.leinwand(skala, { fps: 30, zeichne: (g, L) => skalaZeichnen(g, L, E.f, E.S) });
  const La = B.leinwand(auge, { dauernd: !ruhig, fps: 30, zeichne: (g, L, dt, t) => abstimmauge(g, L, E.stark, t) });
  const Lsp = B.leinwand(spekHost, { dauernd: !ruhig, fps: 30, zeichne: (g, L, dt, t) => spektrumZeichnen(g, L, dt, t, E.stark) });
  let pegel = new Feder(-30, 120, 14);
  const Lp = B.leinwand(pegelHost, { dauernd: !ruhig, fps: 30, zeichne: (g, L, dt) => { const q = Klang.pegel(); pegel.ziel = q > 0.0005 ? klemme(20 * Math.log10(q) + 6, -30, 6) : -30; pegel.schritt(dt); profil(g, L, pegel.x, -30, 6, { quer: true, rot: 0, teile: 6, ziffern: [-30, -12, 6], text: Radio.laeuft ? Math.round(pegel.x) + ' dB' : 'aus', etikett: 'AUSGANG', etikettRechts: true }); } });
  const ab = E.hoere(zeige); B.dazu(ab);
  /* Skala: Ziehen, Tippen, Mausrad, Pfeiltasten (Umschalt = 1 MHz) */
  let zieh = null;
  B.an(skala, 'pointerdown', e => { zieh = { x: e.clientX, f: E.ziel }; skala.setPointerCapture(e.pointerId); });
  B.an(skala, 'pointermove', e => { if (!zieh) return; const r = skala.getBoundingClientRect(); E.setzeF(zieh.f + (e.clientX - zieh.x) / (r.width - 44) * 30); });
  B.an(skala, 'pointerup', e => { if (zieh && Math.abs(e.clientX - zieh.x) < 4) { const r = skala.getBoundingClientRect(); E.setzeF((e.clientX - r.left - 22) / (r.width - 44) * 30); } zieh = null; Klang.spiel('rast'); });
  B.an(skala, 'wheel', e => { e.preventDefault(); E.setzeF(E.ziel + (e.deltaY > 0 ? 0.05 : -0.05)); }, { passive: false });
  B.an(skala, 'keydown', e => { const sch = e.shiftKey ? 1 : 0.05; if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); E.setzeF(E.ziel + sch); } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); E.setzeF(E.ziel - sch); } });
  B.an(netz, 'click', () => E.netz());
  const inhalt = h('div.empf-front',
    h('div.empf-oben',
      h('section.tafel.auf-sendung', h('span.kennung', 'Auf Sendung'), name, info, daten([['Empfang', empfang], ['Tempo', dTempo], ['Tonart', dTon]])),
      h('section.tafel.radio-auge', h('div.tafel-kopf', h('h3', 'Abstimmauge'), h('span', 'EM 34')), auge)),
    h('section.tafel.skalenglas', h('div.tafel-kopf', h('h3', 'Skalenglas'), h('span', '0–30 MHz', h('span.nur-zeiger', ' · Ziehen, Mausrad, ←→'))), skala),
    tastenLeiste,
    h('section.tafel.klangbild', h('div.tafel-kopf', h('h3', 'Klangbild'), h('span', 'Spektrum · Ausgang')), h('div.klangbild-flaechen', spekHost, pegelHost)),
    h('p.feld-hilfe', 'Swing, Jazz und Filmmusik, live erzeugt. Irgendwo im CB-Band sendet sein Geburtstag.'));
  Blatt.oeffnen('Empfänger', inhalt, { klasse: 'breit empfaenger', kopf: netz, hash: '#empfaenger', zurueck: '#empfaenger', art: 'empfaenger', verlauf: opt.verlauf, ausloeser: opt.ausloeser, zu: () => B.aufloesen() });
  if (opt.verlauf === false) Blatt.eintrag = true;
  E.stand();
}
Empfaenger.oeffnen = ausloeser => empfaengerOeffnen({ ausloeser });
/* ───────── 0001 Erste Schicht: die Widmung. Saallicht aus, zwei Sekunden Stille, Lampenklick,
   Zeilen werden von unten gedruckt und kühlen ab (Inszenierung aus A), Bodoni groß und ruhig (aus C),
   danach bleibt die Kontrollleuchte für immer an (aus B). ───────── */
function schichtVerlassen() {
  $('#geraet').classList.remove('saal-aus'); $('#schirm').classList.remove('dunkel'); Klang.stille(false);
}
ANSICHTEN['erste-schicht'] = (seite, B) => {
  const W = D.widmung;
  const z1 = h('p.w-zeile.w-gross', { vars: { d: '1.7s' } }, W.zeile1);
  const z2 = h('p.w-zeile.w-bruder', { vars: { d: '1.3s' } }, W.zeile2.text);
  const z3 = h('p.w-zeile.w-kenn', { vars: { d: '.9s' } }, W.kenn);
  const z4 = h('p.w-zeile.w-schluss', { vars: { d: '.9s' } }, W.schluss);
  const raum = h('div.s-schicht', { 'aria-labelledby': 'w-titel' }, h('i.lampenkegel', { 'aria-hidden': 'true' }), h('i.lampenpunkt', { 'aria-hidden': 'true' }),
    h('h2.sr#w-titel', 'Erste Schicht: Widmung'),
    h('div.widmung', z1, z2, z3, z4));
  const weiter = knopf('Szene überspringen', { glyph: 'g-pfeil' });
  raum.append(h('div.w-ueberspringen', weiter));
  seite.append(raum);
  const geraet = $('#geraet'), schirm = $('#schirm');
  let fertig = false;
  const ende = () => {
    if (fertig) return; fertig = true;
    [z1, z2, z3, z4].forEach(z => { z.classList.remove('gedruckt'); z.style.opacity = '1'; z.style.clipPath = 'none'; });
    raum.classList.add('licht'); Klang.stille(false);
    speicher.schreiben('widmung', true); Geraet.kontrolle(); Geraet.lampe('0001', true, 'puls');
    geraet.classList.remove('saal-aus'); schirm.classList.remove('dunkel');
    weiter.remove();
    ansage(W.zeile1 + ' ' + W.zeile2.text + ' ' + W.schluss);
  };
  B.an(weiter, 'click', () => { ende(); });
  if (ruhig) { ende(); return; }
  Radio.stop();
  geraet.classList.add('saal-aus'); schirm.classList.add('dunkel');
  Klang.stille(true);
  const druck = (z, ms) => B.spaeter(() => { z.classList.add('gedruckt'); Klang.spiel('druck'); }, ms);
  B.spaeter(() => { Klang.stille(false); Klang.spiel('lampe'); raum.classList.add('licht'); }, 2000);
  B.spaeter(() => Klang.spiel('leitmotiv'), 2700);
  druck(z1, 2600); druck(z2, 4500); druck(z3, 6000); druck(z4, 7100);
  B.spaeter(() => { speicher.schreiben('widmung', true); Geraet.kontrolle(); Geraet.lampe('0001', true, 'puls'); }, 8200);
  B.spaeter(() => { geraet.classList.remove('saal-aus'); }, 9000);
  B.spaeter(() => { schirm.classList.remove('dunkel'); weiter.remove(); fertig = true; }, 9800);
  B.dazu(() => { if (!fertig) schichtVerlassen(); });
};
/* ───────── Start: Tor (veröffentlichtes Poster) → Montage des Geräts → Selbsttest → Röhre zündet ─────────
   Voller Ablauf nur beim ersten Besuch je Sitzung; danach 0,6 s Einschalten. Deep Links überspringen das Tor. */
/* Typenschild: graviertes Metallschild mit vier Nieten (Konzept §5.1), Credits, Rätsel, Rechtstexte und die Bedienung.
   Die Tastenlegende stand vorher im Sockel (Prüfung 18.10., Befund 10); Einzeltasten-Kürzel lassen sich hier abschalten (WCAG 2.1.4). */
function typenschildOeffnen(opt = {}) {
  const dl = h('dl.ts-liste', ...D.typenschild.flatMap(([k, v, ph]) => [h('dt', k), h('dd' + (ph ? '.ph' : ''), v + kz(ph))]));
  const anhoeren = knopf('Anhören', { glyph: 'g-ton', klick: () => { if (!Klang.an) { Klang.setAn(true); $('#kipp-ton').setAttribute('aria-pressed', 'true'); } Klang.spiel('leitmotiv'); } });
  const r = h('div.raetsel', h('p.satz', 'Sein Name ist eine Melodie.'),
    h('div.noten', ...[['F', 'F'], ['E', 'E'], ['L', 'E'], ['I', 'H'], ['X', 'C']].map(([b, n]) => h('span', b, h('small', n)))),
    h('p.feld-hilfe', 'Nach der Methode, mit der Ravel und Debussy 1909 Haydns Namen vertonten. FOX = F–A–C ist der Dreiklang des Werks.'), anhoeren);
  const an = () => speicher.lesen('kuerzel', true);
  const schalter = h('button.knopf', { type: 'button', 'aria-pressed': an() ? 'true' : 'false' }, glyph('g-taste'), an() ? 'Einzeltasten an' : 'Einzeltasten aus');
  schalter.addEventListener('click', () => { const v = !an(); speicher.schreiben('kuerzel', v); schalter.setAttribute('aria-pressed', v ? 'true' : 'false'); schalter.lastChild.textContent = v ? 'Einzeltasten an' : 'Einzeltasten aus'; ansage(v ? 'Einzeltasten-Kürzel an' : 'Einzeltasten-Kürzel aus'); });
  const bed = h('div.bedienung', h('h3', 'Bedienung'),
    h('dl.ts-tasten', ...[['0–7', 'Bereich wählen'], ['Bild ↑ ↓', 'Nachbarbereich'], ['← →', 'Register'], ['↑ ↓', 'in der Liste wählen'], ['⏎', 'öffnen'], ['Esc', 'Blatt schließen'], ['M', 'Ton']].flatMap(([k, v]) => [h('dt', h('kbd', k)), h('dd', v)])),
    h('p.feld-hilfe', 'Einzeltasten (0–7, Q, E, M) lassen sich abschalten, etwa für Sprachsteuerung. Bild ↑ ↓ und die Pfeiltasten bleiben.'), schalter);
  Blatt.oeffnen('Typenschild · FW-27/11', h('div.schild-inhalt', h('i.niet'), h('i.niet'), h('i.niet'), h('i.niet'), dl, r, bed), { klasse: 'schild', hash: '#typenschild', verlauf: opt.verlauf, zurueck: '#typenschild', art: 'typenschild' });
  if (opt.verlauf === false) Blatt.eintrag = true;   /* Eintrag stammt aus der Adresszeile: Schließen geht einen Schritt zurück */
}
function blattOeffnen(art, opt) { if (art === 'empfaenger') empfaengerOeffnen(opt); else typenschildOeffnen(opt); }

/* ───── Geschenkschicht (Platzhalter, Gesamtkonzept §3.9): #fuer-felix=<wörter> ─────
   Schwarz, „Öffnen“ (die Geste erlaubt den Ton), FELIX. setzt sich Buchstabe für Buchstabe mit der Fuge zusammen,
   darunter der Bodoni-Satz, dann das gewohnte Tor. Der Schlüssel wird sofort aus Adresse und Verlauf entfernt.
   Im Prototyp wird nichts entschlüsselt: Siegel und Brief kommen mit seal.mjs (S-05). */
function geschenkschicht(hash, weiter) {
  let worte = []; try { worte = decodeURIComponent(String(hash).replace(/^#?fuer-felix=/, '')).split(/[-+\s,.;]+/).filter(Boolean); } catch (e) { worte = []; }
  try { history.replaceState({ fw: 1 }, '', location.pathname + location.search + '#tor'); } catch (e) { /* file:// */ }
  const buchst = 'FELIX.'.split('').map(c => h('span', { 'aria-hidden': 'true' }, c));
  const titel = h('h2.gs-titel#gs-titel', h('span.sr', 'Felix.'), ...buchst, h('i.gs-fuge', { 'aria-hidden': 'true' }));
  const satz = h('p.gs-satz.ph', { title: 'offen: S-05' }, 'Das hier ist für dich. Mach den Ton an.');
  const kenn = h('p.gs-kenn', `Geschenkschicht · Platzhalter · Schlüssel aus ${worte.length} ${worte.length === 1 ? 'Wort' : 'Wörtern'} gelesen und aus der Adresse entfernt · Entschlüsselung folgt${kz('S-05')}`);
  const oeffnen = h('button.gs-oeffnen', { type: 'button' }, 'Öffnen');
  const ueber = knopf('Überspringen', { glyph: 'g-pfeil' }); ueber.classList.add('gs-ueber');
  const el = h('div.geschenk', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'gs-titel' }, oeffnen, titel, satz, kenn, ueber);
  document.body.append(el);
  let fertig = false;
  const ende = () => { if (fertig) return; fertig = true; el.classList.add('weg'); setTimeout(() => el.remove(), 600); document.removeEventListener('keydown', taste, true); weiter(); };
  const taste = e => { if (e.key === 'Escape') { e.preventDefault(); ende(); } };
  document.addEventListener('keydown', taste, true);
  ueber.addEventListener('click', ende);
  oeffnen.addEventListener('click', () => {
    tonSchalten(true);
    oeffnen.classList.add('weg'); el.classList.add('laeuft');
    const schritt = ruhig ? 0 : 230;
    buchst.forEach((b, i) => setTimeout(() => { b.classList.add('an'); Klang.spiel('druck'); }, 120 + i * schritt));
    setTimeout(() => satz.classList.add('an'), ruhig ? 0 : 1400);
    setTimeout(() => kenn.classList.add('an'), ruhig ? 0 : 2000);
    setTimeout(ende, ruhig ? 1500 : 4600);
  });
  setTimeout(() => oeffnen.focus({ preventScroll: true }), 60);
  return el;
}

function tonSchalten(an) {
  const v = Klang.setAn(an); $('#kipp-ton').setAttribute('aria-pressed', v ? 'true' : 'false');
  if (v) Klang.spiel('rast'); ansage(v ? 'Ton an' : 'Ton aus');
}

function tastatur(e) {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  const t = e.target;
  if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
  if (Blatt.offen || $('.geschenk:not(.weg)')) return;
  if (!$('#tor-tafel').classList.contains('weg')) { if (e.key === 'Enter' && t === document.body) { e.preventDefault(); $('#ein-still').click(); } return; }
  const k = e.key, einzel = speicher.lesen('kuerzel', true);   /* Einzeltasten abschaltbar (Typenschild, WCAG 2.1.4) */
  const i = REITER[UI.reiter].i;
  if (einzel && /^[0-7]$/.test(k)) { e.preventDefault(); gehZu(D.reiter[+k].id); return; }
  if (k === 'PageUp' || (einzel && (k === 'q' || k === 'Q'))) { e.preventDefault(); gehZu(D.reiter[(i - 1 + D.reiter.length) % D.reiter.length].id); return; }
  if (k === 'PageDown' || (einzel && (k === 'e' || k === 'E'))) { e.preventDefault(); gehZu(D.reiter[(i + 1) % D.reiter.length].id); return; }
  if (einzel && (k === 'm' || k === 'M')) { tonSchalten(!Klang.an); return; }
  const inBedien = t.closest && t.closest('[role="tablist"],[role="listbox"],[role="slider"],[role="radiogroup"]');
  /* ↑↓ außerhalb einer Liste: an die Liste der Ansicht weitergeben (vorher geschah nach einem Deep Link nichts, Kl-3) */
  if ((k === 'ArrowUp' || k === 'ArrowDown') && !inBedien) {
    const lb = $('.seite:not(.alt) [role="listbox"]'); if (!lb) return;
    e.preventDefault(); lb.focus({ preventScroll: true }); lb.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); return;
  }
  if ((k === 'ArrowLeft' || k === 'ArrowRight') && !inBedien) {
    const U = REITER[UI.reiter].unter; if (!U.length) return;
    const j = U.findIndex(u => u.id === UI.unter); const n = (j + (k === 'ArrowRight' ? 1 : -1) + U.length) % U.length;
    e.preventDefault(); gehZu(pfad(UI.reiter, U[n].id));
  }
}

/* Röhre zünden (Wiederbesuch, 0,6 s) */
function zuenden() {
  const z = $('#fx-zuend'); if (ruhig) return Promise.resolve();
  z.classList.remove('laeuft'); void z.offsetWidth; z.classList.add('laeuft');
  Klang.spiel('netz');
  return warte(640).then(() => z.classList.remove('laeuft'));
}

let torKennung = null;
async function montage(mitTon) {
  if (mitTon) tonSchalten(true);
  speicher.sitzung('boot', '1');
  const tafelEl = $('#tor-tafel'), torbild = $('#torbild'), geraet = $('#geraet'), schirm = $('#schirm');
  tafelEl.classList.add('weg');
  /* Einschalten (#58, #61): der Schirm geht aus und fährt in das Gerät; das Gerät bootet (Selbsttest, zwei Zeilen), schaltet
     den Bildkanal zu (Bild baut sich Lage für Lage auf, Röhre wärmt auf, Fokus zieht scharf), dann kommt Felix aus dem Nebel */
  const mitFilm = !!(torKennung && torKennung.gl && !ruhig);
  if (mitFilm) torKennung.bildAus();
  /* Endlage des Posters messen: Gerät kurz ohne Übergang in den Endzustand */
  geraet.classList.add('ohne-uebergang'); geraet.dataset.zustand = 'an'; schirm.classList.add('bootet');
  UI.montage = true;
  zeigen('tor', null, null, { sofort: true, keinFokus: true });
  try { history.replaceState({ fw: 1 }, '', '#tor'); } catch (e) { /* egal */ }
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const poster = $('.poster'); const ziel = poster ? poster.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
  geraet.dataset.zustand = 'aus'; void geraet.offsetWidth; geraet.classList.remove('ohne-uebergang');
  requestAnimationFrame(() => { geraet.dataset.zustand = 'montage'; });
  Klang.spiel('reiter');
  /* Poster zieht in den Schirm: nur transform und clip-path auf dem Torbild, die WebGL-Leinwand behält ihre Größe
     (vorher wurde sie in jedem Bild neu vermessen und neu gezeichnet: 13 Rücklesungen, Long Tasks bis 950 ms, Prüfung 18.10., K-2).
     Der Bildausschnitt wird exakt so berechnet, wie ihn das Poster nach der Übernahme zeigt: kein Sprung am Ende. */
  const K = torKennung, W = innerWidth, H = innerHeight, F = [0.495, 0.43];
  let tr = null;
  if (K && K.bereit && K.Wc > 1) {
    const ca = ziel.width / Math.max(1, ziel.height), IA = K.IA, sc = ca > IA ? [1, IA / ca] : [ca / IA, 1];
    const off = [klemme(F[0] - sc[0] / 2, 0, 1 - sc[0]), klemme((1 - F[1]) - sc[1] / 2, 0, 1 - sc[1])];
    const [X0, Y0] = K.nachSchirm(off[0], 1 - off[1] - sc[1]), s = (ziel.width / sc[0]) / (K.Wc / K.scale[0]);
    tr = { s, tx: ziel.left - X0 * s, ty: ziel.top - Y0 * s, l: X0, t: Y0, r: K.Wc - (X0 + ziel.width / s), b: K.Hc - (Y0 + ziel.height / s) };
  }
  torbild.style.transformOrigin = '0 0';
  await tween(900, k => {
    if (tr) {
      torbild.style.transform = `translate(${lerp(0, tr.tx, k).toFixed(2)}px,${lerp(0, tr.ty, k).toFixed(2)}px) scale(${lerp(1, tr.s, k).toFixed(5)})`;
      torbild.style.clipPath = `inset(${lerp(0, tr.t, k).toFixed(1)}px ${lerp(0, tr.r, k).toFixed(1)}px ${lerp(0, tr.b, k).toFixed(1)}px ${lerp(0, tr.l, k).toFixed(1)}px)`;
    } else {
      const l = lerp(0, ziel.left, k), t = lerp(0, ziel.top, k), w = lerp(W, ziel.width, k), hh = lerp(H, ziel.height, k);
      Object.assign(torbild.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: hh + 'px', right: 'auto', bottom: 'auto' });
    }
  }, KURVE.fahrt);
  /* Übernahme: dieselbe Leinwand, derselbe Kontext, dieselben Texturen wandern in das Poster (ein WebGL-Kontext ab dem Erstbesuch) */
  if (UI.torNachMontage) UI.torNachMontage();
  torbild.style.transition = 'opacity .18s'; torbild.style.opacity = '0';
  setTimeout(() => torbild.remove(), 220);
  geraet.dataset.zustand = 'an';
  /* Selbsttest im Gehäuse, Röhre bringt die Oberfläche auf */
  Geraet.selbsttest();
  schirm.classList.remove('bootet'); schirm.classList.add('bootet-ein');
  setTimeout(() => schirm.classList.remove('bootet-ein'), 1200);
  UI.montage = false;
  fokusAufReiter();   /* Fokus nicht auf body lassen (Prüfung 18.10., K-2/W-1) */
  ansage('Werkgerät FW-27/11 eingeschaltet. Bereich Tor.');
  if (!mitFilm || !UI.kennung || UI.kennung !== torKennung) { if (UI.torOhneFilm) UI.torOhneFilm(); return; }
  /* Booten im Schirm: zwei Zeilen setzt der Druckkopf, dann baut sich das Bild auf */
  const pst = $('.poster');
  const zeilen = [['Selbsttest', 'in Ordnung'], ['Bildkanal 00', 'zugeschaltet']];
  const boot = h('div.boot', { 'aria-hidden': 'true' }, ...zeilen.map(([a, b], i) => h('p', { vars: { i } }, h('span', a), h('i'), h('b', b))));
  if (pst) pst.append(boot);
  await warte(1500);
  if (!UI.kennung || UI.kennung.tot || !pst || !pst.isConnected) { boot.remove(); return; }
  if (pst) pst.dataset.phase = 'kanal';
  boot.classList.add('frei');
  Klang.spiel('druck');
  await UI.kennung.kanalZuschalten();
  boot.remove();
  await warte(700);
  if (!UI.kennung || !pst.isConnected) return;
  pst.dataset.phase = 'film';
  UI.kennung.hereinlauf({ vorlauf: 0.9 });
}

function start() {
  farbenLesen();
  if (ruhig) document.documentElement.classList.add('ruhig');
  Geraet.bauen((id, opt) => gehZu(id, opt));
  reiterBauen();
  Kiste.anzeigen(false); uhr(); setInterval(uhr, 1000);
  $('#kipp-ton').addEventListener('click', () => tonSchalten(!Klang.an));
  $('#typenschild').addEventListener('click', () => typenschildOeffnen());
  $('#taste-empfang').addEventListener('click', e => empfaengerOeffnen({ ausloeser: e.currentTarget }));
  $('#blatt-zu').addEventListener('click', () => Blatt.schliessen());
  $$('[data-ziel]').forEach(a => { if (a.tagName === 'A') a.addEventListener('click', e => { e.preventDefault(); gehZu(a.dataset.ziel, { fokus: !a.closest('.haube') }); }); });
  document.addEventListener('keydown', tastatur);
  window.addEventListener('popstate', () => {
    /* Offenes Blatt: schließen und danach die Zieladresse auswerten (vorher blieb die Ansicht stehen, Prüfung 18.10., Kl-8) */
    if (Blatt.offen) {
      const war = Blatt.art; Blatt.schliessen(true);
      const ba = blattArt(location.hash);
      if (ba && ba !== war) { blattOeffnen(ba, { verlauf: false }); return; }
      if (!ba && !geschenkRoute(location.hash) && location.hash) { const z = parse(location.hash); if (z.r !== UI.reiter || z.u !== UI.unter) gehZu(hashMit(z, z.q).slice(1), { push: false }); }
      return;
    }
    if (geschenkRoute(location.hash)) { geschenkschicht(location.hash, () => fokusAufReiter()); return; }
    const ba = blattArt(location.hash); if (ba) { blattOeffnen(ba, { verlauf: false }); return; }
    const z = parse(location.hash), ziel = hashMit(z, z.q);
    if (ziel !== location.hash) { try { history.replaceState({ fw: 1 }, '', ziel); } catch (e) { /* egal */ } }   /* Aliase aus der Adresszeile normalisieren, ?c= bleibt */
    gehZu(ziel.slice(1), { push: false });
  });
  /* Glas über dem Schirm: Spiegelung und Schlieren folgen dem Zeiger (Parallaxe), nur Kompositor (transform über CSS-Variablen) */
  let glasPlan = 0, gx = 0, gy = 0; const schirmEl = $('#schirm');
  window.addEventListener('pointermove', e => { if (ruhig || e.pointerType === 'touch') return; gx = e.clientX / innerWidth * 2 - 1; gy = e.clientY / innerHeight * 2 - 1;
    if (!glasPlan) glasPlan = requestAnimationFrame(() => { glasPlan = 0; schirmEl.style.setProperty('--gx', gx.toFixed(3)); schirmEl.style.setProperty('--gy', gy.toFixed(3)); }); }, { passive: true });
  let rz = 0; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => schieberSetzen(true), 80); });
  MQ_RUHIG.addEventListener && MQ_RUHIG.addEventListener('change', e => { ruhig = e.matches; document.documentElement.classList.toggle('ruhig', ruhig); });

  /* Erstbesuch: das veröffentlichte Poster im Lack, Licht folgt dem Zeiger. Einschalten löst die Montage aus. */
  let zeig = null, ro = null;
  function einschalten(mitTon) { if (zeig) window.removeEventListener('pointermove', zeig); if (ro) ro.disconnect(); zeig = null; ro = null; montage(mitTon); }
  /* Geschenkschicht zuerst: Vorspann über dem Gerät. Wer „Öffnen“ gewählt hat, hat den Ton schon an: danach direkt die Montage,
     kein zweites Tor mit „Mit Ton einschalten“ (Prüfung 18.10., W-3) */
  if (geschenkRoute(location.hash)) { const h0 = location.hash; geschenkschicht(h0, () => { if (!$('#tor-tafel').classList.contains('weg')) einschalten(Klang.an); else fokusAufReiter(); }); }
  const hatZiel = location.hash && location.hash.length > 1 && location.hash !== '#tor';
  const gesehen = speicher.sitzung('boot') === '1' || PARAM.has('direkt');
  const ziel = parse(location.hash);
  const blattZiel = blattArt(location.hash);
  const direkt = () => {
    $('#tor-tafel').classList.add('weg'); $('#torbild').remove();
    const g = $('#geraet'); g.classList.add('ohne-uebergang'); g.dataset.zustand = 'an'; void g.offsetWidth; g.classList.remove('ohne-uebergang');
    try { history.replaceState({ fw: 1 }, '', hashMit(ziel, ziel.q)); } catch (e) { /* egal */ }
    zeigen(ziel.r, ziel.u, ziel.p, { sofort: true, q: ziel.q });
    Geraet.kontrolle(); Geraet.lampe('kiste', Kiste.anzahl() > 0);
    speicher.sitzung('boot', '1');
    if (blattZiel) blattOeffnen(blattZiel, {});   /* Deep Link #typenschild / #impressum / #datenschutz / #abspann / #empfaenger */
  };
  if (ruhig) { direkt(); return; }
  if (hatZiel || gesehen) { direkt(); zuenden(); return; }
  torKennung = new Kennung($('#torbild-leinwand'), { modus: 0, dprMax: 1.25, fokus: [0.495, 0.43], standbild: false, phase: 'tor', film: true });
  torKennung.startet = torKennung.start();
  const tb = $('#torbild');
  tb.querySelector('.torbild-korn').before(staubErzeugen(26));   /* das Gegenlicht am Tor lebt: Staub steigt im Lichtkegel auf */
  zeig = e => { if (torKennung) torKennung.zeiger(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1); };
  window.addEventListener('pointermove', zeig);
  ro = new ResizeObserver(() => torKennung && torKennung.messen()); ro.observe(tb);
  $('#ein-ton').addEventListener('click', () => einschalten(true));
  $('#ein-still').addEventListener('click', () => einschalten(false));
  setTimeout(() => { if (!$('.geschenk')) $('#ein-ton').focus({ preventScroll: true }); }, 60);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

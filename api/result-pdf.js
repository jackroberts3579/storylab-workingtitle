// Returns a visitor's result as a PDF, in the site's look.
// It only ever prints the site's own result text. The address carries a short code that picks which
// result to print (for example ?code=minor:P). Anything else is refused.
// The words come from api/_lib/content.json, which build_content.js writes from the two chord pages.
const fs = require('fs');
const path = require('path');
const { PDFDocument, rgb, setCharacterSpacing } = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');
const CONTENT = require('./_lib/content.json');

const FONT_DIR = path.join(__dirname, '_lib', 'fonts');
const FONT_FILES = { serifL: 'SourceSerif4-300.ttf', serif: 'SourceSerif4-400.ttf', sans: 'Archivo-400.ttf', sansM: 'Archivo-500.ttf', sansB: 'Archivo-600.ttf', music: 'NotoMusic.ttf' };
let FONT_BYTES = null;
function fontBytes() {
  if (!FONT_BYTES) { FONT_BYTES = {}; for (const k in FONT_FILES) FONT_BYTES[k] = fs.readFileSync(path.join(FONT_DIR, FONT_FILES[k])); }
  return FONT_BYTES;
}

const hex = (h) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const C = { ink: hex('#1B1C1A'), brand: hex('#5C3A24'), brass: hex('#A87320'), muted: hex('#64625C'), line: hex('#E4E1DA'), surface: hex('#F6F3ED'), white: hex('#FFFFFF') };
const PAGE = { w: 595.28, h: 841.89, l: 62, r: 62, top: 96, bottom: 74 };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- reading the code ---------- */
function parseCode(code) {
  code = String(code || '');
  let m = code.match(/^minor:([PSMO](?:\+[PSMO]){0,3})$/);
  if (m) {
    const got = m[1].split('+');
    if (new Set(got).size !== got.length) return null;
    return { tool: 'minor', winners: CONTENT.minor.order.filter((k) => got.indexOf(k) > -1) };
  }
  m = code.match(/^major:(\d{1,3}(?:,\d{1,3}){6})\|c=[0-6],[0-6],[0-6]\|d=[0-6],[0-6]\|s=([0-6x])$/);
  if (m) {
    const scores = m[1].split(',').map(Number);
    if (scores.some((s) => s < 0 || s > 100)) return null;
    // Same rule as the page: highest first, ties go to the earlier note.
    const idx = scores.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    return { tool: 'major', scores, hi: [idx[0][1], idx[1][1], idx[2][1]], lo: [idx[6][1], idx[5][1]], pick: m[2] === 'x' ? null : Number(m[2]) };
  }
  return null;
}

/* ---------- a small page-flow engine ---------- */
class Sheet {
  constructor(pdf, fonts, toolName) { this.pdf = pdf; this.f = fonts; this.toolName = toolName; this.pages = []; this.newPage(); }
  get width() { return PAGE.w - PAGE.l - PAGE.r; }
  newPage() { this.page = this.pdf.addPage([PAGE.w, PAGE.h]); this.pages.push(this.page); this.y = PAGE.h - PAGE.top; }
  need(h) { if (this.y - h < PAGE.bottom) this.newPage(); }
  gap(h) { this.y -= h; }
  wrapRuns(runs, size, maxW) {
    // runs: [{t, font, color}] -> lines of [{t, font, color, w}]
    const words = [];
    runs.forEach((r) => { r.t.split(/(\s+)/).forEach((tok) => { if (tok !== '') words.push({ t: tok, font: r.font, color: r.color, space: /^\s+$/.test(tok) }); }); });
    const lines = []; let line = [], w = 0;
    words.forEach((wd) => {
      const ww = wd.font.widthOfTextAtSize(wd.space ? ' ' : wd.t, size);
      if (wd.space) { if (line.length) { line.push({ ...wd, t: ' ', w: ww }); w += ww; } return; }
      if (w + ww > maxW && line.length) {
        while (line.length && line[line.length - 1].space) { w -= line.pop().w; }
        lines.push(line); line = []; w = 0;
      }
      line.push({ ...wd, w: ww }); w += ww;
    });
    while (line.length && line[line.length - 1].space) line.pop();
    if (line.length) lines.push(line);
    // never leave one word alone on the last line: bring a second word down to join it
    if (lines.length > 1) {
      const last = lines[lines.length - 1], prev = lines[lines.length - 2], count = (ln) => ln.filter((x) => !x.space).length;
      if (count(last) === 1 && count(prev) >= 4) {
        let moved = prev.pop(); while (moved.space) moved = prev.pop();
        while (prev.length && prev[prev.length - 1].space) prev.pop();
        last.unshift(moved, { t: ' ', font: moved.font, color: moved.color, space: true, w: moved.font.widthOfTextAtSize(' ', size) });
      }
    }
    return lines;
  }
  drawLines(lines, size, lh, x) {
    lines.forEach((ln) => {
      this.need(lh);
      let cx = x; const base = this.y - size * 0.82;
      // join neighbouring words that share a font and colour, so each line is a few draws
      let buf = '', bf = null, bc = null, bx = cx;
      const flush = () => { if (buf) this.page.drawText(buf, { x: bx, y: base, size, font: bf, color: bc }); buf = ''; };
      ln.forEach((wd) => { if (wd.font !== bf || wd.color !== bc) { flush(); bf = wd.font; bc = wd.color; bx = cx; } buf += wd.t; cx += wd.w; });
      flush();
      this.y -= lh;
    });
  }
  para(runs, o) {
    const size = o.size, lh = o.lh || size * 1.5, x = PAGE.l + (o.indent || 0), maxW = (o.maxW || this.width) - (o.indent || 0);
    if (typeof runs === 'string') runs = [{ t: runs, font: o.font, color: o.color }];
    runs = runs.map((r) => ({ font: o.font, color: o.color, ...r }));
    const lines = this.wrapRuns(runs, size, maxW);
    if (o.keep) this.need(lines.length * lh);
    this.drawLines(lines, size, lh, x);
    this.y -= (o.after || 0);
    return lines.length;
  }
  measure(runs, o) {
    if (typeof runs === 'string') runs = [{ t: runs, font: o.font, color: o.color }];
    runs = runs.map((r) => ({ font: o.font, color: o.color, ...r }));
    return this.wrapRuns(runs, o.size, (o.maxW || this.width) - (o.indent || 0)).length * (o.lh || o.size * 1.5) + (o.after || 0);
  }
  spaced(text, o) { // small capitals line with letter spacing
    this.need(o.size * 1.6);
    const x = o.x == null ? PAGE.l : o.x;
    this.page.pushOperators(setCharacterSpacing(o.track || 1.3));
    this.page.drawText(text.toUpperCase(), { x, y: this.y - o.size * 0.82, size: o.size, font: o.font, color: o.color });
    this.page.pushOperators(setCharacterSpacing(0));
    this.y -= o.size * 1.6 + (o.after || 0);
  }
  sym(ch, x, textBase, capH, size) { // a flat, natural or sharp, centred on the capitals next to it
    const box = { '\u266D': [-55, 615], '\u266E': [-221, 486], '\u266F': [-247, 509] }[ch];
    this.page.drawText(ch, { x, y: textBase + capH / 2 - size * (box[0] + box[1]) / 2000, size, font: this.f.music, color: C.brass });
  }
  rule(after) { this.page.drawLine({ start: { x: PAGE.l, y: this.y }, end: { x: PAGE.w - PAGE.r, y: this.y }, thickness: 0.75, color: C.line }); this.y -= (after || 0); }
  label(sym, word, rest) { // "♭ Discord · what may be getting in the way"
    const f = this.f; this.need(40);
    const base = this.y - 10.5 * 0.82;
    this.sym(sym, PAGE.l, base, 10.5 * 0.686, 19);
    let x = PAGE.l + 15;
    this.page.drawText(word, { x, y: base, size: 10.5, font: f.sansB, color: C.ink }); x += f.sansB.widthOfTextAtSize(word, 10.5);
    if (rest) this.page.drawText('  ·  ' + rest, { x, y: base, size: 10.5, font: f.sans, color: C.muted });
    this.y -= 19;
  }
  box(parts, o) { // a shaded box holding a few paragraphs
    const pad = 18, inner = this.width - pad * 2;
    const h = parts.reduce((a, p) => a + this.measure(p.runs, { ...p.o, maxW: inner }), 0) + pad * 2 - (parts[parts.length - 1].o.after || 0);
    this.need(h + (o && o.after || 0));
    this.page.drawRectangle({ x: PAGE.l, y: this.y - h, width: this.width, height: h, color: C.surface });
    this.y -= pad;
    parts.forEach((p) => { this.para(p.runs, { ...p.o, indent: pad, maxW: this.width - pad }); });
    this.y -= pad - (parts[parts.length - 1].o.after || 0);
    this.y -= (o && o.after || 0);
  }
  finish() { // header and footer on every page
    const f = this.f, n = this.pages.length;
    this.pages.forEach((pg, i) => {
      pg.drawText('Working Title', { x: PAGE.l, y: PAGE.h - 56, size: 14, font: f.serif, color: C.ink });
      const t = this.toolName.toUpperCase(), tw = f.sansM.widthOfTextAtSize(t, 8) + 1.3 * t.length;
      pg.pushOperators(setCharacterSpacing(1.3));
      pg.drawText(t, { x: PAGE.w - PAGE.r - tw, y: PAGE.h - 55, size: 8, font: f.sansM, color: C.muted });
      pg.pushOperators(setCharacterSpacing(0));
      pg.drawLine({ start: { x: PAGE.l, y: PAGE.h - 70 }, end: { x: PAGE.w - PAGE.r, y: PAGE.h - 70 }, thickness: 0.75, color: C.line });
      pg.drawLine({ start: { x: PAGE.l, y: 52 }, end: { x: PAGE.w - PAGE.r, y: 52 }, thickness: 0.75, color: C.line });
      pg.drawText('working-title.org', { x: PAGE.l, y: 36, size: 8.5, font: f.sansM, color: C.brand });
      const tag = 'A way of listening. A new initiative of Jan Sipsma.' + (n > 1 ? '     ' + (i + 1) + ' / ' + n : '');
      pg.drawText(tag, { x: PAGE.w - PAGE.r - f.sans.widthOfTextAtSize(tag, 8.5), y: 36, size: 8.5, font: f.sans, color: C.muted });
    });
  }
}

/* ---------- The Minor Chord ---------- */
function toolParts(f, tool, page) {
  return [
    { runs: [{ t: 'A tool for this: ' + tool[0], font: f.sansM, color: C.brand }], o: { size: 10.5, lh: 15, after: 1 } },
    { runs: [{ t: 'working-title.org/' + page + '#' + tool[1], font: f.sans, color: C.muted }], o: { size: 9, lh: 13 } }
  ];
}
function minorBlock(s, r) {
  const f = s.f;
  s.need(150);
  s.spaced(cap(r.nth) + ' movement  ·  ' + r.name, { size: 8.5, font: f.sansM, color: C.brand, after: 6 });
  s.para(r.head, { size: 26, lh: 31, font: f.serifL, color: C.ink, after: 10, maxW: 430, keep: true });
  s.para([{ t: 'This is the situation your answers most closely reflect. ' }, { t: cap(r.plain) + '.', font: f.sansB, color: C.ink }],
    { size: 11.5, lh: 17, font: f.sans, color: C.muted, after: 22 });
  [['\u266D', 'Discord', 'what may be getting in the way', r.flat], ['\u266E', 'Harmony', 'what\u2019s already working well', r.nat], ['\u266F', 'Placement', 'where you may be able to contribute most', r.sharp]]
    .forEach((x) => { s.need(19 + s.measure(x[3], { size: 11.5, lh: 17.5, font: f.sans })); s.label(x[0], x[1], x[2]); s.para(x[3], { size: 11.5, lh: 17.5, font: f.sans, color: C.ink, after: 16, maxW: 440 }); });
  s.gap(6);
  s.box([
    { runs: [{ t: 'One thing to try this week', font: f.sansB, color: C.ink }], o: { size: 10.5, lh: 15, after: 7 } },
    { runs: [{ t: r.tryit, font: f.serif, color: C.ink }], o: { size: 13.5, lh: 19.5, after: 12 } },
    ...toolParts(f, r.tool, 'repertoire')
  ], { after: 24 });
}
function drawMinor(s, res) {
  const f = s.f, MV = CONTENT.minor.mv, w = res.winners;
  if (w.length === 1) minorBlock(s, MV[w[0]]);
  else if (w.length === 2) {
    s.para('Your answers fit two movements equally, so both are shown.', { size: 11.5, lh: 17, font: f.sans, color: C.muted, after: 22 });
    minorBlock(s, MV[w[0]]); s.need(200); s.rule(26); minorBlock(s, MV[w[1]]);
  } else {
    s.spaced('Your result', { size: 8.5, font: f.sansM, color: C.brand, after: 6 });
    s.para('Your answers fit several movements equally.', { size: 26, lh: 31, font: f.serifL, color: C.ink, after: 10, maxW: 430 });
    s.para('No single movement stood out. Start with the one that sounds most like your week.', { size: 11.5, lh: 17, font: f.sans, color: C.muted, after: 22 });
    w.forEach((k) => { const r = MV[k];
      s.box([
        { runs: [{ t: cap(r.nth) + ' movement  ·  ' + r.name + '  ·  ' + r.plain, font: f.sansB, color: C.ink }], o: { size: 10.5, lh: 15, after: 7 } },
        { runs: [{ t: r.head + ' ' + r.tryit, font: f.sans, color: C.ink }], o: { size: 11.5, lh: 17.5, after: 10 } },
        ...toolParts(f, r.tool, 'repertoire')
      ], { after: 14 }); });
    s.gap(10);
  }
  s.para('Treat this as a starting point. Most leaders move between movements over time, so one that does not fit today may fit later. You are welcome to read all four at working-title.org.',
    { size: 10.5, lh: 16, font: f.sans, color: C.muted, maxW: 440, keep: true });
}

/* ---------- The Major Chord ---------- */
function drawMajor(s, res) {
  const f = s.f, N = CONTENT.major.notes, sc = res.scores, hi = res.hi, lo = res.lo, pick = res.pick;
  s.para('Your Major Chord', { size: 26, lh: 31, font: f.serifL, color: C.ink, after: 8 });
  s.para('These are your scores for the seven notes, out of 100. Treat them as a starting point for your own reflection.', { size: 11.5, lh: 17, font: f.sans, color: C.muted, after: 20, maxW: 400 });
  // the seven bars
  const rowH = 25, x0 = PAGE.l, xBar = PAGE.l + 150, xEnd = PAGE.w - PAGE.r - 38, pg = s.page;
  s.rule(0);
  N.forEach((n, i) => {
    const base = s.y - 16;
    pg.drawText(n.r, { x: x0, y: base, size: 11.5, font: f.serif, color: C.brand });
    pg.drawText(n.name, { x: x0 + 24, y: base, size: 11, font: f.sansM, color: C.ink });
    pg.drawRectangle({ x: xBar, y: base + 2.5, width: xEnd - xBar, height: 2.5, color: C.line });
    pg.drawRectangle({ x: xBar, y: base + 2.5, width: (xEnd - xBar) * Math.max(sc[i], 2) / 100, height: 2.5, color: C.brand });
    const t = String(sc[i]); pg.drawText(t, { x: PAGE.w - PAGE.r - f.sans.widthOfTextAtSize(t, 10.5), y: base, size: 10.5, font: f.sans, color: C.muted });
    s.y -= rowH; s.rule(0);
  });
  s.gap(26);
  // the chord
  const runs = []; hi.forEach((i, k) => { if (k) runs.push({ t: '  \u00B7  ', color: C.brass }); runs.push({ t: N[i].name }); });
  s.para(runs, { size: 21, lh: 26, font: f.serifL, color: C.ink, after: 3 });
  s.para('Your chord is your three highest notes.', { size: 10.5, lh: 16, font: f.sans, color: C.muted, after: 24 });
  const head = (sym, word, plain) => { s.need(90); const base = s.y - 14;
    s.sym(sym, PAGE.l, base, 16 * 0.67, 27);
    s.page.drawText(word, { x: PAGE.l + 18, y: base, size: 16, font: f.serif, color: C.ink });
    s.y -= 22; s.para(plain, { size: 10, lh: 15, font: f.sans, color: C.muted, after: 10 }); };
  const item = (i, text, tool) => {
    s.need(17 + s.measure(text, { size: 11.5, lh: 17.5, font: f.sans, maxW: 440 }) + (tool ? 18 : 0));
    s.para(N[i].name + '  \u00B7  ' + sc[i], { size: 11, lh: 17, font: f.sansB, color: C.ink });
    s.para(text, { size: 11.5, lh: 17.5, font: f.sans, color: C.ink, maxW: 440, after: tool ? 3 : 12 });
    if (tool) s.para('A tool for this: ' + tool[0] + '  (working-title.org/repertoire#' + tool[1] + ')', { size: 9.5, lh: 14, font: f.sansM, color: C.brand, after: 12 });
  };
  head('\u266E', 'Harmony', 'What\u2019s already working well');
  hi.forEach((i) => item(i, N[i].hi, null));
  s.gap(8);
  head('\u266D', 'Discord', 'What may be getting in the way');
  lo.forEach((i) => item(i, sc[i] >= 75 ? 'This is one of your two lowest notes, and it is still a strong score.' : N[i].lo, N[i].tool));
  s.gap(8);
  const startAt = pick === null ? lo[0] : pick, st = N[startAt];
  const big = pick === null
    ? 'You did not choose a note, so we suggest starting with ' + st.name + ', your lowest score. Try one tool for a week.'
    : (hi.indexOf(pick) > -1
      ? 'You chose to start with ' + st.name + '. It is already one of your three highest notes, so you will be building on a strength. Try one tool for a week.'
      : 'You chose to start with ' + st.name + '. Try one tool for a week.');
  s.need(150);
  head('\u266F', 'Placement', 'Where to start');
  s.box([{ runs: [{ t: big, font: f.serif, color: C.ink }], o: { size: 13.5, lh: 19.5, after: 12 } }, ...toolParts(f, st.tool, 'repertoire')], { after: 22 });
  s.para('Come back in ninety days and take it again to see what has changed.', { size: 10.5, lh: 16, font: f.sans, color: C.muted, keep: true });
}

async function makePdf(code) {
  const res = parseCode(code);
  if (!res) return null;
  const pdf = await PDFDocument.create(); pdf.registerFontkit(fontkit);
  const bytes = fontBytes(), fonts = {};
  for (const k in bytes) fonts[k] = await pdf.embedFont(bytes[k], { subset: true });
  const toolName = res.tool === 'minor' ? 'The Minor Chord' : 'The Major Chord';
  pdf.setTitle('Your ' + (res.tool === 'minor' ? 'result' : 'results') + ' from ' + toolName); pdf.setAuthor('Working Title'); pdf.setCreator('working-title.org'); pdf.setProducer('working-title.org');
  const s = new Sheet(pdf, fonts, toolName);
  if (res.tool === 'minor') drawMinor(s, res); else drawMajor(s, res);
  s.finish();
  return { bytes: await pdf.save(), toolName };
}

module.exports = async (req, res) => {
  try {
    const code = (req.query && req.query.code) || new URL(req.url, 'http://x').searchParams.get('code');
    const out = await makePdf(code);
    if (!out) { res.statusCode = 400; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end('That is not a result this site can print.'); return; }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Working Title - ' + out.toolName + ' result.pdf"');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.end(Buffer.from(out.bytes));
  } catch (e) {
    res.statusCode = 500; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end('The PDF could not be made.');
  }
};
module.exports.makePdf = makePdf;
module.exports.parseCode = parseCode;

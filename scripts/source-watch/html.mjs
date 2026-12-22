/**
 * Citac tudjih mrezanih stranica za godisnji pregled: naslov, vidljivi odlomci, tablice i poveznice.
 *
 * Zasto ne happy-dom: na stranici FSB-a (`<!--a href="...">`) odbaci ostatak dokumenta zajedno s tablicama
 * rokova, a svaku rasclanjenu stranicu zadrzi u memoriji (oko 17 MB), pa krug nad svim fakultetima padne.
 * Ovdje je jedan linearan prolaz kroz oznake; nista se ne izvodi i nista se ne dohvaca.
 */
import { squash } from './text.mjs';

const RAW = new Set('script style noscript template svg iframe object canvas select textarea'.split(' '));
const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '));
const INLINE = new Set('a abbr b bdi cite code em font i kbd label mark q s small span strong sub sup time u var wbr'.split(' '));
const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '\u2013', mdash: '\u2014', hellip: '...', bull: '\u2022', middot: '\u00b7',
  shy: '', scaron: 'š', Scaron: 'Š', zcaron: 'ž', Zcaron: 'Ž', ccaron: 'č', Ccaron: 'Č', cacute: 'ć', Cacute: 'Ć', dstrok: 'đ', Dstrok: 'Đ',
  lsquo: '\u2018', rsquo: '\u2019', sbquo: '\u201a', ldquo: '\u201c', rdquo: '\u201d', bdquo: '\u201e', laquo: '«', raquo: '»',
};

function decodeEntities(text) {
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));?/gi, (whole, dec, hex, name) => {
    if (name) return NAMED[name] ?? whole;
    const code = dec ? Number(dec) : Number.parseInt(hex, 16);
    return code > 31 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : ' ';
  });
}

const MAX_TAG = 20_000;

/**
 * Kraj oznake: `>` izvan navodnika. Nezatvoren navodnik ne smije progutati ostatak stranice, a nakon prvog
 * takvog promasaja isti se odsjecak vise ne pretrazuje, pa trajanje raste linearno s duljinom stranice.
 */
function tagEndFinder(html) {
  let plainUntil = 0;
  return (from) => {
    if (from < plainUntil) return html.indexOf('>', from);
    let quote = '';
    const limit = Math.min(html.length, from + MAX_TAG);
    for (let i = from; i < limit; i += 1) {
      const c = html[i];
      if (quote) { if (c === quote) quote = ''; } else if (c === '>') return i;
      else if ((c === '"' || c === "'") && html[i - 1] === '=') quote = c;
    }
    plainUntil = limit;
    return html.indexOf('>', from);
  };
}

function attribute(source, name) {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(source);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : null;
}

/** `blocks` i `tables` nose `folded` kad su u dijelu koji se na stranici otvara tek klikom. */
export function readHtml(html) {
  const lower = html.toLowerCase();
  const tagEnd = tagEndFinder(html);
  const depth = new Map();
  const links = [];
  const tables = [];
  const blocks = [];
  const open = [];
  const frames = [];
  let buffer = '';
  let title = null;
  let link = null;
  const folded = () => open.at(-1)?.hides ?? false;
  const flush = () => {
    const text = squash(buffer);
    if (text) blocks.push({ text, folded: folded() });
    buffer = '';
  };
  const endLink = () => { if (link) links.push({ href: link.href, text: squash(link.text).slice(0, 300) }); link = null; };
  const addText = (raw) => {
    const text = decodeEntities(raw);
    if (title?.open) { title.text += text; return; }
    buffer += text;
    if (link) link.text += text;
    const frame = frames.at(-1);
    if (frame?.cell) frame.cell.text += text;
  };
  const endCell = (frame) => { if (frame.cell) frame.row.push(squash(frame.cell.text)); frame.cell = null; };
  const endRow = (frame) => { endCell(frame); if (frame.row?.length) frame.rows.push(frame.row); frame.row = null; };
  const endTable = () => {
    const frame = frames.pop();
    if (!frame) return;
    endRow(frame);
    flush();
    if (frames.length) frames.at(-1).nested = true;
    // Tablica koja sadrzi drugu tablicu samo slaze stranicu, pa ostaje obican tekst.
    if (frame.nested) return;
    tables.push({ rows: frame.rows, merged: frame.merged, folded: folded(), locator: `tablica ${tables.length + 1}` });
    blocks.length = frame.blocksBefore;
    if (frame.rows.length) blocks.push({ text: frame.rows.map((r) => r.join(' | ')).join('\n'), folded: folded(), table: true });
  };
  const startTag = (name, source) => {
    if (name === 'title' && title === null) { title = { text: '', open: true }; return; }
    if (!INLINE.has(name)) flush();
    const frame = frames.at(-1);
    if (name === 'a') { endLink(); const href = attribute(source, 'href'); if (href && href.length <= 2000) link = { href, text: '' }; }
    if (name === 'table') frames.push({ rows: [], row: null, cell: null, merged: false, nested: false, blocksBefore: blocks.length });
    else if (frame && name === 'tr') { endRow(frame); frame.row = []; }
    else if (frame && (name === 'td' || name === 'th')) {
      endCell(frame);
      frame.row ??= [];
      frame.cell = { text: '' };
      if (Number(attribute(source, 'colspan') ?? 1) > 1 || Number(attribute(source, 'rowspan') ?? 1) > 1) frame.merged = true;
    } else if (!INLINE.has(name)) { if (frame?.cell) frame.cell.text += ' '; if (link) link.text += ' '; }
    if (VOID.has(name) || source.endsWith('/')) return;
    const hides = /(?:^|\s)hidden(?:\s|=|$)/i.test(source) || /display\s*:\s*none/i.test(attribute(source, 'style') ?? '');
    // `hides` se nasljeduje od roditelja; `depth` broji otvorene oznake, pa nesparena zavrsna ne pretrazuje sve.
    open.push({ name, hides: hides || folded() });
    depth.set(name, (depth.get(name) ?? 0) + 1);
  };
  const endTag = (name) => {
    if (name === 'title') { if (title) title.open = false; return; }
    if (!INLINE.has(name)) flush();
    if (name === 'a') endLink();
    const frame = frames.at(-1);
    if (name === 'table') endTable();
    else if (frame && name === 'tr') endRow(frame);
    else if (frame && (name === 'td' || name === 'th')) endCell(frame);
    if (!depth.get(name)) return;
    for (let e = null; e?.name !== name;) { e = open.pop(); depth.set(e.name, depth.get(e.name) - 1); }
  };

  let at = 0;
  while (at < html.length) {
    const tag = html.indexOf('<', at);
    if (tag < 0) { addText(html.slice(at)); break; }
    if (tag > at) addText(html.slice(at, tag));
    if (html.startsWith('<!--', tag)) {
      const end = html.indexOf('-->', tag + 4);
      if (end < 0) break;
      at = end + 3;
      continue;
    }
    const m = /^<(\/?)([a-z][a-z0-9:-]*)/i.exec(html.slice(tag, tag + 40));
    if (!m) {
      if (html[tag + 1] === '!' || html[tag + 1] === '?') { const end = html.indexOf('>', tag); if (end < 0) break; at = end + 1; }
      else { addText('<'); at = tag + 1; }
      continue;
    }
    const end = tagEnd(tag + m[0].length);
    if (end < 0) break;
    at = end + 1;
    const name = m[2].toLowerCase();
    if (m[1]) endTag(name);
    else if (RAW.has(name)) {
      const close = lower.indexOf(`</${name}`, at);
      if (close < 0) break;
      const after = html.indexOf('>', close);
      if (after < 0) break;
      at = after + 1;
    } else startTag(name, html.slice(tag + m[0].length, end));
  }
  endLink();
  while (frames.length) endTable();
  flush();
  return { title: squash(title?.text ?? ''), links, tables, blocks };
}

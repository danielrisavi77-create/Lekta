/**
 * Predlozak rada u Wordu pravila cesto ne pise recenicom nego postavkama stila. Ovdje se cita sto te postavke daju
 * glavnom tekstu: font, velicinu, prored i margine. To nije citat, pa ishod stoji odvojeno (`izPredloska`) i nikad se
 * ne mijesa s vrijednostima iz recenica. Vrijedi samo za dokument sa sadrzajem (TOC); obrazac i naslovnica nisu predlozak.
 */
import { zipMember } from '../../scripts/source-watch/read.mjs';

const atr = (x, oznaka, ime) => new RegExp(`<w:${oznaka}\\b[^>]*?\\sw:${ime}="([^"]*)"`).exec(x ?? '')?.[1];
const dio = (x, oznaka) => new RegExp(`<w:${oznaka}(?:\\s[^>]*)?>([\\s\\S]*?)</w:${oznaka}>`).exec(x ?? '')?.[1] ?? '';
const cm = (twip) => Math.round((Number(twip) / 566.929) * 100) / 100;
const spoji = (...o) => Object.assign({}, ...o.map((x) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined))));

function svojstva(x) {
  const r = (/<w:rPr>[\s\S]*?<\/w:rPr>/g.exec(x.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/g, ''))?.[0]) ?? ''; const p = dio(x, 'pPr') || x;
  const linija = atr(p, 'spacing', 'line'), pravilo = atr(p, 'spacing', 'lineRule') ?? 'auto';
  return { font: atr(r, 'rFonts', 'ascii') ?? (atr(r, 'rFonts', 'asciiTheme') && `tema:${atr(r, 'rFonts', 'asciiTheme')}`), velicina: atr(r, 'sz', 'val') && Number(atr(r, 'sz', 'val')) / 2, prored: linija && (pravilo === 'auto' ? Math.round((Number(linija) / 240) * 100) / 100 : null) };
}

export function izPredloska(bytes) {
  // Arhiva se trazi po imenu datoteke, bez mape.
  const cit = (ime) => { try { const b = zipMember(bytes, ime); return b ? Buffer.from(b).toString('utf8') : ''; } catch { return ''; } };
  const rad = cit('document.xml');
  if (!/TOC \\|"Table of Contents"/.test(rad)) return null;
  const stilovi = cit('styles.xml');
  const zadano = svojstva(dio(stilovi, 'docDefaults').replace(/<\/?w:(?:rPrDefault|pPrDefault)>/g, ''));
  const st = new Map([...stilovi.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)].filter((m) => /w:type="paragraph"/.test(m[1])).map((m) => [/w:styleId="([^"]*)"/.exec(m[1])?.[1], { zadan: /w:default="(?:1|true)"/.test(m[1]), na: atr(m[2], 'basedOn', 'val'), s: svojstva(m[2]) }]));
  const osnovni = [...st].find(([, s]) => s.zadan)?.[0];
  const lanac = (id, dubina = 0) => (st.has(id) && dubina < 12 ? spoji(lanac(st.get(id).na, dubina + 1), st.get(id).s) : zadano);
  // Glavni tekst je ono cega ima najvise u duljim odlomcima; naslovi, popisi i natpisi su kratki.
  const tezina = new Map();
  for (const [o] of rad.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const duljina = [...o.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)/g)].reduce((a, m) => a + m[1].length, 0);
    if (duljina < 120) continue;
    const v = JSON.stringify(spoji(lanac(atr(o, 'pStyle', 'val') ?? osnovni), svojstva(o))); tezina.set(v, (tezina.get(v) ?? 0) + duljina);
  }
  const red = [...tezina].sort((a, b) => b[1] - a[1]); const ukupno = red.reduce((a, [, n]) => a + n, 0);
  // Bez jasne vecine nije vidljivo sto je glavni tekst, pa je bolje bez vrijednosti.
  const glavni = red.length && red[0][1] > ukupno * 0.6 ? JSON.parse(red[0][0]) : {};
  const tema = /^tema:(major|minor)/.exec(glavni.font ?? '')?.[1];
  const font = tema ? new RegExp(`<a:${tema}Font>\\s*<a:latin typeface="([^"]+)"`).exec(cit('theme1.xml'))?.[1] : glavni.font;
  const m = [...rad.matchAll(/<w:pgMar\b[^>]*>/g)].map((x) => x[0]); const cetiri = m.map((x) => JSON.stringify(Object.fromEntries([['gore', 'top'], ['dolje', 'bottom'], ['lijevo', 'left'], ['desno', 'right']].map(([k, a]) => [k, cm(atr(x, 'pgMar', a))]))));
  const isto = new Set(cetiri).size === 1 ? JSON.parse(cetiri[0]) : null;
  const ishod = { ...(font && { font: [font] }), ...(glavni.velicina && { velicina: glavni.velicina }), ...(glavni.prored && { prored: glavni.prored }), ...(isto && Object.values(isto).every(Number.isFinite) && { margine: isto }) };
  return Object.keys(ishod).length ? ishod : null;
}

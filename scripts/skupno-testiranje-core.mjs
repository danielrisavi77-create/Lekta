// scripts/skupno-testiranje-core.mjs
//
// Ciste funkcije skupnog testiranja stvarnih radova (`skupno-testiranje.mts` i radnik). Bez uvoza iz
// repozitorija, da mutacija moze izvrsiti kopiju ovog izvora iz privremenog direktorija.

import { createHmac } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/** Stvarna putanja i kad cilj jos ne postoji: razrijesi simbolicke veze najblizeg postojeceg pretka. */
function stvarnaPutanja(putanja) {
  const cijela = resolve(putanja);
  if (existsSync(cijela)) return realpathSync(cijela);
  const roditelj = dirname(cijela);
  return roditelj === cijela ? cijela : join(stvarnaPutanja(roditelj), basename(cijela));
}

function jeUnutar(roditelj, dijete) {
  const rel = relative(roditelj, dijete);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/**
 * Zasto izlaz nije dopusten, ili `null`. Izvjestaj i mapa imena stvarnih radova ne smiju zavrsiti u git
 * stablu (ni u drugom worktreeu ili klonu), a izlaz u ulaznom direktoriju postao bi ulaz sljedeceg pokretanja.
 */
export function razlogOdbijanjaIzlaza({ izlaz, ulaz, korijen }) {
  const cilj = stvarnaPutanja(izlaz);
  if (jeUnutar(stvarnaPutanja(korijen), cilj)) return 'u-repozitoriju';
  for (let dir = cilj; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return 'u-git-stablu';
    if (dirname(dir) === dir) break;
  }
  const izvor = stvarnaPutanja(ulaz);
  if (jeUnutar(izvor, cilj) || jeUnutar(cilj, izvor)) return 'preklapa-ulaz';
  return null;
}

/** Oznaka rada. Sol zivi samo u privatnoj mapi, pa se iz oznake ne moze provjeriti o kojoj je datoteci rijec. */
export function oznakaRada(bajtovi, sol) {
  return `rad-${createHmac('sha256', sol).update(bajtovi).digest('hex').slice(0, 10)}`;
}

/** Od ovoliko sekcija dokument izgleda kao izlaz pretvaraca, koji sekciju otvara gotovo na svakoj stranici. */
export const PRAG_SEKCIJA = 100;

/** Znakovi da je .docx nastao pretvorbom iz PDF-a; vraca imena znakova, nikad njihove vrijednosti. */
export function znakoviPretvorbe(dijelovi) {
  const out = [];
  const svojstva = dijelovi['docProps/custom.xml'] ?? '';
  for (const ime of ['Converter', 'Producer']) {
    if (new RegExp(`<(?:\\w+:)?property\\b[^>]*\\bname="${ime}"`, 'i').test(svojstva)) out.push(ime);
  }
  const sekcija = mjereDokumenta(dijelovi['word/document.xml'] ?? '').sekcija;
  if (sekcija >= PRAG_SEKCIJA) out.push(`sekcija>=${PRAG_SEKCIJA}`);
  return out;
}

const SADRZAJ_ODLOMKA = /<w:(?:drawing|pict|object|br|sectPr|fldChar|fldSimple|instrText|footnoteReference|endnoteReference|sym|tab\s*\/)|<m:oMath|<mc:AlternateContent/;

/** Broj sekcija, margine po sekciji i broj praznih odlomaka iz `word/document.xml`. */
export function mjereDokumenta(xml) {
  // Povijest izmjena (`w:sectPrChange`) nosi stari sectPr koji nije ziva sekcija.
  const zivo = xml.replace(/<w:sectPrChange\b[\s\S]*?<\/w:sectPrChange>/g, '');
  const sekcije = zivo.match(/<w:sectPr\b(?:[^>]*\/>|[\s\S]*?<\/w:sectPr>)/g) ?? [];
  const margine = sekcije.map((s) => {
    const mar = /<w:pgMar\b[^>]*>/.exec(s)?.[0] ?? '';
    return ['top', 'right', 'bottom', 'left'].map((k) => new RegExp(`\\bw:${k}="(-?\\d+)"`).exec(mar)?.[1] ?? '-').join('/');
  });
  let praznih = 0;
  for (const m of zivo.matchAll(/<w:p(?:\s[^>]*)?\/>|<w:p(?:\s[^>]*)?>(?:(?!<w:p[\s>/])[\s\S])*?<\/w:p>/g)) {
    if (SADRZAJ_ODLOMKA.test(m[0])) continue;
    if ([...m[0].matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].every((t) => !t[1].trim())) praznih++;
  }
  return { sekcija: sekcije.length, margine, praznih };
}

/** Koliko sekcija ima drukcije margine; kad se broj sekcija promijenio, usporedba po rednom broju ne vrijedi. */
export function promjenaMargina(prije, poslije) {
  if (prije.length !== poslije.length) return null;
  return prije.filter((m, i) => m !== poslije[i]).length;
}

function ucestalost(redovi, uzmi) {
  const broj = new Map();
  for (const red of redovi) for (const kljuc of new Set(uzmi(red))) broj.set(kljuc, (broj.get(kljuc) ?? 0) + 1);
  return broj;
}

/** Zbirna tablica. Nalazi se broje po radu, odvojeno za izvorne .docx i radove nastale iz PDF-a. */
export function zbirno(redovi) {
  const obradeni = redovi.filter((r) => !r.greska);
  const izvorni = ucestalost(obradeni.filter((r) => r.oblikovanjeMjerodavno), (r) => r.nalazi);
  const pretvoreni = ucestalost(obradeni.filter((r) => !r.oblikovanjeMjerodavno), (r) => r.nalazi);
  const nalazi = [...new Set([...izvorni.keys(), ...pretvoreni.keys()])]
    .map((id) => ({ id, izvorniDocx: izvorni.get(id) ?? 0, izPdfa: pretvoreni.get(id) ?? 0 }))
    .sort((a, b) => b.izvorniDocx - a.izvorniDocx || b.izPdfa - a.izPdfa || a.id.localeCompare(b.id));
  const padovi = [...ucestalost(redovi, (r) => (r.greska ? [`greska:${r.greska}`] : r.padovi))]
    .map(([razlog, radova]) => ({ razlog, radova }))
    .sort((a, b) => b.radova - a.radova || a.razlog.localeCompare(b.razlog));
  return {
    radova: redovi.length,
    obradeno: obradeni.length,
    izvorniDocx: obradeni.filter((r) => r.oblikovanjeMjerodavno).length,
    izPdfa: obradeni.filter((r) => !r.oblikovanjeMjerodavno).length,
    sPadom: obradeni.filter((r) => r.padovi.length > 0).length,
    sGreskom: redovi.length - obradeni.length,
    nalazi,
    padovi,
  };
}

const TEKST = { none: 'da', allowed: 'ne (dopušteno)', unexpected: 'NE' };
const tablica = (zaglavlje, redovi) => [
  `| ${zaglavlje.join(' | ')} |`,
  `|${zaglavlje.map(() => '---').join('|')}|`,
  ...redovi.map((r) => `| ${r.map((c) => String(c).replace(/\|/g, '/')).join(' | ')} |`),
].join('\n');

/** Citljiv izvjestaj; sadrzi samo oznake, identitete provjera i brojeve. */
export function izvjestajMd({ profil, vrsta, redovi, zbroj }) {
  const poRadu = redovi.map((r) => (r.greska
    ? [r.id, r.izvor, '-', '-', '-', '-', '-', '-', '-', '-', `GREŠKA: ${r.greska}`, '-']
    : [
        r.id,
        r.znakoviPretvorbe.length ? `${r.izvor} (${r.znakoviPretvorbe.join(', ')})` : r.izvor,
        r.oblikovanjeMjerodavno ? 'mjerodavno' : 'NIJE mjerodavno',
        `${r.ocjenaPrije ?? '-'} -> ${r.ocjenaPoslije ?? '-'}`,
        TEKST[r.tekst],
        r.drugiProlazBezPromjene ? 'da' : 'NE',
        `${r.sekcijaPrije} -> ${r.sekcijaPoslije}`,
        r.sekcijaPromijenjenihMargina ?? 'n/p',
        r.uklonjenoPraznih,
        r.nalazi.length,
        r.padovi.join(', ') || 'u redu',
        r.nalazi.join(', ') || '-',
      ]));
  return [
    '# Skupno testiranje radova',
    '',
    `Profil \`${profil}\`, vrsta rada \`${vrsta}\`. Radova: ${zbroj.radova}, obrađeno: ${zbroj.obradeno} (izvorni .docx: ${zbroj.izvorniDocx}, iz PDF-a: ${zbroj.izPdfa}), s padom: ${zbroj.sPadom}, s greškom: ${zbroj.sGreskom}.`,
    '',
    'Kod radova iz PDF-a oblikovanje (margine, sekcije, stilovi, razmaci) dolazi od pretvarača, ne od autora, pa se ti nalazi broje odvojeno.',
    '',
    '## Najčešći nalazi (broj radova)',
    '',
    tablica(['provjera', 'izvorni .docx', 'iz PDF-a'], zbroj.nalazi.map((n) => [n.id, n.izvorniDocx, n.izPdfa])),
    '',
    '## Padovi i greške (broj radova)',
    '',
    zbroj.padovi.length ? tablica(['razlog', 'radova'], zbroj.padovi.map((p) => [p.razlog, p.radova])) : 'Nema.',
    '',
    '## Po radu',
    '',
    tablica(['oznaka', 'izvor', 'oblikovanje', 'ocjena', 'tekst isti', 'drugi prolaz bez promjene', 'sekcija', 'sekcija s promijenjenim marginama', 'uklonjeno praznih', 'nalaza', 'ishod', 'provjere s nalazom'], poRadu),
    '',
  ].join('\n');
}

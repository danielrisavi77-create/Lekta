// src/repair/run-level.ts
//
// Feature B (placeni napredni popravak, v2): ciscenje IZRAVNOG formatiranja u
// tijelu dokumenta, da popravljeni docDefaults/Normal (fixers.ts) stvarno
// pobijedi. Vecina realnih radova ima direct formatting koji pregazi stilove,
// pa v1 popravak cesto vizualno ne promijeni nista; ovo uklanja te override-e.
//
// Semantika je NAMJERNO konzervativna (uklanjamo samo ono sto sigurno smijemo):
// - Obradjuju se odlomci tijela; PRESKACU se odlomci u tekstualnim okvirima
//   (w:txbxContent) i odlomci koje CIJELE omotava strukturirana kontrola/
//   ugradjena naslovnica (w:sdt, balansirano prema ugnjezdenju); te odlomci sa
//   stilom (w:pStyle) razlicitim od dozvoljenog cilja (opts.allowedStyleId,
//   default "Normal" za tijelo): naslovi, citati, natpisi, popisi. Runovi koji
//   referenciraju znakovni stil (w:rStyle) se takodjer preskacu (font/velicina
//   im dolazi iz stila, ne iz Normal/docDefaults). fixers.ts footnoteSpacingFixer
//   poziva ovo nad word/footnotes.xml s allowedStyleId "FootnoteText" (footnote
//   odlomci nose taj pStyle, ne "Normal").
// - Formule (m:oMath), povijest revizija (w:pPrChange/w:rPrChange) i INLINE
//   strukturirana kontrola (w:sdt UGNIJEZDJEN unutar odlomka, npr. Zotero/
//   Mendeley citatna kontrola) se prije obrade MASKIRAJU: Cambria Math u
//   jednadzbama, track-changes zapisi i sadrzaj citatne kontrole se nikad ne
//   diraju, ali OSTATAK odlomka se i dalje cisti (RE-16). Inline sdt (sdt
//   ugnjezden UNUTAR <w:p>) je po shemi uvijek run-razine i ne moze nositi
//   vlastiti ugnjezdeni <w:p> (za razliku od w:txbxContent, koji moze), pa
//   maskiranje ne rizicira odrezivanje odlomka na krivom mjestu.
// - Font: uklanjaju se SAMO w:ascii/w:hAnsi (+ theme parnjaci) s w:rFonts;
//   bold, italic, boja, w:cs i sve ostalo u w:rPr ostaje netaknuto. Simbolski
//   fontovi (Symbol, Wingdings, ...) su glyph-mapirani pa bi uklanjanje
//   promijenilo ZNACENJE teksta: preskacu se.
// - Velicina: w:sz/w:szCs se uklanja SAMO ako je blizu ciljane (3 half-points
//   = 1,5 pt); naslovnica i naslovi s velikim direct slovima, kao i namjerno
//   sitniji tekst (10 pt potpisi uz cilj 12 pt), ostaju netaknuti.
// - Prored i razmak odlomka: w:line/w:lineRule se uklanja SAMO kad je lineRule
//   "auto" (ili izostavljen); "exact"/"atLeast" su layout odluke i ne diraju
//   se. U TABLICAMA se prored i poravnanje NE diraju (jednostruki prored i
//   lijevo poravnanje u celijama su pravilo, ne prekrsaj); font/velicina se i
//   u tablicama usklađuju jer ulaze u dominantni font analize. Odlomak s
//   NAMJERNOM lijevom uvlakom citavog bloka (w:ind >= 720 twips, dugi citat ili
//   potpis, ali NE numerirani/graficki popis) isto zadrzava svoj prored/
//   razmak/poravnanje: cesto je namjerno drukciji od ostatka tijela (RE-15).
// - Poravnanje: w:jc se uklanja SAMO kad je "left"/"start" (Word default);
//   centrirano/desno je namjerno (naslovi slika, potpisi) i ne dira se, kao ni
//   uvuceni blok gore (deep migracija na obostrano bi mu inace otkrila
//   obostrano poravnanje iz stila umjesto namjerno raged-right izgleda).
// Sve izvan ciljanih atributa ostaje bajt-identicno (isti regex-patch pristup
// kao xml-patch.ts, bez DOM round-tripa).

import { normalize } from '../utils/helpers.ts';
import { floatingLayoutRanges, insideFloatingLayout } from './floating-layout-zone.ts';

export interface RunLevelOptions {
  /** Ukloni w:ascii/w:hAnsi(+Theme) override-e fonta u runovima. */
  stripFontName?: boolean;
  /** Vec dopustene izravne vrijednosti ne smiju nestati zbog druge dominante. */
  keepFontNames?: readonly string[];
  keepSize?: (halfPoints: number) => boolean;
  /** Ukloni w:sz/w:szCs override-e blizu ciljane velicine (half-points). */
  stripFontSizeNearHalfPoints?: number;
  /**
   * Uz toleranciju, ukloni i DOMINANTNU izravnu velicinu tijela kad se razlikuje od cilja.
   * Opt-in, pa fusnote i prored rade nepromijenjeno. Vidi `dominantDirectRunSize`.
   */
  stripDominantBodySize?: boolean;
  /**
   * TOCNA vrijednost za brisanje, izvedena iz dominante. Postavlja je `stripDirectFormatting`
   * sam ili je preuzima iz mjerenja efektivne velicine za vise dopustenih ciljeva.
   */
  stripFontSizeExactHalfPoints?: number;
  /** Ukloni w:line/w:lineRule (samo lineRule auto) iz w:pPr/w:spacing. */
  stripLineSpacing?: boolean;
  /** Ukloni w:before/w:after (kad su eksplicitno ne-"0") iz w:pPr/w:spacing. */
  stripParagraphSpacing?: boolean;
  /** Ukloni w:jc kad je left/start (cilj je obostrano poravnanje). */
  stripLeftJustify?: boolean;
  /**
   * Koji w:pStyle se smatra "bez vlastitog stila" pa se cisti (default "Normal",
   * za tijelo dokumenta). fixers.ts footnoteSpacingFixer prosljedjuje "FootnoteText"
   * kad cisti word/footnotes.xml: footnote odlomci redovito imaju eksplicitan
   * <w:pStyle w:val="FootnoteText"/>, sto bi s default "Normal" gateom uvijek
   * bilo tretirano kao "stilizirani odlomak, preskoci" i deep ciscenje fusnota
   * bi bilo trajni no-op.
   */
  /** Jedan id ili popis; odlomak bez `w:pStyle` je uvijek dozvoljen. */
  allowedStyleId?: string | readonly string[];
  /** Preskoci odlomak bez `w:pStyle`. Fusnota bez stila ne cita `FootnoteText`, pa bi ciscenje otkrilo tudju vrijednost. */
  requireStyle?: boolean;
}

export interface RunLevelResult {
  xml: string;
  applied: boolean;
  /** Broj odlomaka u kojima je nesto uklonjeno. */
  paragraphsTouched: number;
  /** Broj w:rPr blokova (runova) u kojima je nesto uklonjeno. */
  runsTouched: number;
}

/**
 * Dozvoljeno odstupanje velicine za brisanje override-a: 3 half-points = 1,5 pt.
 * Hvata tipicne "skoro pa dobre" vrijednosti (11 pt, 11,5 pt uz cilj 12 pt), a
 * NE dira namjerno sitniji tekst (10 pt potpisi uz cilj 12 pt su tocno 4 hp
 * daleko i ostaju netaknuti), ni naslovne velicine.
 */
const SIZE_TOLERANCE_HALF_POINTS = 3;

/**
 * Rasponi indeksa BALANSIRANIH blokova zadanog taga (podnosi ugnjezdenje:
 * okvir u okviru, tablica u tablici). Vraca raspone vanjskih blokova.
 */
export function balancedRanges(xml: string, tagName: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const token = new RegExp(`<${tagName}\\b[^>]*?(\\/?)>|</${tagName}>`, 'g');
  let depth = 0;
  let start = -1;
  let m: RegExpExecArray | null;
  while ((m = token.exec(xml)) !== null) {
    // Samozatvarajuci tag (<w:tbl/>) nije ni otvaranje ni zatvaranje: prazan
    // blok bez sadrzaja. Da ga se broji kao otvaranje, depth bi se trajno
    // zaglavio i SVI kasniji rasponi bi se izgubili (zastita bi otpala).
    if (m[1] === '/') continue;
    if (m[0][1] === '/') {
      depth = Math.max(0, depth - 1);
      if (depth === 0 && start !== -1) {
        ranges.push([start, m.index + m[0].length]);
        start = -1;
      }
    } else {
      if (depth === 0) start = m.index;
      depth++;
    }
  }
  // Nezatvoren blok (malformiran docx): depth ostane > 0. Zastitno tretiraj
  // rep dokumenta od 'start' do kraja kao raspon (radije preskoci nego riskiraj).
  if (depth > 0 && start !== -1) ranges.push([start, xml.length]);
  return ranges;
}

function insideRanges(offset: number, ranges: Array<[number, number]>): boolean {
  return ranges.some(([start, end]) => offset >= start && offset < end);
}

/**
 * Fontovi s vlastitim glyph mapiranjem: uklanjanje rFonts override-a ne mijenja
 * samo izgled nego ZNACENJE znakova (alfa u Symbolu postane latinicno 'a',
 * kvacica u Wingdingsu postane slovo). Cambria Math dodatno stiti formule
 * izvan m:oMath konteksta.
 */
const SYMBOL_FONTS = new Set([
  'symbol',
  'wingdings',
  'wingdings 2',
  'wingdings 3',
  'webdings',
  'marlett',
  'mt extra',
  'zapfdingbats',
  'zapf dingbats',
  'cambria math',
]);

/** Zamijeni cijele vanjske `w:sdt` kontrole, zajedno s ugnijezdjenima. */
export function replaceControls(xml: string, replacement: (block: string) => string): string {
  if (!xml.includes('<w:sdt')) return xml;
  let out = '';
  let cursor = 0;
  for (const [start, end] of balancedRanges(xml, 'w:sdt')) {
    out += xml.slice(cursor, start) + replacement(xml.slice(start, end));
    cursor = end;
  }
  return out + xml.slice(cursor);
}

/**
 * Maskiraj blokove koje deep ciscenje NIKAD ne smije dirati: formule (m:oMath),
 * povijest revizija formatiranja (w:pPrChange/w:rPrChange), obrisani tekst
 * (w:del, cije formatiranje vraca 'Odbaci promjenu') i inline strukturiranu
 * kontrolu (w:sdt, npr. Zotero/Mendeley citatna kontrola; RE-16). Placeholder
 * je NUL-omedjen (NUL je nedopusten u XML 1.0 pa se ne moze sudariti s
 * legitimnim sadrzajem); restore ipak ne vjeruje slijepo indeksu (korumpiran
 * ulaz s NUL sekvencama).
 */
export function maskProtectedBlocks(paragraph: string): { masked: string; restore: (s: string) => string } {
  const stash: string[] = [];
  const keep = (block: string) => {
    stash.push(block);
    return `\u0000${stash.length - 1}\u0000`;
  };
  // Kontrola moze sadrzavati kontrolu, pa se broji dubina; prvi `</w:sdt>` nije nuzno njezin kraj.
  const masked = replaceControls(paragraph, keep).replace(
    /<m:oMath\b[\s\S]*?<\/m:oMath>|<w:(pPrChange|rPrChange|del)\b[\s\S]*?<\/w:\1>/g,
    keep,
  );
  // Blok smije nositi samo ranije spremljene blokove, pa ugnjezdeno vracanje uvijek zavrsava.
  const restoreBelow = (s: string, limit: number): string =>
    s.replace(/\u0000(\d+)\u0000/g, (whole, i: string) => {
      const idx = Number(i);
      return idx < limit ? restoreBelow(stash[idx], idx) : whole; // indeks izvan naseg stash-a: ostavi kako je
    });
  return { masked, restore: (s: string) => restoreBelow(s, stash.length) };
}

/** Ima li odlomak w:pStyle razlicit od dozvoljenog cilja (takve preskacemo). */
/**
 * Odlomak bez `w:pStyle` je UVIJEK dozvoljen (cita zadani stil). Odlomak s `w:pStyle` prolazi samo
 * ako je taj stil na popisu dozvoljenih.
 *
 * Popis (a ne jedan id) postoji jer tijelo rada ne mora biti u zadanom stilu: LibreOffice ga stavlja
 * u `BodyText`, hrvatski Word u `Standardno`, a tekst zalijepljen s weba u `NormalWeb`. Dok je ovdje
 * stajao jedan doslovni id, deep ciscenje je takav odlomak PRESKAKALO u cijelosti, pa je izravno
 * oblikovanje ostajalo i popravak se vizualno nije vidio.
 */
function hasNonTargetStyle(paragraph: string, allowedStyleId: string | readonly string[]): boolean {
  const m = paragraph.match(/<w:pStyle\b[^>]*w:val="([^"]*)"/);
  if (!m) return false;
  const allowed = typeof allowedStyleId === 'string' ? [allowedStyleId] : allowedStyleId;
  return !allowed.includes(m[1]);
}

/** Ukloni imenovane atribute s taga; vrati '' ako tag ostane bez atributa. */
function stripAttrsFromTag(tag: string, attrs: string[]): string {
  let out = tag;
  for (const attr of attrs) {
    out = out.replace(new RegExp(`\\s+${attr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}="[^"]*"`), '');
  }
  // Tag bez ijednog preostalog atributa vise nista ne porucije: ukloni ga.
  if (/^<w:[A-Za-z]+\s*\/>$/.test(out) || /^<w:[A-Za-z]+\s*><\/w:[A-Za-z]+>$/.test(out)) return '';
  return out;
}

function stripRunProps(rPr: string, opts: RunLevelOptions): { out: string; changed: boolean } {
  let out = rPr;
  let changed = false;

  // Run koji referencira ZNAKOVNI stil (w:rStyle) nasljeduje font/velicinu iz
  // tog stila, ne iz Normal/docDefaults; skidanje direct override-a moglo bi ga
  // regresirati na stilski font. Fail-safe: takav run se ne dira (font/velicina).
  if (/<w:rStyle\b/.test(rPr)) return { out, changed };

  if (opts.stripFontName) {
    out = out.replace(/<w:rFonts\b[^>]*\/?>/g, (tag) => {
      // Simbolski font (Symbol, Wingdings, Cambria Math...): glyph mapiranje,
      // uklanjanje bi promijenilo ZNACENJE znakova. Provjeravaju se OBA slota
      // (ascii i hAnsi): dovoljno je da JEDAN bude simbolski pa cijeli tag ostaje.
      const names = [...tag.matchAll(/w:(?:ascii|hAnsi)="([^"]*)"/g)].map((x) => x[1].toLowerCase());
      if (names.some((n) => SYMBOL_FONTS.has(n))) return tag;
      if (names.some((n) => opts.keepFontNames?.includes(normalize(n)))) return tag;
      const stripped = stripAttrsFromTag(tag, ['w:ascii', 'w:hAnsi', 'w:asciiTheme', 'w:hAnsiTheme']);
      if (stripped !== tag) changed = true;
      return stripped;
    });
  }

  if (opts.stripFontSizeNearHalfPoints !== undefined) {
    const target = opts.stripFontSizeNearHalfPoints;
    const exact = opts.stripFontSizeExactHalfPoints;
    // SAMO w:sz: analiza mjeri dominantnu velicinu iz w:sz, a docDefaults w:szCs
    // se nikad ne patcha (nema backstopa) pa bi njegovo brisanje regresiralo
    // velicinu complex-script znakova (arapski/hebrejski) na naslijedjeno.
    // Prazan element podnosi i prosireni oblik <w:sz w:val="22"></w:sz>.
    out = out.replace(/<w:sz\b[^>]*w:val="([^"]*)"[^>]*?(?:\/>|><\/w:sz>)/g, (tag, val) => {
      const n = Number(val);
      if (!Number.isFinite(n) || opts.keepSize?.(n)) return tag;
      // Blizu cilja (tolerancija) ILI tocno dominantna velicina tijela (vidi dominantDirectRunSize).
      const uTolerancji = Math.abs(n - target) <= SIZE_TOLERANCE_HALF_POINTS;
      if (!uTolerancji && n !== exact) return tag;
      changed = true;
      return '';
    });
  }

  return { out, changed };
}

/**
 * Prag lijeve uvlake iznad kojeg se odlomak tretira kao NAMJERNO uvucen blok
 * (dugi citat, potpis), ne obican tekst tijela: 720 twips = 1,27 cm = 0,5 inch,
 * tocno JEDAN klik na Wordov gumb "Povecaj uvlaku" i standardna APA/Chicago
 * uvlaka za citat od 40+ rijeci (RE-15).
 */
const BLOCK_QUOTE_INDENT_TWIPS = 720;

/**
 * Ima li odlomak namjernu lijevu uvlaku CITAVOG bloka (w:ind w:left/w:start
 * >= praga): takav odlomak je vjerojatno dugi citat ili potpis s namjerno
 * drukcijim (cesto jednostrukim) proredom/razmakom (i, ako je stil dokumenta
 * obostran, namjerno drukcijim poravnanjem) od ostatka tijela, pa deep
 * ciscenje NE smije prisiliti opci prored/razmak/poravnanje dokumenta na njega
 * (RE-15). w:firstLine/w:hanging (uvlaka SAMO prvog retka) se NAMJERNO ne
 * racuna: to je obican stilski izbor tijela teksta, ne signal "ovo je uvuceni
 * blok". Numerirani/graficki popis (w:numPr) je ISKLJUCEN bez obzira na
 * uvlaku: Wordov ugradjeni "List Paragraph" stil koristi upravo left=720/
 * hanging=360 kao zadanu uvlaku popisa, a popis nije blok-citat (Codex
 * adversarijalni nalaz).
 */
function hasBlockQuoteIndent(pPr: string): boolean {
  if (/<w:numPr\b/.test(pPr)) return false;
  const ind = pPr.match(/<w:ind\b[^>]*>/);
  if (!ind) return false;
  const left = ind[0].match(/w:(?:left|start)="(-?\d+)"/);
  if (!left) return false;
  return Number(left[1]) >= BLOCK_QUOTE_INDENT_TWIPS;
}

/** Izravne vrijednosti koje nosi vecina teksta tijela; `null` kad pretezi tekst bez izravne vrijednosti. */
interface DominantParagraphProps {
  line: number | null;
  justify: string | null;
}

/** Razlika proreda koju citatelj ne vidi (0,05 retka); pretvaraci iz PDF-a isti prored zapisuju kao 247, 249 i 252. */
const SAME_LINE_TOLERANCE = 12;

/** Izravni prored u 240-tinama retka; `exact` i `atLeast` su odluka o rasporedu i ne racunaju se. */
function directAutoLine(xml: string): number | null {
  const tag = /<w:spacing\b[^>]*\bw:line="[^"]*"[^>]*>/.exec(xml)?.[0];
  if (!tag || !/^(?:auto)?$/.test(/w:lineRule="([^"]*)"/.exec(tag)?.[1] ?? '')) return null;
  const line = Number(/\bw:line="([^"]*)"/.exec(tag)?.[1]);
  return Number.isFinite(line) ? line : null;
}

function directJustify(xml: string): string | null {
  const val = /<w:jc\b[^>]*w:val="([^"]*)"/.exec(xml)?.[1] ?? null;
  return val === 'start' ? 'left' : val;
}

function stripParagraphProps(pPr: string, opts: RunLevelOptions, body: DominantParagraphProps): { out: string; changed: boolean } {
  let out = pPr;
  let changed = false;
  // RE-15: prored, razmak I poravnanje se NE diraju na namjerno uvucenom bloku. Poravnanje je
  // ukljuceno jer stripLeftJustify se pokrece SAMO kad je ciljano poravnanje "both" (obostrano,
  // fixers.ts alignmentFixer); ako je stil vec obostran, brisanje w:jc="left" overridea OTKRIVA
  // obostrano iz stila, pa bi namjerno raged-right citat postao obostrano poravnat (Codex
  // adversarijalni nalaz: "left je Word default" ne vrijedi kad je STIL vec obostran).
  const protectBlockIndent = hasBlockQuoteIndent(pPr);
  // Uvuceni blok je namjerno drukciji samo ako se od tijela stvarno razlikuje. U radovima kojima je
  // CIJELO tijelo uvuceno (uvlaka po razini naslova, pretvorba iz PDF-a) uvlaka sama ne znaci citat,
  // pa blok s istim proredom ili poravnanjem kakvo ima vecina teksta prati tijelo.
  const line = directAutoLine(pPr);
  const sameLineAsBody = line !== null && body.line !== null && Math.abs(line - body.line) <= SAME_LINE_TOLERANCE;
  const sameJustifyAsBody = body.justify !== null && directJustify(pPr) === body.justify;

  if (opts.stripLineSpacing && (!protectBlockIndent || sameLineAsBody)) {
    out = out.replace(/<w:spacing\b[^>]*\/?>/g, (tag) => {
      if (!/w:line="/.test(tag)) return tag;
      const ruleMatch = tag.match(/w:lineRule="([^"]*)"/);
      // "exact"/"atLeast" su layout odluke; diramo samo auto (ili izostavljen).
      if (ruleMatch && ruleMatch[1] !== 'auto') return tag;
      const stripped = stripAttrsFromTag(tag, ['w:line', 'w:lineRule']);
      if (stripped !== tag) changed = true;
      return stripped;
    });
  }

  if (opts.stripParagraphSpacing && !protectBlockIndent) {
    out = out.replace(/<w:spacing\b[^>]*\/?>/g, (tag) => {
      const beforeMatch = tag.match(/w:before="([^"]*)"/);
      const afterMatch = tag.match(/w:after="([^"]*)"/);
      // Gate: diramo tag samo ako je before ILI after eksplicitno postavljen na
      // ne-"0" vrijednost (razmak od 0 je vec "bez razmaka", nema sto brisati).
      const hasNonZero = (!!beforeMatch && beforeMatch[1] !== '0') || (!!afterMatch && afterMatch[1] !== '0');
      if (!hasNonZero) return tag;
      const stripped = stripAttrsFromTag(tag, ['w:before', 'w:after']);
      if (stripped !== tag) changed = true;
      return stripped;
    });
  }

  if (opts.stripLeftJustify && (!protectBlockIndent || sameJustifyAsBody)) {
    // Podnosi i prosireni prazni oblik <w:jc w:val="left"></w:jc>: inace bi
    // ostao siroce zatvarajuci tag i document.xml bi postao malformiran.
    out = out.replace(/<w:jc\b[^>]*w:val="(?:left|start)"[^>]*?(?:\/>|><\/w:jc>)/g, () => {
      changed = true;
      return '';
    });
  }

  return { out, changed };
}

/**
 * Ukloni izravne formatne override-e iz tijela dokumenta prema opcijama.
 * Vraca novi document.xml i brojace za changelog; applied=false znaci da
 * nista nije pronadjeno za uklanjanje (fail-safe, dokument netaknut).
 */
const PARAGRAPH_RE = /<w:p(?:\s[^>]*[^/>])?>[\s\S]*?<\/w:p>/g;

/**
 * Dominantna IZRAVNA velicina runa u odlomcima koje ovaj modul uopce smije dirati.
 *
 * ZASTO POSTOJI: `SIZE_TOLERANCE_HALF_POINTS` brise samo override blizu cilja, pa tijelo koje je
 * za vise od 1,5 pt vece od propisanog nikad nije bilo popravljeno. Izmjereno 2026-08-31 na
 * `grf-diplomski-neuskladjen`: `docDefaults` je vec 24 (12 pt), nijedan stil ne deklarira velicinu,
 * a tijelo nosi izravni `w:sz="28"` (14 pt). Razlika je 4 half-pointa, dakle izvan tolerancije, pa
 * je `font-fixer` javio `already-ok` dok je `format.size.body` i dalje padao.
 *
 * Kriterij je zato promijenjen, a ne prag: brise se ono sto je DOMINANTNO, jer je to po definiciji
 * vrijednost zbog koje provjera pada. Manjinske velicine (potpisi 10 pt, naslovi) ostaju netaknute
 * upravo zato sto nisu dominantne, sto je ista zastita koju je tolerancija htjela dati, samo
 * mjerena umjesto pogodjena.
 *
 * Tezina je DULJINA TEKSTA runa, ne broj pojava, jer analiza dominantnu velicinu mjeri isto tako
 * (`m.body.size`); brojanje pojava bi dalo drugu dominantu na dokumentu s mnogo kratkih runova.
 * Prolazi se kroz ISTI filtar podobnosti kao i samo ciscenje (`shouldSkipParagraph`), inace bi
 * dominanta mogla doci s naslovnice koju ciscenje ionako ne dira.
 */
function dominantDirectRunValue(
  documentXml: string,
  skip: (paragraph: string, offset: number) => boolean,
  read: (run: string, paragraph: string) => string | null,
): string | null {
  const weights = new Map<string, number>();
  /**
   * Tezina teksta koji NEMA izravnu velicinu, dakle nasljedjuje je iz stila.
   *
   * Do 2026-09-03 se takav tekst preskakao, pa se dominanta racunala samo medju runovima koji jos
   * nose `w:sz`. Posljedica je bila da zahvat NIJE fiksna tocka: cim prvi prolaz skine stvarnu
   * dominantu, tijelo prijedje na nasljedjivanje i postane nevidljivo racunu, a jucerasnja
   * MANJINA postane "dominanta" i sljedeci prolaz je obrise.
   *
   * Izmjereno na stvarnom radu (`local-04-zavrsni`, 5767 izravnih velicina): uzastopni prolazi
   * skidali su 2461, 431, 2838, 7 pa 28 runova, dakle pet prolaza do mirovanja, a nakon prvog
   * klika ostajalo je 57 posto izravnih velicina uz changelog koji tvrdi da su uklonjene.
   *
   * Gore od neidempotentnosti: time je propadala i zastita koju ovaj kriterij obecava. Potpis od
   * 10 pt prezivi prvi klik, a na drugi postane dominanta medju preostalima i nestane.
   */
  let inheritedWeight = 0;
  for (const match of documentXml.matchAll(PARAGRAPH_RE)) {
    const paragraph = match[0];
    if (skip(paragraph, match.index ?? 0)) continue;
    for (const run of paragraph.matchAll(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g)) {
      const text = [...run[0].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((t) => t[1]).join('');
      const weight = text.trim().length;
      if (!weight) continue;
      const value = read(run[0], paragraph);
      if (value === null) {
        inheritedWeight += weight;
        continue;
      }
      weights.set(value, (weights.get(value) ?? 0) + weight);
    }
  }
  let best: string | null = null;
  let bestWeight = 0;
  for (const [value, weight] of weights) {
    if (weight > bestWeight) {
      best = value;
      bestWeight = weight;
    }
  }
  // Dominanta mora nadjacati i NASLIJEDJENI tekst, ne samo ostale izravne velicine. Bez toga je
  // "dominantno" samo "najcesce medju preostalima", sto je nakon prvog prolaza uvijek netko.
  return bestWeight > inheritedWeight ? best : null;
}

/**
 * Svojstvo runa koje popravak mjeri: velicina (`w:sz`, half-pointi) ili latinicni font (`w:ascii`).
 * Radi nad runom i nad `w:rPr` blokom stila ili `docDefaults`; `null` znaci da svojstvo nije zapisano.
 *
 * Referenca na temu nema doslovno ime u ovom dijelu paketa, pa se vraca kao `theme:<ime>`: pozivatelj
 * je mora tretirati kao NEPOZNATU vrijednost, ne kao ime fonta.
 */
export function readRunProperty(xml: string, property: 'size' | 'font'): string | null {
  if (property === 'size') return /<w:sz\b[^>]*w:val="(\d+)"/.exec(xml)?.[1] ?? null;
  const rFonts = /<w:rFonts\b[^>]*>/.exec(xml)?.[0];
  if (!rFonts) return null;
  const ascii = /w:ascii="([^"]*)"/.exec(rFonts)?.[1];
  const latin = ascii || /w:hAnsi="([^"]*)"/.exec(rFonts)?.[1];
  if (latin) return latin;
  const theme = /w:asciiTheme="([^"]*)"/.exec(rFonts)?.[1] || /w:hAnsiTheme="([^"]*)"/.exec(rFonts)?.[1];
  return theme ? `theme:${theme}` : null;
}

function dominantDirectRunSize(documentXml: string, skip: (paragraph: string, offset: number) => boolean): number | null {
  const value = dominantDirectRunValue(documentXml, skip, (run) => readRunProperty(run, 'size'));
  return value === null ? null : Number(value);
}

/**
 * Podobnost odlomka, izdvojena da je PREDPROLAZ (dominantna velicina), mjerenje zatecene vrijednosti
 * i samo ciscenje NE mogu racunati razlicito. Dva mjesta koja isto pravilo pisu dvaput su u ovom
 * repozitoriju vec proizvela tihi raskorak (golden naspram panela), pa ovdje postoji jedan izvor.
 */
/**
 * Odlomak okvira fiksne visine (`w:framePr` s `w:hRule="exact"`): kao tekstualni okvir, svaka
 * promjena proreda, razmaka ili velicine ga prelije i odreze. Vidi `fixed-box-guard.ts`, koji
 * istim odlomcima cuva zatecene vrijednosti kad se mijenja stil.
 */
function inFixedFrame(paragraph: string): boolean {
  const pPr = /^<w:p\b[^>]*>\s*(<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>)/.exec(paragraph)?.[1] ?? '';
  return /<w:framePr\b[^>]*\bw:hRule="exact"/.test(pPr);
}

function paragraphSkipper(
  documentXml: string,
  allowedStyleId: string | readonly string[] | undefined,
): (paragraph: string, offset: number) => boolean {
  const txbx = balancedRanges(documentXml, 'w:txbxContent');
  // Wordove ugradjene naslovnice i strukturirane kontrole (w:sdt) drze
  // namjerno dizajniranu tipografiju u odlomcima BEZ pStyle-a; da ih se cisti
  // kao tijelo, splostila bi se najvidljivija stranica rada. Preskacu se cijeli.
  const sdt = balancedRanges(documentXml, 'w:sdt');
  const floating = floatingLayoutRanges(documentXml);
  return (paragraph: string, offset: number): boolean => {
    if (insideRanges(offset, txbx)) return true; // tekstualni okvir
    if (insideFloatingLayout(offset, floating)) return true; // zona plutajucih okvira (floating-layout-zone.ts)
    if (insideRanges(offset, sdt)) return true; // sdt (naslovnica/kontrola)
    if (paragraph.includes('<w:txbxContent')) return true;
    if (inFixedFrame(paragraph)) return true; // okvir fiksne visine
    const open = (paragraph.match(/<w:sdt\b/g) || []).length;
    const close = (paragraph.match(/<\/w:sdt>/g) || []).length;
    if (open !== close) return true;
    return hasNonTargetStyle(maskProtectedBlocks(paragraph).masked, allowedStyleId ?? 'Normal');
  };
}

/**
 * Zatecena DOMINANTNA izravna vrijednost tijela (velicina u half-pointima ili font), mjerena istim
 * filtrom podobnosti i istom tezinom (duljina teksta) kao duboko ciscenje.
 *
 * `null` znaci da tekst bez izravne vrijednosti pretezi, pa vrijedi stil; pozivatelj tada cita stil.
 * Koristi je popravak da vrijednost koju pravilo vec prihvaca NE dira (vidi `target-constraint.ts`).
 *
 * `inherited` je vrijednost koju tekst bez izravnog svojstva dobiva iz stila. Kad je poznata, takav
 * tekst se pribraja ISTOJ vrijednosti, kao sto analiza mjeri djelotvornu velicinu. Bez toga je
 * tijelo s 14 pt iz stila (30 posto), 14 pt izravno (30 posto) i 11 pt izravno (40 posto) mjereno
 * kao 11 pt, pa je popravak pod "12 ili 11" javljao `already-ok` dok analiza mjeri 14 pt
 * (nalaz pregleda PR-a #403, 2026-11-29).
 */
export function dominantBodyRunProperty(
  documentXml: string,
  allowedStyleId: string | readonly string[],
  property: 'size' | 'font',
  inherited: string | null | ((paragraph: string) => string | null) = null,
): string | null {
  return dominantDirectRunValue(documentXml, paragraphSkipper(documentXml, allowedStyleId), (run, paragraph) =>
    readRunProperty(run, property) ?? (typeof inherited === 'function' ? inherited(paragraph) : inherited));
}

export function stripDirectFormatting(documentXml: string, opts: RunLevelOptions): RunLevelResult {
  const txbx = balancedRanges(documentXml, 'w:txbxContent');
  const tables = balancedRanges(documentXml, 'w:tbl');
  // Wordove ugradjene naslovnice i strukturirane kontrole (w:sdt) drze
  // namjerno dizajniranu tipografiju u odlomcima BEZ pStyle-a; da ih se cisti
  // kao tijelo, splostila bi se najvidljivija stranica rada. Preskacu se cijeli.
  const sdt = balancedRanges(documentXml, 'w:sdt');
  // Prazni odlomci i sidra izmedju plutajucih okvira drze okvire na mjestu (vub, 2026-12-09).
  const floating = floatingLayoutRanges(documentXml);
  let paragraphsTouched = 0;
  let runsTouched = 0;

  // Podobnost odlomka: isti izvor kao mjerenje zatecene vrijednosti (`paragraphSkipper`).
  const shouldSkipParagraph = paragraphSkipper(documentXml, opts.allowedStyleId);

  /**
   * Dominantna izravna velicina koja se razlikuje od cilja: dodatna, TOCNA meta brisanja uz
   * postojecu toleranciju. Racuna se samo kad pozivatelj to izricito trazi, pa ostali fixeri
   * (fusnote, prored) rade nepromijenjeno.
   */
  const exactSize = (() => {
    const target = opts.stripFontSizeNearHalfPoints;
    if (!opts.stripDominantBodySize || target === undefined) return undefined;
    const dominant = dominantDirectRunSize(documentXml, shouldSkipParagraph);
    if (dominant === null) return undefined;
    return Math.abs(dominant - target) > SIZE_TOLERANCE_HALF_POINTS ? dominant : undefined;
  })();

  // Isti racun dominante kao za velicinu, bez celija: prored i poravnanje se u njima ne diraju.
  // Vrijednost mora nositi barem dva odlomka: usamljeni uvuceni blok ne moze sam sebi biti tijelo.
  const dominantProp = (read: (paragraph: string) => string | null): string | null => {
    const carriers = new Map<string, Set<number>>();
    let current = 0;
    const dominant = dominantDirectRunValue(
      documentXml,
      (paragraph, offset) => {
        current = offset;
        return insideRanges(offset, tables) || shouldSkipParagraph(paragraph, offset);
      },
      (_run, paragraph) => {
        const value = read(paragraph.replace(/<w:pPrChange\b[\s\S]*?<\/w:pPrChange>/g, ''));
        if (value !== null) carriers.set(value, (carriers.get(value) ?? new Set()).add(current));
        return value;
      },
    );
    return dominant !== null && (carriers.get(dominant)?.size ?? 0) > 1 ? dominant : null;
  };
  const dominantLine = opts.stripLineSpacing ? dominantProp((p) => directAutoLine(p)?.toString() ?? null) : null;
  const bodyProps: DominantParagraphProps = {
    line: dominantLine === null ? null : Number(dominantLine),
    justify: opts.stripLeftJustify ? dominantProp(directJustify) : null,
  };

  // Otvarajuci tag NE smije biti samozatvarajuci (<w:p/> ili <w:p attrs/>):
  // inace bi match progutao sve do </w:p> SLJEDECEG odlomka i obradio dva kao
  // jedan. Zadnji znak prije ">" zato ne smije biti "/".
  const newXml = documentXml.replace(/<w:p(?:\s[^>]*[^/>])?>[\s\S]*?<\/w:p>/g, (paragraph, offset: number) => {
    if (insideRanges(offset, txbx)) return paragraph; // tekstualni okvir: preskoci
    if (insideFloatingLayout(offset, floating)) return paragraph; // zona plutajucih okvira: preskoci
    if (insideRanges(offset, sdt)) return paragraph; // sdt (naslovnica/kontrola): preskoci
    // Odlomak koji SADRZI tekstualni okvir: moze nositi VLASTITE ugnjezdene
    // odlomke (tekstualni okvir NIJE run-razine po shemi), pa bi non-greedy
    // match ovog odlomka vec bio odrezan na krivom mjestu (na UNUTARNJEM
    // </w:p>, ne na stvarnom kraju ovog odlomka) prije nego stignemo ovdje.
    if (paragraph.includes('<w:txbxContent')) return paragraph;
    if (inFixedFrame(paragraph)) return paragraph; // okvir fiksne visine: preskoci
    // RE-16: inline sdt (npr. Zotero/Mendeley citatna kontrola) vise NE preskace
    // cijeli odlomak; maskira se u maskProtectedBlocks nize kao m:oMath, pa se
    // ostatak odlomka ipak cisti. Sigurnosna provjera prije toga: sdt ugnjezden
    // unutar odlomka je po shemi UVIJEK run-razine (ne moze nositi vlastiti
    // ugnjezdeni <w:p>, za razliku od w:txbxContent), pa NEURAVNOTEZEN broj
    // otvorenih/zatvorenih <w:sdt> unutar uhvacenog teksta znaci da je non-greedy
    // match ovog odlomka vec odrezan na krivom mjestu (rub-slucaj, ne stvaran
    // Word/LibreOffice izlaz): takav odlomak ostaje potpuno preskocen.
    const sdtOpen = (paragraph.match(/<w:sdt\b/g) || []).length;
    const sdtClose = (paragraph.match(/<\/w:sdt>/g) || []).length;
    if (sdtOpen !== sdtClose) return paragraph;

    // Formule, track-changes povijest i inline sdt se maskiraju PRIJE svega (i
    // prije pStyle provjere: povijesni pStyle u w:pPrChange ne smije laziti o
    // stilu, niti citatna kontrola koja slucajno sadrzi tekst nalik pStyle-u).
    const { masked, restore } = maskProtectedBlocks(paragraph);
    if (hasNonTargetStyle(masked, opts.allowedStyleId ?? 'Normal')) return paragraph; // stilizirani odlomak: preskoci
    if (opts.requireStyle && !/<w:pStyle\b/.test(masked)) return paragraph;

    // U tablicama se prored i poravnanje NE diraju (jednostruki prored i
    // lijevo poravnanje u celijama su norma); font/velicina prolaze.
    const inTable = insideRanges(offset, tables);
    const withExact: RunLevelOptions =
      exactSize === undefined ? opts : { ...opts, stripFontSizeExactHalfPoints: exactSize };
    const paraOpts: RunLevelOptions = inTable
      ? { ...withExact, stripLineSpacing: false, stripParagraphSpacing: false, stripLeftJustify: false }
      : withExact;

    let out = masked;
    let paragraphChanged = false;

    // Svojstva odlomka (prored, poravnanje) zive u prvom w:pPr bloku.
    out = out.replace(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/, (pPr) => {
      const r = stripParagraphProps(pPr, paraOpts, bodyProps);
      if (r.changed) paragraphChanged = true;
      return r.out;
    });

    // Svojstva runova (font, velicina) zive u w:rPr blokovima.
    out = out.replace(/<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/g, (rPr) => {
      const r = stripRunProps(rPr, paraOpts);
      if (r.changed) {
        runsTouched++;
        paragraphChanged = true;
      }
      return r.out;
    });

    if (!paragraphChanged) return paragraph; // nista dirano: vrati IZVORNI bajt-identican
    paragraphsTouched++;
    return restore(out);
  });

  const applied = paragraphsTouched > 0;
  return { xml: applied ? newXml : documentXml, applied, paragraphsTouched, runsTouched };
}

/**
 * Prekidači zapisani kao ISKLJUČENI (`<w:rtl w:val="0"/>`, `<w:keepNext w:val="false"/>`) ne znače
 * ništa, a Google Docs ih upisuje u svaki run i odlomak. Prije pitanja "je li ovo zaštićeno" se miču.
 */
export function withoutOffToggles(xml: string): string {
  return xml.replace(/<w:(?:(?:rtl|vanish|bidi|keepNext|pageBreakBefore)\b[^>]*w:val="(?:0|false|off)"|vertAlign\b[^>]*w:val="baseline"|position\b[^>]*w:val="0")[^>]*\/>/g, '');
}

/** Polja čiji rezultat stoji usred rečenice. Sadržaj, brojevi stranica, natpisi i popisi literature nisu ovdje. */
const INLINE_FIELD_RE = /^\s*(?:ADDIN\s+(?:ZOTERO_ITEM|CSL_CITATION|EN\.CITE|Mendeley Citation)|CITATION|REF|NOTEREF|HYPERLINK)(?![A-Z])/i;

/** Sva polja odlomka su cijela u njemu i na popisu gore; inače se odlomak ne dira. */
function hasOnlyInlineFields(p: string): boolean {
  if (/<w:ffData\b/.test(p)) return false;
  const open: string[] = [];
  for (const m of p.matchAll(/<w:fldChar\b[^>]*w:fldCharType="(begin|separate|end)"|<w:instrText\b[^>]*>([^<]*)<\/w:instrText>|<w:fldSimple\b[^>]*w:instr="([^"]*)"/g)) {
    if (m[3] !== undefined) { if (!INLINE_FIELD_RE.test(m[3])) return false; }
    else if (m[1] === 'begin') open.push('');
    else if (!open.length) return false;
    else if (m[2] !== undefined) open[open.length - 1] += m[2];
    else if (m[1] === 'end' && !INLINE_FIELD_RE.test(open.pop()!)) return false;
  }
  return !open.length;
}

export interface BodyProse {
  /** Odlomci koje popravak tijela smije mijenjati. */
  ranges: Array<[number, number]>;
  /** Kratke rečenice iza početka teksta; pozivatelj traži dodatni dokaz da prate tijelo. */
  short: Array<[number, number]>;
  /** Tekst tijela koji se preskače zbog strukture (revizije, slike, tuđa polja, tabulatori). */
  blocked: Array<[number, number]>;
}

/** Naslov iza kojeg slijede zapisi literature, a ne rečenice tijela. */
const BIBLIOGRAPHY_HEADING_RE = /^(?:[\dIVX]+\.?\s*)?(?:(?:popis|korišten[ae]|citirana)\s+)*(?:literatur[ae]|bibliografija|bibliography|izvor[ai]|referenc(?:e|es|i)|works cited)(?:\s+(?:i|and)\s+[\p{L} ]+)?\W*$/iu;

/** Natpis, redak izvora, datum, zapis literature i napomena mogu imati točku, a nisu tijelo. */
const SHORT_NOT_BODY_RE = new RegExp([
  '^(?:\\d+[.)]|_|note\\b|napomena|legenda|ključne riječi|keywords)',
  '^(?:shema|graf|grafikon|slika|tablica|crtež|karta|dijagram|prikaz|fotografija|ilustracija|prilog|figure|fig\\.|table|chart|graph|diagram|scheme|map|appendix)\\s*(?:br\\.\\s*)?[\\dIVX]',
  '^(?:izvor|source|izradi|obradi|izrada|obrada|autor|vlastit|preuzeto|prilagođeno|prema:|adapted|retrieved)',
  '^\\p{L}[\\p{L} ]*,\\s*\\d{1,2}\\.',
  '^\\p{L}[\\p{L}\'’ -]*,\\s+\\p{L}[\\p{L}.-]*\\.(?:\\s|,|$)',
  '^\\p{L}[^()]{0,60},[^()]*\\((?:1[5-9]|20)\\d\\d[a-z]?\\)',
  'https?:|\\bdoi\\b|\\bISBN\\b',
].join('|'), 'iu');

/** Cijeli redak podebljan, kosi ili podcrtan je ručni naslov ili istaknuti redak. */
function wholeLineEmphasis(p: string): boolean {
  const runs = (p.match(/<w:r(?:\s[^>]*[^/>])?>[\s\S]*?<\/w:r>/g) ?? []).filter(run => /<w:t\b[^>]*>[^<]*\S/.test(run));
  return ['b', 'i', 'u'].some(tag => runs.length > 0 && runs.every(run => new RegExp(`<w:${tag}(?=[\\s/])(?![^>]*w:val="(?:0|false|off|none)")`).test(run)));
}

/** Lokalni popravak tijela ne mijenja zajedničke stilove. Duge stavke popisa mogu
 * pratiti font teksta. Prored i veličinu nasljeđuju samo u radu koji je sam popis. */
export function bodyProse(xml: string, defaultId: string, includeListText: boolean, bodyStyleId: string | null = null, listStyleId = 'ListParagraph'): BodyProse {
  const ordinary: Array<[number, number]> = [];
  const lists: Array<[number, number]> = [];
  const short: Array<[number, number]> = [];
  const blocked: Array<[number, number]> = [];
  let openFields = 0;
  let bibliography = false;
  const tables = balancedRanges(xml, 'w:tbl');
  const skip = paragraphSkipper(xml, [defaultId, 'BodyText', 'FirstParagraph', 'Tijeloteksta', listStyleId, ...(bodyStyleId ? [bodyStyleId] : [])]);
  for (const range of balancedRanges(xml, 'w:p')) {
    const [start, end] = range;
    const raw = xml.slice(start, end);
    const text = [...raw.matchAll(/<w:t\b[^>]*?>([^<]*)<\/w:t>/g)].map(m => m[1]).join('').trim();
    // Popis literature iz upravitelja citata jedno je polje kroz mnogo odlomaka.
    const insideField = openFields > 0;
    openFields = Math.max(0, openFields + raw.split('w:fldCharType="begin"').length - raw.split('w:fldCharType="end"').length);
    if (ordinary.length && BIBLIOGRAPHY_HEADING_RE.test(text)) bibliography = true;
    if (insideRanges(start, tables) || skip(raw, start) || hasBlockQuoteIndent(raw)) continue;
    // Citatna kontrola u retku ostaje netaknuta (RE-16), a odlomak oko nje je i dalje tijelo.
    const p = withoutOffToggles(replaceControls(raw, () => ''));
    if (/<w:(?:sectPr|outlineLvl|framePr)\b/.test(p) || /<w:jc\b[^>]*w:val="(?:center|right|end)"/.test(p)) continue;
    // Izričit stil osnovnog teksta ili numeracija daju dodatni dokaz za kraće retke.
    const list = /<w:pStyle\b[^>]*w:val="([^"]*)"/.exec(p)?.[1] === listStyleId || /<w:numPr\b/.test(p);
    const bodyStyle = /<w:pStyle\b[^>]*w:val="(?:BodyText|Tijeloteksta)"/.test(p);
    const minimum = includeListText && (list || bodyStyle) ? 35 : 70;
    if (/^(?:sadržaj\s+1|(?:slika|tablica|grafikon|prilog|figure|table)\s*\d|izvor\s*:|https?:)/i.test(text)) continue;
    if (text === text.toUpperCase()) continue;
    const sentence = /[.!?;)"”“»]$/.test(text);
    // Definicija tabulatora u postavkama odlomka nije tabulator u tekstu.
    const inner = p.replace(/<w:tabs>[\s\S]*?<\/w:tabs>/g, '');
    if (/<w:(?:pPrChange|rPrChange|del|ins|moveFrom|moveTo|drawing|pict|object|tab|pageBreakBefore|keepNext)\b|<m:oMath/.test(inner)
      || !hasOnlyInlineFields(p) || (insideField && /<w:(?:fldChar|fldSimple)\b/.test(p))) {
      if (text.length >= minimum && sentence && (!list || includeListText)) blocked.push(range);
    } else if (text.length >= minimum) (list ? lists : ordinary).push(range);
    // Kratak redak je tijelo samo kao izjavna rečenica; pitanja, natpisi i zapisi literature nisu.
    else if (ordinary.length && !list && !bibliography && !insideField && /[.!]["”“»]?$/.test(text) && /\s\S+\s/.test(text)
      && !SHORT_NOT_BODY_RE.test(text) && !wholeLineEmphasis(p)) short.push(range);
  }
  let ranges = ordinary;
  if (lists.length >= 3) {
    if (!ordinary.length) ranges = lists;
    else if (includeListText) ranges = ordinary.concat(lists).sort((a, b) => a[0] - b[0]);
  }
  return { ranges, short, blocked };
}

export function protectedProseRun(source: string): boolean {
  const run = withoutOffToggles(source);
  return !/<w:t\b/.test(run) || /<w:(?:rStyle|vertAlign|sym|vanish|footnoteReference|endnoteReference|rtl|position|fitText)\b/.test(run)
    || [...run.matchAll(/w:(?:ascii|hAnsi)="([^"]*)"/g)].some(m => SYMBOL_FONTS.has(m[1].toLowerCase()));
}

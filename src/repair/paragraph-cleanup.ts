// src/repair/paragraph-cleanup.ts
//
// Popravak za "Prazne odlomci" nalaz (src/analysis/analyze-docx.ts, informativna
// provjera emptyRatio): student cesto razmak izmedju odlomaka pravi visestrukim
// pritiskanjem Enter umjesto postavki odlomka (razmak prije/poslije), pa document.xml
// zavrsi s nizovima od 3, 5, 10 uzastopnih praznih <w:p> cvorova. Ovaj modul kolabira
// svaki takav niz od 2 ili vise UZASTOPNIH, strukturno praznih odlomaka na tocno 1,
// nikad na 0 (jedan prazan odlomak izmedju dva pasusa je legitiman razmak, ne visak).
//
// Semantika je NAMJERNO konzervativna, isti regex-patch pristup kao xml-patch.ts i
// run-level.ts (bez DOM round-trip): odlomak se smije obrisati SAMO ako je dokazano
// da ne nosi nikakvu strukturu, ni vidljivu ni nevidljivu:
// - Preskacu se odlomci unutar tablica (w:tbl), tekstualnih okvira (w:txbxContent)
//   i strukturiranih kontrola (w:sdt), balansirano prema ugnjezdenju (ista logika
//   kao run-level.ts, ovdje namjerno reimplementirana lokalno da ovaj modul ostane
//   potpuno neovisan o run-level.ts, koji je dio zasticenog parser/audit sloja).
// - Odlomak sa stilom (w:pStyle) koji NIJE stil tijela rada se ne dira: naslovi, citati,
//   natpisi, popisi cesto imaju namjerno prazan sadrzaj (npr. naslov bez teksta kao
//   privremeni placeholder) i njihov polozaj u strukturi dokumenta nosi znacenje.
//   Stil tijela se RAZRJESAVA iz dokumenta (`resolveBodyParagraphStyleId`), ne pretpostavlja kao
//   "Normal": u LibreOffice izlazu tijelo ima `BodyText`, pa je doslovna usporedba s "Normal"
//   cinila cijelu tu obitelj dokumenata nedodirljivom i fixer je ondje bio trajni no-op
//   (izmjereno 2026-09-06: 30 od 39 praznih odlomaka nosilo je `BodyText`).
// - Odlomak ciji w:pPr sadrzi ugnjezdeni w:sectPr se NIKAD ne dira: Word sprema prijelom
//   odjeljka upravo tako (u pPr POSLJEDNJEG odlomka svakog ne-zavrsnog odjeljka), pa
//   brisanje takvog odlomka tiho spaja dva odjeljka (gubi velicinu stranice, marginale,
//   zaglavlja tog odjeljka). Zavrsni w:sectPr dokumenta zivi izravno pod w:body, izvan
//   bilo kojeg w:p, pa ga regex za odlomke i ne hvata; posebna zastita mu ne treba.
// - Odlomak koji sadrzi ugradjeni sadrzaj (w:drawing/w:pict/w:object), prijelome
//   (w:br/w:lastRenderedPageBreak), mehaniku polja (w:fldSimple/w:fldChar/w:instrText,
//   npr. PAGE/TOC polja cija cache vrijednost moze izgledati prazno u sirovom XML-u
//   prije Wordovog preracunavanja), reference (w:footnoteReference/w:endnoteReference/
//   w:commentReference) ili oznake (w:bookmarkStart/w:bookmarkEnd) se ne dira: sve su
//   to nevidljive strukture koje "prazan" odlomak samo naizgled cine praznim.
// - Prazninu odredjuje ISKLJUCIVO sadrzaj w:t elemenata: formatiranje na runu (w:rPr)
//   ne sprjecava kvalifikaciju, niti razmaci unutar w:t (xml:space="preserve").
// - Samozatvarajuci odlomci (<w:p/> ili <w:p w:rsidR="00AA"/>, cesti za "goli" Enter
//   bez ikakvih svojstava odlomka) se TAKODJER hvataju i kvalificiraju bezuvjetno (osim
//   provjere zasticene zone): XML konstrukcijom samozatvarajuci tag nema djece, pa ne
//   moze nositi w:pStyle, w:sectPr, ugradjeni/nevidljivi sadrzaj ni w:t tekst; svi
//   gornji cuvari provjeravaju bas takav (nemoguci) djeci sadrzaj i za njih su no-op.
//
// Kad niz kvalificira (duljina >= 2), PRVI odlomak u nizu prezivljava netaknut, a
// preostali se brisu; usamljen kvalificirajuci odlomak (duljina niza 1) se NIKAD ne
// dira. Sve izvan obrisanih raspona ostaje bajt-identicno.
//
// Iznimka (2026-12-31, izmjereno na stvarnim FPZG radovima): niz kojim je student rucno gurnuo dio na
// novu stranicu, i svaki niz prije njega do prethodnog tvrdog prijeloma, ostaje netaknut. Vidi
// `manualPagePushRanges`.

// Nastavak `.ts` je OBAVEZAN: ovaj modul kroz `apply-fixers` ulazi u Edge funkciju `repair-docx`,
// a Deno uvoz bez nastavka odbija. `tsc` to ne vidi (`include: ["src"]` ne pokriva `supabase/`), pa
// bi bez `npm run check:edge` greska izasla tek na deployu.
import { resolveBodyParagraphStyleId } from './xml-patch.ts';
import { floatingLayoutRanges } from './floating-layout-zone.ts';
import { styleFrontResolver } from './fixed-box-guard.ts';

export interface ParagraphCleanupResult {
  xml: string;
  applied: boolean;
  /** Broj obrisanih odlomaka (zbroj visaka preko svih kolabiranih nizova). */
  paragraphsRemoved: number;
  /** Broj nizova duljine >= 2 koji su kolabirani (svaki ostavlja tocno 1 prezivjeli). */
  runsCollapsed: number;
}

/**
 * Rasponi indeksa BALANSIRANIH blokova zadanog taga (podnosi ugnjezdenje).
 * Namjerno lokalna kopija iste logike kao run-level.ts (ne uvozi se odande:
 * run-level.ts je dio zasticenog parser/audit sloja i ne dira se bez golden testa).
 */
function balancedRanges(xml: string, tagName: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const token = new RegExp(`<${tagName}\\b[^>]*?(\\/?)>|</${tagName}>`, 'g');
  let depth = 0;
  let start = -1;
  let m: RegExpExecArray | null;
  while ((m = token.exec(xml)) !== null) {
    // Samozatvarajuci tag nije ni otvaranje ni zatvaranje: prazan blok bez
    // sadrzaja. Da ga se broji kao otvaranje, depth bi se trajno zaglavio.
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
  // Nezatvoren blok (malformiran docx): tretiraj rep dokumenta kao raspon
  // (radije preskoci nego riskiraj).
  if (depth > 0 && start !== -1) ranges.push([start, xml.length]);
  return ranges;
}

function insideRanges(offset: number, ranges: Array<[number, number]>): boolean {
  return ranges.some(([start, end]) => offset >= start && offset < end);
}

/**
 * Nosi li odlomak stil koji NIJE stil tijela rada (takvi nikad ne kvalificiraju kao visak).
 *
 * `bodyStyleId` je STVARNI stil tijela ovog dokumenta, razrijesen iz teksta, a ne pretpostavljeni
 * "Normal". Bez njega je provjera bila doslovna usporedba s "Normal", sto je cijelu obitelj
 * dokumenata pisanih LibreOfficeom cinilo nedodirljivom: ondje tijelo ima `BodyText`, pa je SVAKI
 * prazan odlomak nosio "ne-Normal" stil i fixer je bio trajni no-op.
 *
 * Izmjereno 2026-09-06 na generiranom radu (`fpzg--final--prijediplomski--neuredan.docx`): 39 praznih
 * odlomaka, od toga 30 sa `w:pStyle w:val="BodyText"`. Korisnik je vidio nalaz "Prazni odlomci",
 * dobio ponudjen popravak i nije dobio nista.
 *
 * Isti korijen je repozitorij vec platio kroz laznu tvrdnju popravka o fontu, i rijesio ga upravo
 * `resolveBodyParagraphStyleId`; ovdje se ta razrjesba samo ponovno koristi umjesto da se pogadja.
 */
function hasNonBodyStyle(paragraph: string, bodyStyleId: string | null): boolean {
  const m = paragraph.match(/<w:pStyle\b[^>]*w:val="([^"]*)"/);
  if (!m) return false;
  return m[1] !== 'Normal' && m[1] !== bodyStyleId;
}

/** Elementi cija prisutnost sama po sebi diskvalificira odlomak kao "prazan". */
// `pageBreakBefore` je dodan 2026-07-20 nakon prijave s produkcije: prijelom stranice Word sprema
// i kao SVOJSTVO ODLOMKA (<w:pageBreakBefore/> u w:pPr), ne samo kao <w:br w:type="page"/> u runu.
// Takav odlomak nema vidljiv tekst, pa je prolazio kao "osirotjeli prazan" i bio obrisan, cime je
// nestajao prijelom i DVIJE STRANICE SU SE SPOJILE U JEDNU (spojene naslovnice).
// Dopuna iste klase (2026-07-20): `hasVisibleText` gleda ISKLJUCIVO <w:t>, pa je sve vidljivo sto
// nije tekstualni cvor prolazilo kao "prazno". Konkretno:
//   w:cr    rucni prijelom retka unutar runa (razmak koji je autor namjerno napravio),
//   w:sym   simbolski znak (Wingdings ukras na naslovnici nema w:t),
//   w:ptab  apsolutni tabulator (npr. desno poravnat vodic s tockama),
//   mc:AlternateContent  omotac oblika s rezervnim prikazom (danas ga posredno hvata w:drawing ili
//                        w:pict iznutra, ali jamstvo ne smije ovisiti o obliku rezerve).
// RE-01 (2026-07-25, P0 gubitak sadrzaja): blok-jednadzba (OMML) zivi u SVOM imenskom prostoru
// (m:oMath/m:oMathPara, tekst u <m:t>, ne <w:t>), pa je odlomak ciji je JEDINI sadrzaj jednadzba
// prolazio kao "osirotjeli prazan" i bio trajno obrisan.
// RE-12 (2026-07-25): recenzirani rad (track changes ukljucen). Obrisan tekst zivi u <w:delText>,
// ne <w:t>, pa ga hasVisibleText ne vidi; commentRangeStart/End i moveFrom/ToRangeStart/End su
// samozatvarajuci markeri raspona koji se mogu naci u JEDNOM odlomku dok im par zivi u drugom, pa
// je brisanje jednog ostavljalo nesparen marker (osteceni review markup) ili tiho gubilo reviziju.
// RE-13 (2026-07-25): w:tab (obican tabulator koji aktivira tab-stop s vodicem, npr. potpisna
// linija "Potpis: ......") je isti vizualni slucaj kao w:ptab (vec zasticen), ali nije bio dodan.
const FORBIDDEN_CONTENT =
  /<w:(?:drawing|pict|object|br|cr|sym|ptab|tab|lastRenderedPageBreak|pageBreakBefore|fldSimple|fldChar|instrText|footnoteReference|endnoteReference|commentReference|bookmarkStart|bookmarkEnd|del|delText|ins|moveFromRangeStart|moveFromRangeEnd|moveToRangeStart|moveToRangeEnd|moveFrom|moveTo|commentRangeStart|commentRangeEnd)\b|<mc:AlternateContent\b|<m:oMath(?:Para)?\b/;

/** Ima li odlomkov (prvi) w:pPr blok ugnjezdeni w:sectPr (prijelom odjeljka). */
function hasNestedSectPr(paragraph: string): boolean {
  const pPr = paragraph.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/);
  return !!pPr && /<w:sectPr\b/.test(pPr[0]);
}

// RE-11 (2026-07-25): odlomak bez teksta moze svejedno biti VIDLJIV na stranici preko svojstava
// samog odlomka, ne runova: w:pBdr (rub, npr. potpisna linija "Potpis: ______"), w:shd s bojom
// razlicitom od "auto" (istaknuta traka) i w:numPr (odlomak je stavka popisa, makar prazna).
function hasVisibleParagraphProps(paragraph: string): boolean {
  const pPr = paragraph.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/);
  if (!pPr) return false;
  if (/<w:pBdr\b/.test(pPr[0])) return true;
  if (/<w:numPr\b/.test(pPr[0])) return true;
  const shd = pPr[0].match(/<w:shd\b[^>]*\/?>/);
  if (shd) {
    const fill = shd[0].match(/w:fill="([^"]*)"/);
    if (fill && fill[1].toLowerCase() !== 'auto') return true;
  }
  return false;
}

/** Ima li odlomak ikakav vidljiv tekst (neprazan sadrzaj bilo kojeg w:t elementa). */
function hasVisibleText(paragraph: string): boolean {
  const texts = paragraph.matchAll(/<w:t\b[^>]*\/>|<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g);
  for (const t of texts) {
    const inner = t[1];
    if (inner !== undefined && inner.trim() !== '') return true;
  }
  return false;
}

/** Spoji sav vidljiv tekst odlomka (svi w:t, i kad je naslov razbijen na vise runova); tabulator je razmak. */
function paragraphVisibleText(paragraph: string): string {
  let text = '';
  for (const t of paragraph.matchAll(/<w:tab\b[^>]*\/>|<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)) text += t[1] ?? ' ';
  return text;
}

// Naslov kojim pocinje dio rada ("Uvod", "LITERATURA", "Prilog 1", "2. Razrada"), i kad nije stiliziran.
// Natpis ("Tablica 3.") je tu jer studenti Enterom guraju i tablicu zajedno s natpisom na novu stranicu.
const PART_HEADING_RE =
  /^\s*(?:\d{1,2}[.)]\s*\p{L}|\d{1,2}(?:\.\d{1,2})+[.)]?\s*\p{L}|(?:uvod|zaklju[cč]ak|sa[zž]etak|summary|abstract|sadr[zž]aj|klju[cč]ne rije[cč]i|keywords|literatura|bibliografija|reference|references|izvori|popis|izjava|zahvala|prilo(?:g|zi|ga)|dodat(?:ak|ci|aka)|privit(?:ak|ci)|privici|appendix|appendices)(?!\p{L})|(?:tablica|slika|grafikon|graf|shema)\s+\p{L}?\d)/iu;
const PART_HEADING_MAX_CHARS = 120;
/** "2 Razrada": broj bez tocke vrijedi samo uz veliko slovo i kratak redak bez zavrsnog znaka ("5 ispitanika..." nije naslov). */
const BARE_NUMBER_HEADING_RE = /^\d{1,2}\s+\p{Lu}.*[^.,;:!?]$/u;
const SHORT_LINE_MAX_CHARS = 60;

/** Kratak redak pisan samo velikim slovima ("METODOLOGIJA RADA"). */
function isShortAllCaps(text: string): boolean {
  const plain = text.replace(/&#?\w+;/g, ' ');
  return text.length <= SHORT_LINE_MAX_CHARS && /\p{L}{3}/u.test(plain) && !/\p{Ll}/u.test(plain);
}

/** Od ove duljine niz vise nije razmak medju odlomcima, nego guranje prema dnu stranice. */
const MANUAL_PUSH_MIN_LENGTH = 6;

const PAGE_BREAK_RE = /<w:br\b[^>]*w:type="page"/;
// Sadrzaj koji se vidi iako nema `w:t`: takav odlomak nije praznina.
const VISIBLE_OBJECT_RE = /<w:(?:drawing|pict|object|sym)\b|<mc:AlternateContent\b|<m:oMath/;

/** Dio odlomka ispred prvog vidljivog teksta (cijeli odlomak kad teksta nema). */
function beforeVisibleText(paragraph: string): string {
  const text = paragraph.search(/<w:t(?:\s[^>]*[^/>])?>\s*[^<\s]/);
  return text === -1 ? paragraph : paragraph.slice(0, text);
}

type StyleBreak = (styleId: string | null) => boolean;

/** Pocinje li odlomak novu stranicu svojstvom: izravni zapis (i ugasen, `w:val="0"`) nadjacava stil i njegov `w:basedOn`. */
function hasPageBreakBefore(paragraph: string, styleBreak: StyleBreak): boolean {
  const pPr = (paragraph.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/)?.[0] ?? '').replace(/<w:pPrChange\b[\s\S]*$/, '');
  const direct = pPr.match(/<w:pageBreakBefore\b[^>]*>/)?.[0];
  if (direct) return !/w:val="(?:0|false|off)"/.test(direct);
  return styleBreak(pPr.match(/<w:pStyle\b[^>]*w:val="([^"]*)"/)?.[1] ?? null);
}

/** Zavrsava li odlomak odjeljak iza kojeg sljedeci pocinje na novoj stranici (tip nosi SLJEDECI sectPr). */
function endsPagedSection(documentXml: string, end: number, paragraph: string): boolean {
  if (!hasNestedSectPr(paragraph)) return false;
  const next = documentXml.slice(end).match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/);
  return !next || !/<w:type\b[^>]*w:val="(?:continuous|nextColumn)"/.test(next[0]);
}

/** Jesu li svi runovi s vidljivim tekstom izravno podebljani (naslov bez stila naslova). */
function isAllBold(paragraph: string): boolean {
  const runs = (paragraph.match(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g) ?? []).filter(hasVisibleText);
  return runs.length > 0 && runs.every((r) => /<w:b(?:\s[^>]*)?\/>/.test(r) && !/<w:b\s[^>]*w:val="(?:0|false|off)"/.test(r));
}

/**
 * Izgleda li odlomak kao pocetak dijela ili redak naslovnice: vlastiti stil, sredisnje ili desno
 * poravnanje, sav podebljan, kratak redak velikim slovima, ili poznat naslov dijela. Namjerno siroko:
 * lazno prepoznat pocetak znaci samo visak praznog retka, a propusten znaci dio rada na krivoj stranici.
 */
function looksLikePartStart(paragraph: string, bodyStyleId: string | null): boolean {
  if (hasNonBodyStyle(paragraph, bodyStyleId)) return true;
  if (/<w:jc\b[^>]*w:val="(?:center|right|end)"/.test(paragraph)) return true;
  if (isAllBold(paragraph)) return true;
  const text = paragraphVisibleText(paragraph).trim();
  if (isShortAllCaps(text)) return true;
  if (text.length <= SHORT_LINE_MAX_CHARS && BARE_NUMBER_HEADING_RE.test(text)) return true;
  return text.length <= PART_HEADING_MAX_CHARS && PART_HEADING_RE.test(text);
}

/**
 * Rasponi praznina koje se ne smiju kolabirati jer sluze kao RUCNI PRIJELOM STRANICE.
 *
 * Bez preracunavanja stranica ne zna se sigurno gdje stranica zavrsava, pa odlucuju tragovi u samom
 * dokumentu. Praznina od bar dva odlomka je rucni prijelom kad vrijedi ijedno:
 *   - Word je ondje pri zadnjem spremanju zabiljezio novu stranicu (`w:lastRenderedPageBreak`),
 *   - iza nje pocinje dio rada (`looksLikePartStart`),
 *   - duga je bar `MANUAL_PUSH_MIN_LENGTH`.
 * Zasticeno je i sve PRIJE rucnog prijeloma, do prethodnog tvrdog prijeloma: redak obrisan ranije na
 * istoj stranici povlaci gurnuti dio jednako kao i redak obrisan neposredno ispred njega.
 * Praznina tik ispred tvrdog prijeloma ne gura nista (prijelom ostaje), pa se smije kolabirati.
 */
function manualPagePushRanges(
  documentXml: string,
  matches: readonly ParagraphMatch[],
  bodyStyleId: string | null,
  protectedRanges: Array<[number, number]>,
  styleBreak: StyleBreak,
): Array<[number, number]> {
  const items = matches.map(({ start, end }) => {
    const xml = documentXml.slice(start, end);
    const breakBefore = hasPageBreakBefore(xml, styleBreak);
    return {
      xml,
      breakBefore,
      hardBreak: breakBefore || PAGE_BREAK_RE.test(xml) || endsPagedSection(documentXml, end, xml),
      blank: !hasVisibleText(xml) && !VISIBLE_OBJECT_RE.test(xml) && !insideRanges(start, protectedRanges),
    };
  });
  const isGap = (i: number) => i >= 0 && items[i].blank && !items[i].hardBreak;
  const ranges: Array<[number, number]> = [];
  let pushBelow = false;
  for (let last = items.length - 1; last >= 0; last--) {
    if (items[last].hardBreak) pushBelow = false;
    if (!isGap(last)) continue;
    let first = last;
    while (isGap(first - 1)) first--;
    const next = items[last + 1];
    const length = last - first + 1;
    if (length >= 2 && next) {
      const lead = beforeVisibleText(next.xml);
      const breakFollows = next.breakBefore || PAGE_BREAK_RE.test(lead) || (next.blank && next.hardBreak);
      const wordBreak = [...items.slice(first, last + 1).map((g) => g.xml), lead].some((x) => x.includes('<w:lastRenderedPageBreak'));
      if (!breakFollows && (wordBreak || length >= MANUAL_PUSH_MIN_LENGTH || looksLikePartStart(next.xml, bodyStyleId))) {
        pushBelow = true;
      }
    }
    if (pushBelow) ranges.push([matches[first].start, matches[last].end]);
    last = first;
  }
  return ranges;
}

/**
 * Kvalificira li se odlomak kao "osirotjeli prazan": bez stila, bez prijeloma
 * odjeljka, bez ugradjenog/nevidljivog sadrzaja i bez vidljivog teksta. Poziva
 * se SAMO nad odlomcima koji vec nisu u zasticenoj zoni (tablica/okvir/sdt).
 */
function qualifiesAsOrphanedEmpty(paragraph: string, bodyStyleId: string | null): boolean {
  if (hasNonBodyStyle(paragraph, bodyStyleId)) return false;
  if (hasNestedSectPr(paragraph)) return false;
  if (hasVisibleParagraphProps(paragraph)) return false;
  if (FORBIDDEN_CONTENT.test(paragraph)) return false;
  if (hasVisibleText(paragraph)) return false;
  return true;
}

// Dva oblika odlomka, spojena u JEDAN global regex (alternacija) da poredak matcheva
// ostane dokumentni poredak, sto je uvjet za ispravno grupiranje uzastopnih nizova:
// - PAIRED_SRC: otvarajuci tag NE smije biti samozatvarajuci (<w:p/> ili <w:p attrs/>):
//   inace bi match progutao sve do </w:p> SLJEDECEG odlomka i obradio dva kao jedan.
//   Identican regex kao run-level.ts (namjerno, ista sigurnosna invarijanta, ovdje
//   lokalna kopija).
// - SELF_CLOSING_SRC: hvata bas taj samozatvarajuci oblik koji PAIRED_SRC namjerno
//   iskljucuje. Alternacija prvo proba ovu granu; kod pravog uparenog odlomka
//   (npr. <w:p w:rsidR="00AA">tekst</w:p>) ne moze uspjeti jer atributni dio ne sadrzi
//   "/" neposredno prije zavrsnog ">", pa regex motor ispravno pada na PAIRED_SRC granu.
const SELF_CLOSING_SRC = String.raw`<w:p(?:\s[^>]*)?/>`;
const PAIRED_SRC = String.raw`<w:p(?:\s[^>]*[^/>])?>[\s\S]*?</w:p>`;
const PARAGRAPH_RE = new RegExp(`${SELF_CLOSING_SRC}|${PAIRED_SRC}`, 'g');

interface ParagraphMatch {
  start: number;
  end: number;
  qualifies: boolean;
}

/**
 * Raspon "front mattera" (naslovnice i sve prije prvog pravog naslova), koji se tretira kao
 * zasticena zona. Granica je PRVI odlomak sa stilom NASLOVA RAZINE (`w:pStyle` ciji val sadrzi
 * Heading ili Naslov + ZNAMENKU razine, npr. "Heading1"/"Naslov1"): tijelo rada pocinje naslovom
 * ("Sadrzaj", "Uvod"), a naslovnica ga po definiciji nema. Stil BEZ znamenke (RE-14: "Naslov" =
 * Title, "Podnaslov" = Subtitle) NIJE granica jer takav stil cesto zivi na SAMOJ naslovnici (naslov
 * rada), pa bi ga tretiranje kao granice prerano zavrsilo zonu i ostavilo spacer odlomke ispod njega
 * nezasticenima. Match unutar tablice/sdt (tablicna naslovnica) se preskace: takav "naslov" je dio
 * strukture naslovnice, ne pocetak tijela. Nema naslova -> nema zone (zatecено ponasanje).
 *
 * REZERVA za dokumente BEZ ijednog stila naslova (rad formatiran rucno, sto analiza inace i
 * prijavljuje): ondje granica pada na PRVI prijelom stranice, ali samo ako to podrucje uistinu
 * izgleda kao naslovnica. Uvjeti su namjerno uski, jer prijelom stranice sam po sebi nista ne znaci
 * (u sredini rada ih je puno) i jer je dokumentirano ponasanje da prijelom DIJELI nizove praznih
 * odlomaka:
 *   - podrucje mora sadrzavati bar dva odlomka s vidljivim tekstom (naslovnica ima ustanovu, naslov,
 *     autora; niz samih praznih odlomaka prije prijeloma NIJE naslovnica),
 *   - i ne smije biti dulje od jedne stranice teksta (cap odlomaka), da se ne zastiti pola rada.
 *
 * Konzervativno u smjeru "radije ne diraj": pogresno zasticen odlomak znaci samo visak praznog
 * reda, dok pogresno obrisan trajno mijenja izgled naslovnice.
 */
const FRONT_MATTER_MAX_PARAGRAPHS = 60;
const FRONT_MATTER_MIN_TEXT_PARAGRAPHS = 2;
// Isti kriterij razine kao headingLevel (src/docx/parser.ts): znamenka 1-9 uz negativni lookahead
// (viseznamenkasti "Heading 10" custom stil nije Wordov ugradjeni naslov razine 1).
const FRONT_MATTER_HEADING_RE = /<w:pStyle\b[^>]*w:val="[^"]*(?:Heading|Naslov)\s*[1-9](?![0-9])[^"]*"/gi;

function frontMatterRange(documentXml: string): Array<[number, number]> {
  const skipZones = [...balancedRanges(documentXml, 'w:tbl'), ...balancedRanges(documentXml, 'w:sdt')];
  FRONT_MATTER_HEADING_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = FRONT_MATTER_HEADING_RE.exec(documentXml)) !== null) {
    if (!insideRanges(m.index, skipZones)) return [[0, m.index]];
  }

  const brk = documentXml.match(/<w:pageBreakBefore\b|<w:br\b[^>]*w:type="page"/i);
  if (!brk || brk.index === undefined) return [];
  const head = documentXml.slice(0, brk.index);
  const paragraphs = head.match(new RegExp(`${SELF_CLOSING_SRC}|${PAIRED_SRC}`, 'g')) || [];
  if (paragraphs.length > FRONT_MATTER_MAX_PARAGRAPHS) return [];
  const withText = paragraphs.filter((p) => hasVisibleText(p)).length;
  if (withText < FRONT_MATTER_MIN_TEXT_PARAGRAPHS) return [];
  return [[0, brk.index]];
}

/**
 * Kolabira nizove od 2 ili vise uzastopnih, strukturno praznih odlomaka na tocno 1;
 * nikad na 0. Sve ostalo (ukljucujuci odlomke u tablicama/okvirima/sdt, stilizirane,
 * one s prijelomom odjeljka, poljima, referencama ili vidljivim tekstom) ostaje
 * netaknuto. applied=false znaci da nije bilo sto kolabirati (fail-safe, dokument
 * bajt-identican ulazu).
 */
export function stripOrphanedEmptyParagraphs(
  documentXml: string,
  stylesXml?: string,
): ParagraphCleanupResult {
  // Bez `stylesXml` se ponasa tocno kao prije (samo "Normal" kvalificira): stari pozivi i testovi
  // ostaju netaknuti, a novo ponasanje se dobiva tek kad pozivatelj preda stilove.
  const bodyStyleId = stylesXml ? resolveBodyParagraphStyleId(documentXml, stylesXml) : null;
  const protectedRanges = [
    ...balancedRanges(documentXml, 'w:txbxContent'),
    ...balancedRanges(documentXml, 'w:tbl'),
    ...balancedRanges(documentXml, 'w:sdt'),
    // Naslovnica je jedno od rijetkih mjesta gdje su uzastopni prazni odlomci NAMJERNI: njima se
    // radi okomiti razmak (fakultet gore, naslov u sredini, mentor i datum dolje). Kolabiranje ih
    // je zbijalo u hrpu. Front matter se zato tretira kao zasticena zona (vlasnikova prijava
    // 2026-07-20: "mora vratiti naslovnicu kako je bila").
    ...frontMatterRange(documentXml),
    // Prazni odlomci izmedju plutajucih okvira drze okvire na zasebnim stranicama; brisanje ih
    // preklapa (vub, 2026-12-09: -50 rijeci u PDF-u). Vidi `floating-layout-zone.ts`.
    ...floatingLayoutRanges(documentXml),
  ];

  const matches: ParagraphMatch[] = [];
  let m: RegExpExecArray | null;
  PARAGRAPH_RE.lastIndex = 0;
  while ((m = PARAGRAPH_RE.exec(documentXml)) !== null) {
    const paragraph = m[0];
    const start = m.index;
    const end = start + paragraph.length;
    // Samozatvarajuci match uvijek zavrsava doslovno s "/>"; upareni uvijek s "</w:p>"
    // (dakle "p>", nikad "/>" neposredno prije). Nedvosmisleno razlikuje granu bez
    // ponovnog testiranja cijelog regexa.
    const isSelfClosing = paragraph.endsWith('/>');

    let qualifies = false;
    if (!insideRanges(start, protectedRanges)) {
      if (isSelfClosing) {
        // Samozatvarajuci tag XML konstrukcijom nema djece: ne moze nositi w:pStyle,
        // ugnjezdeni w:sectPr, zabranjeni sadrzaj ni w:t. Jedina provjera koja je uopce
        // primjenjiva je zasticena zona (gore), pa se qualifiesAsOrphanedEmpty ovdje
        // namjerno preskace.
        qualifies = true;
      } else {
        // Odlomak koji SADRZI tekstualni okvir ili sdt (nije unutar jednog, nego ga
        // sam ugnjezduje): unutarnji zatvaraci sijeku non-greedy match pa bi se dio
        // pogresno obradio kao obicno tijelo. Isti guard kao run-level.ts.
        const nestedProtected = paragraph.includes('<w:txbxContent') || paragraph.includes('<w:sdt');
        if (!nestedProtected) qualifies = qualifiesAsOrphanedEmpty(paragraph, bodyStyleId);
      }
    }

    matches.push({ start, end, qualifies });
  }

  const styleFront = stylesXml ? styleFrontResolver(stylesXml) : null;
  const styleBreak: StyleBreak = (styleId) => styleFront?.(styleId).pageBreakBefore === true;
  for (const [start, end] of manualPagePushRanges(documentXml, matches, bodyStyleId, protectedRanges, styleBreak)) {
    for (const match of matches) if (match.start >= start && match.end <= end) match.qualifies = false;
  }

  const toDelete = new Set<number>();
  let paragraphsRemoved = 0;
  let runsCollapsed = 0;

  let i = 0;
  while (i < matches.length) {
    if (!matches[i].qualifies) {
      i++;
      continue;
    }
    let j = i;
    while (j < matches.length && matches[j].qualifies) j++;
    const runLength = j - i;
    if (runLength >= 2) {
      // Prvi u nizu prezivljava; ostatak se brise.
      for (let k = i + 1; k < j; k++) toDelete.add(k);
      paragraphsRemoved += runLength - 1;
      runsCollapsed++;
    }
    i = j;
  }

  if (paragraphsRemoved === 0) {
    return { xml: documentXml, applied: false, paragraphsRemoved: 0, runsCollapsed: 0 };
  }

  let out = '';
  let cursor = 0;
  for (let idx = 0; idx < matches.length; idx++) {
    if (!toDelete.has(idx)) continue;
    const mm = matches[idx];
    out += documentXml.slice(cursor, mm.start);
    cursor = mm.end;
  }
  out += documentXml.slice(cursor);

  return { xml: out, applied: true, paragraphsRemoved, runsCollapsed };
}

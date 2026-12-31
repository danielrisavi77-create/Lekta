import { extractBodyParagraphs } from './typography-structure.ts';
import { anchorTextOfXml, normalizeAnchorText } from '../repair/anchor-text.ts';
import { enumerateAnalysisParagraphs } from '../repair/paragraph-enumeration.ts';
import { hasTocEntryTail, hasTocLeader, matchPageTail } from '../repair/page-tail.ts';
// L1 (DAN-1629): normalizacija i matcher aliasa zive u zajednickoj jezgri, jedan izvor za .docx analizu i jezgru.
import { matchesAlias, normalize, normalizedWithoutLeadingNumber } from '../core/text.ts';
import { normalize as sectionTerm } from '../utils/helpers.ts';
import { isAuthorshipSentence, isAuthorshipStatement, isInlineLabel } from './section-terms.ts';

export type RequiredSectionKind =
  | 'summary-hr'
  | 'abstract'
  | 'keywords-hr'
  | 'keywords-en'
  | 'originality-statement'
  | 'abbreviation-list'
  | 'figure-list'
  | 'table-list'
  | 'appendices';

export type RequiredSectionConfidence = 'high' | 'medium' | 'low';
export type RequiredSectionContentPolicy = 'none' | 'placeholder' | 'verified-statement';

/**
 * Gdje izvor profila trazi dio, kad to nije ispred uvoda. `end`: na kraju rada. `before-references`:
 * izmedju zakljucka i literature, gdje se mjesto ne moze dokazati bez susjeda. Bez zapisa vrijedi uvod.
 */
export const SECTION_PLACES = ['end', 'before-references'] as const;
export type SectionPlace = (typeof SECTION_PLACES)[number];
export type SectionPlaces = Partial<Record<RequiredSectionKind, SectionPlace>>;

export interface RequiredSectionRules {
  place?: SectionPlaces;
  order: RequiredSectionKind[];
  labels: Partial<Record<RequiredSectionKind, string>>;
  aliases?: Partial<Record<RequiredSectionKind, string[]>>;
  headingLevel?: Partial<Record<RequiredSectionKind, number>>;
  numbered?: Partial<Record<RequiredSectionKind, boolean>>;
  styleId?: Partial<Record<RequiredSectionKind, string>>;
  contentPolicy?: Partial<Record<RequiredSectionKind, RequiredSectionContentPolicy>>;
  statementText?: Partial<Record<RequiredSectionKind, string>>;
  placeholderText?: Partial<Record<RequiredSectionKind, string>>;
  addComment?: boolean;
}

export interface RequiredSectionProfileEntry {
  key?: string;
  label: string;
  terms?: string[];
  aliases?: string[];
  required?: boolean;
}

export interface RequiredSectionCandidate {
  id: string;
  kind: RequiredSectionKind;
  label: string;
  aliases: string[];
  confidence: RequiredSectionConfidence;
  present: boolean;
  insertionAnchor?: { paragraphIndex: number; anchorFingerprint: string; anchorText?: string; position: 'before' | 'after' };
  headingLevel: number;
  styleId?: string;
  numbered: boolean;
  contentPolicy: RequiredSectionContentPolicy;
  verifiedStatement?: string;
  evidence: string[];
  warnings: string[];
}

export interface RequiredSectionsStructure {
  version: 1;
  candidates: RequiredSectionCandidate[];
  warnings: string[];
  skipped: Array<{ part: string; paragraphIndex?: number; reason: string }>;
  summary: { required: number; present: number; missing: number; high: number; medium: number; low: number; text: string };
}

interface ParagraphLike { index: number; text: string; headingLevel?: number | null; }
interface ElementLists { lists?: { table?: boolean; figure?: boolean; chart?: boolean } }

const BUILTIN: Record<RequiredSectionKind, { label: string; aliases: string[] }> = {
  'summary-hr': { label: 'Sažetak', aliases: ['sažetak', 'sazetak', 'summary'] },
  abstract: { label: 'Abstract', aliases: ['abstract'] },
  'keywords-hr': { label: 'Ključne riječi', aliases: ['ključne riječi', 'kljucne rijeci', 'ključne rijeci'] },
  'keywords-en': { label: 'Keywords', aliases: ['keywords', 'key words'] },
  'originality-statement': { label: 'Izjava o izvornosti', aliases: ['izjava o izvornosti', 'izjava o akademskoj čestitosti', 'akademska čestitost'] },
  'abbreviation-list': { label: 'Popis kratica', aliases: ['popis kratica', 'list of abbreviations', 'abbreviations'] },
  'figure-list': { label: 'Popis slika', aliases: ['popis slika', 'list of figures', 'figures'] },
  'table-list': { label: 'Popis tablica', aliases: ['popis tablica', 'list of tables', 'tables'] },
  appendices: { label: 'Prilozi', aliases: ['prilozi', 'prilog', 'appendices', 'appendix', 'dodatak', 'dodaci', 'privitak'] },
};

/*
 * `matchesAlias` (od L1 u src/core/text.ts, uvezen gore): JEDINI matcher naslova prema aliasima. Koriste ga i analiza i `missingRequiredSectionLabels`.
 *
 * Postoji jer je prva izvedba "jednog izvora istine" bila neistinita: izraz je bio PREPISAN na dva
 * mjesta, a analiza pomocnu funkciju nikad nije ni zvala. Dva prepisa se onda mogu razici a da to
 * nitko ne primijeti, sto je i bio izvorni kvar.
 *
 * Prima SIROV tekst, jer skidanje numeracije mora vidjeti interpunkciju (vidi
 * `normalizedWithoutLeadingNumber`).
 */

/**
 * Gruba procjena "je li ovo naslov" iz SAMOG TEKSTA, bez XML-a.
 *
 * Zrcali tekstualnu granu `isHeading`, da pozivatelj koji nema XML (generator krsenja) hrani
 * `missingRequiredSectionLabels` istom populacijom kao analiza. Bez toga su dva pozivatelja
 * davala suprotne presude nad istim dokumentom: dugi odlomak koji POCINJE rijecju `Sazetak`
 * analiza ne broji kao naslov, a generator jest.
 */
export function isHeadingLikeText(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length > 0 && trimmed.length < 100 && !/[.!?]$/.test(trimmed);
}

/** Je li `styleId` Wordov stil naslova (`Heading1`, `Naslov2`, ...)? */
export function isHeadingStyleId(styleId: string | undefined): boolean {
  return typeof styleId === 'string' && /^(?:Heading|Naslov)[1-9]$/i.test(styleId.trim());
}

/**
 * SVE TRI grane po kojima analiza odlomak smatra naslovom, izrazene i za pozivatelja bez XML-a.
 *
 * `isHeading` je DISJUNKCIJA: razina naslova, stil naslova, ili tekstualna heuristika. Prva
 * izvedba dijeljene populacije zrcalila je samo trecu granu, pa je tvrdnja "populacija je
 * izjednacena" bila netocna na isti nacin kao ranija tvrdnja "jedan izvor istine".
 *
 * IZMJERENO 2026-08-31 (treci krug pregleda): naslov sa stilom `Heading1`, dug 127 znakova i sa
 * zavrsnom tockom, analiza proglasava naslovom (`present: true`), a tekstualna heuristika ga
 * odbija; generator je isti dokument prijavljivao kao da dio NEDOSTAJE.
 */
export function isHeadingParagraph(input: { text: string; styleId?: string; headingLevel?: number | null }): boolean {
  if (typeof input.headingLevel === 'number' && input.headingLevel >= 1) return true;
  if (isHeadingStyleId(input.styleId)) return true;
  return isHeadingLikeText(input.text);
}

function hash(value: string): string {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) { h ^= value.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `required-${(h >>> 0).toString(16).padStart(8, '0')}`;
}

/** Je li `kind` jedan od dijelova koje umetanje poznaje (provjera sheme profila). */
export function isRequiredSectionKind(kind: string): kind is RequiredSectionKind {
  return Object.hasOwn(BUILTIN, kind);
}

/**
 * Kljuc profila -> vrsta dijela. Kljuc u camelCase obliku ("keywordsEn") se razdvaja prije
 * normalizacije: do 2026-12-09 je postajao "keywordsen", nije se prepoznavao, pa dio nije ulazio ni
 * u redoslijed ni u provjeru (profili pravo-socijalni-rad-*, simet-zavrsni: engleske kljucne
 * rijeci se nikad nisu trazile).
 */
function kindForKey(value: string): RequiredSectionKind | undefined {
  const key = normalize(value.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')).replace(/ /g, '-');
  const aliases: Record<string, RequiredSectionKind> = {
    sazetak: 'summary-hr', summary: 'summary-hr', 'summary-hr': 'summary-hr', abstract: 'abstract',
    'kljucne-rijeci': 'keywords-hr', keywords: 'keywords-en', 'keywords-en': 'keywords-en',
    'izjava-o-izvornosti': 'originality-statement', 'originality-statement': 'originality-statement', 'popis-kratica': 'abbreviation-list', 'abbreviation-list': 'abbreviation-list',
    'popis-slika': 'figure-list', 'figure-list': 'figure-list', 'popis-tablica': 'table-list', 'table-list': 'table-list', prilozi: 'appendices', appendices: 'appendices',
  };
  return aliases[key];
}

function isHeading(xml: string, paragraph: ParagraphLike): boolean {
  // Stil se ovdje cita iz XML-a, ostale dvije grane dijele se s pozivateljima bez XML-a.
  const styleId = xml.match(/<w:pStyle\b[^>]*w:val=["']((?:Heading|Naslov)[1-9])["']/i)?.[1];
  return isHeadingParagraph({ text: paragraph.text, styleId, headingLevel: paragraph.headingLevel ?? null });
}

/*
 * `normalizedWithoutLeadingNumber` (od L1 u src/core/text.ts, uvezen gore):
 * Naslov bez vodece numeracije ("1.", "1.2", "2)", "IV.").
 *
 * DVIJE ISPRAVKE 2026-08-31 (drugi krug pregleda), obje na mojoj prvoj izvedbi:
 *
 * 1. Strip ide nad SIROVIM tekstom, prije `normalize`. `normalize` brise svu interpunkciju, pa su
 *    u prvoj izvedbi `[.]` i `[.)]` bili MRTVI: `2.1 Sazetak` je postajao `2 1 sazetak`, skidalo
 *    se samo `2 `, i ostajalo `1 sazetak`. Viserazinska numeracija je i dalje davala duplikat.
 * 2. Rimska grana trazi VELIKA SLOVA, ne interpunkciju. Bez ikakvog uvjeta `[ivxlcdm]+` pogada
 *    obicne rijeci (`Vidi prilog 3`, `Ili prilozi`, `Civil appendices` proglasavali su `Prilozi`
 *    POSTOJECIM: dio koji nedostaje nikad se ne bi ponudio). Ali zahtjev za interpunkcijom, kako
 *    je stajalo u drugom krugu, bio je REGRESIJA: `I UVOD` i `II PREGLED LITERATURE`, standardni
 *    hrvatski oblik naslova, prestali su se prepoznavati i davali DUPLIKAT.
 *
 *    Razlikovni kriterij je velicina slova: rimski broj u naslovu pise se velikim (`I`, `II`,
 *    `IV`), a obicna rijec nije (`Ili`, `Vidi`, `Cl.`, `Div.`). Zastavica `/i` je zato uklonjena,
 *    cime se uvjet dobiva bez dodatne provjere. Dodani su i oblici koje je pregled nabrojao:
 *    slovna oznaka (`A.`, `B.`) i rijec ispred broja (`Poglavlje 2.`).
 *
 *    PRESTROGO skidanje je sigurniji smjer od preslobodnog: `matchesAlias` provjerava I neskraceni
 *    tekst, pa krivo skidanje moze samo DODATI podudaranje, dok propusteno skidanje ga uklanja.
 *
 * IZMJERENO 2026-08-31, prvi krug: dokument s naslovom `1. SAZETAK` uz propisanu
 * oznaku `Sazetak` normalizira se u `1 sazetak`, sto nije ni jednako `sazetak` ni pocinje s
 * `sazetak `. Dio je time proglasen NEDOSTAJUCIM, a popravak je umetao DUPLIKAT naslova u rad
 * koji ga vec ima. `hasExistingLabel` u fixeru to ne spasava, jer usporedjuje cijeli odlomak
 * doslovno.
 */

function defaultOrder(profile: RequiredSectionProfileEntry[] | undefined): RequiredSectionKind[] {
  const fromProfile = (profile ?? []).filter((x) => x.required !== false).map((x) => kindForKey(x.key ?? x.label)).filter((x): x is RequiredSectionKind => !!x);
  return [...new Set(fromProfile)];
}

function labelAliases(kind: RequiredSectionKind, rules?: RequiredSectionRules, profile?: RequiredSectionProfileEntry): { label: string; aliases: string[] } {
  const base = BUILTIN[kind];
  const label = rules?.labels?.[kind] ?? profile?.label ?? base.label;
  const aliases = [...new Set([...(base.aliases ?? []), ...(profile?.terms ?? []), ...(profile?.aliases ?? []), ...(rules?.aliases?.[kind] ?? []), label])];
  return { label, aliases };
}

/**
 * Gdje je dio u radu: jedini naslov, a bez naslova prvi odlomak s oznakom u istom retku ili recenica izjave.
 * Dva naslova su dvojba; oznaka uz naslov ili na drugom jeziku ("Ključne riječi: ...", "Keywords: ...") nije.
 *
 * Do 2026-12-31 vrijedio je samo naslov, pa je kratka oznaka prolazila slucajno (tekstualna heuristika do
 * 100 znakova bez tocke), a duga nije: umetao se prazan naslov "Ključne riječi" u rad koji ih vec ima,
 * iako je bodovana provjera isti odlomak priznavala. Oznaka u retku se zato trazi samo pod nazivima koje
 * zna i ta provjera (profil), ne pod ugradjenim aliasima: "Prilog: ..." u tekstu nije dio "Prilozi".
 */
function locatePart<T extends { text: string }>(kind: RequiredSectionKind, headings: readonly T[], paragraphs: readonly T[], rules?: RequiredSectionRules, profile?: RequiredSectionProfileEntry): { found?: T; doubt: boolean } {
  const { label, aliases } = labelAliases(kind, rules, profile);
  const normalized = aliases.map(normalize);
  const names = [label, ...(profile?.terms ?? []), ...(profile?.aliases ?? []), ...(rules?.aliases?.[kind] ?? [])].map(sectionTerm);
  const statement = kind === 'originality-statement' && isAuthorshipStatement(names);
  const inline = (p: T): boolean => names.some((name) => isInlineLabel(p.text, name)) || (statement && isAuthorshipSentence(p.text));
  const titles = headings.filter((p) => matchesAlias(p.text, normalized) && !inline(p));
  return titles.length > 1 ? { doubt: true } : { found: titles[0] ?? paragraphs.find(inline), doubt: false };
}

/**
 * Vidljivi tekst odlomka iz njegova XML-a.
 *
 * Sluzi kao DRUGO sidro, uz otisak. Otisak se racuna nad cijelim XML-om odlomka, pa ga promijeni
 * svaki zahvat koji dira oblikovanje, i onda kad odlomak ostane isti: `heading-style-fixer` dodaje
 * `pStyle`, a `final-document-inspector-fixer` brise `w:rsid*` atribute iz svakog dijela paketa.
 *
 * IZMJERENO 2026-08-30: `required-section-fixer` je zbog toga u punom lancu odbijao 7 od 7 puta uz
 * `stale-anchor`, dok je SAM primjenjivao 5 od 7. Tekst oba ta zahvata prezivi, pa je pouzdaniji
 * pokazatelj "je li ovo jos uvijek isti odlomak".
 */
type BodyRange = ReturnType<typeof extractBodyParagraphs>[number];
interface IndexedRange extends BodyRange {
  /** XML odlomka bez okvira koje sidri: tekst koji analiza za taj odlomak cita. */
  ownXml: string;
  /** Stoji li ispred udvojeni okvir: tada starije brojanje istim brojem oznacava drugi odlomak. */
  shifted: boolean;
}

/**
 * `paragraphIndex` iz analize -> raspon odlomka. JEDAN indeksni prostor umjesto dva.
 *
 * `extractBodyParagraphs` vraca SAMO body-level odlomke, dok `paragraphs` iz analize broji SVE
 * `<w:p>`, ukljucujuci celije tablica. Kod je te dvije liste indeksirao istim brojem
 * (`ranges[p.index - 1]`), pa se od PRVE TABLICE nadalje razilaze.
 *
 * IZMJERENO 2026-08-31 (treci krug pregleda) na dokumentu s jednom dvocelijskom tablicom:
 *   extractBodyParagraphs  3 odlomka  ("Naslov rada", "Uvod", "Tijelo rada.")
 *   analiza                5 odlomaka (izmedju njih i "Celija A", "Celija B")
 * Naslov "Uvod" je `ranges[1]`, ali mu je `p.index` 4.
 *
 * Zasto je to tiho: `isHeading` tada gleda XML DRUGOG odlomka, a `findAnchor` racuna otisak i
 * sidreni tekst iz krivog odlomka. Sidro se pritom SAMO-POTVRDJUJE, jer obje strane citaju isti
 * krivi raspon, pa se obvezni naslov umetne na krivo mjesto BEZ ijednog upozorenja. To je umetanje
 * vidljivog teksta u studentov rad, dakle najosjetljivija granica alata.
 *
 * Indeks se izvodi iz same pozicije: raspon nosi `start`, a broji ga zajednicka enumeracija analize i
 * popravka. Do 2026-12-24 su se ovdje brojale SVE oznake `<w:p`, i one iz `mc:Fallback` koje analiza
 * preskace, pa je tekstualni okvir pomicao sidro: "Sazetak" se tiho umetao ispred zahvale umjesto
 * ispred uvoda.
 */
export function rangesByParagraphIndex(documentXml: string, ranges: readonly BodyRange[]): Map<number, IndexedRange> {
  const byStart = new Map(ranges.map((range) => [range.start, range]));
  const byIndex = new Map<number, IndexedRange>();
  enumerateAnalysisParagraphs(documentXml).forEach((paragraph, i) => {
    const range = byStart.get(paragraph.start);
    if (range) byIndex.set(i + 1, { ...range, ownXml: paragraph.ownXml, shifted: paragraph.rawIndex !== i + 1 });
  });
  return byIndex;
}

/**
 * Indeksi odlomaka koji su STAVKE SADRZAJA, rucnog ili Wordova polja. Takav odlomak nije naslov
 * dijela, nije trazeni "Uvod" i nikad nije sidro za umetanje.
 *
 * IZMJERENO 2026-12-09 (audit placenog popravka): na `fpzg--final--prijediplomski--neuredan` i
 * `manual-toc` sidro obveznog dijela bilo je stavka rucnog sadrzaja ("1 uvod 3", "1 uvod 1").
 * Trazenje uvoda uzimalo je PRVI odlomak s rijeci "uvod", a u radu s rucnim sadrzajem to je
 * njegova stavka, ne naslov; zadnja mogucnost u `findAnchor` je zatim potvrdila bas taj odlomak.
 * `required-section-fixer` bi naslov umetnuo usred sadrzaja.
 *
 * Razredi:
 *   - Wordov stil stavke sadrzaja (`TOC1` ... `TOC9`);
 *   - tabulator pa broj stranice (`hasTocEntryTail`; parser emitira `\t` za `<w:tab/>`);
 *   - vodilica od tocaka;
 *   - "Naslov 3" kad isti naslov (bez vodece numeracije) postoji kao zaseban odlomak. To je oblik
 *     nakon sto `croatian-typography-fixer` tabulator pretvori u razmak, pa bez ovoga drugi prolaz
 *     popravka opet sidri na stavku. Naslov koji sam zavrsava brojem ("Agenda 2030") ostaje, jer
 *     u dokumentu nema odlomka "Agenda".
 *
 * Namjerno lokalno u analizi: istu klasu za `heading-style-fixer` drzi zaseban modul popravka
 * (jedan vlasnik po datoteci). Kljuc usporedbe je `normalizedWithoutLeadingNumber`, isti kojim
 * analiza prepoznaje naslove.
 */
export function tocEntryParagraphIndices(paragraphs: readonly ParagraphLike[], xmlOf: (index: number) => string): Set<number> {
  const keys = new Set(paragraphs.map((p) => normalizedWithoutLeadingNumber(p.text)).filter((key) => /\p{L}/u.test(key)));
  const out = new Set<number>();
  for (const paragraph of paragraphs) {
    const text = paragraph.text;
    if (/<w:pStyle\b[^>]*w:val=["']TOC[1-9]["']/i.test(xmlOf(paragraph.index)) || hasTocEntryTail(text) || hasTocLeader(text)) { out.add(paragraph.index); continue; }
    // Odlomak s razinom ili stilom naslova je naslov, ne stavka: "Sažetak" i "Sažetak 3" kao dva
    // naslova moraju ostati DVOJBA (test "pregazena oznaka ne smije ugasiti zastitu ...").
    if (typeof paragraph.headingLevel === 'number' && paragraph.headingLevel >= 1) continue;
    if (/<w:pStyle\b[^>]*w:val=["'](?:Heading|Naslov)[1-9]["']/i.test(xmlOf(paragraph.index))) continue;
    const tail = matchPageTail(text);
    if (tail && keys.has(normalizedWithoutLeadingNumber(tail[1]))) out.add(paragraph.index);
  }
  return out;
}

interface NamedPlace { index: number; position: 'before' | 'after' }

function findAnchor(named: readonly NamedPlace[], paragraphs: ParagraphLike[], byIndex: ReadonlyMap<number, IndexedRange>, tocEntries: ReadonlySet<number>, atEnd: boolean, endsAt?: (range: IndexedRange) => boolean): RequiredSectionCandidate['insertionAnchor'] | undefined {
  /**
   * Sidro ne smije potvrdjivati samo sebe: otisak i tekst citaju se iz XML-a, a mjesto je odabrano po
   * tekstu koji je vidjela ANALIZA. Kad se ta dva teksta razilaze, raspon nije taj odlomak.
   */
  const anchorAt = (paragraph: ParagraphLike | undefined, position: 'before' | 'after') => {
    const range = paragraph && byIndex.get(paragraph.index);
    if (!range) return undefined;
    const anchorText = anchorTextOfXml(range.ownXml);
    if (!anchorText || anchorText !== normalizeAnchorText(paragraph.text)) return undefined;
    return { paragraphIndex: paragraph.index, anchorFingerprint: range.fingerprint, anchorText, position };
  };
  // Imenovano mjesto (susjed po redu profila, pa uvod) mijenja samo drugo imenovano mjesto. Kad nijedno
  // nije dokazano (npr. uvod u content controlu), "prvi sljedeci odlomak" umetnuo bi dio usred uvoda.
  if (named.length) return named.map((place) => anchorAt(paragraphs.find((p) => p.index === place.index), place.position)).find((anchor) => anchor);
  /**
   * Sidro bez teksta se NE proizvodi.
   *
   * Zadnja mogucnost je dosad bila "prvi odlomak od `index` nadalje, inace zadnji u dokumentu", a
   * to je u pravim Wordovim dokumentima cesto PRAZAN odlomak (Word ih ostavlja na kraju). Prazno
   * sidro je po ugovoru neupotrebljivo: `required-section-fixer` i `link-doi-fixer` ga odbijaju,
   * jer bi odgovaralo svakom praznom odlomku. Rezultat je bio da fixer odustane
   * (`unsupported-structure` sam, `stale-anchor` u lancu) na dokumentima s tablicom.
   *
   * IZMJERENO 2026-08-31 na dvije Wordove fixture: sidro `paragraphIndex 11` odnosno `10`, u oba
   * slucaja `anchorText: ""`.
   */
  // Stavka sadrzaja nije sidro ni kao zadnja mogucnost (vidi `tocEntryParagraphIndices`).
  const hasText = (candidate: ParagraphLike): boolean => !tocEntries.has(candidate.index) && anchorAt(candidate, 'before') !== undefined;
  // Zadnja mogucnost postoji samo za priloge: idu na kraj rada, iza zadnjeg odlomka s tekstom. Ostalim je
  // dijelovima do 2026-12-24 sidro bio "zadnji odlomak", pa je "Abstract" u radu bez uvoda isao ispred
  // zadnjeg zapisa literature. Bez imenovanog mjesta ne umece se nista.
  const last = atEnd ? [...paragraphs].reverse().find((p) => hasText(p)) : undefined;
  return last && (!endsAt || endsAt(byIndex.get(last.index)!)) ? anchorAt(last, 'after') : undefined;
}

/**
 * Zavrsava li rad ovim odlomkom. Iza njega ne smije stajati tablica, slika ni content control, jer bi dio
 * usao ispred njih. Iza naslova smije: fixer tada umece na kraj cijelog odjeljka.
 */
function endsBody(documentXml: string, range: IndexedRange): boolean {
  const styleId = range.ownXml.match(/<w:pStyle\b[^>]*w:val=["']([^"']+)["']/i)?.[1];
  return isHeadingParagraph({ text: anchorTextOfXml(range.ownXml), styleId })
    || !/<w:(?:t|tbl|sdt|drawing|pict|object)\b/.test(documentXml.slice(range.end));
}

/** Cijeli tekst naslova uvoda: "Uvod", "1. UVOD", "I. Uvod", "Introduction". "2.1. Uvod" je potpoglavlje. */
const INTRO_TITLE = /^(?:(?:poglavlje|chapter|dio|part) )?(?:(?:\d+|[ivxlcdm]+|[a-z]) )?(?:uvod|introduction)$/;
const CLOSING_TITLE = /^(?:zakljucak|literatura|popis literature|conclusion|references)$/;
const TOC_TITLE = /^(?:sadrzaj|contents|table of contents)$/;
export const NO_PLACE = 'u radu nije prepoznat naslov „Uvod” ni susjedni obvezni dio, pa mjesto umetanja nije sigurno; dodaj ovaj dio ručno';
export const BEFORE_REFERENCES = 'upute fakulteta traže položaj između zaključka i literature, a ondje nije prepoznat susjedni obvezni dio, pa mjesto umetanja nije sigurno; dodaj ovaj dio ručno';
export const MANY_INTROS = 'u radu je više naslova „Uvod”, pa mjesto umetanja nije sigurno; dodaj ovaj dio ručno';

/**
 * Naslov ispred kojeg smiju doci prednji dijelovi rada, ili razlog zasto ga nema.
 *
 * Do 2026-12-24 uvod je bio prvi odlomak s rijeci "uvod" bilo gdje u tekstu: naslov rada "Uvod u
 * politologiju", recenica ili zapis literature. Sada vrijedi samo naslov kojem je to CIJELI tekst.
 * "Uvod u problematiku" dokazuje polozaj: jedini takav naslov prve razine, ispred kojeg iza jedinog
 * "Sadrzaja" stoje najvise vec pronadjeni obvezni dijelovi, a isti tekst ne stoji i na naslovnici.
 */
function introPlace(paragraphs: readonly ParagraphLike[], tocEntries: ReadonlySet<number>, levelOf: (p: ParagraphLike) => number | null, found: ReadonlySet<number>): { index: number } | { reason: string } {
  const body = paragraphs.filter((p) => !tocEntries.has(p.index));
  const titles = body.filter((p) => INTRO_TITLE.test(normalize(p.text)));
  const levels = titles.map((p) => levelOf(p) ?? Infinity);
  const najvisi = titles.filter((_, i) => levels[i] === Math.min(...levels));
  if (najvisi.length === 1) return { index: najvisi[0].index };
  if (najvisi.length > 1) return { reason: MANY_INTROS };
  const contents = body.filter((p) => TOC_TITLE.test(normalizedWithoutLeadingNumber(p.text)));
  if (contents.length !== 1) return { reason: NO_PLACE };
  const first = body.find((p) => p.index > contents[0].index && levelOf(p) !== null && !found.has(p.index));
  const opens = first !== undefined && levelOf(first) === 1 && /^(?:uvod|introduction) /.test(normalizedWithoutLeadingNumber(first.text))
    && body.filter((p) => normalizedWithoutLeadingNumber(p.text) === normalizedWithoutLeadingNumber(first.text)).length === 1;
  return opens ? { index: first.index } : { reason: NO_PLACE };
}

/**
 * Postojeci susjed po REDU PROFILA: prvi pronadjeni dio iza `kind` (umece se ispred njega), inace
 * zadnji pronadjeni dio ispred `kind` (umece se iza njegova odjeljka).
 *
 * Do 2026-12-09 susjed se trazio po POLOZAJU u dokumentu (`existing.find((x) => x > index)`), uz
 * dva izmjerena kvara:
 *   - kad je `index` bio bas naslov sljedeceg dijela, stroga usporedba ga je preskakala i birala
 *     dio iza njega: "Abstract" je zavrsavao ispred "Prilozi", iza "Kljucne rijeci";
 *   - polozaj `after` uz prvi raniji postojeci dio u dokumentu: "Prilozi" su se umetali iza
 *     sazetka, na pocetak rada.
 * Prilozi nemaju susjeda: idu na kraj rada (vidi `findAnchor`).
 *
 * Kad profil dijelovima daje mjesto (`places`), susjed vrijedi samo s istim zapisom i sa svoje strane
 * uvoda (`border`): "Sazetak" s kraja rada ne ide uz prednju izjavu, a ni ispred literature uz "Popis slika".
 */
function orderNeighbor(kind: RequiredSectionKind, order: readonly RequiredSectionKind[], all: ReadonlyMap<RequiredSectionKind, number>, places: SectionPlaces | undefined, border: number | undefined): { index: number; position: 'before' | 'after' } | undefined {
  if (kind === 'appendices') return undefined;
  const at = order.indexOf(kind);
  const found = !places ? all : new Map([...all].filter(([other, index]) => other !== 'appendices' && places[other] === places[kind]
    && (places[kind] ? border !== undefined && index > border : border === undefined || index < border)));
  const later = order.slice(at + 1).map((k) => found.get(k)).find((i): i is number => i !== undefined);
  if (later !== undefined) return { index: later, position: 'before' };
  const earlier = order.slice(0, at).reverse().map((k) => found.get(k)).find((i): i is number => i !== undefined);
  return earlier === undefined ? undefined : { index: earlier, position: 'after' };
}

/**
 * Propisani dijelovi kojih NEMA medju zadanim naslovima.
 *
 * Postoji da bi generator krsenja i analiza koristili ISTU logiku. Do 2026-08-31 je generator imao
 * vlastitu usporedbu (doslovna jednakost cijelog odlomka), pa je os `required-section` prijavljivao
 * i kad dio postoji. Neovisni pregled je nabrojao cetiri smjera razilazenja: nije se filtriralo
 * `required: false`, oznaka se nije mapirala u `kind` (pa su prolazile i oznake koje analiza ne
 * poznaje), zanemarivali su se `terms`/`aliases`, i ignorirala se oznaka pregazena preko
 * `rules.labels`. Rezultat je bila os koja PREKOMJERNO prijavljuje prekrsaj prema putu koji
 * proizvod stvarno izvodi.
 *
 * `paragraphTexts` su svi odlomci, za dio napisan kao oznaka u istom retku; bez njih vrijede samo naslovi.
 * Vraca oznake radi dijagnostike; pozivatelju je obicno dovoljna duljina.
 */
export function missingRequiredSectionLabels(
  headingTexts: readonly string[],
  profileRequiredSections: RequiredSectionProfileEntry[] | undefined,
  rules?: RequiredSectionRules,
  paragraphTexts: readonly string[] = headingTexts,
): string[] {
  const profileMap = new Map<RequiredSectionKind, RequiredSectionProfileEntry>();
  for (const entry of profileRequiredSections ?? []) {
    const kind = kindForKey(entry.key ?? entry.label);
    if (kind && !profileMap.has(kind)) profileMap.set(kind, entry);
  }
  const missing: string[] = [];
  const asParagraphs = (texts: readonly string[]) => texts.map((text) => ({ text }));
  for (const kind of defaultOrder(profileRequiredSections)) {
    const profile = profileMap.get(kind);
    // Ista presuda kao u analizi: dva ili vise naslova NIJE nalaz, nego dvojba.
    if (!locatePart(kind, asParagraphs(headingTexts), asParagraphs(paragraphTexts), rules, profile).found) missing.push(labelAliases(kind, rules, profile).label);
  }
  return missing;
}

export function analyzeRequiredSectionsStructure(input: {
  documentXml: string;
  paragraphs: ParagraphLike[];
  profileRequiredSections?: RequiredSectionProfileEntry[];
  rules?: RequiredSectionRules;
  elementStructure?: ElementLists;
  places?: SectionPlaces;
}): RequiredSectionsStructure {
  const ranges = extractBodyParagraphs(input.documentXml);
  const paragraphs = input.paragraphs.filter((p) => Number.isInteger(p.index)).map((p) => ({ ...p, text: String(p.text ?? '') }));
  const profileMap = new Map((input.profileRequiredSections ?? []).map((x) => [kindForKey(x.key ?? x.label) ?? kindForKey(x.label), x]));
  const order = input.rules?.order?.length ? input.rules.order : defaultOrder(input.profileRequiredSections);
  const byIndex = rangesByParagraphIndex(input.documentXml, ranges);
  const tocEntries = tocEntryParagraphIndices(paragraphs, (index) => byIndex.get(index)?.ownXml ?? '');
  const content = paragraphs.filter((p) => !tocEntries.has(p.index));
  const headings = content.filter((p) => isHeading(byIndex.get(p.index)?.ownXml ?? '', p));
  const foundKinds = new Map<RequiredSectionKind, number>();
  const warnings: string[] = [];
  const skipped: RequiredSectionsStructure['skipped'] = [];
  for (const kind of order) {
    const { found, doubt } = locatePart(kind, headings, content, input.rules, profileMap.get(kind));
    if (found) foundKinds.set(kind, found.index);
    else if (doubt) warnings.push(`${BUILTIN[kind].label}: pronađeno je više mogućih naslova`);
  }
  const levelOf = (p: ParagraphLike): number | null => {
    if (typeof p.headingLevel === 'number' && p.headingLevel >= 1) return p.headingLevel;
    const style = byIndex.get(p.index)?.ownXml.match(/<w:pStyle\b[^>]*w:val=["'](?:Heading|Naslov)([1-9])["']/i);
    return style ? Number(style[1]) : null;
  };
  const intro = introPlace(paragraphs, tocEntries, levelOf, new Set(foundKinds.values()));
  // Bez uvoda straznju stranu i dalje dokazuje prvi zakljucak ili literatura.
  const closing = headings.filter((p) => CLOSING_TITLE.test(normalizedWithoutLeadingNumber(p.text)));
  const border = 'index' in intro ? intro.index : closing[0]?.index;
  const candidates: RequiredSectionCandidate[] = [];
  for (const kind of order) {
    const profile = profileMap.get(kind);
    const { label, aliases } = labelAliases(kind, input.rules, profile);
    const existingIndex = foundKinds.get(kind);
    const present = existingIndex !== undefined || (kind === 'figure-list' && input.elementStructure?.lists?.figure === true && headings.some((p) => normalize(p.text).includes('popis slika')))
      || (kind === 'table-list' && input.elementStructure?.lists?.table === true && headings.some((p) => normalize(p.text).includes('popis tablica')));
    const headingLevel = input.rules?.headingLevel?.[kind] ?? 1;
    const styleId = input.rules?.styleId?.[kind];
    const numbered = input.rules?.numbered?.[kind] ?? false;
    const contentPolicy = input.rules?.contentPolicy?.[kind] ?? ((kind === 'originality-statement' && input.rules?.statementText?.[kind]) ? 'verified-statement' : 'none');
    const verifiedStatement = contentPolicy === 'verified-statement' ? input.rules?.statementText?.[kind] : undefined;
    let confidence: RequiredSectionConfidence = present ? 'high' : 'medium';
    let insertionAnchor: RequiredSectionCandidate['insertionAnchor'];
    const evidence: string[] = present ? ['pronađen je jedinstveni naslov, oznaka u istom retku ili postojeća struktura'] : ['dio nije pronađen među body-level naslovima'];
    const candidateWarnings: string[] = [];
    if (!present) {
      const atEnd = kind === 'appendices';
      const place = input.places?.[kind];
      const neighbor = orderNeighbor(kind, order, foundKinds, input.places, border);
      const named: NamedPlace[] = [...(neighbor ? [neighbor] : []), ...(!atEnd && !place && 'index' in intro ? [{ index: intro.index, position: 'before' as const }] : [])];
      insertionAnchor = findAnchor(named, paragraphs, byIndex, tocEntries, atEnd || place === 'end', atEnd ? undefined : (range) => endsBody(input.documentXml, range));
      const noPlace = atEnd || named.length || place === 'end' ? undefined : place ? BEFORE_REFERENCES : 'reason' in intro ? intro.reason : undefined;
      if (!insertionAnchor) { confidence = 'low'; candidateWarnings.push(noPlace ?? 'nije pronađeno sigurno body-level sidro za umetanje'); }
      /**
       * Upozorenje se pise UGRADJENOM oznakom (`BUILTIN[kind].label`), a ovdje je `label`
       * EFEKTIVNA (profil ju smije pregaziti preko `rules.labels`). Kad se razlikuju, zastita od
       * dvosmislenosti nikad ne bi opalila: analiza je nasla dva moguca naslova, a alat bi
       * svejedno predodabrao umetanje treceg. Zato se provjeravaju obje.
       */
      const builtinLabel = BUILTIN[kind].label;
      if (warnings.some((w) => w.startsWith(label) || w.startsWith(builtinLabel))) { confidence = 'low'; insertionAnchor = undefined; candidateWarnings.push('više mogućih sidara'); }
    }
    candidates.push({ id: hash(`${kind}:${label}`), kind, label, aliases, confidence, present, ...(insertionAnchor ? { insertionAnchor } : {}), headingLevel, ...(styleId ? { styleId } : {}), numbered, contentPolicy, ...(verifiedStatement ? { verifiedStatement } : {}), evidence, warnings: candidateWarnings });
  }
  const complex = input.documentXml.match(/<w:(?:txbxContent|customXml)\b/gi)?.length ?? 0;
  if (complex) skipped.push({ part: 'word/document.xml', reason: 'dokument sadrži tekstualne okvire ili customXml strukture; analizirana su samo izravna body-level sidra' });
  const present = candidates.filter((x) => x.present).length;
  const missing = candidates.length - present;
  const high = candidates.filter((x) => x.confidence === 'high').length;
  const medium = candidates.filter((x) => x.confidence === 'medium').length;
  const low = candidates.length - high - medium;
  return { version: 1, candidates, warnings, skipped, summary: { required: candidates.length, present, missing, high, medium, low, text: missing ? `Nedostaju ${candidates.filter((x) => !x.present).map((x) => x.label).join(', ')}.` : 'Svi profilno obvezni dijelovi su pronađeni.' } };
}

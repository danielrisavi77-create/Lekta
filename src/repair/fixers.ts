// src/repair/fixers.ts
//
// Fixer registry iz REPAIR_ENGINE.md sekcije 5, prilagoden regex-patch
// pristupu iz xml-patch.ts umjesto DOM pristupa. Svaki fixer prima trenutne
// XML stringove (document.xml, styles.xml) i vraca nove stringove plus
// citljiv changelog (hrvatski, "2,0 cm -> 2,5 cm", ne sirovi twips).

import {
  patchMargins,
  patchPaperSize,
  patchDefaultFont,
  resolveBodyParagraphStyleId,
  resolveDefaultParagraphStyleId,
  styleRunProperty,
  patchDefaultSpacing,
  patchDefaultParagraphSpacing,
  patchDefaultAlignment,
  patchSectionPageNumbering,
  addFooterReferenceToSection,
  addContentTypeOverride,
  addRelationship,
  nextRelationshipId,
  nextFooterPartName,
  buildFooterPageXml,
  extractFinalSectionGeometry,
  insertSectionBreakBeforeHeading,
  FOOTER_CONTENT_TYPE,
  FOOTER_REL_TYPE,
  type SectionNumberingTarget,
  patchFootnoteTextSpacing,
  patchFooterPageAlignment,
  buildTocFieldXml,
  withUpdateFieldsOnOpen,
  documentHasTocField,
  findParagraphEndAfterMatch,
  patchHeadingFormat,
  clearDirectHeadingAlignment,
  headingStyleAlignment,
  protectedHeadingParagraphs,
  patchHeadingParagraphs,
  ensureHeadingStyles,
  markTocFieldsDirty,
  patchFootnoteTypography,
  patchFootnoteTextLineSpacing,
  dominantFootnoteRunProperty,
  patchForeignStyledFootnotes,
  type HeadingFormatSpec,
  type HeadingParagraphTarget,
  ensureHeadingNumbering,
  type HeadingNumberingOptions,
  patchParagraphStyles,
  patchParagraphTargets,
  type ParagraphStyleFormattingRule,
  type ParagraphFormattingTarget,
  decodeXmlText,
  coverTitleStarts,
} from './xml-patch.ts';
import { upperCaseHeadings } from './heading-case.ts';
import { dominantBodyRunProperty, stripDirectFormatting, type RunLevelResult } from './run-level.ts';
import { resolveTarget } from './target-constraint.ts';
import { stripOrphanedEmptyParagraphs } from './paragraph-cleanup.ts';
import { freezeFixedBoxParagraphs } from './fixed-box-guard.ts';
import { insertChildInSchemaOrder } from './ooxml-child-order.ts';
import { normalize, sectionName } from '../utils/helpers.ts';
import { lostTitlePageText } from '../shared/title-page-carry.ts';
import { hasSpaceBefore, pPrXml, rPrXml, titlePageLineFormats, withAlignment, withSpaceBefore, type TitlePageLineFormat } from './title-page-format.ts';
import { type ElementCaptionFixParams } from './element-caption-fixer.ts';
import { type BibliographyRepairParams } from './bibliography-repair-fixer.ts';
import { type CitationBibliographySyncParams } from './citation-bibliography-sync-fixer.ts';
import { type LegalFootnoteRepairParams } from './legal-footnote-repair-fixer.ts';
import { type FinalDocumentInspectorParams } from './final-document-inspector-fixer.ts';
import { type TableFigureRescueParams } from './table-figure-rescue-fixer.ts';
import { type SectionSurgeryParams } from './section-surgery-fixer.ts';
import { type FieldIntegrityParams } from './field-integrity-fixer.ts';
import { type CroatianTypographyParams } from './croatian-typography-fixer.ts';
import { type ConsistencyFixParams } from './consistency-fixer.ts';
import { type RequiredSectionFixParams } from './required-section-fixer.ts';
import { type LinkDoiFixParams } from './link-doi-fixer.ts';
import { type SubmissionMetadataFixParams } from './submission-metadata-fixer.ts';

export { elementCaptionFixer } from './element-caption-fixer.ts';
export { bibliographyRepairFixer } from './bibliography-repair-fixer.ts';
export { citationBibliographySyncFixer } from './citation-bibliography-sync-fixer.ts';
export { legalFootnoteRepairFixer } from './legal-footnote-repair-fixer.ts';
export { finalDocumentInspectorFixer } from './final-document-inspector-fixer.ts';
export { tableFigureRescueFixer } from './table-figure-rescue-fixer.ts';
export { sectionSurgeryFixer } from './section-surgery-fixer.ts';
export { fieldIntegrityFixer } from './field-integrity-fixer.ts';
export { croatianTypographyFixer } from './croatian-typography-fixer.ts';
export { consistencyFixer } from './consistency-fixer.ts';
export { requiredSectionFixer } from './required-section-fixer.ts';
export { linkDoiFixer } from './link-doi-fixer.ts';
export { submissionMetadataFixer } from './submission-metadata-fixer.ts';

export interface DocxXmlParts {
  documentXml: string;
  stylesXml: string;
  numberingXml?: string;
  /** [Content_Types].xml (K5 footer part flow). Opcionalno: stariji pozivi daju samo doc+styles. */
  contentTypesXml?: string;
  /** word/_rels/document.xml.rels (K5). */
  documentRelsXml?: string;
  /** Novi partovi za dodati u zip (npr. word/footer1.xml). apply-fixers ih pise iz allow-liste. */
  addedParts?: { name: string; content: string }[];
  /** Novi opći XML partovi, primjerice word/comments.xml, kroz strogu allow-listu apply-fixers. */
  addedPackageParts?: { name: string; content: string }[];
  /** SVA imena zip entryja ulaznog docx-a (apply-fixers ih puni). Nuzno da imenovanje novog
   *  footer parta ne kolidira s orphan partom koji postoji u zipu ali NIJE u content-typesu. */
  existingParts?: string[];
  /** word/footnotes.xml, ako docx ima fusnote. Opcionalan: mnogi dokumenti nemaju
   * nijednu fusnotu, tada je dio odsutan iz zipa (isti obrazac kao stylesXml koji
   * je optional u apply-fixers.ts, samo strozi jer footnotes.xml smije potpuno
   * izostati). Postojeci fixeri ga ne diraju, samo ga transparentno prenose kroz
   * spread {...parts, ...}. */
  footnotesXml?: string;
  /** Sve postojece word/footerN.xml i word/headerN.xml datoteke iz zipa, kljucane
   *  punim imenom zip entryja. Popunjava apply-fixers.ts (isti regex kao PAGE
   *  detekcija u analyze-docx.ts). Za razliku od footer-page-fixer (K5) koji DODAJE
   *  nove partove, ovo su POSTOJECI partovi koje fixer smije UREDITI. */
  footerHeaderParts?: Record<string, string>;
  /** Svi tekstualni XML i .rels dijelovi paketa. Binarni dijelovi se ne dekodiraju. */
  packageXmlParts?: Record<string, string>;
  /** Dijelovi paketa koje fixer treba ukloniti iz ZIP-a. */
  removedPackageParts?: string[];
}

// RE-36/41: zasto fixer NIJE primijenjen, da UI moze razlikovati "vec je na cilju" (nema se sto
// popraviti) od "nije bilo moguce" (ciljana struktura/stil ne postoji). Bez ovoga skipped[] izgleda
// isto za uredan rad i za rad koji stvarno treba rucnu izmjenu.
export type FixerNoOpReason = 'already-ok' | 'no-target' | 'invalid-params' | 'unsupported-structure' | 'stale-anchor';

export type { ElementCaptionFixParams };
export type { BibliographyRepairParams };
export type { CitationBibliographySyncParams };
export type { LegalFootnoteRepairParams };
export type { FinalDocumentInspectorParams };
export type { TableFigureRescueParams };
export type { SectionSurgeryParams };
export type { FieldIntegrityParams };
export type { SubmissionMetadataFixParams };
export type { CroatianTypographyParams };
export type { ConsistencyFixParams };
export type { RequiredSectionFixParams };
export type { LinkDoiFixParams };

export interface FixerOutput {
  parts: DocxXmlParts;
  applied: boolean;
  beforeLabel: string;
  afterLabel: string;
  /** Prisutno SAMO kad applied===false; odsutno = razlog nije (jos) klasificiran. */
  reason?: FixerNoOpReason;
  /**
   * T65 krug 3: trazene akcije koje fixer NAMJERNO nije proveo (citljiv hrvatski opis), neovisno o
   * `applied`. Postoji jer afterLabel postoji samo uz applied:true, pa bi zahtjev ciji je ostatak
   * vec na cilju vratio 'already-ok' bez traga o preskocenoj akciji. Odsutno = nista preskoceno.
   * Cisto ADITIVNO polje; danas ga postavlja samo table-figure-rescue-fixer.
   */
  skippedActions?: string[];
}

const NO_OP = (parts: DocxXmlParts, reason?: FixerNoOpReason): FixerOutput => ({ parts, applied: false, beforeLabel: '', afterLabel: '', reason });

/** PatchResult.found: applied:false+found:true znaci "vec na ciljanoj vrijednosti" (backstop
 *  postoji), found:false/prazno znaci da ciljani stil/atribut uopce nije pronadjen (xml-patch.ts
 *  ovo vec racuna za deep-ciscenja backstop; ovdje se isto citanje samo surface-a kao reason). */
function reasonFromPatch(result: { found?: Record<string, boolean> }): FixerNoOpReason {
  return Object.values(result.found ?? {}).some(Boolean) ? 'already-ok' : 'no-target';
}

// === Konverzije jedinica ===
// OOXML koristi twips (1/1440 inca) za marge/format stranice, half-points za
// velicinu fonta, i "twips po redu" gdje 240 = jednostruki prored (lineRule=auto).

function cmToTwips(cm: number): number {
  return Math.round((cm / 2.54) * 1440);
}
// Vrijednost koje u dokumentu NIJE BILO. Popravak je sada smije postaviti, pa se to mora i
// prikazati posteno: "0 pt" bi tvrdilo da je bila nula, a bila je NASLIJEDJENA (iz zadanih
// postavki dokumenta ili predloska), sto je nesto sasvim drugo. Prazan niz je i jedini razlog
// zbog kojeg bi oznake ispale kao NaN.
const UNSET_LABEL = 'nije bilo postavljeno';
const isUnset = (raw: string | undefined): boolean => raw === undefined || raw === '';

function twipsToCmLabel(twips: string): string {
  if (isUnset(twips)) return UNSET_LABEL;
  const n = parseInt(twips, 10);
  return `${(n / 1440 * 2.54).toFixed(2).replace('.', ',')} cm`;
}
function ptToHalfPoints(pt: number): number {
  return Math.round(pt * 2);
}
function halfPointsToPtLabel(hp: string): string {
  if (isUnset(hp)) return UNSET_LABEL;
  const n = parseInt(hp, 10);
  return `${n / 2} pt`;
}
function twentiethsToPtLabel(twentieths: string): string {
  if (isUnset(twentieths)) return UNSET_LABEL;
  const n = parseInt(twentieths, 10);
  return `${n / 20} pt`;
}
function multiplierToTwips(multiplier: number): number {
  return Math.round(multiplier * 240);
}
function twipsToMultiplierLabel(twips: string): string {
  if (isUnset(twips)) return UNSET_LABEL;
  const n = parseInt(twips, 10);
  return `${(n / 240).toFixed(2).replace('.', ',')}x prored`;
}

// Imena strana za margins changelog: bez ovoga korisnik vidi samo vrijednosti
// i ne zna KOJA se margina promijenila.
const MARGIN_SIDE_LABELS: Record<string, string> = {
  'w:top': 'gornja',
  'w:right': 'desna',
  'w:bottom': 'donja',
  'w:left': 'lijeva',
};

function joinMarginLabels(entries: Record<string, string>): string {
  return Object.entries(entries)
    .map(([attr, v]) => `${MARGIN_SIDE_LABELS[attr] ?? attr} ${twipsToCmLabel(v)}`)
    .join(', ');
}

// Feature B (deep): spoji rezultat stilskog patcha s v2 ciscenjem izravnog
// formatiranja (run-level.ts). Deep radi na document.xml, stilski fixeri na
// styles.xml, pa se rezultati ne preklapaju. applied je true cim je BILO STO
// promijenjeno; changelog objasnjava oba dijela.
function combineDeep(base: FixerOutput, parts: DocxXmlParts, deep: RunLevelResult | null): FixerOutput {
  if (!deep || !deep.applied) return base;
  const mergedParts: DocxXmlParts = { ...(base.applied ? base.parts : parts), documentXml: deep.xml };
  const deepNote = `izravno formatiranje uklonjeno u ${deep.paragraphsTouched} odlomaka`;
  if (!base.applied) {
    return {
      parts: mergedParts,
      applied: true,
      beforeLabel: 'Izravno formatiranje u tekstu',
      afterLabel: deepNote,
    };
  }
  return {
    parts: mergedParts,
    applied: true,
    beforeLabel: base.beforeLabel,
    afterLabel: `${base.afterLabel}; ${deepNote}`,
  };
}

/**
 * Promjena stila Normal, stila tijela ili docDefaults ne smije stici do odlomaka u okvirima fiksne
 * velicine (`w:txbxContent`, `w:framePr` s `w:hRule="exact"`): naslovnica se tada prelije i odreze.
 * Vidi `fixed-box-guard.ts`. Vraca dijelove s novim stilovima i dokumentom u kojem takvi odlomci
 * izravno cuvaju zatecene vrijednosti.
 */
function withFixedBoxesFrozen(parts: DocxXmlParts, stylesAfter: string): DocxXmlParts {
  return { ...parts, stylesXml: stylesAfter, documentXml: frozenDocument(parts, stylesAfter) };
}

/** Jedino mjesto zamrzavanja (sidro mutacije u `tests/gate-mutations-repair-poredak.test.ts`). */
function frozenDocument(parts: DocxXmlParts, stylesAfter: string): string {
  return freezeFixedBoxParagraphs(parts.documentXml, parts.stylesXml, stylesAfter).xml;
}

// === Normal stil: provjera nadjacava li cilj (za sigurnost deep ciscenja) ===
// Deep skida run-level font/velicinu tako da run nasljedi iz Normal stila pa
// docDefaults. Ako Normal stil sam definira DRUGACIJI font/velicinu, skidanje
// bi regresiralo run na Normal umjesto na cilj: te slucajeve deep preskace.

/** Run-rPr Normal stila (child od <w:style>, ne pPr>rPr paragraph-mark). */
function normalRunRPr(stylesXml: string): string {
  const styleMatch = stylesXml.match(/<w:style\b[^>]*w:styleId="Normal"[^>]*>[\s\S]*?<\/w:style>/);
  if (!styleMatch) return '';
  const withoutPPr = styleMatch[0].replace(/<w:pPr\b[\s\S]*?<\/w:pPr>/, '');
  const rPr = withoutPPr.match(/<w:rPr\b[\s\S]*?<\/w:rPr>/);
  return rPr ? rPr[0] : '';
}

// Provjeravaju se OBA atributa, jer deep ciscenje s runova skida i w:ascii i w:hAnsi
// (run-level.ts stripRunProps). Kad bi se gledao samo w:ascii, dokument ciji Normal definira samo
// w:hAnsi razlicit od cilja prosao bi kao "bez konflikta", pa bi skidanje override-a vratilo
// hrvatske dijakritike (High-ANSI raspon) na Normalov font umjesto na ciljani.
function normalStyleConflictsFont(stylesXml: string, target: string): boolean {
  const rFonts = normalRunRPr(stylesXml).match(/<w:rFonts\b[^>]*>/);
  if (!rFonts) return false;
  for (const attr of ['w:ascii', 'w:hAnsi']) {
    const m = rFonts[0].match(new RegExp(`${attr}="([^"]*)"`));
    if (m && m[1] !== target) return true;
  }
  return false;
}

function normalStyleConflictsSize(stylesXml: string, targetHalfPoints: number): boolean {
  const m = normalRunRPr(stylesXml).match(/<w:sz\b[^>]*w:val="([^"]*)"/);
  return !!m && Number(m[1]) !== targetHalfPoints;
}

/**
 * Stilovi koje deep ciscenje smije dirati: zadani paragraf stil i, kad postoji, stil kojim je
 * tijelo rada STVARNO oblikovano.
 *
 * Odlomak s bilo kojim drugim `w:pStyle` ostaje netaknut (naslovi, natpisi, citati). Bez stila
 * tijela na popisu deep je preskakao CIJELI odlomak, pa je izravno oblikovanje ostajalo i popravak
 * se vizualno nije vidio, iako je stil bio ispravljen. Izmjereno na izlazu pravog LibreOfficea:
 * 59 odlomaka je zadrzalo `w:line="240"` (jednostruki prored) i nakon popravka na 1,5.
 */
function deepAllowedStyles(stylesXml: string, bodyStyleId: string | null): readonly string[] {
  const defaultStyleId = resolveDefaultParagraphStyleId(stylesXml);
  return bodyStyleId && bodyStyleId !== defaultStyleId ? [defaultStyleId, bodyStyleId] : [defaultStyleId];
}

/**
 * Tolerancija velicine jednaka analizi: `near(dominantSize, x, .1)` u
 * src/scoring/evaluate/formatting.ts. Velicinu koju analiza prihvaca popravak ne smije mijenjati.
 */
const SIZE_MATCH_TOLERANCE_PT = 0.1;

/**
 * Zatecena DJELOTVORNA vrijednost svojstva teksta: tekst bez izravne vrijednosti broji se pod
 * vrijednost stila kojim je oblikovan, pa se zbraja s istom izravnom vrijednoscu (ista podobnost i
 * tezina kao duboko ciscenje). `null` kad nije poznata.
 */
function measureRunProperty(
  xml: string,
  stylesXml: string,
  allowedStyleId: string | readonly string[],
  styleId: string,
  property: 'size' | 'font',
): string | null {
  const defaultId = resolveDefaultParagraphStyleId(stylesXml);
  const known = new Map<string, string | null>();
  for (const id of new Set([defaultId, styleId, ...(typeof allowedStyleId === 'string' ? [allowedStyleId] : allowedStyleId)])) {
    known.set(id, styleRunProperty(stylesXml, id, property));
  }
  return dominantBodyRunProperty(xml, allowedStyleId, property, (p) => {
    const id = /<w:pStyle\b[^>]*w:val="([^"]*)"/.exec(p)?.[1] ?? defaultId;
    return known.get(id) ?? null;
  }) ?? known.get(styleId) ?? null;
}

/**
 * Velicina koju popravak smije upisati kad pravilo dopusta VISE velicina (`[11, 12]`, `[10, 11, 12]`).
 *
 * `undefined` znaci "zatecena velicina pravilo vec zadovoljava, ne diraj". Izvan skupa ide na
 * najblizu dopustenu (14 -> 12, 9 -> 10), ne na prvu. Kad zatecena velicina nije poznata, ostaje
 * dosadasnja vrijednost (`target`), jer bez mjere nema "najblize".
 */
function sizeWithinAllowed(
  target: number | undefined,
  allowed: readonly number[] | undefined,
  measureHalfPoints: () => string | null,
): number | undefined {
  if (target === undefined || !allowed?.length) return target;
  const measured = measureHalfPoints();
  if (measured === null || !/^\d+$/.test(measured)) return target;
  const resolved = resolveTarget(Number(measured) / 2, { kind: 'set', values: allowed }, SIZE_MATCH_TOLERANCE_PT);
  return resolved === null ? undefined : resolved;
}

/**
 * Font koji popravak smije upisati kad pravilo dopusta VISE fontova. `undefined` kad je zateceni font
 * vec na popisu (ista usporedba kao analiza: `normalize(x) === normalize(dominantFont)`). Referenca na
 * temu nije poznato ime, pa tada ostaje dosadasnja vrijednost.
 */
function fontWithinAllowed(
  target: string | undefined,
  allowed: readonly string[] | undefined,
  measureFont: () => string | null,
): string | undefined {
  if (target === undefined || !allowed?.length) return target;
  const measured = measureFont();
  if (measured === null || measured.startsWith('theme:')) return target;
  return allowed.some((font) => normalize(font) === normalize(measured)) ? undefined : target;
}

// === Fixeri ===

export function marginsFixer(
  parts: DocxXmlParts,
  marginsCm: Partial<Record<'top' | 'right' | 'bottom' | 'left', number>>,
  opts: { minimum?: boolean; maximum?: number } = {},
): FixerOutput {
  const twips: Partial<Record<'top' | 'right' | 'bottom' | 'left', number>> = {};
  for (const key of ['top', 'right', 'bottom', 'left'] as const) {
    if (marginsCm[key] !== undefined) twips[key] = cmToTwips(marginsCm[key]!);
  }
  const maximumTwips = opts.minimum && opts.maximum != null ? cmToTwips(opts.maximum) : undefined;
  const result = patchMargins(parts.documentXml, twips, { minimum: opts.minimum === true, maximumTwips, protectCover: true });
  const note = result.skippedFirstSection
    ? { skippedActions: ['Margine kratke prve sekcije nisu mijenjane. Provjeri ih ručno.'] }
    : {};
  if (!result.applied) return { ...NO_OP(parts, reasonFromPatch(result)), ...note };

  return {
    parts: { ...parts, documentXml: result.xml },
    applied: true,
    ...note,
    beforeLabel: `Margine: ${joinMarginLabels(result.before)}`,
    afterLabel: `Margine${result.skippedFirstSection ? ' od 2. sekcije' : ''}: ${joinMarginLabels(result.after)}`,
  };
}

export function paperSizeFixer(parts: DocxXmlParts, sizeCm: { w: number; h: number }): FixerOutput {
  const result = patchPaperSize(parts.documentXml, { w: cmToTwips(sizeCm.w), h: cmToTwips(sizeCm.h) });
  if (!result.applied) return NO_OP(parts, reasonFromPatch(result));

  return {
    parts: { ...parts, documentXml: result.xml },
    applied: true,
    beforeLabel: `Format stranice: ${twipsToCmLabel(result.before['w:w'])} x ${twipsToCmLabel(result.before['w:h'])}`,
    afterLabel: `Format stranice: ${twipsToCmLabel(result.after['w:w'])} x ${twipsToCmLabel(result.after['w:h'])}`,
  };
}

export function fontFixer(
  parts: DocxXmlParts,
  requested: {
    fontName?: string;
    fontSizePt?: number;
    /** Svi fontovi koje pravilo dopusta; zateceni s popisa se ne dira. */
    fontNameAllowed?: readonly string[];
    /** Sve velicine koje pravilo dopusta; zatecena iz skupa se ne dira, ostale idu na najblizu. */
    fontSizeAllowedPt?: readonly number[];
    deep?: boolean;
  },
): FixerOutput {
  // Stil kojim je tijelo STVARNO oblikovano: bez njega popravak upise cilj u docDefaults i u
  // zadani stil, a stil tijela (`BodyText`, `NormalWeb`, `Standardno`) ih nadjaca, pa dokument
  // ostane nepromijenjen dok changelog tvrdi da je font promijenjen.
  const bodyStyleId = resolveBodyParagraphStyleId(parts.documentXml, parts.stylesXml);
  const bodyAllowedStyles = deepAllowedStyles(parts.stylesXml, bodyStyleId);
  const bodyStyle = bodyStyleId ?? resolveDefaultParagraphStyleId(parts.stylesXml);
  const measure = (property: 'size' | 'font') => () =>
    measureRunProperty(parts.documentXml, parts.stylesXml, bodyAllowedStyles, bodyStyle, property);
  // Pravilo s vise dopustenih vrijednosti: ono sto analiza vec prihvaca ostaje netaknuto, i u stilu
  // i u dubokom ciscenju (zato se suzava SAM zahtjev, prije svega ostalog).
  const sizeSet = requested.fontSizeAllowedPt;
  const fontSet = requested.fontNameAllowed;
  const measuredSize = requested.fontSizePt !== undefined && sizeSet?.length ? measure('size')() : null;
  const update = {
    fontName: fontWithinAllowed(requested.fontName, requested.fontNameAllowed, measure('font')),
    fontSizePt: sizeWithinAllowed(requested.fontSizePt, sizeSet, () => measuredSize),
    deep: requested.deep,
  };
  if (
    (requested.fontName !== undefined || requested.fontSizePt !== undefined) &&
    update.fontName === undefined &&
    update.fontSizePt === undefined
  ) {
    return NO_OP(parts, 'already-ok');
  }
  const result = patchDefaultFont(parts.stylesXml, {
    fontName: update.fontName,
    sizeHalfPoints: update.fontSizePt !== undefined ? ptToHalfPoints(update.fontSizePt) : undefined,
  }, bodyStyleId);

  let base: FixerOutput;
  if (!result.applied) {
    base = NO_OP(parts, reasonFromPatch(result));
  } else {
    const beforeParts: string[] = [];
    const afterParts: string[] = [];
    if (result.before.fontName !== undefined) {
      beforeParts.push(`Font: ${result.before.fontName || UNSET_LABEL}`);
      afterParts.push(`Font: ${result.after.fontName}`);
    }
    if (result.before.sizeHalfPoints !== undefined) {
      beforeParts.push(`Veličina: ${halfPointsToPtLabel(result.before.sizeHalfPoints)}`);
      afterParts.push(`Veličina: ${halfPointsToPtLabel(result.after.sizeHalfPoints)}`);
    }
    base = {
      parts: withFixedBoxesFrozen(parts, result.xml),
      applied: true,
      beforeLabel: beforeParts.join(', '),
      afterLabel: afterParts.join(', '),
    };
  }

  // Deep SAMO za svojstva ciji stilski backstop postoji (result.found) I gdje
  // Normal stil NE nadjacava cilj drugom vrijednoscu. Efektivni font/velicina
  // Normal-odlomka dolazi iz Normal stila (ako ga definira) pa tek onda iz
  // docDefaults; da Normal ima drugaciji font, skidanje run-override-a bi run
  // regresiralo na Normal, ne na cilj. Bez backstopa (npr. theme-only docDefaults)
  // isto ne diramo (dokument bi pao na theme/naslijedjeno).
  // Sukob se provjerava nad ISPRAVLJENIM stilovima, ne nad ulaznima: patchDefaultFont sada
  // poravnava i stil Normal s ciljem kad ga on sam definira, pa bi provjera nad ulazom trajno
  // gasila duboko ciscenje na dokumentima koje smo upravo doveli u red.
  const patchedStyles = result.applied ? result.xml : parts.stylesXml;
  const fontOk =
    update.fontName !== undefined &&
    result.found.fontName === true &&
    !normalStyleConflictsFont(patchedStyles, update.fontName);
  const sizeTarget = update.fontSizePt !== undefined ? ptToHalfPoints(update.fontSizePt) : undefined;
  const sizeOk =
    sizeTarget !== undefined &&
    result.found.sizeHalfPoints === true &&
    !normalStyleConflictsSize(patchedStyles, sizeTarget);
  const deepOpts = update.deep
    ? {
        stripFontName: fontOk,
        stripFontSizeNearHalfPoints: sizeOk ? sizeTarget : undefined,
        // Tijelo koje je za vise od tolerancije vece od propisanog inace nikad nije popravljeno:
        // `grf-diplomski-neuskladjen` je imao docDefaults 24 (12 pt) i izravni w:sz 28 (14 pt), pa
        // je `font-fixer` javljao `already-ok` dok je `format.size.body` i dalje padao.
        stripDominantBodySize: sizeOk && !sizeSet?.length,
        stripFontSizeExactHalfPoints: sizeOk && measuredSize ? Number(measuredSize) : undefined,
        keepSize: sizeSet && sizeSet.length > 1
          ? (n: number) => resolveTarget(n / 2, { kind: 'set', values: sizeSet }, SIZE_MATCH_TOLERANCE_PT) === null
          : undefined,
        keepFontNames: fontSet && fontSet.length > 1 ? fontSet.map(normalize) : undefined,
        allowedStyleId: bodyAllowedStyles,
      }
    : null;
  const deep =
    deepOpts && (deepOpts.stripFontName || deepOpts.stripFontSizeNearHalfPoints !== undefined)
      ? stripDirectFormatting(base.parts.documentXml, deepOpts)
      : null;
  return combineDeep(base, parts, deep);
}

export function lineSpacingFixer(parts: DocxXmlParts, multiplier: number, deep = false): FixerOutput {
  const bodyStyleId = resolveBodyParagraphStyleId(parts.documentXml, parts.stylesXml);
  const allowedStyleId = deepAllowedStyles(parts.stylesXml, bodyStyleId);
  const result = patchDefaultSpacing(parts.stylesXml, multiplierToTwips(multiplier), 'auto', bodyStyleId);
  const base: FixerOutput = !result.applied
    ? NO_OP(parts, reasonFromPatch(result))
    : {
        parts: withFixedBoxesFrozen(parts, result.xml),
        applied: true,
        beforeLabel: `Prored: ${twipsToMultiplierLabel(result.before['w:line'])}`,
        afterLabel: `Prored: ${twipsToMultiplierLabel(result.after['w:line'])}`,
      };

  // Backstop uvjet: Normal stil ima w:spacing s w:line (result.found), inace
  // bi skidanje direct proreda vratilo dokument na Word default, ne na cilj.
  const deepResult =
    deep && result.found['w:line'] === true
      ? stripDirectFormatting(base.parts.documentXml, { stripLineSpacing: true, allowedStyleId })
      : null;
  return combineDeep(base, parts, deepResult);
}

const ALIGNMENT_LABELS: Record<string, string> = {
  left: 'lijevo',
  right: 'desno',
  center: 'sredina',
  both: 'obostrano (justify)',
};

export function alignmentFixer(
  parts: DocxXmlParts,
  val: 'left' | 'right' | 'center' | 'both',
  deep = false,
): FixerOutput {
  const bodyStyleId = resolveBodyParagraphStyleId(parts.documentXml, parts.stylesXml);
  const allowedStyleId = deepAllowedStyles(parts.stylesXml, bodyStyleId);
  const result = patchDefaultAlignment(parts.stylesXml, val, bodyStyleId);
  const base: FixerOutput = !result.applied
    ? NO_OP(parts, reasonFromPatch(result))
    : {
        parts: withFixedBoxesFrozen(parts, result.xml),
        applied: true,
        beforeLabel: `Poravnanje: ${ALIGNMENT_LABELS[result.before['w:val']] ?? result.before['w:val']}`,
        afterLabel: `Poravnanje: ${ALIGNMENT_LABELS[result.after['w:val']] ?? result.after['w:val']}`,
      };

  // Deep ima smisla samo kad je cilj obostrano: skida se iskljucivo left/start
  // (Word default), namjerno centriranje/desno ostaje. Backstop uvjet: Normal
  // stil ima w:jc (result.found), inace nema jamstva ciljanog poravnanja.
  const deepResult =
    deep && val === 'both' && result.found['w:val'] === true
      ? stripDirectFormatting(base.parts.documentXml, { stripLeftJustify: true, allowedStyleId })
      : null;
  return combineDeep(base, parts, deepResult);
}

export interface ParagraphRepairOptions {
  deep?: boolean;
  styleRules?: ParagraphStyleFormattingRule[];
  targets?: ParagraphFormattingTarget[];
}

export function paragraphSpacingFixer(parts: DocxXmlParts, deepOrOptions: boolean | ParagraphRepairOptions = false): FixerOutput {
  const options: ParagraphRepairOptions = typeof deepOrOptions === 'boolean' ? { deep: deepOrOptions } : deepOrOptions;
  const result = patchDefaultParagraphSpacing(parts.stylesXml, 0, 0);
  const styleResult = options.styleRules?.length ? patchParagraphStyles(result.xml, options.styleRules) : { xml: result.xml, applied: false };
  const targetResult = options.targets?.length ? patchParagraphTargets(parts.documentXml, options.targets) : { xml: parts.documentXml, applied: false };
  const stylesApplied = result.applied || styleResult.applied;
  const base: FixerOutput = !stylesApplied && !targetResult.applied
    ? NO_OP(parts, reasonFromPatch(result))
    : {
        parts: withFixedBoxesFrozen({ ...parts, documentXml: targetResult.applied ? targetResult.xml : parts.documentXml }, styleResult.xml),
        applied: true,
        beforeLabel: result.applied ? `Razmak prije/poslije: ${twentiethsToPtLabel(result.before['w:before'] ?? '0')} / ${twentiethsToPtLabel(result.before['w:after'] ?? '0')}` : 'Postavke odlomaka',
        afterLabel: options.styleRules?.length || options.targets?.length ? 'Uvlake i kontrola prijeloma stranice usklađeni' : `Razmak prije/poslije: ${twentiethsToPtLabel(result.after['w:before'] ?? '0')} / ${twentiethsToPtLabel(result.after['w:after'] ?? '0')}`,
      };

  // Backstop uvjet: Normal stil ima w:spacing s w:before I w:after (result.found),
  // inace bi skidanje direct razmaka vratilo dokument na Word default, ne na cilj.
  const deepResult =
    options.deep && result.found['w:before'] === true && result.found['w:after'] === true
      ? stripDirectFormatting(base.parts.documentXml, { stripParagraphSpacing: true })
      : null;
  return combineDeep(base, base.parts, deepResult);
}

/**
 * Velika slova naslova. JEDINI fixer koji mijenja AUTOROV TEKST, pa ga UI nikad ne stavlja pod
 * "Popravi sve" nego iskljucivo uz izricitu privolu za tu stavku (requiresConfirmation). Naslov rada na
 * naslovnici i nesiguran naslov ostaju kako su napisani: pravilo o velikim slovima vrijedi za poglavlja.
 */
export function headingCaseFixer(parts: DocxXmlParts, levels: number[]): FixerOutput {
  const res = upperCaseHeadings(parts.documentXml, levels, parts.stylesXml, coverTitleStarts(parts.documentXml, parts.stylesXml));
  if (!res.applied) return NO_OP(parts);
  return {
    parts: { ...parts, documentXml: res.xml },
    applied: true,
    beforeLabel: 'Naslovi: kako ih je autor napisao',
    afterLabel: `Naslovi: velikim slovima (${res.changed} ${res.changed === 1 ? 'naslov' : 'naslova'})`,
  };
}

/** Jedna razina naslova iz profila: sto se za nju ocekuje. */
export interface HeadingLevelTarget extends HeadingFormatSpec { level: number }

/**
 * Oblikovanje naslova po razinama (velicina, podebljano, kurziv, poravnanje slijeva).
 *
 * Popravlja se kroz ugradjene stilove `HeadingN`, jedno po razini, i to ATOMSKI po razini:
 * razina bez odgovarajuceg stila u dokumentu se tiho preskace (nema naslova te razine), a fixer
 * kao cjelina uspije ako je popravio bar jednu razinu. Izravno poravnanje na odlomku nadjacava stil,
 * pa se uz `alignLeft` cisti i ono (`clearDirectHeadingAlignment`).
 *
 * IZVAN OPSEGA (svjesno): velika slova i numeriranje naslova. Oboje mijenja ILI TEKST ILI
 * znacenje: velika slova bi trazila prepisivanje teksta (w:caps mijenja samo prikaz, a provjera
 * cita tekst), a numeriranje bi ubacivalo oznake razina, sto je autorska odluka.
 */
export function headingFormatFixer(parts: DocxXmlParts, targets: HeadingLevelTarget[]): FixerOutput {
  let stylesXml = parts.stylesXml;
  const doneLevels: string[] = [];
  const beforeBits: string[] = [];
  const afterBits: string[] = [];
  let sawFound = false; // barem jedna razina je pronadjena vec na cilju (already-ok signal)

  const guarded = protectedHeadingParagraphs(parts.documentXml, stylesXml);
  const patched = targets.map((target) => {
    // Stil bez ijednog zapisa poravnanja vec je lijevo. Novi zapis bi naslovu rada na naslovnici
    // promijenio "nije zapisano" u "lijevo", sto raspored naslovnice boduje kao odstupanje.
    const t = target.alignLeft && guarded.inheritedCoverLevels.has(target.level) && headingStyleAlignment(stylesXml, target.level) === null ? { ...target, alignLeft: false } : target;
    if (t !== target) sawFound = true;
    const res = patchHeadingFormat(stylesXml, t.level, t);
    if (res.applied) stylesXml = res.xml;
    else if (Object.values(res.found ?? {}).some(Boolean)) sawFound = true;
    return { t, res };
  });
  // Promjena stila ne smije stici do naslovnice ni promijeniti poravnanje izuzetih naslova.
  const frozenXml = freezeFixedBoxParagraphs(parts.documentXml, parts.stylesXml, stylesXml, guarded).xml;
  const direct = clearDirectHeadingAlignment(frozenXml, stylesXml, targets.filter((t) => t.alignLeft).map((t) => t.level));

  for (const { t, res } of patched) {
    const cleared = direct.byLevel.get(t.level) ?? 0;
    if (!res.applied && !cleared) continue;
    doneLevels.push(String(t.level));
    const desc: string[] = [];
    if (res.after['velicina']) desc.push(`${Number(res.after['velicina']) / 2} pt`);
    if (res.after['podebljano']) desc.push('podebljano');
    if (res.after['kurziv']) desc.push('kurziv');
    if (res.after['poravnanje'] || cleared) desc.push('slijeva');
    if (desc.length) afterBits.push(`razina ${t.level}: ${desc.join(', ')}`);
    const wasSize = res.before['velicina'];
    // Bez promjene velicine i isticanja jedini je opis prijasnjeg stanja poravnanje.
    const onlyAlign = !res.after['velicina'] && !res.after['podebljano'] && !res.after['kurziv'];
    const was = wasSize ? `${Number(wasSize) / 2} pt`
      : onlyAlign && (cleared || res.before['poravnanje']) ? `poravnanje ${cleared ? 'izravno na naslovu' : ALIGNMENT_LABELS[res.before['poravnanje']] ?? res.before['poravnanje']}`
        : UNSET_LABEL;
    beforeBits.push(`razina ${t.level}: ${was}`);
  }

  if (!doneLevels.length) return NO_OP(parts, sawFound ? 'already-ok' : 'no-target');
  return {
    parts: { ...parts, stylesXml, documentXml: direct.xml },
    applied: true,
    beforeLabel: `Naslovi (${beforeBits.join('; ')})`,
    afterLabel: `Naslovi (${afterBits.join('; ')})`,
  };
}

export interface HeadingStyleRepairTarget extends HeadingParagraphTarget {
  pageBreakLevel?: boolean;
}

/** Promovira odabrane ručno oblikovane odlomke u ugrađene Heading stilove. */
export function headingStyleFixer(
  parts: DocxXmlParts,
  targets: HeadingStyleRepairTarget[],
  options: { pageBreakLevels?: number[]; numbering?: HeadingNumberingOptions } = {},
): FixerOutput {
  const valid = targets.filter((target) =>
    Number.isInteger(target.paragraphIndex) && target.paragraphIndex >= 1 &&
    Number.isInteger(target.level) && target.level >= 1 && target.level <= 9,
  );
  const paragraphCount = (parts.documentXml.match(/<w:p\b[^>]*>/g) || []).length;
  const unique = [...new Map(valid.map((target) => [target.paragraphIndex, target])).values()];
  const hasDuplicateIndex = unique.length !== valid.length;
  const hasOutOfBoundsIndex = valid.some((target) => target.paragraphIndex > paragraphCount);
  if (!unique.length || !parts.stylesXml || hasDuplicateIndex || hasOutOfBoundsIndex) return NO_OP(parts, 'invalid-params');
  const levels = unique.map((target) => target.level);
  const styles = ensureHeadingStyles(parts.stylesXml, levels, options);
  const numberingEnabled = options.numbering != null;
  const numbering = numberingEnabled && unique.some((target) => target.numbered === true)
    ? ensureHeadingNumbering(parts.numberingXml, options.numbering as HeadingNumberingOptions)
    : { xml: parts.numberingXml, applied: false, numId: null };
  let numberedTargets: HeadingStyleRepairTarget[] = unique;
  if (numberingEnabled) {
    const numId = numbering.numId;
    numberedTargets = unique.map((target) => ({
      ...target,
      numberingManaged: true,
      numberingNumId: numId ?? undefined,
    }));
  }
  const paragraphs = patchHeadingParagraphs(parts.documentXml, numberedTargets);
  // Sve mete u tekstualnim okvirima: nista za popraviti, pa ni stil ni numeracija ne ulaze u paket.
  if (!paragraphs.applied && paragraphs.inTextBox === unique.length) return NO_OP(parts, 'unsupported-structure');
  if (!paragraphs.applied && !styles.applied && !numbering.applied) return NO_OP(parts, 'already-ok');
  const dirty = paragraphs.applied ? markTocFieldsDirty(paragraphs.xml) : { xml: paragraphs.xml, applied: false };
  const changedTargets = paragraphs.changed;
  const removedPrefixes = unique.filter((target) => target.removeManualNumbering).length;
  return {
    parts: {
      ...parts,
      stylesXml: styles.xml,
      documentXml: dirty.xml,
      numberingXml: numbering.xml,
    },
    applied: true,
    beforeLabel: 'Ručno oblikovani odlomci bez Heading stila',
    afterLabel: `${changedTargets} odlomaka pretvoreno u Heading stilove${numbering.applied ? ', dodano višerazinsko numeriranje' : ''}${removedPrefixes ? `, uklonjeno ${removedPrefixes} ručnih brojeva` : ''}${dirty.applied ? ', TOC označen za osvježavanje' : ''}`,
  };
}

export interface TitlePageRepairLine {
  role?: string;
  text: string;
  group?: number;
  style?: {
    font?: string;
    sizePt?: number;
    bold?: boolean;
    italic?: boolean;
    uppercase?: boolean;
    align?: 'left' | 'center' | 'right';
  };
}

export interface TitlePageRepairTarget {
  paragraphCount: number;
  lines: TitlePageRepairLine[];
  ensureTitlePageNoNumber?: boolean;
  marginsCm?: { top?: number; right?: number; bottom?: number; left?: number };
}

function titlePageEscape(value: string): string {
  return value
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function titlePageParagraphRanges(documentXml: string): Array<{ start: number; end: number }> {
  const masked = documentXml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>/g, (match) => ' '.repeat(match.length));
  const tokenRe = /<w:p(?=[\s/>])[^>]*\/?>|<\/w:p\s*>/g;
  const stack: number[] = [];
  const ranges: Array<{ start: number; end: number }> = [];
  let token: RegExpExecArray | null;
  while ((token = tokenRe.exec(masked))) {
    if (/^<\/w:p/.test(token[0])) {
      const start = stack.pop();
      if (start !== undefined) ranges.push({ start, end: token.index + token[0].length });
    } else if (/\/\s*>$/.test(token[0])) {
      ranges.push({ start: token.index, end: token.index + token[0].length });
    } else {
      stack.push(token.index);
    }
  }
  const bodyLevel = (start: number): boolean => {
    const before = masked.slice(0, start);
    const balance = (open: RegExp, close: RegExp) => (before.match(open)?.length ?? 0) - (before.match(close)?.length ?? 0);
    return balance(/<w:tbl\b/g, /<\/w:tbl>/g) <= 0 && balance(/<w:txbxContent\b/g, /<\/w:txbxContent>/g) <= 0 && balance(/<w:sdtContent\b/g, /<\/w:sdtContent>/g) <= 0;
  };
  return ranges.filter((range) => bodyLevel(range.start)).sort((a, b) => a.start - b.start);
}

/** Sto predlozak propisuje, to vrijedi; ostalo ostaje kako je bilo na izvornoj naslovnici. */
function titlePageParagraphXml(line: TitlePageRepairLine, previousGroup: number | undefined, format: TitlePageLineFormat): string {
  const style = line.style ?? {};
  let pPr = style.align ? withAlignment(format.pPr, style.align) : format.pPr;
  if (line.group !== undefined && previousGroup !== undefined && line.group !== previousGroup && !format.blanks.length && !hasSpaceBefore(pPr)) pPr = withSpaceBefore(pPr, 120);
  const runs: Array<{ rPr: string; text: string }> = [];
  format.runs.forEach(({ start, rPr: source }, i) => {
    const rPr = { ...source };
    if (style.font) rPr.rFonts = `<w:rFonts w:ascii="${titlePageEscape(style.font)}" w:hAnsi="${titlePageEscape(style.font)}"/>`;
    if (style.bold) rPr.b = '<w:b/>';
    if (style.italic) rPr.i = '<w:i/>';
    if (style.uppercase) {
      rPr.caps = '<w:caps/>';
      delete rPr.smallCaps;
    }
    if (typeof style.sizePt === 'number') {
      rPr.sz = `<w:sz w:val="${Math.round(style.sizePt * 2)}"/>`;
      delete rPr.szCs;
    }
    const xml = rPrXml(rPr);
    const text = line.text.slice(start, format.runs[i + 1]?.start);
    if (runs.at(-1)?.rPr === xml) runs[runs.length - 1].text += text;
    else runs.push({ rPr: xml, text });
  });
  return `<w:p>${pPrXml(pPr)}${runs.map((run) => `<w:r>${run.rPr}<w:t xml:space="preserve">${titlePageEscape(run.text)}</w:t></w:r>`).join('')}</w:p>`;
}

function patchTitlePageSection(section: string, margins?: TitlePageRepairTarget['marginsCm'], addTitlePg = true): string {
  let out = section;
  if (margins) {
    const twips: Partial<Record<'top' | 'right' | 'bottom' | 'left', number>> = {};
    for (const key of ['top', 'right', 'bottom', 'left'] as const) {
      const value = margins[key];
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10) twips[key] = cmToTwips(value);
    }
    out = patchMargins(section, twips).xml;
  }
  if (!addTitlePg || /<w:titlePg\b/.test(out)) return out;
  // `w:titlePg` ide na mjesto iz CT_SectPr (ispred textDirection, bidi, rtlGutter, docGrid), ne
  // ispred </w:sectPr>: Wordova sekcija gotovo uvijek zavrsava s `w:docGrid`.
  return insertChildInSchemaOrder(out, 'sectPr', '<w:titlePg/>', 'titlePg') ?? out;
}

/** Vidljivi tekst odlomka; tabulator i prijelom retka razdvajaju rijeci. */
function titlePageVisibleText(paragraphXml: string): string {
  return [...paragraphXml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(?:tab|br|cr|noBreakHyphen)\b[^>]*>/g)]
    .map((match) => match[1] === undefined ? ' ' : decodeXmlText(match[1])).join('');
}

/** Kontrolirano regenerira samo prvu stranicu po strukturiranom profilu; postojeci tekst mora ostati. */
export function titlePageFixer(parts: DocxXmlParts, target: TitlePageRepairTarget): FixerOutput {
  if (!parts.documentXml || !Number.isInteger(target?.paragraphCount) || target.paragraphCount < 1 || target.paragraphCount > 80) return NO_OP(parts, 'invalid-params');
  if (!Array.isArray(target.lines) || target.lines.length < 1 || target.lines.length > 40) return NO_OP(parts, 'invalid-params');
  const lines = target.lines.filter((line) => line && typeof line.text === 'string' && line.text.trim());
  if (lines.length !== target.lines.length || lines.some((line) => line.text.length > 1000 || (line.group !== undefined && (!Number.isInteger(line.group) || line.group < 0 || line.group > 100)))) return NO_OP(parts, 'invalid-params');
  const ranges = titlePageParagraphRanges(parts.documentXml);
  const texts = lines.map((line) => line.text);
  const pageBreak = /<w:br\b[^>]*\bw:type="page"[^>]*\/>/;
  const sectionBreak = /<w:sectPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:sectPr>)/;
  function withBoundary(paragraph: string, lastParagraph: string): string {
    let line = paragraph;
    const section = lastParagraph.match(sectionBreak)?.[0];
    if (section) {
      // Prijelom pripada svojstvima posljednjeg odlomka naslovnice, ispred teksta.
      line = line.includes('</w:pPr>')
        ? line.replace('</w:pPr>', () => section + '</w:pPr>')
        : line.replace('<w:p>', () => '<w:p><w:pPr>' + section + '</w:pPr>');
    }
    const br = lastParagraph.match(pageBreak)?.[0];
    return br ? line.replace('</w:p>', () => '<w:r>' + br + '</w:r></w:p>') : line;
  }
  function compose(source: readonly string[]): string[] {
    const formats = titlePageLineFormats(source, parts.stylesXml, texts);
    const out: string[] = [];
    let previousGroup: number | undefined;
    lines.forEach((line, i) => {
      out.push(...formats.lines[i].blanks, titlePageParagraphXml(line, previousGroup, formats.lines[i]));
      previousGroup = line.group;
    });
    const last = source[source.length - 1];
    // Iza prijeloma stranice prazni retci nemaju ucinka; bez njega drze razmak do tijela rada.
    if (!sectionBreak.test(last) && !pageBreak.test(last)) return [...out, ...formats.tail];
    out.push(withBoundary(out.pop()!, last));
    return out;
  }
  // Broj redaka nakon popravka može biti i veći i manji od izvornog broja
  // odlomaka. Stari zahtjev ne smije duplicirati retke ni zahvatiti Uvod.
  const current: string[] = [];
  for (let i = 0, found = 0; i < ranges.length && found < lines.length; i += 1) {
    const xml = parts.documentXml.slice(ranges[i].start, ranges[i].end);
    const text = titlePageVisibleText(xml).trim();
    if (text && text !== texts[found].trim()) break;
    current.push(xml);
    if (text) found += 1;
    if (found === lines.length && current.length !== target.paragraphCount && compose(current).join('') === current.join('')) return NO_OP(parts, 'already-ok');
  }
  if (ranges.length < target.paragraphCount) return NO_OP(parts, 'invalid-params');
  const selected = ranges.slice(0, target.paragraphCount);
  const selectedXml = selected.map((range) => parts.documentXml.slice(range.start, range.end));
  if (selectedXml.some((xml, index) => /<w:(?:drawing|pict|object|fldSimple|instrText|sdt|ins|del|sym|footnoteReference|endnoteReference|commentReference)\b|<m:t\b/.test(xml) || (index < selectedXml.length - 1 && (sectionBreak.test(xml) || pageBreak.test(xml))))) return NO_OP(parts, 'unsupported-structure');
  if (selectedXml.some((xml) => /<w:(?:tbl|txbxContent|sectPrChange|pPrChange)\b/.test(xml))) return NO_OP(parts, 'unsupported-structure');

  // Tekst koji novi retci ne nose bio bi izbrisan, pa se naslovnica tada ne dira.
  if (lostTitlePageText(selectedXml.map(titlePageVisibleText), texts).length) return NO_OP(parts, 'unsupported-structure');

  const generated = compose(selectedXml);
  const lastSelected = selectedXml[selectedXml.length - 1];
  const lastSectPr = sectionBreak.test(lastSelected);
  if (generated.length > selected.length) {
    generated.splice(selected.length - 1, generated.length, generated.slice(selected.length - 1).join(''));
  }
  let xml = parts.documentXml;
  for (let i = selected.length - 1; i >= 0; i -= 1) xml = `${xml.slice(0, selected[i].start)}${i < generated.length ? generated[i] : ''}${xml.slice(selected[i].end)}`;
  // Bez zasebnog prijeloma rubovi pripadaju i tijelu rada. titlePg ih ne razdvaja.
  const titleMargins = lastSectPr ? target.marginsCm : undefined;
  if (target.ensureTitlePageNoNumber !== false || titleMargins) {
    let seen = false;
    xml = xml.replace(/<w:sectPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:sectPr>)/g, (section) => {
      if (seen) return section;
      seen = true;
      return patchTitlePageSection(section, titleMargins, target.ensureTitlePageNoNumber !== false);
    });
  }
  if (xml === parts.documentXml) return NO_OP(parts, 'already-ok');
  return {
    parts: { ...parts, documentXml: xml },
    applied: true,
    beforeLabel: 'Postojeći sadržaj naslovnice',
    afterLabel: `${lines.length} elemenata naslovnice složeno prema službenom profilu, naslovnica bez broja stranice`,
  };
}

/**
 * Font i velicina teksta fusnota. Razmak fusnota rjesava footnoteSpacingFixer; ovo je drugi dio
 * iste provjere ("Oblikovanje fusnota"), koji do sada nije imao popravak.
 */
export function footnoteTypographyFixer(
  parts: DocxXmlParts,
  update: {
    fontName?: string;
    fontSizePt?: number;
    /** Sve velicine fusnota koje pravilo dopusta; zatecena iz skupa se ne dira. */
    fontSizeAllowedPt?: readonly number[];
    alignJustify?: boolean;
    lineSpacing?: number;
    deep?: boolean;
  },
): FixerOutput {
  // Bez fusnota u dokumentu nema sto oblikovati (isti gard kao footnoteSpacingFixer).
  if (parts.footnotesXml === undefined) return NO_OP(parts, 'unsupported-structure');
  const footnotesXml = parts.footnotesXml;
  // Mjeri SVE fusnote, i one u drugom stilu (npr. `BodyText`), svaku po njezinom stilu. Dok se
  // mjerilo samo `FootnoteText`, fusnote od 12 pt iz `BodyText` mjerene su kao 10 pt iz
  // `FootnoteText`, pa je popravak javljao `already-ok` dok je analiza mjerila 12 pt.
  const fontSizePt = sizeWithinAllowed(update.fontSizePt, update.fontSizeAllowedPt, () =>
    dominantFootnoteRunProperty(footnotesXml, parts.stylesXml, 'size'));
  if (
    update.fontSizePt !== undefined && fontSizePt === undefined &&
    update.fontName === undefined && update.alignJustify === undefined && update.lineSpacing === undefined
  ) {
    return NO_OP(parts, 'already-ok');
  }
  const sizeTarget = fontSizePt !== undefined ? ptToHalfPoints(fontSizePt) : undefined;
  const result = patchFootnoteTypography(parts.stylesXml, {
    fontName: update.fontName,
    sizeHalfPoints: sizeTarget,
    alignJustify: update.alignJustify,
  });

  /**
   * PROROD je cetvrta grana iste provjere, i do 2026-09-01 jedina bez ijednog puta popravka.
   *
   * "Oblikovanje fusnota" boduje `ffOk && fsOk && fspOk && faOk` kao JEDNU provjeru od 6 bodova.
   * Font, velicinu i poravnanje pise `patchFootnoteTypography`, a prored nije pisao nitko:
   * `patchFootnoteTextSpacing` dira iskljucivo `w:before`/`w:after`. Profil ga pritom propisuje
   * (21 profil, svi `pravo-*`), pa je provjera na njima bila nepopravljiva.
   *
   * Lanca se NAD VEC ISPRAVLJENIM stilovima, ne nad ulaznima, inace bi drugi patch pregazio prvi.
   */
  const stylesAfterTypography = result.applied ? result.xml : parts.stylesXml;
  const spacing =
    update.lineSpacing !== undefined
      ? patchFootnoteTextLineSpacing(stylesAfterTypography, multiplierToTwips(update.lineSpacing), 'auto')
      : null;

  const label = (side: Record<string, string>, spacingSide?: Record<string, string>): string => {
    const bits: string[] = [];
    if (side['font'] !== undefined) bits.push(`font ${side['font'] || UNSET_LABEL}`);
    if (side['velicina'] !== undefined) bits.push(`${side['velicina'] ? `${Number(side['velicina']) / 2} pt` : UNSET_LABEL}`);
    if (side['poravnanje'] !== undefined) bits.push(side['poravnanje'] === 'both' ? 'obostrano' : (side['poravnanje'] || UNSET_LABEL));
    if (spacingSide && spacingSide['w:line'] !== undefined) bits.push(twipsToMultiplierLabel(spacingSide['w:line']));
    return bits.join(', ');
  };

  const anyApplied = result.applied || (spacing?.applied ?? false);
  const patchedStyles = spacing?.applied ? spacing.xml : stylesAfterTypography;
  const base: FixerOutput = !anyApplied
    ? NO_OP(parts, reasonFromPatch({ found: { ...(result.found ?? {}), ...(spacing?.found ?? {}) } }))
    : {
        parts: { ...parts, stylesXml: patchedStyles },
        applied: true,
        beforeLabel: `Fusnote: ${label(result.before, spacing?.before)}`,
        afterLabel: `Fusnote: ${label(result.after, spacing?.after)}`,
      };

  /**
   * DEEP CISCENJE FUSNOTA, dodano 2026-09-01.
   *
   * Do tada ga ovaj fixer NIJE imao, za razliku od `footnoteSpacingFixer`, pa je patchao stil
   * `FootnoteText` dok su runovi fusnota nosili IZRAVNI `w:rFonts` i `w:sz` koji ga nadjacavaju.
   * Izmjereno na `pravo-integrirani-fusnote`: fusnote su i nakon popravka ostale Calibri 9 pt, a
   * changelog je tvrdio "font Calibri, 9 pt -> Times New Roman, 10 pt". Provjera `footnote.format`
   * je ostajala crvena, a korisnik je dobio neistinitu tvrdnju.
   *
   * BACKSTOP: `patchFootnoteTypography` koristi `upsertChild`, koji dijete STVARA ako ga nema, pa
   * stil nakon uspjesnog patcha sigurno nosi cilj. Kad patch nije nista promijenio, stil ga je vec
   * imao. Jedini slucaj bez backstopa je nepostojeci `FootnoteText` stil, a njega patch prepoznaje
   * tako sto vrati PRAZAN `found` (ostale grane ga pune iz zahtjeva). Zato se deep vezao uz
   * postojanje stila, ne uz `applied`: ciscenje mora raditi i kad je stil vec bio ispravan, jer je
   * upravo tada izravno formatiranje jedini uzrok pada.
   *
   * Velicinu pokriva postojeca tolerancija (`SIZE_TOLERANCE_HALF_POINTS`): izmjereno 9 pt naspram
   * cilja 10 pt je 2 half-pointa razlike. `stripDominantBodySize` se ovdje NE ukljucuje, jer za nj
   * nema izmjerene potrebe, a sirio bi ponasanje bez dokaza.
   */
  /**
   * Vrata deepa gledaju OBA patcha, ne samo tipografski.
   *
   * `patchFootnoteTypography` puni `found` iz ZAHTJEVA (font/velicina/poravnanje), pa je kod
   * zahtjeva koji nosi SAMO prored taj objekt prazan i deep nikad ne bi krenuo. Izmjereno pri
   * uvodjenju proreda: izravni `w:line` u odlomku fusnote ostajao je netaknut i nadjacavao ispravno
   * popravljen stil, dakle tocno kvar zbog kojeg deep i postoji.
   */
  const styleExists =
    Object.keys(result.found ?? {}).length > 0 || (spacing?.applied ?? false) || Object.keys(spacing?.found ?? {}).length > 0;
  const deepResult =
    update.deep && styleExists
      ? stripDirectFormatting(parts.footnotesXml, {
          stripFontName: update.fontName !== undefined,
          stripFontSizeNearHalfPoints: sizeTarget,
          // Prored fusnota: bez ovoga stil nosi cilj, a izravni `w:line` u odlomku fusnote ga
          // nadjaca, pa bi grana `fspOk` pala i nakon uspjesnog patcha stila. Isti odnos kao
          // font/velicina iznad. Uvjetovano ciljem, jer bez njega skidanje proreda vraca fusnote
          // na naslijedjeno, ne na propisano.
          stripLineSpacing: update.lineSpacing !== undefined,
          allowedStyleId: 'FootnoteText',
        })
      : null;

  /**
   * Fusnote u DRUGOM stilu (npr. `BodyText`) ne citaju `FootnoteText`, a duboko ciscenje ih
   * preskace. Bez ovoga je `footnote.format` na takvom radu ostajao crven, a popravak javljao
   * `already-ok` (repair-net, 2026-11-29). Upisuje se samo trazena dimenzija i samo gdje se
   * djelotvorna vrijednost razlikuje, mjereno nad VEC popravljenim stilovima.
   */
  const deepXml = deepResult?.applied ? deepResult.xml : footnotesXml;
  const foreign = update.deep
    ? patchForeignStyledFootnotes(deepXml, patchedStyles, {
        fontName: update.fontName,
        sizeHalfPoints: sizeTarget,
        lineTwips: update.lineSpacing !== undefined ? multiplierToTwips(update.lineSpacing) : undefined,
        alignJustify: update.alignJustify,
      })
    : null;

  // Isti rucni spoj kao u footnoteSpacingFixer: `combineDeep` spaja u documentXml, a ovdje se cisti
  // zaseban zip dio (`footnotesXml`).
  const notes: string[] = [];
  if (deepResult?.applied) notes.push(`izravno formatiranje uklonjeno u ${deepResult.paragraphsTouched} odlomaka (fusnote)`);
  if (foreign?.applied) {
    notes.push(`${label(foreign.after, foreign.after)} upisano u ${foreign.paragraphsTouched} odlomaka fusnota u stilu ${foreign.styleIds.join(', ')}`);
  }
  if (!notes.length) return base;
  const mergedParts: DocxXmlParts = { ...(base.applied ? base.parts : parts), footnotesXml: foreign?.applied ? foreign.xml : deepXml };
  const note = notes.join('; ');
  if (!base.applied) {
    const beforeLabel = foreign?.applied
      ? `Fusnote u stilu ${foreign.styleIds.join(', ')}: ${label(foreign.before, foreign.before)}`
      : 'Izravno formatiranje u fusnotama';
    return { parts: mergedParts, applied: true, beforeLabel, afterLabel: note };
  }
  return { parts: mergedParts, applied: true, beforeLabel: base.beforeLabel, afterLabel: `${base.afterLabel}; ${note}` };
}

// Numeriranje stranica po sekcijama: rimski na prednjim listovima, arapski od Uvoda
// (start=1). Radi ISKLJUCIVO nad postojecim sekcijama (BL-06 korak a); ciljeve (koje su
// sekcije rimske, koja je prva glavna) racuna repair-items iz granice Uvoda, pa je fixer
// cisti XML transform. Nema deep varijante (pgNumType nije izravno formatiranje u tijelu).
export function pageNumberingFixer(parts: DocxXmlParts, targets: SectionNumberingTarget[]): FixerOutput {
  const result = patchSectionPageNumbering(parts.documentXml, targets);
  if (!result.applied) return NO_OP(parts);
  const roman = targets.filter((t) => /roman/i.test(t.fmt)).length;
  const decimal = targets.filter((t) => t.fmt === 'decimal').length;
  return {
    parts: { ...parts, documentXml: result.xml },
    applied: true,
    beforeLabel: 'Numeriranje stranica po sekcijama nije postavljeno',
    afterLabel: roman === 0 ? 'Numeriranje od 1 u sekciji Uvoda' : `Rimski na prednjim (${roman}), arapski od Uvoda (${decimal}), prva stranica = 1`,
  };
}

export interface FooterPageTarget {
  /** Sekcija (dokument-poredak, isto kao pgNumType) u koju se umece podnozje s brojem stranice. */
  sectionIndex: number;
  align?: 'left' | 'center' | 'right';
}

// Podnozje s automatskim brojem stranice (K5, BL-07b). Umece novi footer part + <Override> +
// <Relationship> + <w:footerReference> u ciljni sectPr, uskladjeno (ili sve ili NO_OP). No-op i
// kad sekcija vec ima footer (ne diramo tudji), kad nema part flowa (content-types/rels) ili kad
// indeks ne postoji. NEMA deep varijante.
//
// POZNATA OGRANICENJA (svjesno deferirano, adversarial review K5):
//  - Ne suzbija naslovnicu i ne dijeli sekcije: to orkestrira K6 (titlePg + potvrda korisnika),
//    zato je K5 DARK (nije wiran u repair-items). Na jednosekcijskom radu broj bi pao i na
//    naslovnicu, pa se footer NE smije nuditi dok naslovnica nije zasebna sekcija (K6).
//  - Ne cita word/settings.xml: kod <w:evenAndOddHeaders/> broj bi bio samo na neparnim
//    stranicama (rijetka konfiguracija). Puna pokrivenost (even footerReference) je K6 dorada.
//  - Realna Word/LibreOffice valjanost dokazuje se rucnom K5 matricom (izlazni gate), ne
//    automatskim gateom (golden pokriva samo sinteticku XML-transform putanju).
export function footerPageFixer(parts: DocxXmlParts, target: FooterPageTarget): FixerOutput {
  const contentTypesXml = parts.contentTypesXml ?? '';
  const documentRelsXml = parts.documentRelsXml ?? '';
  const addedParts = parts.addedParts ?? [];
  if (!contentTypesXml || !documentRelsXml) return NO_OP(parts); // bez part flowa ne umecemo footer

  const rId = nextRelationshipId(documentRelsXml);
  // 1. footerReference u ciljni sectPr (no-op ako sekcija vec ima footer ili ne postoji).
  const secRes = addFooterReferenceToSection(parts.documentXml, target.sectionIndex, rId);
  if (!secRes.applied) return NO_OP(parts);
  // 2. novi footer part + content-type + relationship (sve troje ili NO_OP: bez djelomicnog stanja).
  // Ime bira preko content-types Override-a, dodanih partova I stvarnih zip entryja (existingParts),
  // inace bi orphan word/footerN.xml (u zipu bez Override-a) doveo do kolizije: apply-fixers bi
  // odbacio nas part kao "postoji", a footerReference/Override/rel bi ostali dangling na stari.
  const takenNames = [...addedParts.map((p) => p.name), ...(parts.existingParts ?? [])];
  const footerName = nextFooterPartName(contentTypesXml, takenNames);
  const ctRes = addContentTypeOverride(contentTypesXml, `/${footerName}`, FOOTER_CONTENT_TYPE);
  const relsRes = addRelationship(documentRelsXml, rId, FOOTER_REL_TYPE, footerName.replace(/^word\//, ''));
  if (!ctRes.applied || !relsRes.applied) return NO_OP(parts);

  // align iz nesigurnog params casta: svedi na whitelist (inace bi navodnik u vrijednosti
  // razbio <w:jc w:val="..."/> i proizveo nevaljan footer XML).
  const align: 'left' | 'center' | 'right' =
    target.align === 'left' || target.align === 'center' ? target.align : 'right';
  const alignLabel = align === 'right' ? 'desno' : align === 'center' ? 'sredina' : 'lijevo';
  return {
    parts: {
      ...parts,
      documentXml: secRes.xml,
      contentTypesXml: ctRes.xml,
      documentRelsXml: relsRes.xml,
      addedParts: [...addedParts, { name: footerName, content: buildFooterPageXml(align) }],
    },
    applied: true,
    beforeLabel: 'Podnozje s brojem stranice: nije postavljeno',
    afterLabel: `Umetnuto podnozje s automatskim brojem stranice (${alignLabel})`,
  };
}

// Fusnote: isti patch-only cilj kao paragraphSpacingFixer (0/0), ali preko FootnoteText
// stila umjesto Normal stila. FootnoteText JE stilska definicija pa zivi u word/styles.xml
// (isto mjesto kao Normal), NE u word/footnotes.xml; footnotes.xml sadrzi samo sam tekst
// fusnota (paragraphs), ne definicije stilova. Zato base patch cilja parts.stylesXml.
// Deep ciscenje ipak radi nad parts.footnotesXml: DIREKTNI pPr>spacing override na
// pojedinacnom footnote odlomku zivi u footnotes.xml, isto kao sto direktni override
// tijela zivi u document.xml. Provjera parts.footnotesXml na pocetku ostaje kao gate:
// dokument bez ijedne fusnote nema footnotes.xml u zipu, pa nema ni stvarnog cilja za
// ovaj popravak (analyzeDocx checkFootnoteParagraphSpacingZero ne prijavljuje nista
// kad nema fusnota), i ne pokusava se patchati prazan string.
export function footnoteSpacingFixer(parts: DocxXmlParts, deep = false): FixerOutput {
  if (!parts.footnotesXml) return NO_OP(parts, 'unsupported-structure');

  const result = patchFootnoteTextSpacing(parts.stylesXml, 0, 0);
  const base: FixerOutput = !result.applied
    ? NO_OP(parts, reasonFromPatch(result))
    : {
        parts: { ...parts, stylesXml: result.xml },
        applied: true,
        beforeLabel: `Razmak prije/poslije (fusnote): ${twentiethsToPtLabel(result.before['w:before'] ?? '0')} / ${twentiethsToPtLabel(result.before['w:after'] ?? '0')}`,
        afterLabel: `Razmak prije/poslije (fusnote): ${twentiethsToPtLabel(result.after['w:before'] ?? '0')} / ${twentiethsToPtLabel(result.after['w:after'] ?? '0')}`,
      };

  // Backstop uvjet: FootnoteText stil ima w:spacing s w:before I w:after (result.found),
  // inace bi skidanje direct razmaka u fusnotama vratilo dokument na Word default, ne na cilj.
  // allowedStyleId: 'FootnoteText' jer footnote odlomci nose taj pStyle (ne
  // "Normal"), za razliku od stripDirectFormatting default poziva nad tijelom.
  const deepResult =
    deep && result.found['w:before'] === true && result.found['w:after'] === true
      ? stripDirectFormatting(parts.footnotesXml, { stripParagraphSpacing: true, allowedStyleId: 'FootnoteText' })
      : null;

  // combineDeep se ne moze ponovno iskoristiti ovdje: hardkodirano spaja deep izlaz u
  // parts.documentXml, a deep ciscenje fusnota radi nad zasebnim zip dijelom
  // (parts.footnotesXml). Isti obrazac spajanja prepisan rucno za footnotesXml.
  if (!deepResult || !deepResult.applied) return base;

  const mergedParts: DocxXmlParts = { ...(base.applied ? base.parts : parts), footnotesXml: deepResult.xml };
  const deepNote = `izravno formatiranje uklonjeno u ${deepResult.paragraphsTouched} odlomaka (fusnote)`;
  if (!base.applied) {
    return {
      parts: mergedParts,
      applied: true,
      beforeLabel: 'Izravno formatiranje u fusnotama',
      afterLabel: deepNote,
    };
  }
  return {
    parts: mergedParts,
    applied: true,
    beforeLabel: base.beforeLabel,
    afterLabel: `${base.afterLabel}; ${deepNote}`,
  };
}

export interface SectionInsertTarget {
  /** 1-based redni broj odlomka Uvoda (analyzeDocx introParagraphIndex). Sluzi SAMO kao gate signal
   *  (repair-items ga daje kad Uvod postoji, >=2); stvarno sidro fixer RE-DERIVIRA iz trenutnog XML-a
   *  po tekstu (adversarial K6 follow-up: raniji fixer u bateriji moze pomaknuti anal-time indeks). */
  introParagraphIndex: number;
  /** Poravnanje broja stranice u podnozju (kao footerPageFixer); default 'center'. */
  align?: 'left' | 'center' | 'right';
  /** w:fmt prednjih listova; default 'lowerRoman' (rimski mala slova). */
  frontFmt?: 'lowerRoman' | 'upperRoman';
}

// Naslovi Uvoda (ISTI kriterij kao analyzeDocx introParagraphIndex: sectionName(text) in ovom skupu).
const INTRO_HEADING_TERMS = ['uvod', 'introduction'];

// Umetanje sekcije prije Uvoda + kompletno "numeriranje od Uvoda" (K6, BL-07c). KOMPOZITNI
// fixer koji spaja tri koraka u jednu atomsku operaciju (sve ili NO_OP):
//  1. umetne prijelom sekcije prije Uvoda (insertSectionBreakBeforeHeading, sidro re-derivirano po
//     tekstu iz trenutnog XML-a); marker prednje
//     sekcije nosi geometriju stranice zavrsnog sectPr-a + <w:titlePg/> (naslovnica = "drukcija
//     prva stranica"; bez definiranog "first" footera Word na njoj ne prikaze broj),
//  2. postavi pgNumType: prednja sekcija (0) rimski start=1, glavna (1) arapski start=1 (K4),
//  3. umetne podnozje s PAGE poljem u prednju sekciju (K5 footerPageFixer); glavnu sekciju Word
//     NASLJEDJUJE, pa isti footer daje rimski broj na prednjim, arapski od Uvoda.
//
// NO_OP kad se prijelom ne moze umetnuti (Uvod nepoznat/ordinal<2, dokument vec ima prijelom
// tocno prije Uvoda -> idempotencija, sectPrChange, ili Uvod nije na razini tijela). pgNum i
// footer su najbolji trud NAD uspjesnim prijelomom; ako footer part flow (content-types/rels)
// nedostaje, prijelom + pgNum svejedno vrijede (broj se tada oslanja na postojece zaglavlje/
// podnozje). applied je true cim je prijelom umetnut.
//
// OPSEG K6 v1: SAMO jednosekcijski dokument (najcesci student rad; pipeline "dokument bez
// sekcija"). Hardkodirani ciljevi [{0,rimski},{1,arapski}] vrijede TEK kad umetanje da tocno
// dvije sekcije. Visesekcijski rad (npr. zasebna naslovnica s vlastitim sectPr, ili prijelom
// negdje u tijelu) trazio bi dinamicko mapiranje rimski/arapski preko svih sekcija i footer
// nasljedjivanje kroz vise granica; svjesno je odgodjeno (rucna matrica ga ne moze pouzdano
// pokriti). Zato je ovdje tvrdi backstop preSectPr.length===1; visesekcijski = NO_OP.
//
// POZNATA OGRANICENJA (svjesno deferirano na rucnu Word/LibreOffice matricu, izlazni gate K6):
//  - Realnu valjanost (otvara li Word bez upozorenja, nasljedjuje li glavna sekcija footer,
//    je li naslovnica doista bez broja) dokazuje rucna matrica; golden pokriva XML-transform.
//  - <w:evenAndOddHeaders/> u settings.xml (samo neparne stranice) se ne cita, kao u K5.
//  - Marker je prazan odlomak: neznatno povecava broj odlomaka, ali ga stiti nested-sectPr
//    guard u paragraph-cleanup (empty-paragraph-fixer ga nikad ne brise).
export function sectionInsertFixer(parts: DocxXmlParts, target: SectionInsertTarget): FixerOutput {
  if (/<w:sectPrChange\b/.test(parts.documentXml)) return NO_OP(parts);

  // Tvrdi backstop: samo jednosekcijski rad (ista enumeracija sectPr kao patchSectionPageNumbering).
  // Kad dokument vec ima prijelom (>1 sectPr), umetanje bi dalo >=3 sekcije i hardkodirani ciljevi
  // bi krivo mapirali prednji/glavni dio; radije NO_OP nego pogresno numeriranje.
  const preSectPr = parts.documentXml.match(/<w:sectPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:sectPr>)/g) ?? [];
  if (preSectPr.length !== 1) return NO_OP(parts);
  // Dokument s VLASTITOM prvo-stranica/zaglavlje/podnozje konfiguracijom se ne dira: ako jedina
  // sekcija vec ima <w:titlePg/> (autor je "drukcijom prvom stranicom" zabijelio naslovnicu) ili
  // header/footerReference, umetanje markera bi ostavilo titlePg na GLAVNOJ sekciji (Uvod bi ostao
  // bez broja jer bi mu prva stranica gadjala nedefinirani "first" footer), a postojeci footer bi
  // presao nasljedjivanje. Takve slucajeve svjesno deferiramo na rucnu matricu (isti oprez kao K5).
  // COMPOSABILITY (adversarial K6): repair-items UVIJEK poziva section-insert kao JEDINI zahtjev,
  // pa je preSectPr[0] izvorni dokument. U kombiniranoj bateriji s footer-page-fixerom (samo
  // sinteticki golden __kombinirano, nikad zivo) ovaj guard vidi vec ubacen footer pa NO_OP-a
  // (sigurno, posteno u skipped[]); prije batchanja section-inserta uz footer-page prebaci provjeru
  // na izvorni document.xml uhvacen u apply-fixers prije ijednog fixera.
  if (/<w:titlePg\b|<w:footerReference\b|<w:headerReference\b/.test(preSectPr[0])) return NO_OP(parts);

  const geo = extractFinalSectionGeometry(parts.documentXml);
  const markerSectPr = `<w:sectPr>${geo.pgSz ?? ''}${geo.pgMar ?? ''}<w:titlePg/></w:sectPr>`;
  // Sidro (Uvod) se RE-DERIVIRA iz TRENUTNOG documentXml po tekstu (sectionName), NE iz anal-time
  // target.introParagraphIndex (gate): raniji fixer u istoj bateriji (npr. empty-paragraph-fixer koji
  // brise odlomke) pomakne indeks pa bi prijelom pao na krivi odlomak (adversarial K6 follow-up).
  const ins = insertSectionBreakBeforeHeading(
    parts.documentXml,
    (t) => INTRO_HEADING_TERMS.includes(sectionName(t)),
    markerSectPr,
  );
  if (!ins.applied) return NO_OP(parts);

  // pgNumType: sekcija 0 (prednja) rimski start=1, sekcija 1 (glavna) arapski start=1.
  const front = target.frontFmt === 'upperRoman' ? 'upperRoman' : 'lowerRoman';
  const numbered = patchSectionPageNumbering(ins.xml, [
    { sectionIndex: 0, fmt: front, start: 1 },
    { sectionIndex: 1, fmt: 'decimal', start: 1 },
  ]);
  const docAfterNum = numbered.applied ? numbered.xml : ins.xml;

  // Footer s PAGE poljem u prednju sekciju (0); glavnu (1) Word nasljedjuje. Reuse K5.
  const align: 'left' | 'center' | 'right' =
    target.align === 'left' || target.align === 'right' ? target.align : 'center';
  const interim: DocxXmlParts = { ...parts, documentXml: docAfterNum };
  const footerRes = footerPageFixer(interim, { sectionIndex: 0, align });
  const finalParts = footerRes.applied ? footerRes.parts : interim;

  const footerNote = footerRes.applied ? ', broj stranice u podnožju' : '';
  return {
    parts: finalParts,
    applied: true,
    beforeLabel: 'Numeriranje od Uvoda nije postavljeno (jedna sekcija)',
    afterLabel: `Umetnut prijelom sekcije prije Uvoda: rimski na prednjim listovima, arapski od Uvoda (od 1), naslovnica bez broja${footerNote}`,
  };
}

// Hrvatska deklinacija broja odlomaka (1 odlomak, 2-4 odlomka, 5+ odlomaka; 11-14 iznimka).
function odlomakLabel(n: number): string {
  const mod100 = n % 100;
  const mod10 = n % 10;
  let word: string;
  if (mod10 === 1 && mod100 !== 11) word = 'odlomak';
  else if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) word = 'odlomka';
  else word = 'odlomaka';
  return `${n} ${word}`;
}

export function emptyParagraphFixer(parts: DocxXmlParts): FixerOutput {
  // Stilovi se PREDAJU, jer se stil tijela razrjesava iz dokumenta, a ne pretpostavlja kao "Normal".
  // Bez njih je fixer bio trajni no-op na svemu sto je pisano LibreOfficeom (tijelo ondje ima
  // `BodyText`), pa je korisnik dobivao ponudjen popravak koji nista ne mijenja.
  const result = stripOrphanedEmptyParagraphs(parts.documentXml, parts.stylesXml);
  if (!result.applied) return NO_OP(parts);

  const totalBefore = result.paragraphsRemoved + result.runsCollapsed;
  return {
    parts: { ...parts, documentXml: result.xml },
    applied: true,
    beforeLabel: `Prazni odlomci: ${odlomakLabel(totalBefore)}`,
    afterLabel: `svedeno na ${odlomakLabel(result.runsCollapsed)}, uklonjeno ${result.paragraphsRemoved}`,
  };
}

// Poravnanje broja stranice: postojeci footer/header partovi cije PAGE polje NIJE
// poravnato desno (analyzeDocx pageNumberAlignment check). BEZ deep moda: nema
// "direktni override u tijelu koji nadjaca stil" koncepta za footer/header poravnanje,
// cilj je jedini direktni zapis unutar samog footer/header parta. Prolazi kroz SVE
// postojece footerHeaderParts (deterministicki sort() zbog stabilnog golden snapshota),
// popravlja svaki koji ima krivo poravnano PAGE polje; namjerno siri opseg od audita
// (koji gleda samo sectPr-referencirane mete) jer popravljanje nereferenciranog
// ("orphan") footera je bezopasno, vidi CLAUDE.md/plan zabiljesku.
// RE-04: `align` dolazi iz profila (repair-items.ts, profile.pageNumberAlignment); default
// "right" cuva ponasanje starih poziva bez params (golden, direktni pozivi bez align).
export function pageNumberAlignmentFixer(
  parts: DocxXmlParts,
  align: 'left' | 'center' | 'right' = 'right',
): FixerOutput {
  const partsMap = parts.footerHeaderParts ?? {};
  const names = Object.keys(partsMap).sort();
  const updated: Record<string, string> = {};
  let firstBefore: string | null = null;
  let touchedCount = 0;
  for (const name of names) {
    const result = patchFooterPageAlignment(partsMap[name], align);
    if (!result.applied) continue;
    touchedCount += 1;
    if (firstBefore == null) firstBefore = result.before['w:val'] ?? null;
    updated[name] = result.xml;
  }
  if (touchedCount === 0) return NO_OP(parts);
  const countNote = touchedCount > 1 ? ` (${touchedCount} podnožja/zaglavlja)` : '';
  return {
    parts: { ...parts, footerHeaderParts: { ...partsMap, ...updated } },
    applied: true,
    beforeLabel: `Poravnanje broja stranice: ${ALIGNMENT_LABELS[firstBefore ?? ''] ?? firstBefore}`,
    afterLabel: `Poravnanje broja stranice: ${ALIGNMENT_LABELS[align] ?? align}${countNote}`,
  };
}

export interface TocFieldTarget {
  /** 1-based redni broj odlomka naslova "Sadrzaj" (analyzeDocx details.sadrzajParagraphIndex).
   *  Sluzi SAMO kao gate signal (repair-items ga daje kad Sadrzaj postoji); stvarnu poziciju
   *  umetanja fixer RE-DERIVIRA iz trenutnog XML-a (vidi nize). */
  sadrzajParagraphIndex: number;
}

// Naslovi koji oznacavaju sadrzaj (ISTI kriterij kao analyzeDocx sadrzajParagraphIndex / tocEntryParagraphs).
const TOC_HEADING_TERMS = ['sadrzaj', 'contents', 'tableofcontents'];

// TOC polje s dirty flagom (K7, BL-09). Umece ZIVO TOC polje (fldChar, w:dirty) neposredno IZA
// naslova "Sadrzaj". Rucno utipkane stavke se NE brisu (samo dodajemo polje; preporuka za brisanje
// je u afterLabel, panel je prikaze u sazetku). NEMA deep varijante.
//
// SIDRO SE RE-DERIVIRA iz TRENUTNOG documentXml po tekstu naslova (sectionName), NE iz anal-time
// indeksa (adversarial K7, HIGH): raniji fixeri u bateriji (empty-paragraph-fixer BRISE odlomke,
// section-insert-fixer DODAJE odlomak) pomicu broj odlomaka pa bi anal-time indeks umetnuo TOC na
// krivo mjesto. target.sadrzajParagraphIndex zato sluzi SAMO kao gate (postoji li Sadrzaj po analizi).
//
// NO_OP kad: nema sidra po analizi (sadrzajParagraphIndex<1), dokument VEC ima zivo TOC polje
// (documentHasTocField -> ne dupliciramo, idempotencija), ili se naslov Sadrzaj ne nadje na razini
// tijela u trenutnom XML-u.
//
// POZNATA OGRANICENJA (svjesno deferirano, izlazni gate K7 = rucna Word provjera):
//  - w:dirty na begin fldChar tjera Word da regenerira TOC pri otvaranju; od 2026-12-09 se uz to
//    pise i <w:updateFields> u word/settings.xml (idempotencija punog lanca, vidi nize). Preglednici
//    koji ne osvjezavaju polja na otvaranju (LibreOffice, Google Docs) i dalje prikazu placeholder
//    tekst dok korisnik rucno ne osvjezi.
//  - Ako "Sadrzaj" postoji SAMO ugnjezden (tablica/okvir), sidro se ne nadje na razini tijela pa je
//    NO_OP; analyzeDocx tada ne daje sadrzajParagraphIndex, pa se stavka ni ne nudi.
export function tocFieldFixer(parts: DocxXmlParts, target: TocFieldTarget): FixerOutput {
  if (!target || typeof target.sadrzajParagraphIndex !== 'number' || target.sadrzajParagraphIndex < 1) {
    return NO_OP(parts);
  }
  // Ne dupliciraj: ako dokument vec ima zivo TOC polje, ne diramo ga. Ovime je fixer idempotentan
  // (nas vlastiti izlaz ima fldChar TOC polje koje documentHasTocField prepozna).
  if (documentHasTocField(parts.documentXml)) return NO_OP(parts);

  const pos = findParagraphEndAfterMatch(parts.documentXml, (t) => TOC_HEADING_TERMS.includes(sectionName(t)));
  if (pos < 0) return NO_OP(parts);
  const documentXml = parts.documentXml.slice(0, pos) + buildTocFieldXml() + parts.documentXml.slice(pos);
  /**
   * `w:updateFields` u `word/settings.xml` uz umetnuto polje (2026-12-09). Bez njega drugi prolaz
   * punog lanca nije bio no-op: ponovna analiza vidi zivo TOC polje, `field-integrity-fixer` ga
   * predlaze za osvjezavanje i tek tada upise postavku (`manual-toc.docx`). Bez settings dijela
   * polje se i dalje umece, kao prije.
   */
  const settings = parts.packageXmlParts?.['word/settings.xml'];
  const nextSettings = settings === undefined ? null : withUpdateFieldsOnOpen(settings);
  const packageXmlParts = nextSettings !== null && nextSettings !== settings ? { ...parts.packageXmlParts, 'word/settings.xml': nextSettings } : parts.packageXmlParts;
  return {
    parts: { ...parts, documentXml, ...(packageXmlParts ? { packageXmlParts } : {}) },
    applied: true,
    beforeLabel: 'Sadržaj: ručno upisane stavke (bez živog TOC polja)',
    afterLabel: 'Umetnuto automatsko TOC polje (Word ga osvježi pri otvaranju); ručno upisane stavke sadržaja ispod možeš obrisati',
  };
}

/**
 * Redoslijed djece `w:sectPr`, `w:pPr` i `w:rPr` prema ECMA-376 (xsd:sequence).
 *
 * Zasto postoji, izmjereno 2026-12-09: `section-surgery-fixer` je `w:pgNumType` i `w:titlePg`
 * dodavao ispred `</w:sectPr>`, dakle iza `w:docGrid` i `w:cols`. XML je dobro oblikovan i paket je
 * ispravan OPC, pa nijedna postojeca razina vrata integriteta to nije vidjela; Word sekvencu
 * provjerava strogo i takav dokument smije prijaviti kao ostecen. Pogodjeno je 18 izlaza audita.
 *
 * Modul je bez ijedne ovisnosti (isti razlog kao `package-integrity.ts`: smije u Deno Edge Function).
 * NIJE validator sheme: provjerava samo poredak POZNATIH `w:` djece triju roditelja. Nepoznata
 * djeca (drugi prostori imena, `mc:AlternateContent`, prosirenja) se preskacu.
 */

/** CT_SectPr. `headerReference` i `footerReference` su xsd:choice, pa dijele isto mjesto. */
const SECT_PR_ORDER: readonly string[] = [
  'headerReference|footerReference', 'footnotePr', 'endnotePr', 'type', 'pgSz', 'pgMar', 'paperSrc',
  'pgBorders', 'lnNumType', 'pgNumType', 'cols', 'formProt', 'vAlign', 'noEndnote', 'titlePg',
  'textDirection', 'bidi', 'rtlGutter', 'docGrid', 'printerSettings', 'sectPrChange',
];

/** CT_PPr (nadskup CT_PPrBase i CT_PPrGeneral, koji dijele isti poredak). */
const P_PR_ORDER: readonly string[] = [
  'pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr',
  'suppressLineNumbers', 'pBdr', 'shd', 'tabs', 'suppressAutoHyphens', 'kinsoku', 'wordWrap',
  'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd',
  'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc',
  'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr',
  'sectPr', 'pPrChange',
];

/**
 * CT_RPr i CT_ParaRPr. Oznake revizije (`ins`, `del`, `moveFrom`, `moveTo`) postoje samo u
 * CT_ParaRPr (svojstva oznake odlomka) i ondje stoje NA POCETKU; u CT_RPr ih nema, pa jedan
 * poredak vrijedi za oba.
 */
const R_PR_ORDER: readonly string[] = [
  'ins', 'del', 'moveFrom', 'moveTo',
  'rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'outline',
  'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing',
  'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd', 'fitText',
  'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath', 'rPrChange',
];

function positions(order: readonly string[]): ReadonlyMap<string, number> {
  const map = new Map<string, number>();
  order.forEach((slot, index) => { for (const name of slot.split('|')) map.set(name, index); });
  return map;
}

const ORDERS: Readonly<Record<string, ReadonlyMap<string, number>>> = {
  sectPr: positions(SECT_PR_ORDER),
  pPr: positions(P_PR_ORDER),
  rPr: positions(R_PR_ORDER),
};

/** Jedno krsenje: `child` stoji iza `after`, a shema ga trazi ispred. */
export interface ChildOrderViolation {
  parent: 'sectPr' | 'pPr' | 'rPr';
  child: string;
  after: string;
  offset: number;
}

/**
 * Sva krsenja poretka u jednom XML dijelu. Tokenizer je rucni i tolerantan: komentari, CDATA i
 * instrukcije obrade se preskacu, vrijednosti atributa smiju sadrzavati `>`. Pretpostavlja prefiks
 * `w:` za WordprocessingML, kako ga pisu Word, LibreOffice i nasi fixeri.
 */
export function childOrderViolations(xml: string): ChildOrderViolation[] {
  const tokenRe = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  type Frame = { name: string; maxPos: number; maxName: string };
  const stack: Frame[] = [];
  const out: ChildOrderViolation[] = [];
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(xml)) !== null) {
    const name = match[2];
    if (!name) continue;
    if (match[1] === '/') { stack.pop(); continue; }
    const parent = stack[stack.length - 1];
    if (parent && parent.name.startsWith('w:') && name.startsWith('w:')) {
      const parentLocal = parent.name.slice(2);
      const order = ORDERS[parentLocal];
      const local = name.slice(2);
      const pos = order?.get(local);
      if (order && pos !== undefined) {
        if (pos < parent.maxPos) {
          out.push({ parent: parentLocal as ChildOrderViolation['parent'], child: local, after: parent.maxName, offset: match.index });
        } else if (pos > parent.maxPos) {
          parent.maxPos = pos;
          parent.maxName = local;
        }
      }
    }
    if (match[4] !== '/') stack.push({ name, maxPos: -1, maxName: '' });
  }
  return out;
}

const TOKEN_SRC = String.raw`<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>`;

/**
 * Elementi kontejnera s dubinom: otvarajuci tag nosi dubinu PRIJE ulaska (izravna djeca korijena
 * imaju 1), zatvarajuci dubinu NAKON izlaska (zatvaranje korijena ima 0).
 */
interface ElementToken { name: string; closing: boolean; selfClosing: boolean; index: number; end: number; depth: number }

export function* elementTokens(xml: string): Generator<ElementToken> {
  const tokenRe = new RegExp(TOKEN_SRC, 'g');
  let depth = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(xml)) !== null) {
    const name = match[2];
    if (!name) continue;
    const closing = match[1] === '/';
    const selfClosing = !closing && match[4] === '/';
    if (closing) depth -= 1;
    yield { name, closing, selfClosing, index: match.index, end: tokenRe.lastIndex, depth };
    if (!closing && !selfClosing) depth += 1;
  }
}

/**
 * Umetni `childXml` (element `w:<childLocal>`) u cijeli element `parentXml` (`w:sectPr`, `w:pPr`
 * ili `w:rPr`, upareni ili samozatvarajuci oblik) na mjesto koje propisuje shema: ispred prvog
 * IZRAVNOG djeteta koje po poretku dolazi iza njega, inace ispred zatvarajuceg taga. Ugnijezdena
 * djeca (npr. `w:rPr` unutar `w:pPr`, `w:sectPr` unutar `w:sectPrChange`) se ne gledaju.
 * Nepoznat roditelj ili dijete: `null`, jer pozivatelj tada nema pravo pogadjati mjesto.
 */
export function insertChildInSchemaOrder(parentXml: string, parentLocal: 'sectPr' | 'pPr' | 'rPr', childXml: string, childLocal: string): string | null {
  const order = ORDERS[parentLocal];
  const childPos = order.get(childLocal);
  if (childPos === undefined) return null;
  const selfClosing = new RegExp(`^<w:${parentLocal}\\b((?:\\s+[^\\s=/>]+\\s*=\\s*(?:"[^"]*"|'[^']*'))*)\\s*/>$`).exec(parentXml);
  if (selfClosing) return `<w:${parentLocal}${selfClosing[1]}>${childXml}</w:${parentLocal}>`;
  for (const token of elementTokens(parentXml)) {
    const pos = !token.closing && token.depth === 1 && token.name.startsWith('w:') ? order.get(token.name.slice(2)) : undefined;
    if ((token.closing && token.depth === 0) || (pos !== undefined && pos > childPos)) {
      return parentXml.slice(0, token.index) + childXml + parentXml.slice(token.index);
    }
  }
  return null;
}

/**
 * Kao `insertChildInSchemaOrder`, ali IZRAVNO dijete istog imena (ako postoji) zamjenjuje novim.
 * Ugnijezdeni istoimeni element (npr. `w:spacing` u `w:rPr` unutar `w:pPr`) se ne dira.
 */
export function upsertChildInSchemaOrder(parentXml: string, parentLocal: 'sectPr' | 'pPr' | 'rPr', childXml: string, childLocal: string): string | null {
  const target = `w:${childLocal}`;
  let start = -1;
  for (const token of elementTokens(parentXml)) {
    if (token.depth !== 1 || token.name !== target) continue;
    if (token.closing ? start >= 0 : token.selfClosing && start < 0) {
      return parentXml.slice(0, token.closing ? start : token.index) + childXml + parentXml.slice(token.end);
    }
    if (!token.closing && start < 0) start = token.index;
  }
  return insertChildInSchemaOrder(parentXml, parentLocal, childXml, childLocal);
}

/**
 * Otvarajuci tag IZRAVNOG djeteta `w:<childLocal>` (prvog), ili `null`. Ugnijezdeni istoimeni
 * element (npr. `w:spacing` u `w:rPr` unutar `w:pPr`) se ne gleda.
 */
export function directChildOpeningTag(parentXml: string, childLocal: string): string | null {
  const target = `w:${childLocal}`;
  for (const token of elementTokens(parentXml)) {
    if (!token.closing && token.depth === 1 && token.name === target) return parentXml.slice(token.index, token.end);
  }
  return null;
}

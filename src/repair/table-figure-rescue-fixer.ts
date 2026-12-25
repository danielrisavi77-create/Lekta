import { anchorFingerprintForXml } from '../analysis/element-structure.ts';
import { hasMergedCellsXml } from '../analysis/merged-cells.ts';
import type { DocxXmlParts, FixerOutput } from './fixers.ts';
import { insertChildInSchemaOrder, upsertChildInSchemaOrder } from './ooxml-child-order.ts';

export interface TableFigureRescueTable {
  id: string;
  bodyChildIndex: number;
  anchorFingerprint: string;
  textWidthEmu?: number;
  typography?: { font?: string; sizePt?: number; beforePt?: number; afterPt?: number };
  source?: { paragraphIndex: number; anchorFingerprint: string };
  actions: {
    fitToTextWidth?: true;
    equalColumns?: true;
    repeatHeader?: true;
    preventRowSplit?: true;
    center?: true;
    applyProfileTypography?: true;
    separateSource?: true;
  };
  landscape?: { enabled: true; beforeFingerprint: string; afterFingerprint: string; confirmed: true };
}

export interface TableFigureRescueFigure {
  id: string;
  paragraphIndex: number;
  drawingIndex: number;
  anchorFingerprint: string;
  maxWidthEmu?: number;
  actions: {
    constrainToTextWidth?: true;
    preserveAspectRatio?: true;
    center?: true;
    removeWrapping?: true;
    keepWithCaption?: true;
  };
  altText?: string;
}

export interface TableFigureRescueParams {
  version: 1;
  profileFingerprint?: string;
  tables: TableFigureRescueTable[];
  figures: TableFigureRescueFigure[];
}

interface BodyChild { tag: 'p' | 'tbl' | 'sectPr' | 'sdt'; start: number; end: number; xml: string; }

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

function noOp(parts: DocxXmlParts, reason: FixerOutput['reason'], skippedActions?: string[]): FixerOutput {
  return { parts, applied: false, beforeLabel: '', afterLabel: '', reason, ...(skippedActions?.length ? { skippedActions } : {}) };
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char] as string));
}

function bodyChildren(documentXml: string): { innerStart: number; innerEnd: number; children: BodyChild[] } | null {
  const body = documentXml.match(/<w:body\b[^>]*>/i);
  const close = documentXml.lastIndexOf('</w:body>');
  if (!body || body.index == null || close < body.index) return null;
  const innerStart = body.index + body[0].length;
  const inner = documentXml.slice(innerStart, close);
  // RE-60 (sesti potrosac istog indeksa): `sdt` MORA biti u popisu. Wordov automatski sadrzaj
  // je <w:sdt> s vise odlomaka u sebi; bez njega stog ne zna da je unutar sadrzaja pa te
  // odlomke broji kao djecu tijela, i `children[bodyChildIndex]` promasi element. Analiza
  // indeks racuna nad SVOM djecom tijela, pa i ovdje sdt mora biti jedno dijete.
  const tokens = /<\/?w:(p|tbl|sectPr|sdt)(?=[\s/>])[^>]*>/gi;
  const stack: Array<{ tag: BodyChild['tag']; start: number }> = [];
  const children: BodyChild[] = [];
  for (let match = tokens.exec(inner); match; match = tokens.exec(inner)) {
    const token = match[0];
    const tag = match[1].toLowerCase() as BodyChild['tag'];
    if (!token.startsWith('</')) {
      if (/\/\s*>$/.test(token)) children.push({ tag, start: match.index, end: match.index + token.length, xml: token });
      else stack.push({ tag, start: match.index });
    } else {
      const open = stack.pop();
      if (open && !stack.length) {
        const end = match.index + token.length;
        children.push({ tag: open.tag, start: open.start, end, xml: inner.slice(open.start, end) });
      }
    }
  }
  return { innerStart, innerEnd: close, children };
}

function hasUnsupported(xml: string): boolean {
  return /<(?:w:)?(?:ins|del|moveFrom|moveTo|fldSimple|txbxContent|sdtContent|sectPrChange)\b/i.test(xml) || /<w:instrText\b/i.test(xml);
}

function upsertChild(parentXml: string, parentTag: string, childXml: string, matcher: RegExp): string {
  if (matcher.test(parentXml)) return parentXml.replace(matcher, childXml);
  const close = parentXml.search(new RegExp(`</w:${parentTag}>`, 'i'));
  return close < 0 ? parentXml : `${parentXml.slice(0, close)}${childXml}${parentXml.slice(close)}`;
}

/**
 * T65: spojene celije (vodoravno w:gridSpan i zastarjeli w:hMerge, okomito w:vMerge).
 * equalColumns racuna JEDNU sirinu stupca i upisuje je u svaki w:gridCol i svaki w:tcW, pa bi
 * celija preko vise stupaca dobila sirinu jednog stupca i grid bi se raspao. Na takvoj tablici
 * equalColumns se zato ne primjenjuje: ni grid ni tcW se ne diraju. Ostale akcije rade kao prije.
 *
 * Krug 2: detekcija je ISTA funkcija koju koristi analiza (`hasMergedCellsXml`), s XML NCName
 * prefiksom (i ne-ASCII) i s gridSpan val=1 koji nije spajanje. Ime ostaje izvezeno radi
 * postojecih poziva i testova.
 */
export function hasMergedCells(tableXml: string): boolean {
  return hasMergedCellsXml(tableXml);
}

/**
 * T65 krug 2 (M3): trag u izlazu kad equalColumns nije proveden. Uz applied:true ide u afterLabel
 * (izvjestaj ga prikazuje po stavci changeloga); krug 3: UVIJEK i u FixerOutput.skippedActions,
 * jer bez izmjene afterLabela nema.
 */
export const EQUAL_COLUMNS_SKIPPED_NOTE = 'ujednačavanje stupaca preskočeno (spojene ćelije)';

function patchTable(xml: string, table: TableFigureRescueTable): string {
  let result = xml;
  const actions = table.actions;
  const width = table.textWidthEmu != null ? Math.max(1, Math.round(table.textWidthEmu / 635)) : null;
  if (actions.fitToTextWidth && width != null) {
    const widthXml = `<w:tblW w:w="${width}" w:type="dxa"/>`;
    const properties = result.match(/<w:tblPr\b[^>]*>[\s\S]*?<\/w:tblPr>/i)?.[0];
    if (properties) result = result.replace(properties, upsertChild(properties, 'tblPr', widthXml, /<w:tblW\b[^>]*\/>/i));
  }
  if (actions.fitToTextWidth) {
    const properties = result.match(/<w:tblPr\b[^>]*>[\s\S]*?<\/w:tblPr>/i)?.[0];
    if (properties) result = result.replace(properties, upsertChild(properties, 'tblPr', '<w:tblLayout w:type="fixed"/>', /<w:tblLayout\b[^>]*\/>/i));
  }
  if (actions.center) {
    const properties = result.match(/<w:tblPr\b[^>]*>[\s\S]*?<\/w:tblPr>/i)?.[0];
    if (properties) result = result.replace(properties, upsertChild(properties, 'tblPr', '<w:jc w:val="center"/>', /<w:jc\b[^>]*\/>/i));
  }
  const rowRe = /<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/gi;
  let rowIndex = 0;
  result = result.replace(rowRe, (rowXml) => {
    const trPrMatch = rowXml.match(/<w:trPr\b[^>]*(?:\/>|>[\s\S]*?<\/w:trPr>)/i);
    const originalTrPr = trPrMatch?.[0] || '';
    const trPr = originalTrPr && /\/\s*>$/.test(originalTrPr) ? originalTrPr.replace(/\/\s*>$/, '></w:trPr>') : originalTrPr || `<w:trPr ${W_NS}></w:trPr>`;
    let next = trPr;
    if (actions.repeatHeader && rowIndex === 0 && !/<w:tblHeader\b/i.test(next)) next = next.replace('</w:trPr>', '<w:tblHeader w:val="true"/></w:trPr>');
    if (actions.preventRowSplit && !/<w:cantSplit\b/i.test(next)) next = next.replace('</w:trPr>', '<w:cantSplit/></w:trPr>');
    rowIndex += 1;
    // T65: bez stvarne izmjene red ostaje bajt-identican. Prije se svakom redu bez w:trPr umetao
    // prazan <w:trPr> i kad nijedna akcija reda nije bila trazena, pa je zahtjev samo s
    // preskocenim equalColumns lazno javljao applied:true.
    if (next === trPr) return rowXml;
    return originalTrPr ? rowXml.replace(originalTrPr, next) : rowXml.replace(/(<w:tr\b[^>]*>)/i, `$1${next}`);
  });
  // Uvjet se racuna nad ULAZNIM XML-om tablice (`xml`), ne nad medjurezultatom.
  if (actions.equalColumns && !hasMergedCells(xml)) {
    const grid = result.match(/<w:tblGrid\b[^>]*>[\s\S]*?<\/w:tblGrid>/i)?.[0];
    const cols = grid ? [...grid.matchAll(/<w:gridCol\b[^>]*>/gi)] : [];
    if (cols.length) {
      const total = width || Number(cols.reduce((sum, col) => sum + Number(col[0].match(/w:w="(\d+)"/i)?.[1] || 0), 0));
      const each = Math.max(1, Math.round(total / cols.length));
      result = result.replace(grid!, grid!.replace(/<w:gridCol\b[^>]*>/gi, '<w:gridCol w:w="' + each + '"/>'));
      result = result.replace(/<w:tcW\b[^>]*>/gi, `<w:tcW w:w="${each}" w:type="dxa"/>`);
    }
  }
  if (actions.applyProfileTypography) {
    const typography = table.typography || {};
    const before = Number.isFinite(typography.beforePt) ? Math.max(0, Math.min(14400, Math.round(typography.beforePt! * 20))) : 0;
    const after = Number.isFinite(typography.afterPt) ? Math.max(0, Math.min(14400, Math.round(typography.afterPt! * 20))) : 0;
    // Elementi idu na mjesto iz sheme (CT_PPr i CT_RPr su xsd:sequence): dopisivanje na kraj ili
    // pocetak kontejnera daje `w:spacing` iza `w:jc` i `w:sz` ispred `w:b`, sto Word smije
    // prijaviti kao ostecen dokument. Vidi `ooxml-child-order.ts`.
    result = result.replace(/<w:pPr\b([^>]*)>([\s\S]*?)<\/w:pPr>/gi, (match) => {
      const spacing = `<w:spacing w:before="${before}" w:after="${after}"/>`;
      return upsertChildInSchemaOrder(match, 'pPr', spacing, 'spacing') ?? match;
    });
    result = result.replace(/<w:p\b[^>]*>(?!\s*<w:pPr\b)/gi, (tag) => `${tag}<w:pPr><w:spacing w:before="${before}" w:after="${after}"/></w:pPr>`);
    if (typography.font || Number.isFinite(typography.sizePt)) {
      result = result.replace(/<w:rPr\b([^>]*)>([\s\S]*?)<\/w:rPr>/gi, (match) => {
        let next = match;
        if (typography.font) {
          const fontXml = `<w:rFonts w:ascii="${escapeXml(typography.font)}" w:hAnsi="${escapeXml(typography.font)}" w:cs="${escapeXml(typography.font)}"/>`;
          next = upsertChildInSchemaOrder(next, 'rPr', fontXml, 'rFonts') ?? next;
        }
        if (Number.isFinite(typography.sizePt)) {
          const halfPoints = Math.max(2, Math.min(144, Math.round(typography.sizePt! * 2)));
          next = upsertChildInSchemaOrder(next, 'rPr', `<w:sz w:val="${halfPoints}"/>`, 'sz') ?? next;
          next = upsertChildInSchemaOrder(next, 'rPr', `<w:szCs w:val="${halfPoints}"/>`, 'szCs') ?? next;
        }
        return next;
      });
      result = result.replace(/<w:r\b[^>]*>(?!\s*<w:rPr\b)/gi, (tag) => {
        const font = typography.font ? `<w:rFonts w:ascii="${escapeXml(typography.font)}" w:hAnsi="${escapeXml(typography.font)}" w:cs="${escapeXml(typography.font)}"/>` : '';
        const size = Number.isFinite(typography.sizePt) ? `<w:sz w:val="${Math.max(2, Math.min(144, Math.round(typography.sizePt! * 2)))}"/><w:szCs w:val="${Math.max(2, Math.min(144, Math.round(typography.sizePt! * 2)))}"/>` : '';
        return `${tag}${font || size ? `<w:rPr>${font}${size}</w:rPr>` : ''}`;
      });
    }
  }
  return result;
}

function isSourceParagraph(child: BodyChild | undefined): boolean {
  if (child?.tag !== 'p') return false;
  const text = [...child.xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
  return /^\s*(?:izvor|source)\s*:/i.test(text);
}

function patchSourceParagraph(xml: string): string {
  let result = patchParagraph(xml, 'left', false);
  const pPr = result.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/i)?.[0];
  if (!pPr) return result;
  const spacing = '<w:spacing w:before="0" w:after="0"/>';
  const patched = upsertChildInSchemaOrder(pPr, 'pPr', spacing, 'spacing') ?? pPr;
  return result.replace(pPr, () => patched);
}

function patchParagraph(xml: string, align: 'left' | 'center' | 'right' = 'center', keepNext = false): string {
  let result = xml;
  const pPr = result.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/i)?.[0] || `<w:pPr ${W_NS}></w:pPr>`;
  // Mjesta iz sheme (CT_PPr): `w:keepNext` je drugi, `w:jc` ide iza `w:spacing` i `w:ind`.
  let next = upsertChildInSchemaOrder(pPr, 'pPr', `<w:jc w:val="${align}"/>`, 'jc') ?? pPr;
  if (keepNext && !/<w:keepNext\b/i.test(next)) next = insertChildInSchemaOrder(next, 'pPr', '<w:keepNext/>', 'keepNext') ?? next;
  return result.includes('<w:pPr') ? result.replace(pPr, next) : result.replace(/(<w:p\b[^>]*>)/i, `$1${next}`);
}

function patchFigure(xml: string, figure: TableFigureRescueFigure): string {
  let result = xml;
  const extent = result.match(/<wp:extent\b[^>]*>/i)?.[0];
  const cx = Number(extent?.match(/cx="(\d+)"/i)?.[1] || 0);
  const cy = Number(extent?.match(/cy="(\d+)"/i)?.[1] || 0);
  if (figure.actions.constrainToTextWidth && figure.maxWidthEmu && cx > figure.maxWidthEmu && cx > 0 && cy > 0) {
    const newCx = Math.round(figure.maxWidthEmu);
    const newCy = Math.round(cy * newCx / cx);
    result = result.replace(extent!, extent!.replace(/cx="\d+"/i, `cx="${newCx}"`).replace(/cy="\d+"/i, `cy="${newCy}"`));
    result = result.replace(/<a:ext\b[^>]*>/i, (value) => value.replace(/cx="\d+"/i, `cx="${newCx}"`).replace(/cy="\d+"/i, `cy="${newCy}"`));
  }
  if (figure.actions.removeWrapping && /<wp:anchor\b/i.test(result)) {
    // Tekst ide iznad i ispod slike. `wrapNone` bi sliku stavio PREKO teksta, a Word uz Tight i Through
    // pise poligon, pa se zamjenjuje cijeli element, ne samo otvarajuca oznaka.
    result = result.replace(/<wp:wrap(Square|Tight|Through)\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/wp:wrap\1>)/gi, '<wp:wrapTopAndBottom/>');
  }
  if (figure.altText != null) {
    const alt = escapeXml(figure.altText.trim());
    if (alt.length > 500) return result;
    if (/<wp:docPr\b/i.test(result)) {
      result = result.replace(/(<wp:docPr\b[^>]*?)\s+descr="[^"]*"/i, `$1 descr="${alt}"`);
      if (!/descr="/i.test(result.match(/<wp:docPr\b[^>]*>/i)?.[0] || '')) result = result.replace(/<wp:docPr\b[^>]*>/i, (tag) => tag.replace(/\s*\/>$/, '') + ` descr="${alt}"/>`);
    }
  }
  return result;
}

function tableAlreadyPatched(xml: string, target: TableFigureRescueTable): boolean {
  const properties = xml.match(/<w:tblPr\b[^>]*>[\s\S]*?<\/w:tblPr>/i)?.[0] || '';
  if (target.actions.fitToTextWidth && !/<w:tblLayout\b[^>]*w:type="fixed"/i.test(properties)) return false;
  if (target.actions.center && !/<w:jc\b[^>]*w:val="center"/i.test(properties)) return false;
  if (target.actions.repeatHeader && !/<w:tblHeader\b/i.test(xml)) return false;
  if (target.actions.preventRowSplit && /<w:tr\b[\s\S]*?<\/w:tr>/gi.test(xml) && (xml.match(/<w:cantSplit\b/gi) || []).length < (xml.match(/<w:tr\b/gi) || []).length) return false;
  return Object.values(target.actions).some(Boolean);
}

function figureAlreadyPatched(xml: string, target: TableFigureRescueFigure): boolean {
  if (target.actions.removeWrapping && /<wp:wrap(?:Square|Tight|Through)\b/i.test(xml)) return false;
  if (target.altText != null && !new RegExp(`descr="${target.altText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'i').test(xml)) return false;
  return Object.values(target.actions).some(Boolean) || target.altText != null;
}

function paragraphFingerprint(xml: string): string { return anchorFingerprintForXml('figure', xml); }

function sectionXml(documentXml: string, landscape: boolean): string | null {
  const match = documentXml.match(/<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/i);
  if (!match) return null;
  let result = match[0];
  const page = result.match(/<w:pgSz\b[^>]*>/i);
  if (!page) return null;
  const width = page[0].match(/w:w="(\d+)"/i)?.[1];
  const height = page[0].match(/w:h="(\d+)"/i)?.[1];
  if (!width || !height) return null;
  result = result.replace(page[0], page[0].replace(/w:w="\d+"/i, `w:w="${landscape ? height : width}"`).replace(/w:h="\d+"/i, `w:h="${landscape ? width : height}"`));
  if (!/<w:type\b/i.test(result)) result = result.replace(/<w:sectPr\b[^>]*>/i, '$&<w:type w:val="nextPage"/>');
  return result;
}

function addSectionToParagraph(paragraphXml: string, section: string): string {
  if (/<w:sectPr\b/i.test(paragraphXml)) return paragraphXml;
  const pPr = paragraphXml.match(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/i)?.[0];
  if (pPr) return paragraphXml.replace(pPr, pPr.replace('</w:pPr>', section + '</w:pPr>'));
  return paragraphXml.replace(/(<w:p\b[^>]*>)/i, `$1<w:pPr>${section}</w:pPr>`);
}

export function tableFigureRescueFixer(parts: DocxXmlParts, params: TableFigureRescueParams): FixerOutput {
  if (!params || params.version !== 1 || !Array.isArray(params.tables) || !Array.isArray(params.figures)) return noOp(parts, 'invalid-params');
  if (params.tables.length > 500 || params.figures.length > 500) return noOp(parts, 'invalid-params');
  const layout = bodyChildren(parts.documentXml);
  if (!layout) return noOp(parts, 'unsupported-structure');
  const operations = [...params.tables, ...params.figures];
  // RE-56 (isti obrazac, drugi fixer): jedinstvenost se provjerava po IDENTITETU, ne po otisku
  // sadrzaja. Otisak se racuna iz XML-a elementa, pa dvije bajt-identicne tablice (dvaput ubacen
  // isti prazan predlozak) imaju isti otisak i cijeli popravak je odustajao s 'invalid-params'.
  // Otisak i dalje sluzi provjeri sidra nize; ovdje je kljuc id, koji nosi i redni broj.
  const keys = new Set<string>();
  for (const target of operations) {
    if (!target || typeof target.id !== 'string' || !target.anchorFingerprint || keys.has(target.id)) return noOp(parts, 'invalid-params');
    keys.add(target.id);
  }
  const replacements = new Map<number, string>();
  const insertBefore = new Map<number, string>();
  const insertAfter = new Map<number, string>();
  let changed = false;
  let skippedEqualColumns = false;
  // Tablica kojoj je equalColumns bio JEDINA trazena akcija, a preskocen je: za nju Lekta nista
  // ne moze napraviti, pa bez druge izmjene to nije 'already-ok' nego 'unsupported-structure'.
  let skippedWithoutOtherActions = false;
  // Slozena tablica ili slika ostaje kakva jest i ne zaustavlja popravak ostalih.
  let blocked: NonNullable<FixerOutput['reason']> | undefined;
  let blockedCount = 0;
  const block = (reason: NonNullable<FixerOutput['reason']>): void => { blocked ??= reason; blockedCount++; };
  for (const table of params.tables) {
    const child = layout.children[table.bodyChildIndex];
    if (!child || child.tag !== 'tbl') { block('no-target'); continue; }
    if (hasUnsupported(child.xml)) { block('unsupported-structure'); continue; }
    if (anchorFingerprintForXml('table', child.xml) !== table.anchorFingerprint && !tableAlreadyPatched(child.xml, table)) { block('unsupported-structure'); continue; }
    if (table.actions.equalColumns && hasMergedCells(child.xml)) {
      skippedEqualColumns = true;
      const otherActions = Object.entries(table.actions).some(([key, value]) => key !== 'equalColumns' && value === true);
      if (!otherActions && !table.landscape?.enabled) skippedWithoutOtherActions = true;
    }
    const next = patchTable(child.xml, table);
    if (next !== child.xml) changed = true;
    replacements.set(table.bodyChildIndex, next);
    if (table.actions.separateSource && table.source) {
      const byAnchor = layout.children.findIndex((entry) => entry.tag === 'p' && anchorFingerprintForXml('figure', entry.xml) === table.source!.anchorFingerprint);
      // Raniji zahvat (tipografija, poveznica) mijenja otisak retka izvora; tada vrijedi redak "Izvor:" uz tablicu.
      const sourceIndex = byAnchor >= 0 ? byAnchor : [1, 2, 3].map((step) => table.bodyChildIndex + step).find((i) => isSourceParagraph(layout.children[i])) ?? -1;
      if (sourceIndex >= 0) {
        const source = layout.children[sourceIndex].xml;
        const patched = patchSourceParagraph(source);
        replacements.set(sourceIndex, patched);
        if (patched !== source) changed = true;
      } else if (!tableAlreadyPatched(child.xml, table)) block('no-target');
    }
    if (table.landscape?.enabled) {
      if (!table.landscape.confirmed) return noOp(parts, 'invalid-params');
      const beforeIndex = table.bodyChildIndex - 1;
      const afterIndex = table.bodyChildIndex + 1;
      const before = layout.children[beforeIndex];
      const after = layout.children[afterIndex];
      if (!before || before.tag !== 'p' || !after || before.xml.includes('sectPr') || after.xml.includes('sectPr') || paragraphFingerprint(before.xml) !== table.landscape.beforeFingerprint || paragraphFingerprint(after.xml) !== table.landscape.afterFingerprint) return noOp(parts, 'unsupported-structure');
      const landscapeSection = sectionXml(parts.documentXml, true);
      const portraitSection = sectionXml(parts.documentXml, false);
      if (!landscapeSection || !portraitSection) return noOp(parts, 'unsupported-structure');
      replacements.set(beforeIndex, addSectionToParagraph(before.xml, landscapeSection));
      insertAfter.set(table.bodyChildIndex, `<w:p><w:pPr>${portraitSection}</w:pPr></w:p>`);
      changed = true;
    }
  }
  // Isto brojenje kao `analyzeElementStructure`: prvi crtez odlomka koji nije okvir s tekstom. Potpis
  // rukom (Ink) nosi sliku samo u `mc:Fallback`, pa nije slika rada.
  const crtezi = layout.children.flatMap((entry, i) => {
    if (entry.tag !== 'p') return [];
    const crtez = [...entry.xml.matchAll(/<w:drawing\b[\s\S]*?<\/w:drawing>/g)].map((m) => m[0]).find((xml) => !/<w:txbxContent\b/.test(xml)) ?? /<w:pict\b[\s\S]*?<\/w:pict>/.exec(entry.xml)?.[0];
    return crtez && /<(?:\w+:)?(?:blip|imagedata)\b/i.test(crtez) !== /<(?:\w+:)?chart\b/i.test(crtez) ? [i] : [];
  });
  for (const figure of params.figures) {
    let index = layout.children.findIndex((entry) => entry.tag === 'p' && anchorFingerprintForXml('figure', entry.xml) === figure.anchorFingerprint);
    const poOtisku = index >= 0;
    // Otisak se mijenja cim odlomak dirne raniji zahvat ili prijasnji prolaz. Redni broj slike tada
    // jos vrijedi, pa se ne smije uzeti prva slika u radu (stari pad: lazna tvrdnja da je popravljeno).
    if (!poOtisku) index = crtezi[figure.drawingIndex] ?? -1;
    const located = layout.children[index];
    if (!located || located.tag !== 'p') { block('no-target'); continue; }
    if (hasUnsupported(located.xml)) { block('unsupported-structure'); continue; }
    if (!poOtisku && anchorFingerprintForXml('chart', located.xml) !== figure.anchorFingerprint && !figureAlreadyPatched(located.xml, figure)) { block('unsupported-structure'); continue; }
    let next = patchFigure(located.xml, figure);
    if (figure.actions.center || figure.actions.keepWithCaption) next = patchParagraph(next, 'center', figure.actions.keepWithCaption === true);
    if (next !== located.xml) changed = true;
    replacements.set(index, next);
  }
  // T65: kad je equalColumns bio jedina akcija tablice i preskocen je zbog spojenih celija, istina
  // je da tu akciju Lekta ne moze sigurno izvesti ('unsupported-structure', izvjestaj: "nije bilo
  // moguce"). Krug 2: ako je ista tablica trazila i druge akcije, a nista se nije promijenilo, te
  // su akcije vec na cilju, pa je odgovor 'already-ok'. Krug 3: fixer ne razlikuje prvi prolaz od
  // drugog (ostale akcije mogu biti na cilju vec u ulaznom dokumentu), pa preskok equalColumns ide
  // u skippedActions i uz applied:false; bez toga 'already-ok' ne bi nosio nikakav trag preskoka.
  const skipped = [...(skippedEqualColumns ? [EQUAL_COLUMNS_SKIPPED_NOTE] : []), ...(blockedCount ? [`složene tablice i slike nisu mijenjane (${blockedCount})`] : [])];
  const skippedActions = skipped.length ? skipped : undefined;
  if (!changed) return noOp(parts, blocked ?? (skippedWithoutOtherActions ? 'unsupported-structure' : 'already-ok'), skippedActions);
  let inner = layout.children.map((child, index) => `${insertBefore.get(index) ?? ''}${replacements.get(index) ?? child.xml}${insertAfter.get(index) ?? ''}`).join('');
  const nextDocument = parts.documentXml.slice(0, layout.innerStart) + inner + parts.documentXml.slice(layout.innerEnd);
  // T65 krug 2 (M3): mijesani zahtjev s preskocenim equalColumns ne smije izgledati kao potpuno
  // primijenjen. afterLabel ide u changelog, a renderSummary u repair-panelu ga prikazuje po stavci
  // (isti obrazac kao napomena o ponovljenom tekstu u apply-fixers.ts). FixerOutput se ne siri.
  const afterLabel = skippedEqualColumns ? `spašene tablice i slike; ${EQUAL_COLUMNS_SKIPPED_NOTE}` : 'spašene tablice i slike';
  return { parts: { ...parts, documentXml: nextDocument }, applied: true, beforeLabel: 'tablice i slike', afterLabel, ...(skippedActions ? { skippedActions } : {}) };
}

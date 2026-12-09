import { bibliographyAnchorFingerprint } from '../analysis/bibliography-structure.ts';
import { parseReference } from '../citations/parse-reference.ts';
import type { DocxXmlParts, FixerOutput } from './fixers.ts';
import { directChildOpeningTag, upsertChildInSchemaOrder } from './ooxml-child-order.ts';

export interface BibliographyRepairEntryTarget {
  id: string;
  paragraphIndices: number[];
  anchorFingerprint: string;
  remove?: boolean;
  replacementText?: string;
  normalizeText?: boolean;
  hyperlink?: 'doi' | 'url';
}

export interface BibliographyRepairParams {
  version: 1;
  profileFingerprint?: string;
  entries: BibliographyRepairEntryTarget[];
  order?: string[];
  options?: {
    hangingIndentTwips?: number;
    beforeTwentieths?: number;
    afterTwentieths?: number;
    stripUrlTerminalPunctuation?: boolean;
  };
  suffixes?: Array<{ entryId: string; suffix: string; citationParagraphIndices?: number[] }>;
}

interface Range { start: number; end: number; index: number; }

const NO_OP = (parts: DocxXmlParts, reason: FixerOutput['reason']): FixerOutput => ({
  parts, applied: false, beforeLabel: '', afterLabel: '', reason,
});

function decodeXml(value: string): string {
  return value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCodePoint(Number.parseInt(n, 16)));
}

function encodeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function paragraphRanges(xml: string): Range[] {
  const masked = xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>/g, (m) => ' '.repeat(m.length));
  const tokenRe = /<w:p(?=[\s/>])[^>]*\/?>|<\/w:p\s*>/g;
  const stack: number[] = [];
  const ranges: Range[] = [];
  let token: RegExpExecArray | null;
  while ((token = tokenRe.exec(masked))) {
    if (/^<\/w:p/.test(token[0])) {
      const start = stack.pop();
      if (start !== undefined) ranges.push({ start, end: token.index + token[0].length, index: ranges.length + 1 });
    } else if (/\/\s*>$/.test(token[0])) {
      ranges.push({ start: token.index, end: token.index + token[0].length, index: ranges.length + 1 });
    } else stack.push(token.index);
  }
  return ranges.sort((a, b) => a.start - b.start).map((range, index) => ({ ...range, index: index + 1 }));
}

function paragraphText(block: string): string {
  return [...block.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((match) => decodeXml(match[1])).join('');
}

function isUnsupported(block: string): boolean {
  return /<w:(?:fldSimple|instrText|sdt|ins|del|moveFrom|moveTo|tbl|txbxContent|drawing|pict|object)\b|<w:hyperlink\b/.test(block);
}

function isInsideExcludedContainer(xml: string, range: Range): boolean {
  const before = xml.slice(0, range.start);
  const openTable = before.lastIndexOf('<w:tc');
  const closeTable = before.lastIndexOf('</w:tc>');
  const openTextBox = before.lastIndexOf('<w:txbxContent');
  const closeTextBox = before.lastIndexOf('</w:txbxContent>');
  return openTable > closeTable || openTextBox > closeTextBox;
}

/**
 * Samozatvarajuci `w:<local>` koji ZADRZAVA atribute postojeceg izravnog djeteta i postavlja samo
 * trazene. Do 2026-12-09 je novi element zamjenjivao cijeli postojeci, pa su nestajali `w:line`,
 * `w:lineRule`, `w:left`, `w:right` i ostalo sto zapis literature vec ima. Uklanjaju se samo
 * atributi koji bi trazenu vrijednost nadjacali (`w:hangingChars` nad `w:hanging`, `w:firstLine`
 * koji s `w:hanging` ne smije stajati, `w:beforeLines` i `w:beforeAutospacing` nad `w:before`).
 */
function mergedChild(pPr: string, local: 'ind' | 'spacing', set: Array<[string, string]>, drop: readonly string[]): string {
  const existing = directChildOpeningTag(pPr, local) ?? '';
  const attrs: Array<[string, string]> = [...existing.matchAll(/\s([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
    .map((m): [string, string] => [m[1], m[2] ?? m[3] ?? ''])
    .filter(([name]) => !drop.includes(name));
  for (const [name, value] of set) {
    const at = attrs.findIndex(([n]) => n === name);
    if (at >= 0) attrs[at] = [name, value]; else attrs.push([name, value]);
  }
  return `<w:${local}${attrs.map(([n, v]) => ` ${n}="${v}"`).join('')}/>`;
}

function setPPr(block: string, options: BibliographyRepairParams['options']): string {
  if (!options) return block;
  const indSet: Array<[string, string]> = options.hangingIndentTwips !== undefined ? [['w:hanging', String(Math.trunc(options.hangingIndentTwips))]] : [];
  const spacingSet: Array<[string, string]> = [];
  if (options.beforeTwentieths !== undefined) spacingSet.push(['w:before', String(Math.trunc(options.beforeTwentieths))]);
  if (options.afterTwentieths !== undefined) spacingSet.push(['w:after', String(Math.trunc(options.afterTwentieths))]);
  if (!indSet.length && !spacingSet.length) return block;
  const out = block;
  const spacingDrop = spacingSet.flatMap(([name]) => (name === 'w:before' ? ['w:beforeLines', 'w:beforeAutospacing'] : ['w:afterLines', 'w:afterAutospacing']));
  const indDrop = ['w:hangingChars', 'w:firstLine', 'w:firstLineChars'];
  const ind = (pPr: string) => (indSet.length ? mergedChild(pPr, 'ind', indSet, indDrop) : '');
  const spacing = (pPr: string) => (spacingSet.length ? mergedChild(pPr, 'spacing', spacingSet, spacingDrop) : '');
  /**
   * Mjesto iz sheme CT_PPr (`w:spacing` ispred `w:ind`, oba ispred `w:jc` i `w:rPr`), ne ispred
   * `</w:pPr>`. Do 2026-12-09 su oba isla na kraj, pa je novi `w:pPr` imao `w:ind` ispred
   * `w:spacing`, a postojeci ih je dobivao iza `w:jc` i `w:rPr`; Word sekvencu provjerava strogo.
   */
  const patchPPr = (pPr: string) => {
    let next = pPr;
    if (indSet.length) next = upsertChildInSchemaOrder(next, 'pPr', ind(next), 'ind') ?? next;
    if (spacingSet.length) next = upsertChildInSchemaOrder(next, 'pPr', spacing(next), 'spacing') ?? next;
    return next;
  };
  if (/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/.test(out)) return out.replace(/<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/, patchPPr);
  const pPr = `<w:pPr>${spacing('')}${ind('')}</w:pPr>`;
  return out.replace(/(<w:p(?:\s[^>]*)?>)/, `$1${pPr}`);
}

function normalizePlainText(text: string, stripUrlTerminalPunctuation = false): string {
  let out = text.replace(/[ \t]+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
  out = out.replace(/(?:https?:\/\/doi\.org\/|doi:\s*)(10\.\d{4,9}\/\S+)/gi, (_m, doi: string) => `https://doi.org/${doi.replace(/[.,;]+$/, '')}`);
  if (stripUrlTerminalPunctuation) out = out.replace(/(https?:\/\/\S+?)[.,;:]+(?=(?:\s|$))/gi, '$1');
  return out;
}

function replaceSingleTextNode(block: string, replacement: string): string | null {
  const nodes = [...block.matchAll(/<w:t\b([^>]*)>([\s\S]*?)<\/w:t>/g)];
  if (nodes.length !== 1) return null;
  const match = nodes[0];
  return block.slice(0, match.index) + `<w:t${match[1]}>${encodeXml(replacement)}</w:t>` + block.slice((match.index ?? 0) + match[0].length);
}

/**
 * Godina izdanja iz PARSIRANOG zapisa, ne prva godina u tekstu.
 *
 * Do 2026-12-09 je sufiks isao na prvu godinu 18xx do 20xx u odlomku, pa je zapis
 * "Antic, Ana. Rat 1991. Zagreb, 2021." dobivao "1991a": godinu iz naslova, ne godinu izdanja.
 */
function publicationYear(text: string): string | null {
  return String(parseReference(text, 'auto').fields.year ?? '').match(/^((?:18|19|20)\d{2})$/)?.[1] ?? null;
}

/** Presavija dijakritiku i velika slova, a cuva razmake i interpunkciju (za trazenje citata). */
function foldText(value: string): string {
  return value.replace(/[đĐ]/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Prezime prvog autora iz parsiranog zapisa, presavijeno; `null` kad ga parser ne nadje. */
function firstAuthorSurname(text: string): string | null {
  const authors = String(parseReference(text, 'auto').fields.authors ?? '');
  const surname = foldText((authors.split(/[;\n]/)[0] ?? '').split(',')[0] ?? '').trim();
  return /\p{L}/u.test(surname) ? surname : null;
}

/**
 * Polozaj godine izdanja u tekstu zapisa, ili `null` kad nije jednoznacan.
 *
 * Godina se trazi kao samostalan broj bez slova iza, pa zapis s vec dodanim slovom ("2021a") nema
 * pogodak i druga primjena ne dodaje drugo slovo. Kad se godina javlja vise puta, prednost ima
 * jedina pojava u zagradi ("(2021)"); inace se ne pogadja i sufiks se ne dodaje.
 */
function publicationYearOffset(text: string): number | null {
  const year = publicationYear(text);
  if (!year) return null;
  const hits = [...text.matchAll(new RegExp(`(?<!\\d)${year}(?![\\da-z])`, 'gi'))].map((match) => match.index ?? 0);
  if (hits.length === 1) return hits[0];
  const inParens = hits.filter((index) => text[index - 1] === '(');
  return inParens.length === 1 ? inParens[0] : null;
}

function withSuffix(text: string, suffix: string | undefined): string {
  if (!suffix || !/^[a-z]$/i.test(suffix)) return text;
  const at = publicationYearOffset(text);
  if (at === null) return text;
  return text.slice(0, at + 4) + suffix.toLowerCase() + text.slice(at + 4);
}

/**
 * Spominje li ijedan odlomak izvan popisa literature prezime i godinu zapisa.
 *
 * Fixer ne zna kojem od dvaju zapisa istog autora i godine pripada "(Antic, 2021)" u tekstu, pa
 * takav citat ne moze azurirati zajedno sa zapisom. Sufiks samo u literaturi stvorio bi nesklad
 * ("2021a" u literaturi, "2021" u tekstu), sto je gore od nedodanog sufiksa.
 */
function citedOutsideBibliography(texts: readonly string[], surname: string, year: string): boolean {
  const escaped = surname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?<!\\p{L})${escaped}(?!\\p{L})[^\\n]{0,80}?(?<!\\d)${year}(?!\\d)`, 'u');
  return texts.some((text) => pattern.test(foldText(text)));
}

type EntryMap = Map<string, { target: BibliographyRepairEntryTarget; range: Range; block: string }>;

interface SuffixPlan {
  letters: Map<string, string>;
  /** Zatrazeni sufiksi koji NISU dodani (samotni zapis, slozen blok, citat u tekstu). */
  withheld: number;
}

/**
 * Sufiks a/b/c dodjeljuje se po GRUPI, i to samo kad je cijela grupa sigurna.
 *
 * Uvjeti (svi moraju vrijediti):
 * 1. nakon uklanjanja duplikata u grupi istog prvog autora i godine izdanja ostaju barem dva zapisa;
 *    do 2026-12-09 je jedini preostali zapis dobivao "2020a" bez ikakvog "2020b";
 * 2. svaki clan grupe ima jedan `<w:t>` i jednoznacnu godinu izdanja, pa sufiks dobivaju svi ili nitko;
 * 3. nijedan odlomak izvan literature ne spominje to prezime i godinu (`citedOutsideBibliography`).
 *
 * Slova se dodjeljuju redom kojim zapisi stoje nakon popravka (`order`, inace polozaj u dokumentu),
 * pa uklonjeni duplikat ne ostavlja rupu ("a" i "c" bez "b").
 */
function planSuffixes(params: BibliographyRepairParams, byId: EntryMap, outsideTexts: readonly string[]): SuffixPlan {
  const letters = new Map<string, string>();
  const requested = (params.suffixes ?? []).filter((item) => !byId.get(item.entryId)?.target.remove);
  let withheld = (params.suffixes ?? []).length - requested.length;
  const groups = new Map<string, Array<{ id: string; ok: boolean }>>();
  for (const { entryId } of requested) {
    const item = byId.get(entryId);
    if (!item) { withheld++; continue; }
    const text = item.target.replacementText ?? paragraphText(item.block);
    const surname = firstAuthorSurname(text);
    const year = publicationYear(text);
    if (!surname || !year) { withheld++; continue; }
    const ok = !isUnsupported(item.block)
      && (item.block.match(/<w:t\b[^>]*>/g) ?? []).length === 1
      && withSuffix(text, 'a') !== text;
    const key = `${surname}|${year}`;
    const group = groups.get(key) ?? [];
    group.push({ id: entryId, ok });
    groups.set(key, group);
  }
  const position = (id: string): number => {
    const ordered = params.order?.indexOf(id) ?? -1;
    return ordered >= 0 ? ordered : byId.get(id)?.range.index ?? 0;
  };
  for (const [key, members] of groups) {
    const separator = key.lastIndexOf('|');
    const surname = key.slice(0, separator);
    const year = key.slice(separator + 1);
    if (members.length < 2 || members.some((member) => !member.ok) || citedOutsideBibliography(outsideTexts, surname, year)) {
      withheld += members.length;
      continue;
    }
    [...members].sort((a, b) => position(a.id) - position(b.id)).forEach((member, index) => letters.set(member.id, String.fromCharCode(97 + index)));
  }
  return { letters, withheld };
}

function nextRelationshipId(xml: string): string {
  let max = 0;
  for (const match of xml.matchAll(/\bId="rId(\d+)"/g)) max = Math.max(max, Number(match[1]));
  return `rId${max + 1}`;
}

function addExternalHyperlink(block: string, rels: string, target: string): { block: string; rels: string } | null {
  if (!rels || !/<Relationships\b/.test(rels) || !/<w:r\b[^>]*>[\s\S]*?<w:t\b/.test(block)) return null;
  const id = nextRelationshipId(rels);
  const relationship = `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${encodeXml(target)}" TargetMode="External"/>`;
  const run = block.match(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/);
  if (!run || /<w:r\b[^>]*>[\s\S]*?<w:t\b[\s\S]*?<w:t\b/.test(block)) return null;
  const wrapped = `<w:hyperlink r:id="${id}">${run[0]}</w:hyperlink>`;
  return { block: block.replace(run[0], wrapped), rels: rels.replace('</Relationships>', `${relationship}</Relationships>`) };
}

function transformBlock(block: string, target: BibliographyRepairEntryTarget, options?: BibliographyRepairParams['options']): { block: string; rels?: string; changed: boolean } {
  if (isUnsupported(block)) return { block, changed: false };
  let next = block;
  const before = paragraphText(block);
  if (target.replacementText !== undefined) {
    const replaced = replaceSingleTextNode(next, target.replacementText);
    if (replaced === null) return { block, changed: false };
    next = replaced;
  } else if (target.normalizeText) {
    const normalized = normalizePlainText(before, options?.stripUrlTerminalPunctuation === true);
    if (normalized !== before) {
      const replaced = replaceSingleTextNode(next, normalized);
      if (replaced === null) return { block, changed: false };
      next = replaced;
    }
  }
  next = setPPr(next, options);
  return { block: next, changed: next !== block };
}

export function bibliographyRepairFixer(parts: DocxXmlParts, params: BibliographyRepairParams): FixerOutput {
  if (params.version !== 1 || !Array.isArray(params.entries) || params.entries.length === 0) return NO_OP(parts, 'invalid-params');
  if (params.entries.length > 500 || new Set(params.entries.map((entry) => entry.id)).size !== params.entries.length) return NO_OP(parts, 'invalid-params');
  const ranges = paragraphRanges(parts.documentXml);
  const byId = new Map<string, { target: BibliographyRepairEntryTarget; range: Range; block: string }>();
  const usedParagraphIndices = new Set<number>();
  for (const target of params.entries) {
    if (!target || !target.id || !Array.isArray(target.paragraphIndices) || target.paragraphIndices.length !== 1) return NO_OP(parts, 'invalid-params');
    const paragraphIndex = target.paragraphIndices[0];
    if (!Number.isInteger(paragraphIndex) || paragraphIndex < 1 || paragraphIndex > ranges.length) return NO_OP(parts, 'invalid-params');
    if (usedParagraphIndices.has(paragraphIndex)) return NO_OP(parts, 'invalid-params');
    usedParagraphIndices.add(paragraphIndex);
    const range = ranges[paragraphIndex - 1];
    const block = parts.documentXml.slice(range.start, range.end);
    if (isInsideExcludedContainer(parts.documentXml, range)) return NO_OP(parts, 'unsupported-structure');
    const suffix = params.suffixes?.find((item) => item.entryId === target.id)?.suffix;
    const currentText = paragraphText(block);
    const expectedText = withSuffix(target.replacementText ?? '', suffix);
    const anchorMatches = bibliographyAnchorFingerprint([paragraphIndex], currentText) === target.anchorFingerprint;
    // Nakon prve primjene recept više nema izvorni fingerprint ako je zamijenjen
    // tekst zapisa. Prihvaćamo samo točno potvrđeni završni tekst, nikada samo
    // sličan sadržaj, kako bi druga primjena vratila `already-ok` bez slabljenja
    // zaštite od zastarjelog anchora.
    // Sufiks se smije i uskratiti (vidi `planSuffixes`), pa je potvrdjen i zavrsni tekst bez njega.
    const alreadyReplaced = !target.remove && target.replacementText !== undefined
      && (currentText === expectedText || currentText === target.replacementText);
    /**
     * `stale-anchor`, ne `invalid-params`.
     *
     * Ova grana se okida kad se otisak odlomka NE poklapa s poslanim, dakle kad se dokument
     * pomaknuo ispod recepta. To je definicija zastarjelog sidra; `invalid-params` znaci da je
     * zahtjev sam po sebi neispravan, sto ovdje nije istina i salje na krivi trag.
     *
     * IZMJERENO 2026-08-31: fixer je na 8 od 38 stvarnih studentskih radova odbijao zahtjev uz
     * `invalid-params`, a uzrok je bio tocno ovo. Kriva oznaka je pri trazenju uzroka dala dvije
     * krive hipoteze (brojanje odlomaka u tablicama, pa validacija parametara), obje odbacene tek
     * mjerenjem. Reason je dijagnostika, pa mora biti tocan.
     */
    if (!anchorMatches && !alreadyReplaced) return NO_OP(parts, 'stale-anchor');
    byId.set(target.id, { target, range, block });
  }
  if (params.order?.length) {
    const order = params.order;
    if (order.length !== byId.size || new Set(order).size !== order.length || order.some((id) => !byId.has(id))) return NO_OP(parts, 'invalid-params');
  }
  if (params.suffixes?.length) {
    const suffixIds = params.suffixes.map((suffix) => suffix.entryId);
    if (new Set(suffixIds).size !== suffixIds.length || params.suffixes.some((suffix) => !byId.has(suffix.entryId) || !/^[a-z]$/i.test(suffix.suffix))) return NO_OP(parts, 'invalid-params');
  }

  const targetIndices = new Set([...byId.values()].map((item) => item.range.index));
  const footnoteXml = parts.footnotesXml ?? '';
  const outsideTexts = [
    ...ranges.filter((range) => !targetIndices.has(range.index)).map((range) => paragraphText(parts.documentXml.slice(range.start, range.end))),
    ...paragraphRanges(footnoteXml).map((range) => paragraphText(footnoteXml.slice(range.start, range.end))),
  ];
  const plan = planSuffixes(params, byId, outsideTexts);

  const transformed = new Map<string, string>();
  let rels = parts.documentRelsXml;
  // RE-48: zapis koji se ne da SIGURNO preoblikovati preskace se pojedinacno i ostaje netaknut;
  // prije se radio `return NO_OP(...)` pa je jedan takav zapis obarao cijeli popravak literature
  // (na stvarnom radu: 31 zapis, nijedan obradjen zbog jednog naslova u kurzivu). Sadrzaj se
  // NIKAD ne pogadja - neobradiv zapis se samo ne mijenja.
  let skippedEntries = 0;
  for (const [id, item] of byId) {
    if (item.target.remove) continue;
    const result = transformBlock(item.block, item.target, params.options);
    const suffix = plan.letters.get(id);
    const expectedText = withSuffix(item.target.replacementText ?? '', suffix);
    if (!result.changed && item.target.replacementText !== undefined && paragraphText(item.block) !== expectedText) {
      // Trazena zamjena teksta se ne moze primijeniti na ovaj blok: ostavi ga kakav jest.
      transformed.set(id, item.block);
      skippedEntries++;
      continue;
    }
    let block = result.block;
    if (suffix) {
      const text = paragraphText(block);
      const suffixedText = withSuffix(text, suffix);
      if (suffixedText !== text) {
        const replaced = replaceSingleTextNode(block, suffixedText);
        // Blok ima vise <w:t> cvorova (npr. naslov u kurzivu): ne zna se koji nosi godinu, pa
        // se sufiks NE dodaje. Ostale (higijenske) izmjene tog zapisa svejedno ostaju.
        if (replaced === null) skippedEntries++;
        else block = replaced;
      }
    }
    if (item.target.hyperlink && rels) {
      const text = paragraphText(block);
      const url = item.target.hyperlink === 'doi'
        ? (text.match(/https?:\/\/doi\.org\/\S+/i)?.[0] ?? '')
        : (text.match(/https?:\/\/\S+/i)?.[0] ?? '');
      if (url && !/<w:hyperlink\b/.test(block)) {
        const linked = addExternalHyperlink(block, rels, url);
        if (linked) { block = linked.block; rels = linked.rels; }
      }
    }
    transformed.set(id, block);
  }

  const targetPositions = [...byId.values()].map((item) => item.range.index).sort((a, b) => a - b);
  const orderedIds = params.order?.length ? params.order : [...byId.keys()];
  const orderedBlocks = orderedIds.map((id) => transformed.get(id)).filter((block): block is string => block !== undefined);
  let xml = parts.documentXml;
  const replacements = new Map<number, string | null>();
  if (params.order?.length) {
    targetPositions.forEach((position, index) => replacements.set(position, orderedBlocks[index] ?? null));
  } else {
    for (const [id, item] of byId) replacements.set(item.range.index, item.target.remove ? null : transformed.get(id) ?? item.block);
  }
  for (const range of [...ranges].sort((a, b) => b.start - a.start)) {
    const replacement = replacements.get(range.index);
    if (replacement === undefined) continue;
    xml = xml.slice(0, range.start) + (replacement ?? '') + xml.slice(range.end);
  }
  if (rels !== parts.documentRelsXml && !/<w:document\b[^>]*\sxmlns:r=/.test(xml)) {
    xml = xml.replace(/<w:document\b/, '<w:document xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"');
  }
  if (xml === parts.documentXml && rels === parts.documentRelsXml) return NO_OP(parts, 'already-ok');
  return {
    parts: { ...parts, documentXml: xml, ...(rels !== parts.documentRelsXml ? { documentRelsXml: rels } : {}) },
    applied: true,
    beforeLabel: `${byId.size} bibliografskih zapisa`,
    // Posteno: kad neki zapis nije bilo moguce sigurno preoblikovati (vise <w:t> cvorova, npr.
    // naslov u kurzivu), to se KAZE umjesto da "uskladjeno" pokrije i njega.
    afterLabel: `bibliografija usklađena prema potvrđenom planu${skippedEntries
      ? `; ${skippedEntries} ${skippedEntries === 1 ? 'zapis ostao' : 'zapisa ostalo'} netaknuto (složeno oblikovanje)`
      : ''}${plan.withheld
      ? `; oznaka a/b nije dodana uz ${plan.withheld} ${plan.withheld === 1 ? 'zapis' : 'zapisa'} (citat u tekstu, jedan zapis iste godine ili složen zapis)`
      : ''}`,
  };
}

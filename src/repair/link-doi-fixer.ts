import { extractBodyParagraphs, xmlDecode, xmlEncode } from '../analysis/typography-structure.ts';
import type { DocxXmlParts, FixerOutput } from './fixers.ts';
import { anchorTextOfXml as anchorTextOf, normalizeAnchorText } from './anchor-text.ts';

export type LinkDoiAction = 'make-hyperlink' | 'normalize-doi' | 'repair-spacing' | 'remove-tracking' | 'replace-canonical-url' | 'remove-link-styling';

export interface LinkDoiFixParams {
  version: 1;
  profileFingerprint?: string;
  operations: Array<{
    id: string;
    part: string;
    paragraphIndex: number;
    start: number;
    end: number;
    anchorFingerprint: string;
    /** Tekst odlomka; sidro otporno na zahvat koji dira samo oblikovanje. Neobavezno. */
    anchorText?: string;
    before: string;
    replacementText?: string;
    targetUrl?: string;
    action: LinkDoiAction;
    confirmed: true;
  }>;
}

const REL_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink';
const ALLOWED_ACTIONS = new Set<LinkDoiAction>(['make-hyperlink', 'normalize-doi', 'repair-spacing', 'remove-tracking', 'replace-canonical-url', 'remove-link-styling']);
const PROTECTED = /<w:(?:tbl|fldChar|fldSimple|instrText|sdt|ins|del|moveFrom|moveTo|txbxContent|customXml)\b|<m:oMath\b/i;

function noOp(parts: DocxXmlParts, reason: NonNullable<FixerOutput['reason']>): FixerOutput { return { parts, applied: false, beforeLabel: '', afterLabel: '', reason }; }
function decode(value: string): string { return xmlDecode(value).replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n))).replace(/&#x([\da-f]+);/gi, (_m, n: string) => String.fromCodePoint(parseInt(n, 16))); }
function encode(value: string): string { return xmlEncode(value); }
function textOf(xml: string): string { return [...xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi)].map((m) => decode(m[1])).join(''); }
function relTargetValid(value: string): boolean { try { const url = new URL(value); return (url.protocol === 'http:' || url.protocol === 'https:') && value.length <= 4000; } catch { return false; } }
function nextRelId(rels: string): string { const ids = [...rels.matchAll(/Id=["']rId(\d+)["']/gi)].map((m) => Number(m[1])); return `rId${(ids.length ? Math.max(...ids) : 0) + 1}`; }
function addRelationship(rels: string, target: string): { rels: string; id: string } {
  const existing = [...rels.matchAll(/<Relationship\b([^>]*)>/gi)].find((m) => new RegExp(`\\bType=["']${REL_TYPE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'i').test(m[1]) && new RegExp(`\\bTarget=["']${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'i').test(m[1]));
  if (existing) return { rels, id: existing[1].match(/\bId=["']([^"']+)["']/i)?.[1] ?? nextRelId(rels) };
  const id = nextRelId(rels);
  const entry = `<Relationship Id="${id}" Type="${REL_TYPE}" Target="${encode(target)}" TargetMode="External"/>`;
  if (rels.includes('</Relationships>')) return { rels: rels.replace('</Relationships>', () => `${entry}</Relationships>`), id };
  // Prva hiperveza u dokumentu bez relacija: dokument relacija se STVARA (prazan ili samozatvoreni korijen), inace
  // bi `r:id` pokazivao na relaciju koje nema i Word bi paket proglasio oštećenim.
  const selfClosing = rels.match(/<Relationships\b([^>]*?)\/>/i);
  if (selfClosing) return { rels: rels.replace(selfClosing[0], () => `<Relationships${selfClosing[1]}>${entry}</Relationships>`), id };
  return { rels: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${entry}</Relationships>`, id };
}
function updateRelationshipTarget(rels: string, id: string, target: string): string {
  return rels.replace(/<Relationship\b[^>]*>/gi, (tag) => {
    if (!new RegExp(`\\bId=["']${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'i').test(tag)) return tag;
    return /\bTarget=["'][^"']*["']/i.test(tag) ? tag.replace(/(\bTarget=["'])[^"']*(["'])/i, (_m, open: string, close: string) => `${open}${encode(target)}${close}`) : tag.replace(/\/>$/, () => ` Target="${encode(target)}"/>`);
  });
}
/**
 * Deklaracija se trazi na KORIJENU, ne bilo gdje u dokumentu.
 *
 * RE-60 (2026-09-12): uvjet je bio `/xmlns:r=["']/i.test(xml)`, dakle "ima li ovaj string igdje
 * nisku `xmlns:r=`". Dokument koji prefiks deklarira LOKALNO na nekom elementu (posve legalan XML;
 * nas vlastiti graditelj fixtura to pise na `w:footerReference`) time je prolazio kao vec
 * deklariran, pa se na korijen nije upisalo nista. Hiperveza se zatim umetne u TIJELO, izvan
 * dosega te lokalne deklaracije, i izlaz prestane biti namespace-well-formed: @xmldom/xmldom baca
 * `NamespaceError: prefix is non-null and namespace is null`.
 *
 * Uzorak je DOSLOVNO preuzet iz `ensureRelationshipsNamespace` u `xml-patch.ts`, gdje je ispravan
 * od pocetka. Ne gradi se dinamicki iz niza: repozitorij vec ima povijest escapea izgubljenog kroz
 * konkatenaciju.
 */
function ensureRNamespace(xml: string): string { return /<w:document\b[^>]*\sxmlns:r=/.test(xml) ? xml : xml.replace(/<w:document\b([^>]*)>/i, '<w:document$1 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'); }
function paragraphTextNodes(xml: string): Array<{ start: number; end: number; contentStart: number; contentEnd: number; text: string }> {
  return [...xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi)].map((match) => ({ start: match.index ?? 0, end: (match.index ?? 0) + match[0].length, contentStart: (match.index ?? 0) + match[0].indexOf('>') + 1, contentEnd: (match.index ?? 0) + match[0].length - match[0].match(/<\/w:t>$/i)![0].length, text: decode(match[1]) }));
}
/**
 * Pocetak runa koji sadrzi zadani `<w:t>` cvor.
 *
 * Trazi se `<w:r` iza kojeg slijedi razmak ili `>`, a NE puki `lastIndexOf('<w:r')`.
 *
 * IZMJERENO 2026-08-29: goli `lastIndexOf('<w:r', node.start)` gadja `<w:rPr>` i `<w:rFonts>`,
 * jer oba doslovno pocinju nizom `<w:r`. Kandidat tada ne prolazi provjeru `/^<w:r(?:\s|>)/` i
 * fixer odustaje s `unsupported-structure`. Posljedica je bila da je `link-doi-fixer` radio SAMO
 * na runu bez ijednog svojstva (`<w:r><w:t>...</w:t></w:r>`), sto Word prakticki nikad ne pise:
 *
 *   run s `<w:rFonts>` (Wordov uobicajen zapis)  -> unsupported-structure
 *   run samo s `<w:sz>`                          -> unsupported-structure
 *   run bez ijednog `<w:rPr>`                    -> popravak prolazi
 *
 * Granica rijeci se ovdje ne moze koristiti umjesto lookaheada: izmedju `r` i `P` u `<w:rPr>`
 * nema granice rijeci (oba su znakovi rijeci), pa bi taj uzorak bio tocan, ali `lastIndexOf` ne
 * prima uzorak. Zato skeniranje unatrag ide regexom.
 */
function enclosingRun(xml: string, node: { start: number; end: number }): { start: number; end: number; xml: string } | undefined {
  let start = -1;
  for (const match of xml.slice(0, node.start).matchAll(/<w:r(?=[\s>])/gi)) start = match.index ?? start;
  const end = xml.indexOf('</w:r>', node.end);
  if (start < 0 || end < 0) return undefined;
  const runEnd = end + '</w:r>'.length;
  const candidate = xml.slice(start, runEnd);
  if (!/^<w:r(?:\s|>)/i.test(candidate) || /<w:r\b[^>]*>[^<]*<w:r\b/i.test(candidate)) return undefined;
  return { start, end: runEnd, xml: candidate };
}
function runParts(run: string): { rPr: string; text: string; hasOther: boolean } | undefined {
  const textMatch = run.match(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/i);
  if (!textMatch) return undefined;
  const rPr = run.match(/<w:rPr\b[\s\S]*?<\/w:rPr>/i)?.[0] ?? '';
  const without = run.replace(textMatch[0], '').replace(rPr, '').replace(/^<w:r(?:\s[^>]*)?>|<\/w:r>$/gi, '');
  return { rPr, text: decode(textMatch[1]), hasOther: without.trim() !== '' };
}
function runWithText(rPr: string, text: string): string { return `<w:r>${rPr}<w:t xml:space="preserve">${encode(text)}</w:t></w:r>`; }
function findHyperlinkParent(xml: string, run: { start: number; end: number }): { start: number; end: number; id?: string } | undefined {
  const start = xml.lastIndexOf('<w:hyperlink', run.start);
  const end = xml.indexOf('</w:hyperlink>', run.end);
  if (start < 0 || end < 0) return undefined;
  const block = xml.slice(start, end + '</w:hyperlink>'.length);
  if (block.includes('<w:hyperlink', 1)) return undefined;
  return { start, end: end + '</w:hyperlink>'.length, id: block.match(/\br:id=["']([^"']+)["']/i)?.[1] };
}
/** Izmedju runova iste adrese Word smije ostaviti samo oznake bez teksta. */
const BETWEEN_RUNS = /^(?:\s|<w:(?:proofErr|bookmarkStart|bookmarkEnd)\b[^>]*\/>)*$/;
/**
 * Adresa razlomljena na vise runova (Word je lomi na svakoj izmjeni i provjeri pravopisa): prvi i zadnji
 * run se dijele, a svi u sredini ulaze u hipervezu sa svojim oblikovanjem.
 */
function acrossRuns(xml: string, nodes: ReturnType<typeof paragraphTextNodes>, operation: LinkDoiFixParams['operations'][number]): { start: number; end: number; before: string; inside: string; after: string; runStarts: number[] } | undefined {
  if (!operation.targetUrl || (operation.action !== 'make-hyperlink' && operation.action !== 'normalize-doi')) return undefined;
  let at = 0;
  let previousEnd = -1;
  let text = '';
  const out = { start: -1, end: -1, before: '', inside: '', after: '', runStarts: [] as number[] };
  let firstProperties = '';
  for (const node of nodes) {
    const from = at;
    at += node.text.length;
    if (at <= operation.start || from >= operation.end) continue;
    const run = enclosingRun(xml, node);
    const content = run ? runParts(run.xml) : undefined;
    if (!run || !content || content.hasOther || findHyperlinkParent(xml, run) || (previousEnd >= 0 && !BETWEEN_RUNS.test(xml.slice(previousEnd, run.start)))) return undefined;
    const [a, b] = [Math.max(0, operation.start - from), Math.min(node.text.length, operation.end - from)];
    if (previousEnd < 0) { out.start = run.start; firstProperties = content.rPr; if (a > 0) out.before = runWithText(content.rPr, node.text.slice(0, a)); }
    else out.inside += xml.slice(previousEnd, run.start);
    out.inside += runWithText(content.rPr, node.text.slice(a, b));
    if (b < node.text.length) out.after = runWithText(content.rPr, node.text.slice(b));
    text += node.text.slice(a, b);
    out.runStarts.push(run.start);
    previousEnd = out.end = run.end;
  }
  if (text !== operation.before || out.start < 0) return undefined;
  const visible = operation.replacementText ?? text;
  if (visible !== text) out.inside = runWithText(firstProperties, visible);
  return out;
}
function stripLinkStyle(run: string): string { return run.replace(/<w:(?:color|u)\b[^>]*\/?>/gi, ''); }
function hasTracking(value: string): boolean { try { return [...new URL(value).searchParams.keys()].some((key) => /^(?:utm_[^]+|fbclid|gclid|dclid|mc_cid|mc_eid|_ga)$/i.test(key)); } catch { return false; } }
function alreadyApplied(documentXml: string, rels: string, operation: LinkDoiFixParams['operations'][number]): boolean {
  const range = extractBodyParagraphs(documentXml)[operation.paragraphIndex - 1];
  if (!range) return false;
  const text = textOf(range.xml);
  const replacement = operation.replacementText ?? operation.before;
  if (operation.action === 'make-hyperlink' || operation.action === 'normalize-doi') {
    // Odlomak moze imati vise poveznica, pa se gleda svaka, a ne samo prva.
    return !!operation.targetUrl && [...range.xml.matchAll(/<w:hyperlink\b[^>]*\br:id=["']([^"']+)["'][^>]*>[\s\S]*?<\/w:hyperlink>/gi)].some((link) => {
      const relation = rels.match(new RegExp(`<Relationship\\b[^>]*\\bId=["']${escapeRegex(link[1])}["'][^>]*>`, 'i'))?.[0];
      return textOf(link[0]).includes(replacement) && decode(relation?.match(/\bTarget=["']([^"']*)["']/i)?.[1] ?? '') === operation.targetUrl;
    });
  }
  if (operation.action === 'remove-tracking') {
    if (!operation.targetUrl || hasTracking(operation.targetUrl)) return false;
    // Vrijedi TRENUTNO stanje, ne ciljno: tekst jos nosi staru adresu ili relacija hiperveze jos pokazuje na adresu s
    // pracenjem => nije primijenjeno (inace bi se uklanjanje preskocilo, a dokument ostao s parametrima pracenja).
    if (operation.before !== replacement && text.includes(operation.before)) return false;
    const hyperlinkId = range.xml.match(/<w:hyperlink\b[^>]*\br:id=["']([^"']+)["']/i)?.[1];
    const current = hyperlinkId ? rels.match(new RegExp(`<Relationship\\b[^>]*\\bId=["']${escapeRegex(hyperlinkId)}["'][^>]*>`, 'i'))?.[0].match(/\bTarget=["']([^"']*)["']/i)?.[1] : undefined;
    if (current && hasTracking(decode(current))) return false;
    return text.includes(replacement);
  }
  if (operation.action === 'remove-link-styling') return text.includes(operation.before) && !/<w:(?:color|u)\b/i.test(range.xml);
  return replacement === operation.before || text.includes(replacement);
}
function escapeRegex(value: string): string { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/**
 * Raniji popravak razmaka u istom odlomku pomakne poveznicu za koji znak. Sidro odlomka je vec potvrdeno,
 * pa se polozaj uzima iznova, ali samo kad se trazeni tekst u odlomku pojavljuje tocno jednom.
 */
function relocated<T extends { start: number; end: number; before: string }>(operation: T, text: string): T {
  if (text.slice(operation.start, operation.end) === operation.before) return operation;
  const at = text.indexOf(operation.before);
  if (at < 0 || text.indexOf(operation.before, at + 1) >= 0) return operation;
  return { ...operation, start: at, end: at + operation.before.length };
}

/**
 * Vise poveznica u istom runu: jedan prolaz obradi jednu po runu, ostale idu odmah u iduci prolaz nad
 * podijeljenim runom. Bez toga ih je student dobivao tek na sljedeci klik (stvarni radovi, 2026-12-24).
 */
export function linkDoiFixer(parts: DocxXmlParts, params: LinkDoiFixParams): FixerOutput {
  const skipped: LinkDoiFixParams['operations'] = [];
  let out = linkDoiPass(parts, params, skipped);
  let total = out.applied ? Number.parseInt(out.beforeLabel, 10) : 0;
  while (out.applied && skipped.length) {
    // Prolaz ne pomice odlomke, pa se sidro uzima iz odlomka na istom indeksu.
    const ranges = extractBodyParagraphs(out.parts.documentXml);
    const operations = skipped.splice(0).map((operation) => ({ ...operation, anchorFingerprint: ranges[operation.paragraphIndex - 1]?.fingerprint ?? '' }));
    const next = linkDoiPass(out.parts, { ...params, operations }, skipped);
    if (!next.applied) break;
    total += Number.parseInt(next.beforeLabel, 10);
    out = { ...next, beforeLabel: `${total} poveznica` };
  }
  return out;
}

function linkDoiPass(parts: DocxXmlParts, params: LinkDoiFixParams, skipped: LinkDoiFixParams['operations']): FixerOutput {
  if (!params || params.version !== 1 || !Array.isArray(params.operations) || params.operations.length > 1000) return noOp(parts, 'invalid-params');
  const ids = new Set<string>();
  for (const operation of params.operations) {
    if (!operation || operation.confirmed !== true || typeof operation.id !== 'string' || ids.has(operation.id) || operation.part !== 'word/document.xml' || !Number.isInteger(operation.paragraphIndex) || operation.paragraphIndex < 1 || !Number.isInteger(operation.start) || !Number.isInteger(operation.end) || operation.start < 0 || operation.end <= operation.start || typeof operation.anchorFingerprint !== 'string' || typeof operation.before !== 'string' || operation.before.length > 4000 || !ALLOWED_ACTIONS.has(operation.action)) return noOp(parts, 'invalid-params');
    if (operation.targetUrl !== undefined && !relTargetValid(operation.targetUrl)) return noOp(parts, 'invalid-params');
    if (operation.replacementText !== undefined && operation.replacementText.length > 4000) return noOp(parts, 'invalid-params');
    ids.add(operation.id);
  }
  if (!params.operations.length) return noOp(parts, 'no-target');
  const ranges = extractBodyParagraphs(parts.documentXml);
  /**
   * Umetnut natpis ili obrisan prazan odlomak pomakne sve indekse iza sebe. Poveznica se tada trazi po
   * tekstu svojega odlomka, ali samo kad je taj tekst u radu jedinstven i na starom mjestu ga nema.
   */
  let byText: Map<string, number> | undefined;
  const inPlace = (operation: LinkDoiFixParams['operations'][number]): LinkDoiFixParams['operations'][number] => {
    const wanted = normalizeAnchorText(operation.anchorText ?? '');
    const range = ranges[operation.paragraphIndex - 1];
    if (!wanted || (range && (range.fingerprint === operation.anchorFingerprint || anchorTextOf(range.xml) === wanted))) return operation;
    if (!byText) {
      byText = new Map();
      ranges.forEach((candidate, i) => { const key = anchorTextOf(candidate.xml); if (key) byText!.set(key, byText!.has(key) ? -1 : i + 1); });
    }
    const found = byText.get(wanted) ?? -1;
    return found > 0 ? { ...operation, paragraphIndex: found } : operation;
  };
  const pending = params.operations.map(inPlace).filter((operation) => !alreadyApplied(parts.documentXml, parts.documentRelsXml ?? parts.packageXmlParts?.['word/_rels/document.xml.rels'] ?? '', operation));
  if (!pending.length) return noOp(parts, 'already-ok');
  const grouped = new Map<number, LinkDoiFixParams['operations']>();
  for (const operation of pending) { const list = grouped.get(operation.paragraphIndex) ?? []; list.push(operation); grouped.set(operation.paragraphIndex, list); }
  /**
   * Mapa se gradi JEDNOM i LIJENO.
   *
   * Prva izvedba je prebrojavala sve odlomke UNUTAR petlje i bezuvjetno, pa je trosak bio
   * O(skupina x odlomaka) i placao se i kad se tekstualno sidro nikad ne konzultira. Izmjereno na
   * dokumentu od 2000 odlomaka i 40 operacija: oko 1 sekunde, i uz ispravne otiske.
   */
  let textCounts: Map<string, number> | undefined;
  const textOccurrencesOf = (text: string): number => {
    if (!textCounts) {
      textCounts = new Map<string, number>();
      for (const candidate of ranges) {
        const key = anchorTextOf(candidate.xml);
        if (key) textCounts.set(key, (textCounts.get(key) ?? 0) + 1);
      }
    }
    return textCounts.get(text) ?? 0;
  };
  // Jedna poveznica u zasticenom ili promijenjenom odlomku ne zaustavlja ostale; svaka ima vlastito sidro.
  let blocked: NonNullable<FixerOutput['reason']> | undefined;
  let blockedCount = 0;
  const blockedParagraphs = new Set<number>();
  const block = (reason: NonNullable<FixerOutput['reason']>, count = 1): void => { blocked ??= reason; blockedCount += count; };
  for (const [paragraphIndex, operations] of grouped) {
    const range = ranges[paragraphIndex - 1];
    if (!range) { block('no-target', operations.length); blockedParagraphs.add(paragraphIndex); continue; }
    /**
     * Sidro vrijedi uz podudaranje OTISKA ili TEKSTA odlomka.
     *
     * Otisak se racuna nad cijelim XML-om, pa ga promijeni i zahvat koji dira samo oblikovanje:
     * `heading-style-fixer` dodaje `pStyle`, `final-document-inspector-fixer` brise `w:rsid*` kroz
     * cijeli paket. IZMJERENO 2026-08-30: u punom lancu je ovaj fixer odbijao uz `stale-anchor` na
     * 3 od 4 profila, dok je SAM prolazio. Isti kvar je istog dana potvrdjen i popravljen na
     * `required-section-fixer`.
     *
     * Nije re-anchoring: odlomak se ne trazi drugdje, nego se na ISTOM indeksu dopusta uza potvrda
     * identiteta. Prazan tekst se ne priznaje, inace bi prazan odlomak bio sidro za bilo sto.
     */
    const rangeText = anchorTextOf(range.xml);
    /**
     * TEKSTUALNO SIDRO VRIJEDI SAMO AKO JE TEKST JEDINSTVEN U DOKUMENTU.
     *
     * Bez toga se lazno ODBIJANJE zamijeni tihim lazno PRIHVACANJEM, sto je gore. Indekse u istoj
     * fazi pomicu i `element-caption-fixer` (umece natpise, sortira PRIJE ovoga) i
     * `field-integrity-fixer` (sazme rucni sadrzaj u polje). Ako tada indeks N pokazuje na DRUGI
     * odlomak koji nosi ISTI tekst, sidro bi ga prihvatilo i zahvat bi sletio na krivo mjesto.
     *
     * Ponovljeni tekst nije rubni slucaj: `element-caption-fixer` sam generira "Izvor: Izrada
     * autora" ispod svake tablice. Kod dvojbe se vraca `stale-anchor`, sto je glasno i sigurno.
     */
    const anchorOk = (operation: { anchorFingerprint: string; anchorText?: string }): boolean =>
      range.fingerprint === operation.anchorFingerprint
      || (typeof operation.anchorText === 'string' && normalizeAnchorText(operation.anchorText).length > 0 && normalizeAnchorText(operation.anchorText) === rangeText && textOccurrencesOf(rangeText) === 1);
    const reason = !operations.every(anchorOk) ? 'stale-anchor' : PROTECTED.test(range.xml) ? 'unsupported-structure' : undefined;
    if (reason) { block(reason, operations.length); blockedParagraphs.add(paragraphIndex); continue; }
    /**
     * Odbija se PREKLAPANJE, ne ista meta.
     *
     * Graditelj emitira po jednu operaciju za svaki `safeOperation`, a sve dijele `start`/`end`
     * svojega nalaza: URL s tracking parametrima dobiva `make-hyperlink` + `remove-tracking`,
     * URL s prijelomom `make-hyperlink` + `repair-spacing`. Sucelje ih nudi kao dva neovisna,
     * smislena izbora.
     *
     * Do 2026-08-31 je uvjet `end > start` za identicne raspone bio UVIJEK istinit, pa je takav
     * par vracao `invalid-params` i time obarao CIJELI popravak, ukljucujuci sve ostale poveznice
     * u dokumentu. Ista meta se rjesava zauzimanjem (`claimedRanges`): prva prolazi, ostale se
     * preskacu bez traga.
     */
    const sorted = [...operations].sort((a, b) => b.start - a.start);
    for (let i = 1; i < sorted.length; i++) {
      const current = sorted[i];
      const previous = sorted[i - 1];
      if (current.start === previous.start && current.end === previous.end) continue;
      if (current.end > previous.start) return noOp(parts, 'invalid-params');
    }
  }
  let documentXml = parts.documentXml;
  let rels = parts.documentRelsXml ?? parts.packageXmlParts?.['word/_rels/document.xml.rels'] ?? '';
  const replacements: Array<{ start: number; end: number; value: string }> = [];
  /**
   * Rasponi koje je vec preuzela neka ranija operacija u OVOM pozivu.
   *
   * Zasto: svaka operacija racuna `beforeText`/`afterText` nad CIJELIM tekstom svojega runa i
   * gura zamjenu preko cijelog raspona tog runa. Dvije operacije nad ISTIM runom time upisuju dva
   * zapisa s identicnim `start`/`end`, pa druga zamjena rezuje po vec izmijenjenom nizu i paket
   * ostaje neispravan.
   *
   * IZMJERENO 2026-08-29 na stvarnom diplomskom radu: jedan bibliografski zapis nosi dvije URL
   * adrese u istom runu; svaka operacija SAMA prolazi uredno, a obje zajedno daju
   * `word/document.xml: ocekivan </w:p>, a nadjen </w:hyperlink>`. Vrata integriteta to uhvate, ali
   * odbiju CIJELI popravak, pa je korisnik zbog jedne poveznice gubio i svih ostalih sest zahvata.
   *
   * Druga operacija se zato u ovom prolazu PRESKACE, a `linkDoiFixer` je odradi u iducem.
   */
  const claimedRanges = new Map<number, { start: number; end: number }>();
  for (const requested of pending) {
    if (blockedParagraphs.has(requested.paragraphIndex)) continue;
    const range = ranges[requested.paragraphIndex - 1];
    const paragraphXml = documentXml.slice(range.start, range.end);
    const nodes = paragraphTextNodes(paragraphXml);
    const operation = relocated(requested, nodes.map((node) => node.text).join(''));
    const node = nodes.find((candidate) => operation.start >= nodes.slice(0, nodes.indexOf(candidate)).reduce((sum, x) => sum + x.text.length, 0) && operation.end <= nodes.slice(0, nodes.indexOf(candidate)).reduce((sum, x) => sum + x.text.length, 0) + candidate.text.length);
    if (!node) {
      const split = acrossRuns(paragraphXml, nodes, operation);
      if (!split) { block('unsupported-structure'); continue; }
      const keys = split.runStarts.map((start) => range.start + start);
      if (keys.some((key) => claimedRanges.has(key))) { skipped.push(requested); continue; }
      for (const key of keys) claimedRanges.set(key, { start: requested.start, end: requested.end });
      const relation = addRelationship(rels, operation.targetUrl!); rels = relation.rels;
      replacements.push({ start: range.start + split.start, end: range.start + split.end, value: `${split.before}<w:hyperlink r:id="${relation.id}" w:history="1">${split.inside}</w:hyperlink>${split.after}` });
      continue;
    }
    const beforeNodes = nodes.slice(0, nodes.indexOf(node));
    const baseOffset = beforeNodes.reduce((sum, x) => sum + x.text.length, 0);
    const run = enclosingRun(paragraphXml, node);
    const partsOfRun = run ? runParts(run.xml) : undefined;
    if (!run || !partsOfRun || partsOfRun.hasOther) { block('unsupported-structure'); continue; }
    const localStart = operation.start - baseOffset;
    const localEnd = operation.end - baseOffset;
    const beforeText = partsOfRun.text.slice(0, localStart);
    const oldText = partsOfRun.text.slice(localStart, localEnd);
    const afterText = partsOfRun.text.slice(localEnd);
    if (oldText !== operation.before) { block('stale-anchor'); continue; }
    const parent = findHyperlinkParent(paragraphXml, run);
    /**
     * Zauzimanje ide PRIJE ijedne mutacije, i to je srz popravka.
     *
     * Do 2026-08-31 je provjera stajala na KRAJU tijela petlje, a `updateRelationshipTarget` i
     * `addRelationship` iznad nje. Operacija koja se potom preskoci vec je promijenila `rels`.
     * IZMJERENO: dvije `make-hyperlink` operacije nad istim runom dale su `applied: true` uz natpis
     * "2 poveznica", JEDNU hipervezu u dokumentu i VISAK relacije `rId2` koju nista ne referencira.
     * U varijanti s postojecom hipervezom isti put prepise `Target` tudje relacije, pa poveznica A
     * pokazuje na URL B: tiho i krivo, dok paket ostaje valjan i Word ga uredno otvara.
     *
     * Jedinica iskljucivosti je HIPERVEZA kad postoji, inace run: svaka operacija unutar iste
     * hiperveze moze izazvati prepisivanje cijelog njezinog raspona, pa dvije takve nikad ne smiju
     * proci zajedno.
     */
    const claimKey = parent ? range.start + parent.start : range.start + run.start;
    const claimed = claimedRanges.get(claimKey);
    if (claimed) {
      // Ista meta (npr. poveznica i uklanjanje pracenja) ostaje jedan izbor; druga poveznica ide u iduci prolaz.
      if (!parent && (claimed.start !== requested.start || claimed.end !== requested.end)) skipped.push(requested);
      continue;
    }
    claimedRanges.set(claimKey, { start: requested.start, end: requested.end });
    if (parent?.id && operation.targetUrl && ['normalize-doi', 'remove-tracking', 'replace-canonical-url'].includes(operation.action)) rels = updateRelationshipTarget(rels, parent.id, operation.targetUrl);
    let replacement: string;
    if (operation.action === 'remove-link-styling') replacement = stripLinkStyle(run.xml);
    else if (operation.action === 'make-hyperlink' || operation.action === 'normalize-doi') {
      if (!operation.targetUrl) return noOp(parts, 'invalid-params');
      const relation = parent?.id ? { rels, id: parent.id } : addRelationship(rels, operation.targetUrl); rels = relation.rels;
      const visible = operation.replacementText ?? oldText;
      if (parent?.id) {
        const nextRun = runWithText(partsOfRun.rPr, `${beforeText}${visible}${afterText}`);
        // Jedan izraz, jednom: isti sadrzaj se prije racunao dvaput (jednom u `replacement`, koji
        // se potom nikad nije koristio), pa je izgledalo kao da ta grana ima dva razlicita ishoda.
        const withinParent = paragraphXml.slice(parent.start, run.start) + nextRun + paragraphXml.slice(run.end, parent.end);
        replacements.push({ start: range.start + parent.start, end: range.start + parent.end, value: withinParent });
        continue;
      }
      const targetRun = runWithText(partsOfRun.rPr, visible);
      const runs = `${beforeText ? runWithText(partsOfRun.rPr, beforeText) : ''}<w:hyperlink r:id="${relation.id}" w:history="1">${targetRun}</w:hyperlink>${afterText ? runWithText(partsOfRun.rPr, afterText) : ''}`;
      replacement = runs;
    } else {
      const visible = operation.replacementText ?? oldText;
      replacement = runWithText(partsOfRun.rPr, `${beforeText}${visible}${afterText}`);
    }
    replacements.push({ start: range.start + run.start, end: range.start + run.end, value: replacement });
  }
  // Sve operacije su pale na vec preuzet raspon: nista se nije primijenilo, pa se to i kaze.
  if (!replacements.length) return noOp(parts, blocked ?? 'unsupported-structure');
  for (const replacement of replacements.sort((a, b) => b.start - a.start)) documentXml = documentXml.slice(0, replacement.start) + replacement.value + documentXml.slice(replacement.end);
  const packageXmlParts = { ...(parts.packageXmlParts ?? {}) };
  const nextParts: DocxXmlParts = { ...parts, documentXml: ensureRNamespace(documentXml), documentRelsXml: rels, packageXmlParts: { ...packageXmlParts, 'word/_rels/document.xml.rels': rels } };
  return { parts: nextParts, applied: true, beforeLabel: `${replacements.length} poveznica`, afterLabel: 'poveznice i DOI-ji normalizirani', ...(blockedCount ? { skippedActions: [`poveznice u složenim odlomcima nisu mijenjane (${blockedCount})`] } : {}) };
}

/**
 * Umetanje obveznog dijela uz tekstualni okvir (B7, 2026-12-24). Pravi put: analiza, zahtjev iz
 * sucelja, `applyFixers`, ponovna analiza. Radovi su izmisljeni. Popis problema; prazan je cisto.
 */
import { analyzeFixture, resolveProfile } from '../../src/analysis/golden-entry';
import type { analyzeRequiredSectionsStructure } from '../../src/analysis/required-sections-structure';
import { extractBodyParagraphs } from '../../src/analysis/typography-structure';
import { bodyParagraphs, paragraphText, parseXml } from '../../src/docx/parser';
import { ensureRepairMapHeavy, repairEntriesFor } from '../../src/profiles/profile-runtime-maps';
import { anchorTextOfXml } from '../../src/repair/anchor-text';
import type { FixerRequest } from '../../src/repair/apply-fixers';
import { buildAllRepairableItems } from '../../src/ui/repair-item-assembly';
import { buildEnumerationDocx, documentXmlOf, parityXml, wordTextBox, type ApplyFixers } from './heading-enumeration';
import { paragraph } from './repair-templates';
import { visibleParagraphs } from './visible-text-contract';

const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PROFILE = 'fpzg-politologija-diplomski';
const RULE = 'required-section-rules';
export const LABELS = ['sažetak / abstract', 'ključne riječi / keywords'];
export const NO_ANCHOR = 'nije pronađeno sigurno body-level sidro za umetanje';

const heading = (text: string, extra = '') => `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${text}</w:t></w:r>${extra}</w:p>`;
const box = (...lines: string[]) => `<w:p><w:r>${wordTextBox(lines.map((line) => paragraph(line)).join(''))}</w:r></w:p>`;
const sdt = (inner: string) => `<w:sdt><w:sdtPr><w:id w:val="77"/></w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`;
const cell = (inner: string) => `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr/>${inner}</w:tc></w:tr></w:tbl>`;

const COVER = paragraph('Naslovnica izmisljenog rada');
const THANKS = paragraph('Zahvala majci i ocu na strpljenju tijekom izmisljenog studija.');
const TEXT = paragraph('Izmisljeno tijelo prvoga poglavlja koje nije naslov i ostaje obican odlomak.');
const REST = TEXT + heading('Rasprava') + TEXT + heading('Zakljucak') + TEXT + heading('Literatura');
const INTRO = heading('Uvod');

export interface BoxCase {
  name: string;
  body: string;
  /** Gdje dijelovi smiju zavrsiti; `none` = analiza sidro ne nudi, `refused` = popravak odbija uz razlog. */
  place: 'intro' | 'none' | 'refused';
}

export const BOX_CASES: BoxCase[] = [
  { name: 'bez okvira', body: COVER + THANKS + INTRO + REST, place: 'intro' },
  { name: 'okvir ispred zahvale', body: COVER + box('Mentor Ivo Ivic', 'Rijeka, 2026.') + THANKS + INTRO + REST, place: 'intro' },
  { name: 'okvir u tablici i content controlu', body: COVER + cell(box('Mentor Ivo Ivic')) + sdt(box('Rijeka, 2026.')) + THANKS + INTRO + REST, place: 'intro' },
  { name: 'okvir iza uvoda', body: COVER + THANKS + INTRO + TEXT + box('Biljeska') + REST, place: 'intro' },
  // Bez `mc:Choice` je VML jedini zapis, pa ga broje obje strane.
  { name: 'VML zamjena bez mc:Choice', body: COVER + box('Mentor Ivo Ivic').replace(/<mc:Choice[\s\S]*?<\/mc:Choice>/, '') + THANKS + INTRO + REST, place: 'intro' },
  // Mjesto koje se ne moze dokazati: ne umece se nista.
  { name: 'uvod u content controlu iza okvira', body: COVER + box('Mentor Ivo Ivic') + THANKS + sdt(INTRO) + REST, place: 'none' },
  { name: 'uvod samo u okviru', body: COVER + THANKS + box('Uvod') + REST, place: 'none' },
  { name: 'uvod koji sam sidri okvir', body: COVER + THANKS + heading('Uvod', `<w:r>${wordTextBox(paragraph('Biljeska'))}</w:r>`) + REST, place: 'refused' },
];

interface Candidate { label: string; confidence: string; warnings: string[]; insertionAnchor?: { paragraphIndex: number; anchorFingerprint: string; anchorText: string; position: 'before' | 'after' } }

/** Stanje obrasca i zahtjev kakav klijent gradi iz stvarne analize, uz potvrdu korisnika. */
export async function requiredSectionRequest(bytes: Uint8Array): Promise<{ candidates: Candidate[]; request: FixerRequest | null }> {
  await ensureRepairMapHeavy();
  const result = await analyzeFixture(new File([bytes as BlobPart], 'rad.docx', { type: MIME }), { profileId: PROFILE } as never);
  const items = buildAllRepairableItems({ result, profile: resolveProfile(PROFILE), entries: repairEntriesFor(PROFILE), titleTemplate: null } as never);
  const form = items.find((item) => item.ruleId === RULE)?.requiredSectionsForm;
  if (!form) return { candidates: [], request: null };
  const params = form.buildParams(form) as { sections: unknown[] };
  return {
    candidates: form.candidates as unknown as Candidate[],
    request: params.sections.length ? ({ ruleId: RULE, fixerId: 'required-section-fixer', params } as unknown as FixerRequest) : null,
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Popis problema za jedan scenarij; prazan je cisto. */
export async function requiredSectionBoxProblems(applyFixers: ApplyFixers, c: BoxCase): Promise<string[]> {
  const problems: string[] = [];
  const say = (text: string) => problems.push(`${c.name}: ${text}`);
  const input = await buildEnumerationDocx(c.body);
  const before = visibleParagraphs(await documentXmlOf(input));
  const { candidates, request } = await requiredSectionRequest(input);
  if (!same(candidates.map((x) => x.label), LABELS)) { say(`scenarij ne nudi dijelove ${JSON.stringify(candidates.map((x) => x.label))}`); return problems; }

  if (c.place === 'none') {
    if (request) say(`nudi se nesigurno mjesto "${candidates[0].insertionAnchor?.anchorText}"`);
    if (!candidates.every((x) => x.confidence === 'low' && x.warnings.includes(NO_ANCHOR))) say('nema jasnog upozorenja');
    return problems;
  }
  if (!request) { say('sidro nije ponudjeno'); return problems; }
  const once = await applyFixers(input, [request]);
  if ((once.integrityFailure ?? null) !== null) say('integritet paketa odbijen');
  const afterXml = await documentXmlOf(once.docxBytes);
  const after = visibleParagraphs(afterXml);
  if (c.place === 'refused') {
    if (once.changelog.length || !same(after, before)) say('umetnuto unatoc nesigurnom mjestu');
    if (!once.skippedReasons?.[RULE]) say('odbijeno bez razloga');
    return problems;
  }
  if (!once.changelog.length) { say(`nije umetnuto (${once.skippedReasons?.[RULE] ?? 'bez razloga'})`); return problems; }
  const firstNew = after.indexOf(LABELS[0]);
  const next = after[firstNew + LABELS.length];
  if (!same(after.slice(firstNew, firstNew + LABELS.length), LABELS) || next !== 'Uvod') say(`dijelovi su ispred "${next}"`);
  if (!same(after.filter((text) => !LABELS.includes(text)), before)) say('zateceni vidljivi tekst je promijenjen');

  const again = await applyFixers(once.docxBytes, [request]);
  if (again.changelog.length || (await documentXmlOf(again.docxBytes)) !== afterXml) say('drugi prolaz istog zahtjeva nije no-op');
  if ((await requiredSectionRequest(once.docxBytes)).request) say('ponovna analiza opet nudi iste dijelove');
  return problems;
}

type AnchorAnalyze = typeof analyzeRequiredSectionsStructure;
/** Sidro koje daje sama analiza nad stvarnim odlomcima, za mutaciju bez cijelog lanca. */
export function anchorProblems(analyze: AnchorAnalyze, seenOverride?: string): string[] {
  const problems: string[] = [];
  for (const c of BOX_CASES) {
    const xml = parityXml(c.body);
    const paragraphs = bodyParagraphs(parseXml(xml)).map((p, i) => ({ index: i + 1, text: seenOverride ? (i ? `Odlomak ${i}` : seenOverride) : paragraphText(p) }));
    const anchor = analyze({ documentXml: xml, paragraphs, profileRequiredSections: [{ key: 'abstract', label: 'Abstract' }] }).candidates[0].insertionAnchor;
    const want = c.place === 'none' || seenOverride ? undefined : 'uvod';
    if (anchor?.anchorText !== want) problems.push(`${c.name}: sidro "${anchor?.anchorText}"`);
  }
  return problems;
}

/**
 * Zahtjev kakav je slao klijent prije popravka: `paragraphIndex` broji i odlomke iz `mc:Fallback`, a otisak
 * i tekst su iz odlomka na koji je to brojanje palo. Popravak ga mora odbiti, ne umetnuti na drugo mjesto.
 */
export const LEGACY_CASES = [
  { name: 'sidro na zahvali', index: 5, body: COVER + box('Mentor Ivo Ivic') + THANKS + INTRO + REST },
  { name: 'sidro na praznom odlomku s blizancem', index: 6, body: COVER + box('Mentor Ivo Ivic') + THANKS + '<w:p></w:p><w:p></w:p>' + INTRO + REST },
  { name: 'sidro na odlomku s istovjetnim blizancem', index: 5, body: COVER + box('Mentor Ivo Ivic') + THANKS + THANKS + INTRO + REST },
];

export async function legacyProblems(applyFixers: ApplyFixers, c: (typeof LEGACY_CASES)[number]): Promise<string[]> {
  const bytes = await buildEnumerationDocx(c.body);
  const xml = await documentXmlOf(bytes);
  const { request } = await requiredSectionRequest(bytes);
  const start = [...xml.matchAll(/<w:p(?=[\s/>])[^>]*>/g)][c.index - 1]?.index;
  const range = extractBodyParagraphs(xml).find((candidate) => candidate.start === start);
  if (!request || !range) return [`${c.name}: scenarij ne gradi stari zahtjev`];
  const params = structuredClone(request.params) as unknown as { sections: Array<{ insertionAnchor: Candidate['insertionAnchor'] }> };
  for (const section of params.sections) section.insertionAnchor = { paragraphIndex: c.index, anchorFingerprint: range.fingerprint, anchorText: anchorTextOfXml(range.xml), position: 'before' };
  const result = await applyFixers(bytes, [{ ...request, params } as unknown as FixerRequest]);
  const problems: string[] = [];
  if (result.changelog.length || (await documentXmlOf(result.docxBytes)) !== xml) problems.push(`${c.name}: umetnuto na staro mjesto`);
  if (result.skippedReasons?.[RULE] !== 'stale-anchor') problems.push(`${c.name}: razlog ${result.skippedReasons?.[RULE] ?? 'nije javljen'}`);
  return problems;
}

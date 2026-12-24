/**
 * Fixeri koji odlomak nalaze po indeksu analize, uz tekstualni okvir (B7). Tvrdnja: isti rad s okvirom
 * ispred cilja daje BAJTOVNO isti popravak kao rad bez okvira. Radovi su izmisljeni; prazan popis je cisto.
 */
import { analyzeFixture, resolveProfile } from '../../src/analysis/golden-entry';
import type { FixerRequest } from '../../src/repair/apply-fixers';
import { bibliographyRepairableItem } from '../../src/ui/repair-items';
import { documentXmlOf, wordTextBox, type ApplyFixers } from './heading-enumeration';
import { documentXml, packageDoc, paragraph } from './repair-templates';
import { visibleParagraphs } from './visible-text-contract';

const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const STYLES = '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>';
const heading = (text: string) => `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
const box = (...lines: string[]) => `<w:p><w:r>${wordTextBox(lines.map((line) => paragraph(line)).join(''))}</w:r></w:p>`;
const table = (inner: string) => `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr/>${inner}</w:tc></w:tr></w:tbl>`;
const rule = (checkId: string, value: unknown) => ({ checkId, status: 'verified', sourceId: 'test', sourcePage: '1', quote: 'izmisljeno pravilo za test', value });

/** Sto stoji ispred rada: `box` su oblici koje popravak ne smije osjetiti. */
export const PREFIXES: Record<string, string> = {
  'okvir s jednim odlomkom': box('Mentor Ivo Ivic'),
  'okvir s dva odlomka': box('Mentor Ivo Ivic', 'Rijeka, 2026.'),
  'okvir u content controlu': `<w:sdt><w:sdtPr><w:id w:val="77"/></w:sdtPr><w:sdtContent>${box('Mentor Ivo Ivic', 'Rijeka', '2026.')}</w:sdtContent></w:sdt>`,
  'prazni odlomci': '<w:p/><w:p></w:p>',
};

export interface FixerCase {
  name: string;
  profile: Record<string, unknown>;
  body: string;
  footnotesXml?: string;
  item: (result: any, profile: any) => any[];
  /** Potvrda korisnika u obrascu stavke. */
  select?: (item: any) => void;
  /** Vidljivi odlomci iza naslovnice nakon popravka, bez okvira. */
  expected: string[];
  /** Dodatna provjera isporucenog XML-a. */
  check?: (xml: string) => string[];
}

const TEXT = 'Izmisljeno tijelo rada koje ostaje obican odlomak (Anic, 2020; Babic, 2019).';
const BABIC = 'Babic, B. (2019). Druga izmisljena knjiga. Zagreb: Izmisljena naklada.';
const ANIC = 'Anic, A. (2020). Prva izmisljena knjiga. Zagreb: Izmisljena naklada.';

export const FIXER_CASES: FixerCase[] = [
  {
    name: 'bibliography-repair-fixer',
    profile: { ruleEntries: [rule('bibliography-rules', { sort: 'alphabetical', hangingIndentCm: 1.25 })] },
    body: heading('Uvod') + paragraph(TEXT) + heading('Literatura') + paragraph(BABIC) + paragraph(ANIC),
    item: bibliographyRepairableItem,
    expected: ['Uvod', TEXT, 'Literatura', ANIC, BABIC],
  },
];

const COVER = paragraph('Naslovnica izmisljenog rada');
const buildDocx = (c: FixerCase, prefix: string) =>
  packageDoc({ documentXml: documentXml(COVER + prefix + c.body), stylesXml: STYLES, ...(c.footnotesXml ? { footnotesXml: c.footnotesXml } : {}) });

export async function fixerRequest(c: FixerCase, prefix: string): Promise<{ bytes: Uint8Array; request: FixerRequest | null }> {
  const bytes = await buildDocx(c, prefix);
  const profile = { ...(resolveProfile('riteh-zavrsni') as object), citationMode: 'author-year', ...c.profile };
  const result = await analyzeFixture(new File([bytes as BlobPart], 'rad.docx', { type: MIME }), { profileId: 'riteh-zavrsni', profile } as never);
  const item = c.item(result, profile)[0];
  if (!item) return { bytes, request: null };
  c.select?.(item);
  const form = Object.values(item).find((value: any) => typeof value?.buildParams === 'function') as any;
  return { bytes, request: { ruleId: item.ruleId, fixerId: item.fixerId, params: form.buildParams(form) } as FixerRequest };
}

export async function boxFixerProblems(applyFixers: ApplyFixers, c: FixerCase): Promise<string[]> {
  const problems: string[] = [];
  let reference = '';
  for (const [prefixName, prefix] of [['bez okvira', ''], ...Object.entries(PREFIXES)]) {
    const say = (text: string) => problems.push(`${c.name}, ${prefixName}: ${text}`);
    const { bytes, request } = await fixerRequest(c, prefix);
    if (!request) { say('stavka nije ponudjena'); continue; }
    const once = await applyFixers(bytes, [request]);
    if ((once.integrityFailure ?? null) !== null) say('integritet paketa odbijen');
    if (!once.changelog.length) { say(`nije primijenjeno (${once.skippedReasons?.[request.ruleId] ?? 'bez razloga'})`); continue; }
    const xml = await documentXmlOf(once.docxBytes);
    if (!prefix) {
      reference = xml;
      const visible = visibleParagraphs(xml).slice(1);
      if (JSON.stringify(visible) !== JSON.stringify(c.expected)) say(`vidljivi tekst ${JSON.stringify(visible)}`);
      problems.push(...(c.check?.(xml) ?? []).map((text) => `${c.name}, ${prefixName}: ${text}`));
    } else if (xml.split(prefix).length !== 2 || xml.replace(prefix, '') !== reference) say('popravak nije isti kao bez okvira');
    const again = await applyFixers(once.docxBytes, [request]);
    if (again.changelog.length || (await documentXmlOf(again.docxBytes)) !== xml) say('drugi prolaz nije no-op');
  }
  return problems;
}

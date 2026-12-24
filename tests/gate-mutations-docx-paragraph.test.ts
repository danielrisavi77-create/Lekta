// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { resolveProfile } from '../src/analysis/golden-entry';
import { composeAnalysisProfile } from '../src/profiles/compose-profile';
import { findVerifiedProfile } from '../src/profiles/profile-registry';
import type { Check } from '../src/scoring/checks';
import { buildDocxFile } from './helpers/docx-builder';
import { once, withMutants } from './helpers/source-mutant';

const FPZG = 'fpzg-politologija-diplomski';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const text = 'Ovo je sintetički odlomak za mjerenje proreda i poravnanja osnovnog teksta. '.repeat(3);
const spacing = (line: number, rule = 'auto') => `<w:spacing w:line="${line}" w:lineRule="${rule}"/>`;
const both = '<w:jc w:val="both"/>';
const left = '<w:jc w:val="left"/>';
const after = '<w:spacing w:after="120"/>';

async function measure({
  id = FPZG, normal = spacing(360) + both, child = '', direct = '', defaults = '', footnote = '',
} = {}, analyze = analyzeDocx) {
  const definition = findVerifiedProfile(id)!;
  const workType = definition.workTypes[0];
  const citationStyle = String(definition.rules.recommendedCitation ?? 'fpzg');
  const profile = { ...resolveProfile(id), ...composeAnalysisProfile({ definition, workType, citationStyle }) };
  const stylesXml = `<w:styles ${W}>
    <w:docDefaults><w:pPrDefault><w:pPr>${defaults}</w:pPr></w:pPrDefault></w:docDefaults>
    <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr>${normal}</w:pPr></w:style>
    <w:style w:type="paragraph" w:styleId="Body"><w:name w:val="Body"/><w:basedOn w:val="Normal"/><w:pPr>${child}</w:pPr></w:style>
  </w:styles>`;
  const para = (props: string) => `<w:p><w:pPr><w:pStyle w:val="Body"/>${props}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const file = buildDocxFile({
    paragraphs: Array.from({ length: 6 }, () => ({ text, raw: para(direct) })),
    stylesXml,
    footnotes: footnote ? [text] : [],
  }, 'stilovi.docx', footnote ? [{
    name: 'word/footnotes.xml',
    data: new TextEncoder().encode(`<w:footnotes ${W}><w:footnote w:id="1">${para(footnote)}</w:footnote></w:footnotes>`),
  }] : []);
  const result = await analyze(file, profile, {
    profileId: id, workType, citationStyle, strictness: 'standard', language: 'hr', methodology: 'auto', selectionIds: {},
  }, () => {}, { skipFinalDelay: true });
  const pick = (key: string) => result.checks.find((c: Check) => c.id === key);
  return { line: pick('format.spacing.body'), align: pick('format.justify.body'), notes: result.details.measurements.footnotes };
}

describe('DAN-1612: nasljeđivanje proreda i poravnanja u analizi DOCX-a', () => {
  it.each([
    'fpzg-politologija-zavrsni', 'pravo-integrirani-diplomski', 'efst-seminarski',
    'ffos-jezikoslovlje-doktorski', 'fpzg-specijalisticki-odnosi-s-javnoscu',
  ])('%s zadržava postavke roditelja kad dijete mijenja samo razmak nakon odlomka', async (id) => {
    const { line, align } = await measure({ id, child: after });
    expect(line).toMatchObject({ status: 'pass', earned: 6, max: 6, detail: '1,50' });
    expect(align).toMatchObject({ status: 'pass', earned: 4, max: 4, detail: 'obostrano' });
  });

  it.each(['exact', 'atLeast'])('izravni %s ne smije preuzeti omjer iz stila', async (rule) => {
    const { line, align } = await measure({ child: spacing(rule === 'exact' ? 360 : 240) + both, direct: spacing(480, rule) });
    expect(line).toMatchObject({ status: 'unmeasurable', earned: 0, max: 0, scored: false });
    expect(line.detail).toContain('točkama');
    expect(align).toMatchObject({ status: 'pass', earned: 4 });
  });

  it('fiksni prored stila nadjačava zadani omjer čak i kroz podstil', async () => {
    const { line } = await measure({ defaults: spacing(360), normal: spacing(480, 'exact'), child: left, direct: after });
    expect(line).toMatchObject({ status: 'unmeasurable', max: 0 });
  });

  it('izravni omjer i poravnanje imaju prednost pred naslijeđenima', async () => {
    const { line, align } = await measure({ child: spacing(480, 'exact') + both, direct: spacing(240) + left });
    expect(line).toMatchObject({ status: 'fail', earned: 1, max: 6, detail: '1,00' });
    expect(align).toMatchObject({ status: 'warn', earned: 2, max: 4, detail: 'lijevo' });
  });

  it('prored iz docDefaults ostaje kad stil samo poravnava', async () => {
    const { line, align } = await measure({ defaults: spacing(360) + left, normal: both, child: after });
    expect(line).toMatchObject({ status: 'pass', earned: 6 });
    expect(align).toMatchObject({ status: 'pass', earned: 4 });
  });

  it('fusnota mjeri svoj prored odvojeno od tijela teksta', async () => {
    const { line, notes } = await measure({ child: after, footnote: spacing(480, 'atLeast') });
    expect(line).toMatchObject({ status: 'pass', earned: 6 });
    expect(notes.count).toBe(1);
    expect(notes.dominants.spacing).toMatchObject({ value: null, coverage: 0 });
    expect(notes.dominants.align.value).toBe('both');
  });

  it('bez propisanog poravnanja nema četiri boda ni odbitka', async () => {
    const { align } = await measure({ id: 'pravst-diplomski', direct: left });
    expect(align).toMatchObject({ status: 'informational', max: 0, earned: 0, scored: false, issue: null });
  });
});

// Isti dokumenti i očekivanja za izvorni kod te izolirane kopije s namjerno vraćenim kvarom.
async function problems(analyze: typeof analyzeDocx): Promise<string[]> {
  const issues: string[] = [];
  const inherited = await measure({ child: after }, analyze);
  if (inherited.line?.earned !== 6) issues.push('naslijeđeni prored');
  if (inherited.align?.earned !== 4) issues.push('naslijeđeno poravnanje');
  const fixed = await measure({ child: spacing(360), direct: spacing(480, 'exact') }, analyze);
  if (fixed.line?.status !== 'unmeasurable' || fixed.line?.max !== 0) issues.push('fiksni prored');
  const noRule = await measure({ id: 'pravst-diplomski', direct: both }, analyze);
  if (noRule.align?.status !== 'informational' || noRule.align?.max !== 0) issues.push('poravnanje bez pravila');
  return issues;
}

const PARSER = 'src/docx/parser.ts';
const EVALUATOR = 'src/scoring/evaluate/formatting.ts';
function withSource(relative: string, mutate: (s: string) => string) {
  return withMutants([{ relative: 'src/analysis/analyze-docx.ts' }, { relative, mutate }], (m) => problems(m.analyzeDocx));
}

describe('DAN-1612: mutacije parsera i bodovanja', () => {
  it('izvorni kod i nemutirana kopija prolaze', async () => {
    expect(await problems(analyzeDocx)).toEqual([]);
    expect(await withSource(PARSER, (s) => s)).toEqual([]);
  });

  it('obično spajanje stilova gubi obje naslijeđene vrijednosti', async () => {
    expect(await withSource(PARSER, (s) => once(s, 'p: mergeParagraphProperties(b.p, s.p)', 'p: merge(b.p, s.p)')))
      .toEqual(['naslijeđeni prored', 'naslijeđeno poravnanje']);
  });

  it('zanemarivanje vrste proreda daje lažni prolaz', async () => {
    expect(await withSource(PARSER, (s) => once(s, " || layer.lineRule === 'exact' || layer.lineRule === 'atLeast'", '')))
      .toEqual(['fiksni prored']);
  });

  it('sama zastavica bez pravila dodaje četiri boda', async () => {
    expect(await withSource(EVALUATOR, (s) => once(s, ' && profile.justify === true', '')))
      .toEqual(['poravnanje bez pravila']);
  });
});

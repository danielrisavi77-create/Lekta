// @vitest-environment node
/** Uvlaka cijelog tijela nije dugi citat; citat koji se od tijela razlikuje ostaje zasticen. */
import { describe, expect, it } from 'vitest';
import * as runLevel from '../src/repair/run-level';
import { once, withMutants } from './helpers/source-mutant';

const text = 'Izmišljena rečenica rada koja stoji umjesto odlomka.';
const para = (line: number | null, jc: string | null, left: number, count = 1, history = '') =>
  (`<w:p><w:pPr>${line === null ? '' : `<w:spacing w:line="${line}" w:lineRule="auto"/>`}<w:ind w:left="${left}"/>` +
  `${jc === null ? '' : `<w:jc w:val="${jc}"/>`}${history}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`).repeat(count);
const table = (inner: string) => `<w:tbl><w:tr><w:tc>${inner}</w:tc></w:tr></w:tbl>`;
const doc = (body: string) => `<w:document><w:body>${body}</w:body></w:document>`;

function problems(m: Pick<typeof runLevel, 'stripDirectFormatting'>): string[] {
  const issues: string[] = [];
  const run = (body: string) => {
    const strip = (xml: string) => m.stripDirectFormatting(xml, { stripLineSpacing: true, stripLeftJustify: true }).xml;
    const once = strip(doc(body));
    if (strip(once) !== once) issues.push('drugi prolaz mijenja dokument');
    return once;
  };
  const kept = (xml: string, part: string) => xml.includes(part);

  const indented = run(para(480, 'left', 1134, 5) + para(486, 'start', 851) + para(240, 'both', 1134));
  if (/w:line="48[06]"/.test(indented)) issues.push('prored uvucenog tijela ostaje');
  if (/w:val="(?:left|start)"/.test(indented)) issues.push('poravnanje uvucenog tijela ostaje');
  if (!kept(indented, para(240, 'both', 1134))) issues.push('citat u uvucenom tijelu je izgubio prored');

  const plain = run(para(480, 'both', 0, 5) + para(240, 'left', 1134));
  if (!kept(plain, para(240, 'left', 1134))) issues.push('citat u obicnom radu nije zasticen');

  // Tijelo cita stil: izravna vrijednost citata je iznimka i kad drugih izravnih vrijednosti nema.
  const styled = run(para(null, null, 0, 5) + para(240, 'left', 1134, 2));
  if (!kept(styled, para(240, 'left', 1134, 2))) issues.push('citat uz tijelo iz stila nije zasticen');

  const cells = run(para(480, 'both', 0, 3) + para(240, 'left', 1134) + table(para(240, 'left', 0, 9)));
  if (!kept(cells, para(240, 'left', 1134))) issues.push('celije su odlucile o tijelu');

  const lone = para(240, 'left', 1134);
  if (run(lone) !== doc(lone)) issues.push('usamljeni blok je sam sebi tijelo');

  const old = '<w:pPrChange w:id="1" w:author="A"><w:pPr><w:spacing w:line="240" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr></w:pPrChange>';
  const tracked = run(para(null, null, 0, 5, old) + para(240, 'left', 1134));
  if (!kept(tracked, para(240, 'left', 1134))) issues.push('povijest izmjena je odlucila o tijelu');
  return issues;
}

const copy = (from?: string, to = '') => withMutants([
  { relative: 'src/repair/run-level.ts', mutate: from === undefined ? undefined : (src: string) => once(src, from, to) },
], (m) => problems(m));

describe('uvuceno tijelo i dugi citat', () => {
  it('stvarni izvor i nemutirana kopija su cisti', async () => {
    expect(problems(runLevel)).toEqual([]);
    expect(await copy()).toEqual([]);
  }, 60_000);

  it.each([
    ['(!protectBlockIndent || sameLineAsBody)', '!protectBlockIndent', 'prored uvucenog tijela ostaje'],
    ['(!protectBlockIndent || sameJustifyAsBody)', '!protectBlockIndent', 'poravnanje uvucenog tijela ostaje'],
    ['Math.abs(line - body.line) <= SAME_LINE_TOLERANCE', 'true', 'citat u uvucenom tijelu je izgubio prored'],
    ['insideRanges(offset, tables) || shouldSkipParagraph(paragraph, offset)', 'shouldSkipParagraph(paragraph, offset)', 'celije su odlucile o tijelu'],
    ["paragraph.replace(/<w:pPrChange\\b[\\s\\S]*?<\\/w:pPrChange>/g, '')", 'paragraph', 'povijest izmjena je odlucila o tijelu'],
    ['(carriers.get(dominant)?.size ?? 0) > 1', 'true', 'usamljeni blok je sam sebi tijelo'],
    ['return bestWeight > inheritedWeight ? best : null;', 'return best;', 'citat uz tijelo iz stila nije zasticen'],
  ])('mutacija: %s', async (from, to, expected) => {
    expect(await copy(from, to)).toContain(expected);
  }, 60_000);
});

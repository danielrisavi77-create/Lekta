// @vitest-environment node
/** Stil celije ne smije proci kao stil tijela kad popravak dira prored i poravnanje. */
import { describe, expect, it } from 'vitest';
import * as fixers from '../src/repair/fixers';
import { once, withMutants } from './helpers/source-mutant';

type Fixers = Pick<typeof fixers, 'lineSpacingFixer' | 'alignmentFixer' | 'fontFixer'>;

const style = (id: string, inner = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${id}"/>${inner}</w:style>`;
const stylesXml = '<w:styles><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
  style('BodyText') + style('TableParagraph', '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr>') + '</w:styles>';
const direct = '<w:spacing w:line="264" w:lineRule="auto"/><w:jc w:val="left"/>';
const para = (id: string) => `<w:p><w:pPr><w:pStyle w:val="${id}"/>${direct}</w:pPr><w:r><w:t>Izmišljena rečenica rada.</w:t></w:r></w:p>`;
const table = (count: number) => `<w:tbl><w:tr><w:tc>${para('TableParagraph').repeat(count)}</w:tc></w:tr></w:tbl>`;
const parts = (body: string) => ({ stylesXml, documentXml: `<w:document><w:body>${body}</w:body></w:document>` });
const styleOf = (xml: string, id: string) => xml.slice(xml.indexOf(`w:styleId="${id}"`)).split('</w:style>')[0];

function problems(f: Fixers): string[] {
  const issues: string[] = [];
  const mixed = parts(para('BodyText').repeat(3) + table(6));
  for (const [name, run, value] of [
    ['prored', (p: typeof mixed) => f.lineSpacingFixer(p, 1.5, true).parts, 'w:line="360"'],
    ['poravnanje', (p: typeof mixed) => f.alignmentFixer(p, 'both', true).parts, 'w:val="both"'],
  ] as const) {
    const out = run(mixed);
    if (!styleOf(out.stylesXml, 'BodyText').includes(value)) issues.push(`${name}: tijelo nije popravljeno`);
    if (styleOf(out.stylesXml, 'TableParagraph').includes(value)) issues.push(`${name}: celija je dobila vrijednost tijela`);
    if (!out.documentXml.endsWith(`${table(6)}</w:body></w:document>`)) issues.push(`${name}: dirnuta je celija`);
    // Rad slozen gotovo cijeli u tablici nema drugog tijela.
    if (!styleOf(run(parts(para('BodyText') + table(9))).stylesXml, 'TableParagraph').includes(value)) issues.push(`${name}: rad u tablici`);
  }
  // Font se u celijama smije mijenjati, pa ondje i dalje vrijedi stil s najvise teksta.
  const font = f.fontFixer(mixed, { fontName: 'Times New Roman', deep: true }).parts.stylesXml;
  if (!styleOf(font, 'TableParagraph').includes('Times New Roman')) issues.push('font: celija nije popravljena');
  return issues;
}

const copy = (file = '', from = '', to = '') => withMutants(['src/repair/fixers.ts', 'src/repair/xml-patch.ts'].map((relative) => ({
  relative, mutate: relative === file ? (src: string) => once(src, from, to) : undefined,
})), (m) => problems(m));

describe('stil tijela uz tablice', () => {
  it('stvarni izvor i nemutirana kopija su cisti', async () => {
    expect(problems(fixers)).toEqual([]);
    expect(await copy()).toEqual([]);
  }, 60_000);

  it.each([
    ['src/repair/xml-patch.ts', "outsideTables ? balancedRanges(documentXml, 'w:tbl') : []", '[]', [
      'prored: tijelo nije popravljeno', 'prored: celija je dobila vrijednost tijela',
      'poravnanje: tijelo nije popravljeno', 'poravnanje: celija je dobila vrijednost tijela']],
    ['src/repair/xml-patch.ts', "outsideTables ? balancedRanges(documentXml, 'w:tbl') : []", "balancedRanges(documentXml, 'w:tbl')", ['font: celija nije popravljena']],
    ['src/repair/xml-patch.ts', 'outside.total >= everywhere.total * MIN_NON_TABLE_SHARE ? outside : everywhere', 'outside', ['prored: rad u tablici', 'poravnanje: rad u tablici']],
  ])('mutacija u %s: %s', async (file, from, to, expected) => {
    expect(await copy(file, from, to)).toEqual(expected);
  }, 60_000);
});

// @vitest-environment node
/**
 * Googleovi Dokumenti pri izvozu znaju isti stil zapisati dvaput. Popravak je mijenjao prvi zapis, a
 * vrijedi zadnji, pa je tijelo ostajalo s krivim proredom dok je popis izmjena tvrdio suprotno.
 */
import { describe, expect, it } from 'vitest';
import { applyFixers } from '../src/repair/apply-fixers';
import { findStyleBlock, syncRepeatedStyles } from '../src/repair/repeated-styles';
import { readZip, writeZip } from '../src/repair/zip-codec';
import { once, withMutants } from './helpers/source-mutant';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const style = (id: string, name: string, inner = '', attrs = '') =>
  `<w:style w:type="paragraph" w:styleId="${id}"${attrs}><w:name w:val="${name}"/>${inner}</w:style>`;
const line = (value: number) => `<w:pPr><w:spacing w:line="${value}" w:lineRule="auto"/></w:pPr>`;
const DEFAULT = ' w:default="1"';
const bare = style('Normal', 'normal', '', DEFAULT);
const full = style('Normal', 'Normal', line(480), DEFAULT);
const quotes = style('Quote', 'quote') + style('Quote', 'Quote', line(240));
const sheet = (body: string) => `<?xml version="1.0"?><w:styles ${W}>${body}</w:styles>`;

async function repair(run: typeof applyFixers, styles: string): Promise<string> {
  const enc = new TextEncoder();
  const document = `<?xml version="1.0"?><w:document ${W}><w:body>${'<w:p><w:r><w:t>Izmišljena rečenica rada.</w:t></w:r></w:p>'.repeat(3)}</w:body></w:document>`;
  const bytes = await writeZip([
    { name: '[Content_Types].xml', data: enc.encode('<Types/>') },
    { name: 'word/document.xml', data: enc.encode(document) },
    { name: 'word/styles.xml', data: enc.encode(styles) },
  ]);
  const result = await run(bytes, [{ ruleId: 'prored', fixerId: 'line-spacing-fixer', params: { multiplier: 1.5 } }]);
  return new TextDecoder().decode((await readZip(result.docxBytes)).find((e) => e.name === 'word/styles.xml')!.data);
}

const lines = (styles: string, id: string) => [...styles.matchAll(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/g)]
  .filter(([block]) => block.includes(`w:styleId="${id}"`)).map(([block]) => /w:line="(\d+)"/.exec(block)?.[1] ?? null);

async function problems(run: typeof applyFixers): Promise<string[]> {
  const issues: string[] = [];
  const once_ = await repair(run, sheet(bare + full + quotes));
  const normal = lines(once_, 'Normal');
  if (normal[1] !== '360') issues.push('zadnji zapis nije popravljen');
  if (normal[0] !== normal[1]) issues.push('zapisi se razlikuju');
  if (!once_.includes(quotes)) issues.push('dirnut je stil koji nije popravljan');
  if (await repair(run, once_) !== once_) issues.push('drugi prolaz mijenja dokument');
  return issues;
}

const copy = (from = '', to = '') => withMutants([
  { relative: 'src/repair/apply-fixers.ts' }, { relative: 'src/repair/fixers.ts' }, { relative: 'src/repair/xml-patch.ts' },
  { relative: 'src/repair/repeated-styles.ts', mutate: from ? (src) => once(src, from, to) : undefined },
], (m) => problems(m.applyFixers));

describe('isti stil zapisan vise puta', () => {
  it('stvarni izvor i nemutirana kopija su cisti', async () => {
    expect(await problems(applyFixers)).toEqual([]);
    expect(await copy()).toEqual([]);
  }, 60_000);

  it.each([
    ['stylesXml.lastIndexOf(`w:styleId', 'stylesXml.indexOf(`w:styleId', ['zadnji zapis nije popravljen', 'zapisi se razlikuju']],
    ['if (!repaired.repeated) return repairedXml;', 'return repairedXml;', ['zapisi se razlikuju']],
    ['current === undefined || current === original.get(key!)', 'current === undefined', ['dirnut je stil koji nije popravljan']],
  ])('mutacija %s', async (from, to, expected) => {
    expect(await copy(from, to)).toEqual(expected);
  }, 60_000);

  it('bez ponovljenih zapisa nista se ne prepisuje, a prazan stil ne guta susjeda', () => {
    const before = sheet(full);
    const after = sheet(full.replace('480', '360'));
    expect(syncRepeatedStyles(before, after)).toBe(after);
    const empty = '<w:style w:type="paragraph" w:styleId="Prazan"/>';
    expect(findStyleBlock(sheet(empty + full), 'Prazan')?.block).toBe(empty);
    expect(findStyleBlock(sheet(full), 'Nema')).toBeNull();
    // Isti id u drugoj vrsti stila nije isti stil.
    const table = '<w:style w:type="table" w:styleId="Normal"><w:name w:val="T"/></w:style>';
    expect(syncRepeatedStyles(sheet(table + full), sheet(table + full.replace('480', '360')))).toContain(table);
  });
});

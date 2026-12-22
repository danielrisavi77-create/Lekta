/** Velika slova naslova: naslov rada na naslovnici i nesiguran naslov ostaju kako su napisani, u popravku i u prijedlogu. */
import { describe, expect, it } from 'vitest';
import { headingCaseFixer } from '../src/repair/fixers';
import { renderTextItemsSection } from '../src/ui/repair-text-section';
import type { FrontParagraph } from '../src/shared/cover-section';

const STYLES = '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>';
type Row = [text: string, heading?: boolean, end?: boolean];
const DOCS: Array<[string, Row[], string[]]> = [
  ['naslov rada na naslovnici', [['Pravni fakultet'], ['Ustavno sudovanje', true], ['Zagreb, 2026.', false, true], ['1. Uvod', true]], ['1. Uvod']],
  ['korice i unutarnja naslovna stranica', [['Pravni fakultet'], ['Ustavno sudovanje', true], ['Zagreb, 2026.', false, true], ['Ustavno sudovanje', true], ['Zagreb, 2026.', false, true], ['1. Uvod', true]], ['1. Uvod']],
  ['nesiguran numerirani naslov', [['Pravni fakultet'], ['1. Svjetski rat', true], ['Zagreb', false, true], ['1. Uvod', true]], ['1. Uvod']],
  ['zahvala i sazetak nisu naslov rada', [['Pravni fakultet'], ['Ustavno sudovanje', true], ['Zagreb, 2026.', false, true], ['Zahvala', true], ['Hvala.', false, true], ['Sažetak', true], ['1. Uvod', true]], ['Zahvala', 'Sažetak', '1. Uvod']],
  ['rad bez naslovnice', [['1. Uvod', true], ['Kratko.'], ['2. Razrada', true]], ['1. Uvod', '2. Razrada']],
];
const xmlOf = (rows: Row[]) => `<w:document><w:body>${rows.map(([text, heading, end]) => `<w:p>${heading ? '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' : ''}<w:r><w:t>${text}</w:t></w:r>${end ? '<w:r><w:br w:type="page"/></w:r>' : ''}</w:p>`).join('')}</w:body></w:document>`;
const texts = (xml: string) => [...xml.matchAll(/<w:t>([^<]*)</g)].map((m) => m[1]);

describe.each(DOCS)('velika slova: %s', (_name, rows, changed) => {
  it('popravak mijenja samo poglavlja, drugi prolaz nista', () => {
    const parts = { documentXml: xmlOf(rows), stylesXml: STYLES } as Parameters<typeof headingCaseFixer>[0];
    const out = headingCaseFixer(parts, [1]);
    expect(texts(out.parts.documentXml)).toEqual(rows.map(([text, heading]) => (heading && changed.includes(text) ? text.toLocaleUpperCase('hr') : text)));
    expect(headingCaseFixer(out.parts, [1]).applied).toBe(false);
  });

  it('prijedlog pokazuje iste naslove', () => {
    const paragraphs: FrontParagraph[] = rows.map(([text, heading, end], i) => ({ index: i + 1, text, headingLevel: heading ? 1 : null, pageEnd: end === true }));
    const host = document.createElement('div');
    renderTextItemsSection(host, { preview: { paragraphs }, documentStructure: { headings: paragraphs.filter((p) => p.headingLevel).map((p) => ({ level: 1, text: p.text })) } },
      [{ ruleId: 'x', label: 'Velika slova', params: { levels: [1] } }], () => undefined);
    host.querySelector<HTMLButtonElement>('[data-text-preview]')!.click();
    expect([...host.querySelectorAll('li .muted')].map((el) => el.textContent)).toEqual(changed);
  });
});

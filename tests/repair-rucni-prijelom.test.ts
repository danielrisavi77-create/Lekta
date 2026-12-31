// @vitest-environment node
/**
 * Student novi dio rada cesto gurne na novu stranicu praznim odlomcima. Sazimanje takvog niza penje
 * dio na prethodnu stranicu (izmjereno na stvarnim radovima, 2026-12-31).
 */
import { describe, expect, it } from 'vitest';
import { applyFixers } from '../src/repair/apply-fixers';
import { stripOrphanedEmptyParagraphs } from '../src/repair/paragraph-cleanup';
import { readZip, writeZip } from '../src/repair/zip-codec';
import { COVER_WITHOUT_HEADINGS, empty, manualPageBreakProblems, text } from './helpers/repair-rucni-prijelom';
import { visibleParagraphs } from './helpers/visible-text-contract';

const REQUEST = [{ ruleId: 'empty', fixerId: 'empty-paragraph-fixer', params: {} }] as const;
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const pack = (body: string) => writeZip(Object.entries({
  '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
  '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  'word/_rels/document.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
  'word/document.xml': `<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`,
  'word/styles.xml': `<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`,
}).map(([name, xml]) => ({ name, data: new TextEncoder().encode(xml) })));
const documentXml = async (bytes: Uint8Array) =>
  new TextDecoder().decode((await readZip(bytes)).find((e) => e.name === 'word/document.xml')!.data);

describe('prazni odlomci kao rucni prijelom stranice', () => {
  it('nizovi koji guraju dio na novu stranicu ostaju, visak se i dalje sazima', () => {
    expect(manualPageBreakProblems(stripOrphanedEmptyParagraphs)).toEqual([]);
  });

  it('puni popravak: naslovnica i Literatura ostaju, sazima se samo niz iza njih; drugi prolaz je no-op', async () => {
    const tail = empty(3) + text('Zadnji izmišljeni odlomak rada.');
    const input = await pack(COVER_WITHOUT_HEADINGS + tail);
    const first = await applyFixers(input, [...REQUEST]);
    expect(first.integrityFailure ?? null).toBeNull();
    expect(first.changelog.map((c) => c.fixerId)).toEqual(['empty-paragraph-fixer']);
    const [before, after] = [await documentXml(input), await documentXml(first.docxBytes)];
    expect(after).toContain(COVER_WITHOUT_HEADINGS + empty(1));
    const visible = (xml: string) => visibleParagraphs(xml).filter((t) => t.trim());
    expect(visible(after)).toEqual(visible(before));
    const second = await applyFixers(first.docxBytes, [...REQUEST]);
    expect(second.changelog).toEqual([]);
    expect(await documentXml(second.docxBytes)).toBe(after);
  });
});

/**
 * Poredak djece `w:sectPr`, `w:pPr` i `w:rPr` u izlazu popravka, i zastita okvira fiksne velicine.
 * Nalazi audita placenog popravka 2026-12-09; vidi `src/repair/ooxml-child-order.ts` i
 * `src/repair/fixed-box-guard.ts`. Mutacije su u `tests/gate-mutations-repair-poredak.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { childOrderViolations, insertChildInSchemaOrder, upsertChildInSchemaOrder } from '../src/repair/ooxml-child-order';
import { checkPackageStructure, checkSchemaChildOrder } from '../src/repair/package-integrity';
import { freezeFixedBoxParagraphs } from '../src/repair/fixed-box-guard';
import { applyFixers } from '../src/repair/apply-fixers';
import { readZip } from '../src/repair/zip-codec';
import { sectionAnchorFingerprint } from '../src/analysis/section-structure';
import { childOrderProblems } from './helpers/repair-child-order';
import { fixedBoxProblems, FRAME_DOCUMENT, FRAME_STYLES } from './helpers/fixed-box-guard';
import { packageDoc } from './helpers/repair-templates';

const enc = new TextEncoder();
const dec = new TextDecoder();

describe('poredak djece: fixeri koji umecu u sectPr, pPr i rPr', () => {
  it('nijedan scenarij ne proizvodi krsenje poretka (baseline)', () => {
    expect(childOrderProblems()).toEqual([]);
  });

  it('negativna kontrola: mjerilo vidi titlePg iza docGrid, sz ispred b i spacing iza jc', () => {
    expect(childOrderViolations('<w:sectPr><w:pgSz/><w:docGrid/><w:titlePg/></w:sectPr>').map((v) => `${v.child}<${v.after}`)).toEqual(['titlePg<docGrid']);
    expect(childOrderViolations('<w:r><w:rPr><w:sz/><w:b/></w:rPr></w:r>').map((v) => `${v.child}<${v.after}`)).toEqual(['b<sz']);
    expect(childOrderViolations('<w:p><w:pPr><w:jc/><w:spacing/><w:rPr><w:b/></w:rPr></w:pPr></w:p>').map((v) => `${v.child}<${v.after}`)).toEqual(['spacing<jc']);
    // Oznake revizije na pocetku svojstava oznake odlomka (CT_ParaRPr) nisu krsenje.
    expect(childOrderViolations('<w:pPr><w:rPr><w:ins w:id="1"/><w:b/><w:rPrChange w:id="2"><w:rPr><w:i/></w:rPr></w:rPrChange></w:rPr></w:pPr>')).toEqual([]);
    // Nepoznata i strana djeca se preskacu.
    expect(childOrderViolations('<w:rPr><w:sz/><w14:textOutline/><w:szCs/></w:rPr>')).toEqual([]);
  });

  it('umetanje po shemi: ispred prvog kasnijeg izravnog djeteta, samozatvarajuci roditelj, zamjena postojeceg', () => {
    expect(insertChildInSchemaOrder('<w:sectPr><w:pgSz/><w:cols/><w:docGrid/></w:sectPr>', 'sectPr', '<w:titlePg/>', 'titlePg')).toBe('<w:sectPr><w:pgSz/><w:cols/><w:titlePg/><w:docGrid/></w:sectPr>');
    expect(insertChildInSchemaOrder('<w:sectPr w:rsidR="1"/>', 'sectPr', '<w:pgSz/>', 'pgSz')).toBe('<w:sectPr w:rsidR="1"><w:pgSz/></w:sectPr>');
    expect(insertChildInSchemaOrder('<w:pPr><w:jc/><w:pPrChange><w:pPr><w:jc/></w:pPr></w:pPrChange></w:pPr>', 'pPr', '<w:sectPr/>', 'sectPr')).toBe('<w:pPr><w:jc/><w:sectPr/><w:pPrChange><w:pPr><w:jc/></w:pPr></w:pPrChange></w:pPr>');
    // Ugnijezdeni w:spacing (razmak znakova u w:rPr) nije izravno dijete w:pPr.
    expect(upsertChildInSchemaOrder('<w:pPr><w:jc/><w:rPr><w:spacing w:val="2"/></w:rPr></w:pPr>', 'pPr', '<w:spacing w:after="0"/>', 'spacing')).toBe('<w:pPr><w:spacing w:after="0"/><w:jc/><w:rPr><w:spacing w:val="2"/></w:rPr></w:pPr>');
    expect(upsertChildInSchemaOrder('<w:rPr><w:b/><w:sz w:val="1"></w:sz></w:rPr>', 'rPr', '<w:sz w:val="2"/>', 'sz')).toBe('<w:rPr><w:b/><w:sz w:val="2"/></w:rPr>');
    expect(insertChildInSchemaOrder('<w:sectPr/>', 'sectPr', '<w:nepoznato/>', 'nepoznato')).toBeNull();
  });
});

describe('vrata integriteta: novo krsenje poretka zaustavlja isporuku', () => {
  const entry = (xml: string) => [{ name: 'word/document.xml', data: enc.encode(xml) }];

  it('druga pojava istog para je nov nalaz, zatecena nije', () => {
    const one = '<w:body><w:sectPr><w:docGrid/><w:titlePg/></w:sectPr></w:body>';
    const two = '<w:body><w:p><w:pPr><w:sectPr><w:docGrid/><w:titlePg/></w:sectPr></w:pPr></w:p><w:sectPr><w:docGrid/><w:titlePg/></w:sectPr></w:body>';
    const before = new Set(checkSchemaChildOrder(entry(one)).map((i) => i.detail));
    expect(before.size).toBe(1);
    expect(checkSchemaChildOrder(entry(one)).filter((i) => !before.has(i.detail))).toEqual([]);
    expect(checkSchemaChildOrder(entry(two)).filter((i) => !before.has(i.detail)).map((i) => i.detail)).toEqual([
      '<w:sectPr>: <w:titlePg> iza <w:docGrid> krsi poredak iz sheme, pojava 2 (Word smije prijaviti dokument kao ostecen)',
    ]);
    expect(checkPackageStructure(entry(two)).some((i) => i.kind === 'schema-child-order')).toBe(true);
  });

  it('isporuka section-surgery nad Wordovom sekcijom prolazi vrata i nema krsenja', async () => {
    const sectPr = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417"/><w:cols w:space="708"/><w:docGrid w:linePitch="360"/></w:sectPr>';
    const documentXml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:r><w:t>Uvod</w:t></w:r></w:p>${sectPr}</w:body></w:document>`;
    const anchor = sectionAnchorFingerprint('', 1);
    const params = { version: 1, operations: [
      { id: 'title', kind: 'set-title-page', sectionOrdinal: 0, anchorFingerprint: anchor, enabled: true, confirmed: true },
      { id: 'num', kind: 'set-numbering', sectionOrdinal: 0, anchorFingerprint: anchor, numbering: { format: 'lowerRoman', start: 1 }, confirmed: true },
    ] };
    const result = await applyFixers(await packageDoc({ documentXml }), [{ fixerId: 'section-surgery-fixer', ruleId: 'sekcije', params }]);
    expect(result.integrityFailure ?? null).toBeNull();
    expect(result.changelog).toHaveLength(1);
    const out = dec.decode((await readZip(result.docxBytes)).find((e) => e.name === 'word/document.xml')!.data);
    expect(out).toContain('<w:pgNumType w:fmt="lowerRoman" w:start="1"/><w:cols w:space="708"/><w:titlePg/><w:docGrid w:linePitch="360"/>');
    expect(childOrderViolations(out)).toEqual([]);
    const second = await applyFixers(result.docxBytes, [{ fixerId: 'section-surgery-fixer', ruleId: 'sekcije', params }]);
    expect(second.changelog).toEqual([]);
  });
});

describe('okviri fiksne velicine: promjena stila Normal ih ne dira', () => {
  it('tijelo se mijenja, txbxContent i framePr exact zadrzavaju zatecene vrijednosti, drugi prolaz je no-op', () => {
    expect(fixedBoxProblems()).toEqual([]);
  });

  it('zastita je idempotentna i bez promjene stilova ne dira dokument', () => {
    const after = FRAME_STYLES.replace('<w:name w:val="Normal"/>', '<w:name w:val="Normal"/><w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr>');
    const first = freezeFixedBoxParagraphs(FRAME_DOCUMENT, FRAME_STYLES, after);
    expect(first.frozenParagraphs).toBe(2);
    expect(childOrderViolations(first.xml)).toEqual([]);
    expect(freezeFixedBoxParagraphs(first.xml, FRAME_STYLES, after).xml).toBe(first.xml);
    expect(freezeFixedBoxParagraphs(FRAME_DOCUMENT, FRAME_STYLES, FRAME_STYLES).xml).toBe(FRAME_DOCUMENT);
  });

  it('negativna kontrola: bez zastite okvir nasljedjuje novi prored iz stila', () => {
    const after = FRAME_STYLES.replace('<w:name w:val="Normal"/>', '<w:name w:val="Normal"/><w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr>');
    const frozen = freezeFixedBoxParagraphs(FRAME_DOCUMENT, FRAME_STYLES, after).xml;
    const textBoxParagraph = (xml: string) => /<w:txbxContent>([\s\S]*?)<\/w:txbxContent>/.exec(xml)![1];
    expect(textBoxParagraph(FRAME_DOCUMENT)).not.toContain('w:line=');
    expect(textBoxParagraph(frozen)).toContain('<w:spacing w:line="276" w:lineRule="auto"/>');
    // Odlomak koji vec sam zapisuje prored i okvir koji raste se ne diraju.
    expect(frozen).toContain('<w:framePr w:w="5000" w:h="800" w:hRule="atLeast" w:hAnchor="page" w:vAnchor="page" w:x="1400" w:y="2000"/></w:pPr><w:r><w:t>Okvir koji raste');
  });

  it('vidljivi tekst odlomaka okvira ostaje isti', () => {
    const after = FRAME_STYLES.replace('<w:sz w:val="22"/></w:rPr></w:style>', '<w:sz w:val="28"/></w:rPr></w:style>');
    const text = (xml: string) => [...xml.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('|');
    const frozen = freezeFixedBoxParagraphs(FRAME_DOCUMENT, FRAME_STYLES, after).xml;
    expect(frozen).not.toBe(FRAME_DOCUMENT);
    expect(text(frozen)).toBe(text(FRAME_DOCUMENT));
  });
});

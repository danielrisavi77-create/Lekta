// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDocx } from './helpers/docx-builder';
import { readZip } from '../src/repair/zip-codec';

afterEach(() => {
  vi.doUnmock('../src/repair/xml-patch');
  vi.doUnmock('../src/scoring/evaluate/margins');
  vi.doUnmock('../src/analysis/field-integrity');
  vi.resetModules();
});

async function coverIntact() {
  const { applyFixers } = await import('../src/repair/apply-fixers');
  const cover = '<w:sectPr><w:pgMar w:left="1701"/></w:sectPr>';
  const bytes = buildDocx({
    paragraphs: [
      { text: '', raw: '<w:p><w:pPr>' + cover + '</w:pPr><w:r><w:t>Naslov</w:t></w:r></w:p>' },
      { text: 'Tijelo' },
    ],
    marginsCm: { top: 2, right: 2, bottom: 2, left: 2 },
  });
  const result = await applyFixers(bytes, [{ ruleId: 'test--margins', fixerId: 'margins-fixer', params: { left: 2.5 } }]);
  expect(result.integrityFailure ?? null).toBeNull();
  expect(result.changelog).toHaveLength(1);
  const doc = (await readZip(result.docxBytes)).find((p) => p.name === 'word/document.xml');
  const xml = new TextDecoder().decode(doc?.data);
  expect(xml).toContain('w:left="1417"');
  return {
    preserved: xml.includes(cover),
    notified: !!result.skippedActions?.['test--margins']?.some(note => note.includes('prve sekcije')),
  };
}

async function listIsCountedAsContents() {
  const { analyzeFixture } = await import('../src/analysis/golden-entry');
  const bytes = buildDocx({ paragraphs: [
    { text: '', raw: '<w:p><w:fldSimple w:instr=" TOC \\c Slika "><w:r><w:t>Slika 1</w:t></w:r></w:fldSimple></w:p>' },
    { text: 'Uvod' },
  ] });
  const result = await analyzeFixture(new File([bytes], 'popis.docx'), { profileId: 'iv-zavrsni' });
  const check = result.checks.find((c: { id: string }) => c.id === 'structure.sections.profile');
  expect(check?.max).toBe(7);
  return !/sadržaj/i.test(check.detail);
}

describe('Granice promjene i bodovanja', () => {
  it('prepoznaje gubitak gornje granice u analizi stvarnog DOCX-a', async () => {
    const score = async () => {
      const { analyzeFixture } = await import('../src/analysis/golden-entry');
      const bytes = buildDocx({ paragraphs: [{ text: 'Primjer' }], marginsCm: { top: 4, bottom: 4, left: 4, right: 4 } });
      const result = await analyzeFixture(new File([bytes], 'rubovi.docx'), { profileId: 'mvi-diplomski' });
      return result.checks.find((c: { id: string }) => c.id === 'page.margins')?.earned;
    };
    expect(await score()).toBe(0);
    vi.resetModules();
    vi.doMock('../src/scoring/evaluate/margins', async (original) => {
      const actual = await original<typeof import('../src/scoring/evaluate/margins')>();
      return { ...actual, evaluateMargins: (...args: Parameters<typeof actual.evaluateMargins>) =>
        actual.evaluateMargins(args[0], { ...args[1], marginsMaximum: undefined }, args[2]) };
    });
    expect(await score()).toBe(6);
  });

  it('otkriva povratak globalnog zapisa preko naslovnice', async () => {
    expect(await coverIntact()).toEqual({ preserved: true, notified: true });
    vi.resetModules();
    vi.doMock('../src/repair/xml-patch', async (original) => {
      const actual = await original<typeof import('../src/repair/xml-patch')>();
      return { ...actual, patchMargins: (...args: Parameters<typeof actual.patchMargins>) =>
        actual.patchMargins(args[0], args[1], { ...args[2], protectCover: false }) };
    });
    expect(await coverIntact()).toEqual({ preserved: false, notified: false });
  });

  it('otkriva priznavanje bilo kojeg TOC polja kao sadržaja', async () => {
    expect(await listIsCountedAsContents()).toBe(false);
    vi.resetModules();
    vi.doMock('../src/analysis/field-integrity', async (original) => {
      const actual = await original<typeof import('../src/analysis/field-integrity')>();
      return { ...actual, isBodyContentsField: (f: { kind: string }) => f.kind === 'toc' };
    });
    expect(await listIsCountedAsContents()).toBe(true);
  });
});

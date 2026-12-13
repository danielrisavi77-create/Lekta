import { afterEach, expect, it, vi } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { detectPassRegressions } from '../src/analysis/repair-regression';
import { resolveRequestParams } from '../src/repair/param-authority';
import { readZip } from '../src/repair/zip-codec';
import { buildDocx } from './helpers/docx-builder';
import { assertPackageIntact } from './helpers/docx-package-assert';
import { visibleParagraphs } from './helpers/visible-text-contract';

const profileId = 'pravo-integrirani-diplomski';
const ruleId = profileId + '--justify';
const fixerId = 'alignment-fixer';
const style = '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>' +
  '<w:pPr><w:jc w:val="left"/></w:pPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/>' +
  '<w:basedOn w:val="Normal"/></w:style></w:styles>';

async function text(bytes: Uint8Array) {
  const part = (await readZip(bytes)).find((p) => p.name === 'word/document.xml');
  if (!part) throw new Error('Nedostaje dokument');
  return visibleParagraphs(new TextDecoder().decode(part.data));
}

// Prije DAN-1621 poravnanje tijela preko stila Normal pretvaralo je i naslov u obostrani.
async function regressions() {
  const { applyFixers } = await import('../src/repair/apply-fixers');
  const input = buildDocx({
    stylesXml: style,
    paragraphs: [
      { text: '1. UVOD', styleId: 'Heading1' },
      ...Array.from({ length: 8 }, (_, i) => ({ text: 'Tekst za provjeru naslijeđenog poravnanja običnog odlomka. ' + i })),
    ],
  });
  const analyze = (bytes: Uint8Array) => analyzeFixture(new File([bytes], 'poravnanje.docx'), { profileId });
  const before = await analyze(input);
  const heading = { id: 'structure.heading.align', status: 'pass', earned: 3, max: 3 };
  expect(before.checks).toContainEqual(expect.objectContaining(heading));
  expect(before.checks).toContainEqual(expect.objectContaining({ id: 'format.justify.body', earned: 2, max: 4 }));

  const { source, params } = resolveRequestParams(profileId, ruleId, fixerId, { deep: true }, false);
  expect(source).toBe('profile');
  expect(params.val).toBe('both');
  const requests = [{ ruleId, fixerId, params }];
  const first = await applyFixers(input, requests);
  expect(first.integrityFailure ?? null).toBeNull();
  expect(first.changelog.map((item) => item.fixerId)).toEqual([fixerId]);
  await assertPackageIntact(input, first.docxBytes, ruleId);
  const original = await text(input);
  expect(original[0]).toBe('1. UVOD');
  expect(await text(first.docxBytes)).toEqual(original);

  const after = await analyze(first.docxBytes);
  expect(after.checks).toContainEqual(expect.objectContaining({ id: 'format.justify.body', earned: 4, max: 4, status: 'pass' }));
  const again = await applyFixers(first.docxBytes, requests);
  expect(again.integrityFailure ?? null).toBeNull();
  expect(again.changelog).toEqual([]);
  expect(again.docxBytes).toEqual(first.docxBytes);
  return detectPassRegressions(before.checks, after.checks).map(({ id, lostPoints }) => ({ id, lostPoints }));
}

afterEach(() => {
  vi.doUnmock('../src/repair/fixed-box-guard');
  vi.doUnmock('../src/repair/run-level');
  vi.resetModules();
});

it('poravnanje tijela čuva bodovano poravnanje naslova izvedenog iz stila Normal', async () => {
  expect(await regressions()).toEqual([]);
});

it('bez zaštite naslova popravak tijela oduzima upravo dva boda za naslov', async () => {
  vi.resetModules();
  vi.doMock('../src/repair/fixed-box-guard', async (importOriginal) => ({
    ...await importOriginal<typeof import('../src/repair/fixed-box-guard')>(),
    inheritedHeadingAlignments: () => [],
  }));
  expect(await regressions()).toEqual([{ id: 'structure.heading.align', lostPoints: 2 }]);
});

async function leftAlignedBody() {
  const { applyFixers } = await import('../src/repair/apply-fixers');
  const id = 'ffzg-psihologija-diplomski';
  const rule = id + '--justify';
  const input = buildDocx({
    stylesXml: style.replace('w:val="left"', 'w:val="both"'),
    paragraphs: [{ text: '1. UVOD', styleId: 'Heading1' },
      ...Array.from({ length: 10 }, (_, i) => ({ text: 'Primjer izravnog poravnanja običnog teksta. ' + i, jc: 'both' }))],
  });
  const { source, params } = resolveRequestParams(id, rule, fixerId, { deep: true }, false);
  expect(source).toBe('profile');
  expect(params).toMatchObject({ val: 'left', deep: true });
  const requests = [{ ruleId: rule, fixerId, params }];
  const first = await applyFixers(input, requests);
  expect(first.integrityFailure ?? null).toBeNull();
  expect(first.changelog.map(item => item.ruleId)).toEqual([rule]);
  await assertPackageIntact(input, first.docxBytes, id);
  expect(await text(first.docxBytes)).toEqual(await text(input));
  const second = await applyFixers(first.docxBytes, requests);
  expect(second.changelog).toEqual([]);
  expect(second.docxBytes).toBe(first.docxBytes);
  const read = async (data: Uint8Array) =>
    (await analyzeFixture(new File([data], 'primjer.docx'), { profileId: id })).details.measurements.body.align.value;
  expect(await read(input)).toBe('both');
  return read(first.docxBytes);
}

it('FFZG psihologija nakon izričitog odabira lijevo poravnava i izravno oblikovane odlomke', async () => {
  expect(await leftAlignedBody()).toBe('left');
});

it('promjena samo stila lažno bi prijavila uspjeh i ostavila tijelo obostrano poravnato', async () => {
  vi.resetModules();
  vi.doMock('../src/repair/run-level', async (importOriginal) => {
    const original = await importOriginal<typeof import('../src/repair/run-level')>();
    return {
      ...original,
      stripDirectFormatting: (xml: string, opts: Parameters<typeof original.stripDirectFormatting>[1]) =>
        original.stripDirectFormatting(xml, { ...opts, stripBothJustify: false }),
    };
  });
  expect(await leftAlignedBody()).toBe('both');
});

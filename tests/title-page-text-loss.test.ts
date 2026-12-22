// @vitest-environment node
/** Zamjena naslovnice na dokumentu iz fixturea: naslov nije naslov po stilu, a autora u tekstu nema (`dc:creator` je "PC"). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { ZipReader } from '../src/docx/parser';
import { applyFixers } from '../src/repair/apply-fixers';
import { ensureTemplatesHeavy, findTitlePageTemplate } from '../src/title-pages/template-loader';
import { titlePageRepairableItem } from '../src/ui/repair-items';

const PROFILE = 'fpzg-politologija-diplomski';

async function frontLines(bytes: Uint8Array): Promise<string[]> {
  const xml = String(await new ZipReader(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer).text('word/document.xml'));
  return [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)]
    .map((p) => [...p[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)/g)].map((t) => t[1]).join('')).filter(Boolean).slice(0, 9);
}

it('word-veliki-neuredan: tekst naslovnice prije i poslije', async () => {
  await ensureTemplatesHeavy();
  const bytes = new Uint8Array(readFileSync('tests/fixtures/docx/word-veliki-neuredan.docx'));
  const result = await analyzeFixture(new File([bytes as BlobPart], 'rad.docx'), { profileId: PROFILE });
  const [item] = titlePageRepairableItem(result, resolveProfile(PROFILE), findTitlePageTemplate('fpzg', 'graduate'));
  const applied = await applyFixers(bytes, [{ fixerId: 'title-page-fixer', ruleId: item.ruleId, params: item.params }]);
  expect({ before: await frontLines(bytes), after: await frontLines(applied.docxBytes), skipped: applied.skippedReasons }).toMatchInlineSnapshot(`
    {
      "after": [
        "SVEUCILISTE U ZAGREBU",
        "NASLOV IZMISLJENOG RADA ZA POKRIVENOST FIXERA",
        "Zagreb, 2026.",
        "Sadrzaj",
        "(bez polja sadrzaja)",
        "Uvod",
        "Odlomak 1 poglavlja Uvod. Dijakriticki znakovi cscdz moraju prezivjeti popravak neizmijenjeni.",
        "Odlomak 2 poglavlja Uvod. Dijakriticki znakovi cscdz moraju prezivjeti popravak neizmijenjeni.",
        "Odlomak 3 poglavlja Uvod. Dijakriticki znakovi cscdz moraju prezivjeti popravak neizmijenjeni.",
      ],
      "before": [
        "SVEUCILISTE U ZAGREBU",
        "NASLOV IZMISLJENOG RADA ZA POKRIVENOST FIXERA",
        "Zagreb, 2026.",
        "Sadrzaj",
        "(bez polja sadrzaja)",
        "Uvod",
        "Odlomak 1 poglavlja Uvod. Dijakriticki znakovi cscdz moraju prezivjeti popravak neizmijenjeni.",
        "Odlomak 2 poglavlja Uvod. Dijakriticki znakovi cscdz moraju prezivjeti popravak neizmijenjeni.",
        "Odlomak 3 poglavlja Uvod. Dijakriticki znakovi cscdz moraju prezivjeti popravak neizmijenjeni.",
      ],
      "skipped": {
        "title-page-repair-assisted": "invalid-params",
      },
    }
  `);
});

describe('podaci naslovnice iz teksta, ne iz metapodataka', () => {
  const plan = async (front: Array<[string, boolean?]>, meta: { title?: string; author?: string } = {}) => {
    await ensureTemplatesHeavy();
    const paragraphs = [...front, ['1. UVOD', true] as [string, boolean]].map(([text, heading], i) => (
      { index: i + 1, text, headingLevel: heading ? 1 : null, pageEnd: i === front.length - 1, pProps: {}, runs: [] }));
    return titlePageRepairableItem({ preview: { paragraphs }, documentStructure: meta, selection: { program: 'Politologija' } },
      resolveProfile(PROFILE), findTitlePageTemplate('fpzg', 'graduate'))[0];
  };
  const value = (item: Awaited<ReturnType<typeof plan>>, key: string) => item.titlePageForm!.fields.find((f) => f.key === key)?.value;

  it.each<[string, Array<[string, boolean?]>, { title?: string; author?: string }, string, string]>([
    ['ime racunala nije autor, naslov datoteke nije naslov rada', [['Fakultet'], ['Zagreb, 2026.']], { title: 'Dokument1', author: 'PC' }, '', ''],
    ['metapodatak potvrdjuje postojeci redak', [['Ana Primjer'], ['USTAV'], ['Zagreb, 2026.']], { title: 'Ustav', author: 'ana primjer' }, 'Ana Primjer', 'USTAV'],
    ['oznaka studenta i jedini naslov', [['Student: Ivo Primjer'], ['USTAV', true], ['Zagreb, 2026.']], { author: 'PC' }, 'Student: Ivo Primjer', 'USTAV'],
    ['dva naslova nisu pouzdana', [['Fakultet'], ['USTAV', true], ['PRAVO', true], ['Zagreb, 2026.']], {}, '', ''],
  ])('%s', async (_name, front, meta, author, title) => {
    const item = await plan(front, meta);
    expect([value(item, 'author'), value(item, 'title'), value(item, 'place')]).toEqual([author, title, 'Zagreb']);
  });

  it.each<[string, Array<[string, boolean?]>, Record<string, string | undefined>]>([
    ['akademska godina u svojem retku', [['Akademska godina 2025./2026.'], ['Zagreb, 2026.']], { place: 'Zagreb', year: '2026', academicYear: 'Akademska godina 2025./2026.' }],
    ['samo raspon godina', [['2025/26'], ['Zagreb, rujan 2026.']], { place: 'Zagreb, rujan', year: '2026', academicYear: '2025/26' }],
    ['akademska godina bez godine predaje', [['Ak. god. 2025./2026.'], ['Zagreb']], { year: '', academicYear: 'Ak. god. 2025./2026.' }],
    ['mjesto uz akademsku godinu', [['Fakultet'], ['Zagreb, 2025./2026.']], { place: 'Zagreb', year: '2025./2026.', academicYear: undefined }],
    ['godine u naslovu rada', [['Izbori u Hrvatskoj 1990.-2000.', true], ['Zagreb, 2026.']], { title: 'Izbori u Hrvatskoj 1990.-2000.', year: '2026', academicYear: undefined }],
    ['godina iz naslova rada nije godina predaje', [['Kriza eura nakon izbora održanih 2011.', true], ['Fakultet']], { year: '' }],
    ['oznake u svojim recima', [['Student:'], ['Ana Primjer'], ['Mentorica'], ['prof. dr. sc. Iva Uzorak'], ['Zagreb, 2026.']], { author: 'Student: Ana Primjer', mentor: 'prof. dr. sc. Iva Uzorak' }],
    ['oznake jedna ispod druge: ne zna se cije je ime', [['Student:'], ['Mentor:'], ['Ana Primjer'], ['Iva Uzorak'], ['Zagreb, 2026.']], { author: '', mentor: '' }],
    ['oznaka bez imena', [['Mentor:'], ['Zagreb, 2026.']], { mentor: '' }],
  ])('%s', async (_name, front, expected) => {
    const item = await plan(front);
    expect(Object.fromEntries(Object.keys(expected).map((key) => [key, value(item, key)]))).toEqual(expected);
  });

  it('akademska godina i oznake u svojim recima prezive zamjenu', async () => {
    const front = ['Student:', 'Ana Primjer', 'Mentorica:', 'Iva Uzorak', 'Akademska godina 2025./2026.', 'Zagreb, 2026.'];
    const item = await plan([...front.map((line): [string] => [line]), ['USTAV', true]]);
    const form = item.titlePageForm!;
    expect(form.problems).toEqual([]);
    expect(form.lines.slice(-4)).toEqual(expect.arrayContaining(['Mentorica: Iva Uzorak', 'Akademska godina 2025./2026.', 'Zagreb, 2026.']));
    expect(form.lines).toContain('Student: Ana Primjer');
    expect(form.lines.at(-1)).toBe('Zagreb, 2026.');
    // Obrisano polje znaci izgubljen tekst, pa se zamjena zaustavlja.
    const values = Object.fromEntries(form.fields.map((f) => [f.key, f.value]));
    expect(form.preview({ ...values, academicYear: '' }).problems.join(' ')).toContain('„Akademska godina 2025./2026.”');
  });

  it('prazno obvezno polje i tekst koji bi nestao zaustavljaju primjenu; dopunjen obrazac je dopusta', async () => {
    const item = await plan([['Fakultet političkih znanosti'], ['USTAV', true], ['Mentorica: Iva Uzorak'], ['Ana Primjer'], ['Zagreb, 2026.']], { author: 'PC' });
    const form = item.titlePageForm!;
    expect(item.params.lines).toEqual([]);
    expect(form.problems.join(' ')).toContain('Ime i prezime');
    expect(form.problems.join(' ')).toContain('„Ana Primjer”');
    const values = { ...Object.fromEntries(form.fields.map((f) => [f.key, f.value])), author: 'Ana Primjer' };
    expect(form.preview(values).problems).toEqual([]);
    expect(form.preview(values).lines).toContain('Mentorica: Iva Uzorak');
    expect(form.buildParams(values).lines).not.toEqual([]);
    expect(form.buildParams({ ...values, title: 'Drugi naslov' }).lines).toEqual([]);
  });
});

// @vitest-environment node
/**
 * Golden uspjesne zamjene naslovnice: nepotpun obrazac nista ne mijenja, a dopunjen zamijeni samo prvu
 * stranicu. `repair-golden.test.ts` biljezi samo nepotpun obrazac, pa ovu granu ne izvrti.
 */
import { expect, it } from 'vitest';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { ZipReader } from '../src/docx/parser';
import { applyFixers } from '../src/repair/apply-fixers';
import { ensureTemplatesHeavy, findTitlePageTemplate } from '../src/title-pages/template-loader';
import { titlePageRepairableItem } from '../src/ui/repair-items';
import { buildDocx } from './helpers/docx-builder';

const PROFILE = 'fpzg-politologija-diplomski';
const FRONT = ['Sveučilište u Zagrebu', 'Fakultet političkih znanosti', 'Sveučilišni diplomski studij politologije', 'Student:', 'Ana Primjer',
  'Ustavno sudovanje u novijoj praksi', 'Diplomski rad', 'Mentorica:', 'prof. dr. sc. Iva Uzorak', 'Akademska godina 2025./2026.', 'Zagreb, rujan 2026.'];
const p = (text: string, pPr = '', rest = '') => ({ text, raw: `<w:p><w:pPr>${pPr}</w:pPr><w:r><w:t>${text}</w:t></w:r>${rest}</w:p>` });
const BODY = [p('1. Uvod', '<w:pStyle w:val="Heading1"/>'), ...Array.from({ length: 6 }, () => p('Ovaj odlomak rada opisuje razvoj ustavnog sudovanja i njegove posljedice za prava građana.', '<w:jc w:val="both"/>')),
  p('2. Zaključak', '<w:pStyle w:val="Heading1"/>'), p('Rad pokazuje da se praksa mijenja.')];

const documentXml = async (bytes: Uint8Array) => String(await new ZipReader(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer).text('word/document.xml'));
const split = (xml: string) => { const at = xml.indexOf('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>1. Uvod'); expect(at).toBeGreaterThan(0); return [xml.slice(0, at), xml.slice(at)]; };
const describeLine = (xml: string) => {
  const text = [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)/g)].map((m) => m[1]).join('');
  const marks = [xml.match(/<w:jc w:val="(\w+)"/)?.[1], xml.match(/<w:sz w:val="(\d+)"/)?.[1], /<w:b\/>/.test(xml) && 'b', /<w:i\/>/.test(xml) && 'i', xml.match(/w:before="(\d+)"/)?.[0], /<w:caps\/>/.test(xml) && 'caps', /w:type="page"|<w:sectPr/.test(xml) && 'kraj stranice'];
  return `${text || '(prazno)'} [${marks.filter(Boolean).join(' ')}]`;
};

it('dopunjen obrazac zamijeni prvu stranicu, ostatak rada ostaje isti', async () => {
  await ensureTemplatesHeavy();
  const bytes = buildDocx({ paragraphs: [...FRONT.map((text, i) => p(text, '<w:jc w:val="left"/>', i === FRONT.length - 1 ? '<w:r><w:br w:type="page"/></w:r>' : '')), ...BODY] });
  const analyze = (data: Uint8Array): Promise<any> => analyzeFixture(new File([data as BlobPart], 'rad.docx'), { profileId: PROFILE });
  const before = await analyze(bytes);
  const [item] = titlePageRepairableItem(before, resolveProfile(PROFILE), findTitlePageTemplate('fpzg', 'graduate'));
  const form = item.titlePageForm!;
  const apply = (data: Uint8Array, params: Record<string, unknown>) => applyFixers(data, [{ fixerId: 'title-page-fixer', ruleId: item.ruleId, params }]);

  const incomplete = await apply(bytes, item.params);
  expect(await documentXml(incomplete.docxBytes)).toBe(await documentXml(bytes));

  const values = Object.fromEntries(form.fields.map((f) => [f.key, f.value]));
  const completed = { ...values, title: 'Ustavno sudovanje u novijoj praksi' };
  const applied = await apply(bytes, form.buildParams(completed));
  expect(applied.integrityFailure ?? null).toBeNull();
  const [oldFront, oldBody] = split(await documentXml(bytes));
  const [front, body] = split(await documentXml(applied.docxBytes));
  const section = /<w:sectPr[\s\S]*<\/w:sectPr>|<w:sectPr[^>]*\/>/;
  expect(body.replace(section, '')).toBe(oldBody.replace(section, ''));
  expect(front).not.toBe(oldFront);
  const again = await apply(applied.docxBytes, form.buildParams(completed));
  expect(await documentXml(again.docxBytes)).toBe(await documentXml(applied.docxBytes));

  const after = await analyze(applied.docxBytes);
  const title = (r: any) => r.checks.filter((c: any) => String(c.id).startsWith('title')).map((c: any) => `${c.id} ${c.earned}/${c.max}`);
  expect({
    prefilled: values, problems: form.problems, changelog: applied.changelog.map((c) => `${c.beforeLabel} -> ${c.afterLabel}`),
    front: (front.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? []).map(describeLine), section: { before: oldBody.match(section)?.[0], after: body.match(section)?.[0] }, checks: { before: title(before), after: title(after) },
  }).toMatchInlineSnapshot(`
    {
      "changelog": [
        "Postojeći sadržaj naslovnice -> 9 elemenata naslovnice složeno prema službenom profilu, naslovnica bez broja stranice",
      ],
      "checks": {
        "after": [
          "title.elements 4/4",
        ],
        "before": [
          "title.elements 4/4",
        ],
      },
      "front": [
        "Sveučilište u Zagrebu [left 24]",
        "Fakultet političkih znanosti [left 24]",
        "Sveučilišni diplomski studij politologije [left 24]",
        "Ustavno sudovanje u novijoj praksi [left w:before="120" caps]",
        "Diplomski rad [left 24 w:before="120" caps]",
        "Mentorica: prof. dr. sc. Iva Uzorak [left w:before="120"]",
        "Student: Ana Primjer [left 24]",
        "Akademska godina 2025./2026. [left w:before="120"]",
        "Zagreb, rujan 2026. [left 24 kraj stranice]",
      ],
      "prefilled": {
        "academicYear": "Akademska godina 2025./2026.",
        "author": "Student: Ana Primjer",
        "mentor": "prof. dr. sc. Iva Uzorak",
        "place": "Zagreb, rujan",
        "study": "Sveučilišni diplomski studij politologije",
        "title": "",
        "workType": "Diplomski rad",
        "year": "2026",
      },
      "problems": [
        "Popuni obvezna polja naslovnice: Naslov rada.",
        "Ovaj tekst ne bi ostao na naslovnici: „Ustavno sudovanje u novijoj praksi”. Upiši ga u odgovarajuće polje ili naslovnicu uredi u Wordu.",
      ],
      "section": {
        "after": "<w:sectPr><w:pgSz w:w="11907" w:h="16840"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418"/><w:titlePg/></w:sectPr>",
        "before": "<w:sectPr><w:pgSz w:w="11907" w:h="16840"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418"/></w:sectPr>",
      },
    }
  `);
});

it('središnje složena naslovnica zadržava poravnanje, razmake i isticanje koje predložak ne propisuje', async () => {
  await ensureTemplatesHeavy();
  const c = '<w:jc w:val="center"/>';
  const r = (text: string, pPr: string, rPr = '', rest = '') => ({ text, raw: `<w:p><w:pPr>${pPr}</w:pPr><w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}<w:t>${text}</w:t></w:r>${rest}</w:p>` });
  const blank = { text: '', raw: `<w:p><w:pPr>${c}</w:pPr></w:p>` };
  // Bez akademske godine: taj redak nema izvora.
  const bytes = buildDocx({ paragraphs: [r(FRONT[0], c), r(FRONT[1], c), r(FRONT[2], c), blank, blank, blank, r('Student: Ana Primjer', '<w:jc w:val="right"/>'),
    r(FRONT[5], `<w:spacing w:before="480"/>${c}`, '<w:b/><w:sz w:val="36"/>'), r(FRONT[6], c), blank, r('Mentorica: prof. dr. sc. Iva Uzorak', '<w:jc w:val="right"/>', '<w:i/><w:sz w:val="26"/>'), blank, blank,
    r(FRONT[10], c, '', '<w:r><w:br w:type="page"/></w:r>'), ...BODY] });
  const analyze = (data: Uint8Array): Promise<any> => analyzeFixture(new File([data as BlobPart], 'rad.docx'), { profileId: PROFILE });
  const [item] = titlePageRepairableItem(await analyze(bytes), resolveProfile(PROFILE), findTitlePageTemplate('fpzg', 'graduate'));
  const form = item.titlePageForm!;
  const params = form.buildParams({ ...Object.fromEntries(form.fields.map((f) => [f.key, f.value])), title: FRONT[5], academicYear: 'Akademska godina 2025./2026.' });
  const apply = (data: Uint8Array) => applyFixers(data, [{ fixerId: 'title-page-fixer', ruleId: item.ruleId, params }]);
  const applied = await apply(bytes);
  expect(applied.integrityFailure ?? null).toBeNull();
  const xml = await documentXml(applied.docxBytes);
  expect(await documentXml((await apply(applied.docxBytes)).docxBytes)).toBe(xml);
  expect((split(xml)[0].match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? []).map(describeLine)).toMatchInlineSnapshot(`
    [
      "Sveučilište u Zagrebu [center 24]",
      "Fakultet političkih znanosti [center 24]",
      "Sveučilišni diplomski studij politologije [center 24]",
      "Ustavno sudovanje u novijoj praksi [center 36 b w:before="480" caps]",
      "Diplomski rad [center 24 w:before="120" caps]",
      "(prazno) [center]",
      "Mentorica: prof. dr. sc. Iva Uzorak [right 26 i]",
      "(prazno) [center]",
      "(prazno) [center]",
      "Student: Ana Primjer [right 24]",
      "Akademska godina 2025./2026. [center w:before="120"]",
      "(prazno) [center]",
      "(prazno) [center]",
      "Zagreb, rujan 2026. [center 24 kraj stranice]",
    ]
  `);
});

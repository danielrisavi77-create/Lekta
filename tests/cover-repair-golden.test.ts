// @vitest-environment node
/**
 * Golden ishoda popravka na pocetku dokumenta: gdje zavrse naslov rada i poglavlja (`[L]` lijevo, `[C]` sredina),
 * sto napravi privola za velika slova i sto stoji na kartici za rucnu provjeru.
 */
import { beforeAll, expect, it } from 'vitest';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { ZipReader } from '../src/docx/parser';
import { ensureRepairMapHeavy, repairEntriesFor } from '../src/profiles/profile-runtime-maps';
import { applyFixers } from '../src/repair/apply-fixers';
import { buildDefaultRepairRequests } from '../src/repair/default-selection';
import { buildAllRepairableItems } from '../src/ui/repair-item-assembly';
import { buildDocx } from './helpers/docx-builder';

beforeAll(() => ensureRepairMapHeavy());

const PROFILE = 'pravo-integrirani-diplomski';
const STYLES = '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="24"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:sz w:val="24"/></w:rPr></w:style></w:styles>';
const JC = '<w:jc w:val="center"/>';
interface Para { text: string; pPr?: string; end?: boolean }
const C = (text: string, end = false): Para => ({ text, pPr: JC, end });
const H = (text: string, extra: Partial<Para> = {}): Para => ({ text, pPr: `<w:pStyle w:val="Heading1"/>${extra.pPr ?? JC}`, end: extra.end });
const NUM = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';
const prose = (n: number): Para[] => Array.from({ length: n }, () => ({ text: 'Ovaj odlomak rada opisuje razvoj ustavnog sudovanja i njegove posljedice za tumačenje temeljnih prava građana.' }));
const F = C('Sveučilište u Zagrebu, Pravni fakultet');
const YEAR = C('Zagreb, 2026.', true);
const PLACE = C('Zagreb', true);
const CHAPTER = [H('1. Uvod'), ...prose(6)];

const CASES: Array<[string, Para[]]> = [
  ['naslov rada, mjesto i godina', [F, H('Ustavno sudovanje'), YEAR, ...CHAPTER]],
  ['rucni broj bez godine', [F, H('1. Svjetski rat'), PLACE, ...CHAPTER]],
  ['rucni broj uz recenicu', [F, H('1. Svjetski rat'), { text: 'Diplomski rad izrađen je na Katedri za ustavno pravo.' }, PLACE, ...CHAPTER]],
  ['rucni broj u prvom retku', [H('1. Svjetski rat'), C('Ana Primjer', true), ...CHAPTER]],
  ['rucni broj bez prijeloma', [F, H('1. Svjetski rat'), C('Zagreb'), ...CHAPTER]],
  ['rucni broj, nenumerirano poglavlje', [F, H('1. Svjetski rat'), C('Zagreb'), H('Teorijski okvir'), ...prose(6)]],
  ['w:numPr bez godine', [F, H('Ustavno sudovanje', { pPr: NUM + JC }), PLACE, ...CHAPTER]],
  ['sazetak u prvom retku', [H('Sažetak', { pPr: ' ' }), { text: 'Kratko.' }, H('Ustavno sudovanje'), ...prose(1), { text: 'Ana Primjer', end: true }, ...CHAPTER]],
  ['sazetak na stranici ispred naslovnice', [H('Sažetak', { pPr: ' ' }), { ...prose(1)[0], end: true }, F, H('Ustavno sudovanje'), YEAR, ...CHAPTER]],
  ['poglavlja bez naslovnice', [H('1. Okvir'), { text: 'Kratko.' }, H('2. Razrada'), ...prose(6)]],
  ['kratko poglavlje na svojoj stranici', [H('1. Okvir'), { text: 'Kratko.', end: true }, H('2. Razrada'), ...prose(6)]],
  ['poglavlje pa podnaslov', [H('1. Okvir'), H('1.1. Pojam'), ...prose(6)]],
  ['sazetak pa poglavlje na novoj stranici', [H('Sažetak', { pPr: ' ' }), { ...prose(1)[0], end: true }, H('Teorijski okvir'), ...prose(6)]],
  ['nesiguran naslov lijevo, malim slovima', [F, ...prose(1), H('Ustavno sudovanje', { pPr: ' ' }), PLACE, ...CHAPTER]],
  ['nesiguran naslov lijevo, bez broja', [F, ...prose(1), H('USTAVNO SUDOVANJE', { pPr: ' ' }), PLACE, ...CHAPTER]],
  ['nesiguran naslov lijevo, po pravilu', [F, ...prose(1), H('1. SVJETSKI RAT', { pPr: ' ' }), PLACE, ...CHAPTER]],
];

const xmlOf = (bytes: Uint8Array) => new ZipReader(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer).text('word/document.xml').then(String);
const headings = (xml: string) => (xml.match(/<w:p>(?:(?!<\/w:p>)[\s\S])*<\/w:p>/g) ?? []).filter((p) => p.includes('"Heading1"'))
  .map((p) => `${[...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)/g)].map((m) => m[1]).join('')}[${p.includes(JC) ? 'C' : 'L'}]`).join(' ');

it('ishod popravka po rasporedu pocetka dokumenta', async () => {
  const lines: string[] = [];
  for (const [name, paragraphs] of CASES) {
    const bytes = buildDocx({ stylesXml: STYLES, paragraphs: paragraphs.map((p) => ({ text: p.text,
      raw: `<w:p><w:pPr>${p.pPr ?? ''}</w:pPr><w:r><w:t>${p.text}</w:t></w:r>${p.end ? '<w:r><w:br w:type="page"/></w:r>' : ''}</w:p>` })) });
    const result: any = await analyzeFixture(new File([bytes as BlobPart], 'rad.docx'), { profileId: PROFILE });
    const items = buildAllRepairableItems({ result, profile: resolveProfile(PROFILE), entries: repairEntriesFor(PROFILE), titleTemplate: null });
    const fixed = await applyFixers(bytes, buildDefaultRepairRequests(items));
    const upper = items.filter((i) => i.fixerId === 'heading-case-fixer').map(({ fixerId, ruleId, params }) => ({ fixerId, ruleId, params }));
    expect(upper).toHaveLength(1);
    const cased = await applyFixers(bytes, upper as Parameters<typeof applyFixers>[1]);
    expect((await applyFixers(cased.docxBytes, upper as Parameters<typeof applyFixers>[1])).changelog).toEqual([]);
    const card = result.checks.find((c: any) => c.id === 'structure.heading.uncertain');
    lines.push(name, `  popravak: ${headings(await xmlOf(fixed.docxBytes))}`, `  velika slova: ${headings(await xmlOf(cased.docxBytes)).replace(/\[.\]/g, '')}`,
      `  nesigurno: ${card?.issue.detail ?? '-'}`);
  }
  expect(lines.join('\n')).toMatchInlineSnapshot(`
    "naslov rada, mjesto i godina
      popravak: Ustavno sudovanje[C] 1. Uvod[L]
      velika slova: Ustavno sudovanje 1. UVOD
      nesigurno: -
    rucni broj bez godine
      popravak: 1. Svjetski rat[C] 1. Uvod[L]
      velika slova: 1. Svjetski rat 1. UVOD
      nesigurno: odlomak 2: 1. Svjetski rat
    rucni broj uz recenicu
      popravak: 1. Svjetski rat[C] 1. Uvod[L]
      velika slova: 1. Svjetski rat 1. UVOD
      nesigurno: odlomak 2: 1. Svjetski rat
    rucni broj u prvom retku
      popravak: 1. Svjetski rat[C] 1. Uvod[L]
      velika slova: 1. Svjetski rat 1. UVOD
      nesigurno: odlomak 1: 1. Svjetski rat
    rucni broj bez prijeloma
      popravak: 1. Svjetski rat[C] 1. Uvod[L]
      velika slova: 1. Svjetski rat 1. UVOD
      nesigurno: odlomak 2: 1. Svjetski rat
    rucni broj, nenumerirano poglavlje
      popravak: 1. Svjetski rat[C] Teorijski okvir[L]
      velika slova: 1. Svjetski rat TEORIJSKI OKVIR
      nesigurno: odlomak 2: 1. Svjetski rat
    w:numPr bez godine
      popravak: Ustavno sudovanje[C] 1. Uvod[L]
      velika slova: Ustavno sudovanje 1. UVOD
      nesigurno: odlomak 2: Ustavno sudovanje
    sazetak u prvom retku
      popravak: Sažetak[L] Ustavno sudovanje[C] 1. Uvod[L]
      velika slova: SAŽETAK Ustavno sudovanje 1. UVOD
      nesigurno: odlomak 3: Ustavno sudovanje
    sazetak na stranici ispred naslovnice
      popravak: Sažetak[L] Ustavno sudovanje[C] 1. Uvod[L]
      velika slova: SAŽETAK Ustavno sudovanje 1. UVOD
      nesigurno: -
    poglavlja bez naslovnice
      popravak: 1. Okvir[L] 2. Razrada[L]
      velika slova: 1. OKVIR 2. RAZRADA
      nesigurno: -
    kratko poglavlje na svojoj stranici
      popravak: 1. Okvir[L] 2. Razrada[L]
      velika slova: 1. OKVIR 2. RAZRADA
      nesigurno: -
    poglavlje pa podnaslov
      popravak: 1. Okvir[L] 1.1. Pojam[L]
      velika slova: 1. OKVIR 1.1. POJAM
      nesigurno: -
    sazetak pa poglavlje na novoj stranici
      popravak: Sažetak[L] Teorijski okvir[L]
      velika slova: SAŽETAK TEORIJSKI OKVIR
      nesigurno: -
    nesiguran naslov lijevo, malim slovima
      popravak: Ustavno sudovanje[L] 1. Uvod[L]
      velika slova: Ustavno sudovanje 1. UVOD
      nesigurno: odlomak 3: Ustavno sudovanje
    nesiguran naslov lijevo, bez broja
      popravak: USTAVNO SUDOVANJE[L] 1. Uvod[L]
      velika slova: USTAVNO SUDOVANJE 1. UVOD
      nesigurno: odlomak 3: USTAVNO SUDOVANJE
    nesiguran naslov lijevo, po pravilu
      popravak: 1. SVJETSKI RAT[L] 1. Uvod[L]
      velika slova: 1. SVJETSKI RAT 1. UVOD
      nesigurno: -"
  `);
}, 60000);

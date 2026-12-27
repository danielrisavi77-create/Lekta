import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { ensureRepairMapHeavy } from '../src/profiles/profile-runtime-maps';
import { checkPackageStructure, inspectDocxParts } from '../src/repair/package-integrity';
import { applyFixers } from '../src/repair/apply-fixers';
import { readZip } from '../src/repair/zip-codec';
import { assertExactText, buildWorkDocx, type WorkDocxResult } from '../src/text-to-docx/build-work-docx';
import { resolveFpzgWork, type FpzgMeta } from '../src/text-to-docx/fpzg-work';
import { parseText } from '../src/text-to-docx/parse-text';
import { ensureTemplatesHeavy } from '../src/title-pages/template-loader';

const DIR = 'tests/fixtures/text-to-docx/';
const TEXT = readFileSync(DIR + 'primjer.txt', 'utf8').replace(/\r\n?/g, '\n');
const META = JSON.parse(readFileSync(DIR + 'primjer.meta.json', 'utf8')) as FpzgMeta;
const SECTIONS = [
  { key: 'intro', terms: ['uvod'] }, { key: 'conclusion', terms: ['zakljucak'] },
  { key: 'refs', terms: ['literatura', 'popis literature'] }, { key: 'toc', terms: ['sadrzaj'] },
];
const headings = (text: string) => parseText(text, SECTIONS, 4).blocks.filter((b) => b.kind === 'heading').map((b) => `${b.level} ${b.text}`);
const build = (text = TEXT, meta = META) => buildWorkDocx({ text, ...resolveFpzgWork(meta).input });

/** Neovisno citanje: DOM umjesto regexa kojim se jezgra sama provjerava. */
async function docTexts(bytes: Uint8Array): Promise<string[]> {
  const xml = await part(bytes, 'word/document.xml');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return [...doc.getElementsByTagName('w:p')].map((p) =>
    [...p.getElementsByTagName('*')].filter((e) => e.nodeName === 'w:t' || (e.nodeName === 'w:tab' && e.parentNode?.nodeName === 'w:r'))
      .map((e) => (e.nodeName === 'w:tab' ? '\t' : e.textContent)).join(''));
}
async function part(bytes: Uint8Array, name: string): Promise<string> {
  return new TextDecoder().decode((await readZip(bytes)).find((e) => e.name === name)!.data);
}
/** Autorski odlomci izravno iz ulaza, bez parsera jezgre. */
const authorLines = (text: string) => text.split('\n').filter((l) => l.trim()).map((l) => l.replace(/^#{1,4} /, ''));
/** Makni nabrojani generirani tekst, redom; ostatak mora biti autorov. */
function withoutGenerated(texts: string[], generated: string[]): string[] {
  const rest = [...generated];
  const own = texts.filter((t) => !(rest.length && t === rest[0] && (rest.shift(), true)));
  expect(rest).toEqual([]);
  return own;
}

beforeAll(async () => { await Promise.all([ensureRepairMapHeavy(), ensureTemplatesHeavy()]); });

describe('tekst u Word: autorski tekst', () => {
  it('svaki odlomak je doslovno isti i istim redom', async () => {
    const tricky = '\nUvod\n\n  Razmak na  početku i kraju \nTab\tunutar & <b>"znakovi"</b> \u00a0 š č ž đ ć\nIsti redak\nIsti redak\nemoji 😀\n';
    for (const text of [TEXT, tricky]) {
      const r = build(text);
      expect(withoutGenerated(await docTexts(r.bytes), r.generated)).toEqual(authorLines(text));
    }
  });

  it('sto nije autorovo je tocno nabrojano', () => {
    expect(build().generated).toEqual([
      'Sveučilište u Zagrebu', 'Fakultet političkih znanosti', 'Diplomski studij Politologija',
      'Glasanje zvonom u izmišljenom gradu Plavogaju', 'DIPLOMSKI RAD', 'Mentor: prof. dr. sc. Marko Nepostojeći',
      'Iva Izmišljena', 'Zagreb, rujan 2026.', 'Sadržaj', expect.stringMatching(/^Sadržaj se ažurira u Wordu/), '',
    ]);
  });

  it('gard isporuke pada na izmijenjen, izgubljen, zamijenjen i dodan odlomak', () => {
    const p = (t: string) => `<w:p><w:pPr><w:tabs><w:tab w:val="right"/></w:tabs></w:pPr><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
    const expected = ['Prvi.', 'Drugi.', 'Treći.'];
    expect(() => assertExactText(expected.map(p).join(''), expected)).not.toThrow();
    for (const [mutant, at] of [
      [['Prvi.', 'Drugi', 'Treći.'], 2], [['Prvi.', 'Treći.'], 2], [['Drugi.', 'Prvi.', 'Treći.'], 1], [[...expected, 'Dodano.'], 4],
    ] as Array<[string[], number]>) {
      expect(() => assertExactText(mutant.map(p).join(''), expected)).toThrow(`u odlomku ${at};`);
    }
  });

  it('znak koji .docx ne moze zapisati je greska, ne tiho brisanje', () => {
    expect(() => build('Uvod\n\nTekst\u0007 rada')).toThrow('Redak 3 sadrzi znak U+0007');
    expect(() => build(TEXT, { ...META, author: 'Iva\u0001' })).toThrow('Podatak naslovnice');
  });
});

describe('tekst u Word: prepoznavanje naslova', () => {
  it('prepoznaje oznaku, naziv dijela i decimalni niz', () => {
    expect(headings('1. Uvod\n\nTekst.\n\n2. Teorija\n\n2.1 Pojam\n\nTekst.\n\n### Podpodnaslov\n\nPopis literature'))
      .toEqual(['1 1. Uvod', '1 2. Teorija', '2 2.1 Pojam', '3 Podpodnaslov', '1 Popis literature']);
  });

  it.each([
    ['numerirani popis', '1. Prva stavka\n2. Druga stavka\n3. Treća stavka'],
    ['popis s praznim recima', 'Uvodni tekst.\n\n1. Prva stavka\n\n2. Druga stavka\n\nTekst.'],
    ['recenica koja pocinje brojem', '12. svibnja održana je sjednica.\n\n5 županija\n\n3.5 Milijuna ljudi'],
    ['preskocen broj', '4. Rasprava\n\nTekst.'],
    ['duga recenica', `1. ${'Riječ '.repeat(30)}\n\nTekst.`],
    ['naziv dijela unutar recenice', 'Uvod u politologiju\n\nLiteratura je opsežna.'],
    ['izricit odlomak', '\\1. Naslov\n\n\\# ljestve\n\n\\Uvod'],
  ])('ostaje odlomak: %s', (_name, text) => expect(headings(text)).toEqual([]));

  it('dvosmislen naziv dijela ne pogadja, nego upozori', () => {
    const text = 'Uvod\n\nTekst.\n\nUvod\n\nTekst.';
    expect(headings(text)).toEqual([]);
    expect(parseText(text, SECTIONS, 4).warnings[0]).toContain('u recima 1, 5');
    expect(headings(text.replace('\n\nUvod', '\n\n# Uvod'))).toEqual(['1 Uvod']);
  });

  it('reci rucno zalijepljenog sadrzaja nisu naslovi, a prazan sadrzaj ne guta Uvod', () => {
    const toc = 'Sadržaj\n\n1. Uvod\n1.1 Pojam\nZaključak\n\n';
    expect(headings(toc + '1. Uvod\n\nTekst.\n\nZaključak\n\nKraj.')).toEqual(['1 Sadržaj', '1 1. Uvod', '1 Zaključak']);
    expect(headings('Sadržaj\n\nUvod\nTekst rada ide odmah ispod.\n')).toEqual(['1 Sadržaj', '1 Uvod']);
  });

  it('propusten numerirani naslov ima upozorenje', () => {
    expect(parseText('Uvod\n\n1. Razdoblje do 2020.\n\nTekst.', SECTIONS, 4).warnings[0]).toContain('Redak 3');
  });
});

describe('tekst u Word: forma i isporuka', () => {
  let r: WorkDocxResult;
  beforeAll(() => { r = build(); });

  it('dokument prolazi sve provjere forme; padaju samo opseg, broj izvora i autorov popis', async () => {
    const { definition, input, citationStyle } = resolveFpzgWork(META);
    const profile = { ...input.profile, selection: { workType: 'graduate' }, definitionId: definition.id, statusKey: 'verified', verified: true };
    const result = await analyzeFixture(new File([r.bytes], 'primjer.docx'), { profileId: definition.id, profile, settings: { citationStyle } });
    const lost = (result.checks as Array<{ title: string; earned: number; max: number }>).filter((c) => c.earned < c.max).map((c) => c.title);
    expect(lost).toEqual(['Profilni opseg riječi', 'Uporaba Word stilova naslova', 'Minimalan broj izvora profila']);
  });

  it('vrijednosti dolaze iz profila, a profil bez njih zaustavlja izradu', async () => {
    const { input } = resolveFpzgWork(META);
    const other = buildWorkDocx({ text: TEXT, ...input, profile: { ...input.profile, font: ['Arial'], size: [11], spacing: 2 } });
    expect(await part(other.bytes, 'word/styles.xml')).toMatch(/w:ascii="Arial"[\s\S]*<w:sz w:val="22"\/>[\s\S]*w:line="480"/);
    expect(() => buildWorkDocx({ text: TEXT, ...input, profile: { ...input.profile, spacing: undefined } })).toThrow('Profil ne propisuje');
  });

  it('naslovnica nema broj, prednji dio je rimski, a Uvod pocinje arapskim 1', async () => {
    const sections = (await part(r.bytes, 'word/document.xml')).match(/<w:sectPr>[\s\S]*?<\/w:sectPr>/g)!;
    expect(sections.map((s) => [s.includes('footerReference'), /<w:pgNumType[^>]*>/.exec(s)?.[0]])).toEqual([
      [false, undefined], [true, '<w:pgNumType w:fmt="lowerRoman" w:start="1"/>'], [true, '<w:pgNumType w:fmt="decimal" w:start="1"/>'],
    ]);
  });

  it('paket je ispravan, izrada ponovljiva, a popravak ga prihvaca', async () => {
    const entries = await readZip(r.bytes);
    expect(checkPackageStructure(entries)).toEqual([]);
    expect(inspectDocxParts(entries).filter((p) => !p.ok)).toEqual([]);
    expect(build().bytes).toEqual(r.bytes);
    const repaired = await applyFixers(r.bytes, [{ fixerId: 'font-fixer', params: { font: 'Times New Roman', sizePt: 12 } }] as never);
    expect(repaired.integrityFailure ?? null).toBeNull();
  });

  it('obvezni dio kojeg nema se prijavljuje, ne pise', () => {
    const bez = build(TEXT.slice(TEXT.indexOf('1. Uvod')));
    expect(bez.missingSections).toEqual(['izjava o autorstvu']);
    expect(bez.generated.join(' ')).not.toMatch(/izjav/i);
  });

  it('zavrsni i seminar dobivaju vlastiti profil i oznaku vrste, a dvosmislen izbor staje', () => {
    const zavrsni = { ...META, vrsta: 'final', program: 'Prijediplomski studij Politologija' } as FpzgMeta;
    expect(resolveFpzgWork(zavrsni).definition.id).toBe('fpzg-politologija-zavrsni');
    expect(build(TEXT, zavrsni).generated).toContain('Završni rad');
    const seminar = { ...META, vrsta: 'seminar' } as FpzgMeta;
    expect(resolveFpzgWork(seminar).definition.id).toBe('fpzg-opci-akademski-rad');
    expect(build(TEXT, seminar).generated).toContain('Seminarski rad');
    expect(build(TEXT, seminar).generated).not.toContain('DIPLOMSKI RAD');
    expect(() => resolveFpzgWork({ ...zavrsni, program: 'Prijediplomski studij Novinarstvo' })).toThrow('2 pogodaka');
    expect(() => resolveFpzgWork({ ...META, program: undefined })).toThrow('0 pogodaka');
  });
});

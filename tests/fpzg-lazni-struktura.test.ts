// @vitest-environment node
/**
 * Lazni gubici bodova na radu koji doslovno slijedi FPZG upute:
 *  - "POPIS ILUSTRACIJA" s podnaslovima "Tablice" i "Slike" (Upute FPZG 2026., Slika 6),
 *  - mentor na unutarnjoj naslovnici, ne na koricama (Upute, Slike 3 i 4),
 *  - naslovne stranice doktorskog rada s marginama 3,0 cm (DR.08, "Naslovnica ima drugačije margine!").
 *
 * Uz svaku ispravku stoje susjedni oblici koji MORAJU ostati upozorenje: oni su i prije popravka
 * davali isti ishod, pa cuvaju da prepoznavanje ne postane labavo.
 */
import { describe, expect, it } from 'vitest';
import { buildDocxFile, type DocSpec, type ParaSpec } from './helpers/docx-builder';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import * as figures from '../src/analysis/figure-context';
import * as pages from '../src/analysis/inner-title-page';
import { evaluateMargins } from '../src/scoring/evaluate/margins';
import { applyFixers } from '../src/repair/apply-fixers';
import { parseContractRequests } from '../src/repair/contract/request-policy';
import { resolveRequestParams } from '../src/repair/param-authority';
import { patchMargins, titlePagesEndOffset } from '../src/repair/xml-patch';
import { readZip } from '../src/repair/zip-codec';
import { ensureRepairMapHeavy, repairEntriesFor } from '../src/profiles/profile-runtime-maps';
import { ensureTemplatesHeavy, findTitlePageTemplate } from '../src/title-pages/template-loader';
import { buildAllRepairableItems } from '../src/ui/repair-item-assembly';
import { buildFindingViewModels } from '../src/ui/finding-view-model';
import { once, withMutants } from './helpers/source-mutant';

const BREAK: ParaSpec = { text: '', raw: '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' };
const lines = (...texts: string[]): ParaSpec[] => texts.map((text) => ({ text, jc: 'center' as const }));
const body: ParaSpec[] = [{ text: 'Uvod', styleId: 'Heading1' }, ...Array.from({ length: 30 }, (_, i) => ({
  text: `Tijelo rada, odlomak ${i + 1}, opisuje politički proces. `.repeat(5), jc: 'both' as const,
}))];
const TABLE: ParaSpec = { text: '', raw: '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>a</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>b</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' };
const FIGURE: ParaSpec = { text: '', raw: '<w:p><w:r><w:drawing/></w:r></w:p>' };
const elements: ParaSpec[] = [{ text: 'Tablica 1: Odaziv' }, TABLE, { text: 'Izvor: autor' }, FIGURE, { text: 'Slika 1: Kretanje odaziva' }, { text: 'Izvor: autor' }];

const KORICE = lines('Sveučilište u Zagrebu', 'Fakultet političkih znanosti', 'Ana Anić', 'Odaziv na izbore', 'DIPLOMSKI RAD', 'Zagreb, 2026.');
const UNUTARNJA = lines('Sveučilište u Zagrebu', 'Fakultet političkih znanosti', 'Odaziv na izbore', 'DIPLOMSKI RAD', 'Mentorica: prof. dr. sc. Iva Ivić', 'Studentica: Ana Anić', 'Zagreb', 'lipanj, 2026.');

const analyze = async (paragraphs: ParaSpec[], profileId: string, extra: Partial<DocSpec> = {}): Promise<any> =>
  analyzeFixture(buildDocxFile({ paragraphs, ...extra } as DocSpec, 'rad.docx'), { profileId });
const outcome = async (id: string, ...args: Parameters<typeof analyze>): Promise<string> => {
  const check = (await analyze(...args)).checks.find((c: any) => c.id === id);
  return `${check?.status} ${check?.earned}/${check?.max}`;
};

describe('popis ilustracija', () => {
  const list = (...rows: string[]) => outcome('element.lists', [...KORICE, BREAK, ...rows.map((text) => ({ text })), BREAK, ...body, ...elements], 'fpzg-politologija-diplomski');

  it('jedan popis s podnaslovima Tablice i Slike pokriva obje vrste', async () => {
    expect(await list('POPIS ILUSTRACIJA', 'Tablice', 'Tablica 1: Odaziv\t3', '', 'Slike', 'Slika 1: Kretanje odaziva\t4')).toBe('pass 3/3');
    expect(await list('Popis ilustracija', 'Tablica 1: Odaziv ____ 3', 'Slika 1: Kretanje odaziva ____ 4')).toBe('pass 3/3');
  });

  it('naslov bez stavki, jedna vrsta ili stavke bez stranica ostaju upozorenje', async () => {
    expect(await list('Sažetak')).toBe('warn 1/3');
    expect(await list('POPIS ILUSTRACIJA')).toBe('warn 1/3');
    expect(await list('POPIS ILUSTRACIJA', 'Tablice', 'Slike')).toBe('warn 1/3');
    expect(await list('POPIS ILUSTRACIJA', 'Tablice', 'Tablica 1: Odaziv\t3')).toBe('warn 1/3');
    expect(await list('POPIS ILUSTRACIJA', 'Tablica 1: Odaziv', 'Slika 1: Kretanje odaziva')).toBe('warn 1/3');
    expect(await list('Ilustracije', 'Tablica 1: Odaziv\t3', 'Slika 1: Kretanje odaziva\t4')).toBe('warn 1/3');
  });

  it('mutacije izvora ruše prepoznavanje ili negativnu kontrolu', async () => {
    const rows = (...texts: string[]) => texts.map((text) => ({ text }));
    const cases = [
      rows('POPIS ILUSTRACIJA', 'Tablice', 'Tablica 1: A\t3', 'Slike', 'Slika 1: B\t4'),
      rows('POPIS ILUSTRACIJA', 'Tablica 1: A', 'Slika 1: B'),
      rows('POPIS ILUSTRACIJA', 'Tablica 1: A\t3', 'Uvod', 'Slika 1: B\t4'),
      rows('Ilustracije', 'Tablica 1: A\t3'),
    ];
    const observe = (m: typeof figures) => cases.map((c) => m.illustrationListKinds(c));
    const clean = [{ tables: true, images: true }, { tables: false, images: false }, { tables: true, images: false }, { tables: false, images: false }];
    expect(observe(figures)).toEqual(clean);
    const run = (mutate: (s: string) => string) => withMutants([{ relative: 'src/analysis/figure-context.ts', mutate }], observe);
    expect(await run((s) => s)).toEqual(clean);
    expect(await run((s) => once(s, 'if(LIST_SUBHEAD.test(row)) continue;', ''))).not.toEqual(clean);
    expect(await run((s) => once(s, 'if(!LISTED_PAGE.test(row)) break;', ''))).not.toEqual(clean);
    expect(await run((s) => once(s, "if(!ILLUSTRATION_LIST.has(sectionName(p.text))) continue;", ''))).not.toEqual(clean);
  });
});

describe('mentor na unutarnjoj naslovnici', () => {
  const mentor = (...front: ParaSpec[]) => outcome('title.elements', [...front, BREAK, ...body], 'fpzg-politologija-diplomski');

  it('korice bez mentora i unutarnja naslovnica s mentorom nose pune bodove', async () => {
    expect(await mentor(...KORICE, BREAK, ...UNUTARNJA)).toBe('pass 4/4');
  });

  it('mentora nema, ili je spomenut samo u izjavi, zahvali ili tijelu', async () => {
    const bez = UNUTARNJA.filter((p) => !p.text.startsWith('Mentor'));
    expect(await mentor(...KORICE)).toBe('warn 3/4');
    expect(await mentor(...KORICE, BREAK, ...bez)).toBe('warn 3/4');
    expect(await mentor(...KORICE, BREAK, ...lines('IZJAVA O AUTORSTVU', 'Fakultet političkih znanosti', 'DIPLOMSKI RAD', 'Mentorica: Iva Ivić', 'Zagreb, 2026.'))).toBe('warn 3/4');
    expect(await mentor(...KORICE, BREAK, { text: 'Izjavljujem da sam diplomski rad predala mentorici i napisala samostalno.' }, ...lines('Fakultet političkih znanosti', 'Zagreb, 2026.'))).toBe('warn 3/4');
    expect(await mentor(...KORICE, BREAK, { text: 'Zahvala' }, { text: 'Hvala mentorici na pomoći.' })).toBe('warn 3/4');
    expect(await mentor(...KORICE, BREAK, ...lines('Mentorica: Iva Ivić'))).toBe('warn 3/4');
  });

  const page = (...rows: string[]) => mentor(...KORICE, BREAK, ...lines('Fakultet političkih znanosti', ...rows, 'Zagreb, 2026.'));

  it('oznaka mentora traži ime, u istom ili sljedećem retku', async () => {
    for (const rows of [['Mentor(i): Iva Ivić'], ['Mentorica izv. prof. dr. sc. Iva Ivić'], ['Komentor: I. Ivić'], ['Studentica: Ana Anić\tMentorica: IVA IVIĆ'],
      ['Ime i prezime mentorice: Iva Ivić'], ['Mentorica:', 'prof. dr. sc. Iva Ivić'], ['Mentor', 'Ivo Ivić']]) {
      expect(await page('DIPLOMSKI RAD', ...rows), rows.join(' / ')).toBe('pass 4/4');
    }
    for (const rows of [['Mentorstvo u visokom obrazovanju'], ['Mentor:'], ['Mentor:', 'Studentica: Ana Anić'], ['Potpis mentora: ____'],
      ['Mentor potvrđuje predaju rada'], ['Uloga mentora u nastavi'], ['Mentor:', 'Sveučilište Sjever']]) {
      expect(await page('DIPLOMSKI RAD', ...rows), rows.join(' / ')).toBe('warn 3/4');
    }
    expect(await mentor(...KORICE, BREAK, ...lines('POTVRDA O PREDAJI', 'Fakultet političkih znanosti', 'DIPLOMSKI RAD', 'Mentorica: Iva Ivić', 'Zagreb, 2026.'))).toBe('warn 3/4');
  });

  it('naslov rada sličan nazivu dijela ne skriva unutarnju naslovnicu', async () => {
    for (const title of ['Uvođenje eura u Hrvatskoj', 'Sažetak jedne krize', 'Posvetovna demokracija', 'Izjava kao politički čin']) {
      expect(await page(title, 'DIPLOMSKI RAD', 'Mentorica: Iva Ivić'), title).toBe('pass 4/4');
    }
    for (const title of ['Uvod', 'Sažetak', '1. Uvod', 'Sažetak: rad opisuje izbore', 'Zahvala', 'Predgovor']) {
      expect(await page(title, 'DIPLOMSKI RAD', 'Mentorica: Iva Ivić'), title).toBe('warn 3/4');
    }
  });

  it('ostali elementi i dalje se traže na prvoj stranici', async () => {
    expect(await mentor(...KORICE.slice(2), BREAK, ...UNUTARNJA)).toBe('warn 2/4');
  });
});

describe('doktorske naslovne stranice s marginama 3,0 cm', () => {
  const hr = lines('Fakultet političkih znanosti', 'Ana Anić', 'Odaziv na izbore', 'DOKTORSKI RAD', 'Mentorica: Iva Ivić', 'Zagreb, 2026.');
  const en = lines('Faculty of Political Science', 'Ana Anić', 'Electoral turnout', 'DOCTORAL THESIS', 'Mentor: Iva Ivić', 'Zagreb, 2026');
  const all = (cm: number) => ({ top: cm, right: cm, bottom: cm, left: cm });
  const end = (cm: number, text = ''): ParaSpec => ({ text, section: { marginsCm: all(cm) } });
  const margins = (paragraphs: ParaSpec[], bodyCm = 2.5, id = 'fpzg-doktorski-politologija') => outcome('page.margins', [...paragraphs, ...body], id, { marginsCm: all(bodyCm) });

  it('profil nosi službene margine naslovnice', () => {
    expect(resolveProfile('fpzg-doktorski-politologija').coverMarginsCm).toEqual(all(3));
  });

  it('hrvatska i engleska naslovnica u vlastitom odjeljku nose pune bodove', async () => {
    expect(await margins([...hr, BREAK, ...en, end(3)])).toBe('pass 6/6');
    expect(await margins([...hr, end(3)])).toBe('pass 6/6');
    // Svaka naslovna stranica u vlastitom odjeljku, i četiri zaredom.
    expect(await margins([...hr, end(3), ...en, end(3), ...hr, end(3), ...en, end(3)])).toBe('pass 6/6');
    expect(await margins([...hr, end(3), ...en, end(3), ...body.slice(1, 8), end(3)])).toBe('fail 0/6');
  });

  it('tekst rada, zahvala ili krive margine u tom odjeljku i dalje gube bodove', async () => {
    expect(await margins([...hr, BREAK, ...en, end(3.5)])).toBe('fail 0/6');
    expect(await margins([...hr, BREAK, ...en, end(3)], 3)).toBe('fail 0/6');
    expect(await margins([...hr, BREAK, ...en, BREAK, ...body.slice(1, 6), end(3)])).toBe('fail 0/6');
    expect(await margins([...hr, BREAK, ...en, BREAK, { text: 'Zahvala' }, { text: 'Hvala svima.' }, end(3)])).toBe('fail 0/6');
    expect(await margins([...body.slice(1, 8), end(3)])).toBe('fail 0/6');
    // Profil bez službenih margina naslovnice ostaje kakav je bio.
    expect(await margins([...hr, BREAK, ...en, end(3)], 2.5, 'grf-doktorski')).toBe('fail 0/6');
  });

  const ID = 'fpzg-doktorski-politologija';
  /** Analiza, ponuda, popravak i ponovna analiza; `template` je predložak naslovnice kakav učitava sučelje. */
  const repair = async (front: ParaSpec[], bodyCm: number, { id = ID, template = null as unknown, extra = [] as ParaSpec[] } = {}) => {
    await ensureRepairMapHeavy();
    const file = buildDocxFile({ paragraphs: [...front, ...body, ...extra], marginsCm: all(bodyCm) } as DocSpec, 'rad.docx');
    const result: any = await analyzeFixture(file, { profileId: id });
    const items = buildAllRepairableItems({ result, profile: resolveProfile(id), entries: repairEntriesFor(id), titleTemplate: template }).filter((i) => i.fixerId === 'margins-fixer');
    const card = buildFindingViewModels(result).find((f) => f.checkId === 'page.margins');
    const offer = { offered: items.length, card: card?.fixability, auto: card?.autoRepairable };
    if (!items.length) return { ...offer, sides: null, after: null, skipped: [] as string[] };
    const requests = items.map((i) => ({ ruleId: i.ruleId, fixerId: i.fixerId, params: i.params }));
    expect(parseContractRequests(requests.map((q, i) => ({ requestId: `req-000${i + 1}`, ...q })))).toMatchObject({ ok: true });
    // Poslužitelj ne vjeruje klijentu: iste parametre mora dati iz vlastite projekcije profila.
    expect(resolveRequestParams(id, requests[0].ruleId, 'margins-fixer', {}, false)).toMatchObject({ source: 'profile', params: requests[0].params });
    const out: any = await applyFixers(new Uint8Array(await file.arrayBuffer()), requests as any);
    expect(out.integrityFailure ?? null).toBeNull();
    const again: any = await analyzeFixture(new File([out.docxBytes], 'rad.docx'), { profileId: id });
    const check = again.checks.find((c: any) => c.id === 'page.margins');
    return { ...offer, sides: again.details.sections.map((s: any) => Math.round(s.margins.left * 10) / 10), after: `${check.status} ${check.earned}/${check.max}`, skipped: Object.values(out.skippedActions ?? {}).flat() as string[] };
  };

  it('popravak margina ispravlja tijelo, a naslovne stranice od sedam redaka ne dira', async () => {
    const auto = { offered: 1, card: 'auto', auto: true };
    const one = await repair([...hr, end(3)], 2);
    expect(one).toMatchObject({ ...auto, sides: [3, 2.5], after: 'pass 6/6' });
    expect(one.skipped.join(' ')).toContain('naslovnih stranica');
    // Korice, hrvatska i engleska naslovnica, svaka u svom odjeljku.
    const korice = [...lines('Fakultet političkih znanosti', 'Ana Anić', 'Odaziv na izbore', 'DOKTORSKI RAD'), end(3, 'Zagreb, 2026.')];
    expect(await repair([...korice, ...hr, end(3), ...en, end(3)], 2)).toMatchObject({ ...auto, sides: [3, 3, 3, 2.5], after: 'pass 6/6' });
    // Učitani predložak naslovnice bez vlastitih margina ne smije ugasiti iznimku iz profila.
    await ensureTemplatesHeavy();
    const template = findTitlePageTemplate('fpzg', 'doctoral');
    expect(template).toBeTruthy();
    expect(await repair([...hr, end(3)], 2, { template })).toMatchObject({ ...auto, sides: [3, 2.5], after: 'pass 6/6' });
    // Naslovnica s krivim marginama ostaje korisniku, tijelo se popravlja.
    expect(await repair([...hr, end(2)], 2)).toMatchObject({ ...auto, sides: [2, 2.5], after: 'fail 0/6' });
    // Predgovor u odjeljku naslovnice: odjeljak se ne dira.
    expect(await repair([...hr, BREAK, { text: 'Predgovor' }, { text: 'Tekst.' }, end(3)], 2)).toMatchObject({ ...auto, sides: [3, 2.5] });
  });

  it.each(['ffrz-diplomski', 'ffrz-bakalaureatski'])('%s: isto vrijedi za naslovnicu dulju od pet redaka', async (id) => {
    const cover = [...lines('Sveučilište u Zagrebu', 'Fakultet filozofije i religijskih znanosti', 'Ana Anić', 'Odaziv na izbore', 'DIPLOMSKI RAD', 'Mentorica: Iva Ivić', 'Zagreb, 2026.'), end(3)];
    expect(await repair(cover, 2, { id })).toMatchObject({ offered: 1, card: 'auto', sides: [3, 2.5], after: 'pass 6/6' });
  });

  it('kad nema sigurnog zahvata, nalaz je ručni i popravak se ne nudi', async () => {
    const manual = { offered: 0, card: 'manual', auto: false };
    expect(await repair([...hr, BREAK], 2)).toMatchObject(manual);
    expect(await repair([...hr, BREAK, ...en, BREAK], 3)).toMatchObject(manual);
    expect(await repair([...hr, BREAK, { text: 'Predgovor' }, { text: 'Tekst.' }, end(3)], 2.5)).toMatchObject(manual);
    expect(await repair([...hr, end(2)], 2.5)).toMatchObject(manual);
    // Dulja prva sekcija koja nije prepoznata kao naslovnica: ne zna se što je u njoj.
    expect(await repair([...lines('Ana Anić', 'Odaziv na izbore', 'Rad', 'A', 'B', 'C'), end(3)], 2)).toMatchObject(manual);
    // Profil bez službenih margina naslovnice popravlja cijeli rad, kao i prije.
    expect(await repair([...hr, end(3)], 2, { id: 'grf-doktorski' })).toMatchObject({ offered: 1, card: 'auto', sides: [2.5, 2.5], after: 'pass 6/6' });
  });

  it('prazni redci na početku tijela ne pripadaju naslovnici', async () => {
    const good = { offered: 1, card: 'auto', auto: true, sides: [3, 2.5], after: 'pass 6/6' };
    const blank = { text: '' };
    const short = [...lines('Fakultet političkih znanosti', 'Ana Anić', 'Odaziv na izbore'), end(3, 'Zagreb, 2026.')];
    expect(await repair([...hr, end(3), blank], 2)).toMatchObject(good);
    expect(await repair([...hr.slice(0, 5), end(3, 'Zagreb, 2026.'), blank, blank, blank], 2)).toMatchObject(good);
    expect(await repair([...short, blank], 2)).toMatchObject(good);
    expect(await repair([...short, blank, blank, blank], 2)).toMatchObject(good);
    // Prazan redak prije prijeloma odjeljka i dalje pripada naslovnici.
    expect(await repair([...hr, BREAK, blank, end(3), blank], 2)).toMatchObject(good);
    const at = [...hr, blank, blank, blank, ...body].map((p, i) => ({ index: i + 1, text: p.text, align: p.jc ?? null, pageEnd: i === 7 }));
    const observe = (m: typeof pages) => [m.titlePagesEnd(at), m.titlePagesEnd(at, new Set([8])), m.titlePagesEnd(at, new Set([6]))];
    expect(observe(pages)).toEqual([9, 8, 6]);
    expect(await withMutants([{ relative: 'src/analysis/inner-title-page.ts', mutate: (s) => once(s, ' && !sectionEnds.has(end)', '') }], observe)).toEqual([9, 9, 9]);
  });

  it('neprepoznata stranica s marginama naslovnice ide na ručni pregled, ne pod popravak', async () => {
    const manual = { offered: 0, card: 'manual', auto: false };
    // Engleska naslovnica bez mjesta i vrste rada.
    const enShort = lines('Faculty of Political Science', 'Ana Anić', 'Electoral turnout', 'Mentor: Iva Ivić');
    expect(await repair([...hr, end(3), ...enShort, end(3)], 2)).toMatchObject(manual);
    // Kratke korice bez ustanove, pa hrvatska i engleska naslovnica u vlastitim odjeljcima.
    const korice = [...lines('Ana Anić', 'Odaziv na izbore', 'DOKTORSKI RAD'), end(3, 'Zagreb, 2026.')];
    expect(await repair([...korice, ...hr, end(3), ...en, end(3)], 2)).toMatchObject(manual);
    // Srednji odjeljak s drugim krivim marginama popravlja se kao i tijelo.
    expect(await repair([...hr, end(3), { text: 'Sažetak' }, { text: 'Tekst sažetka.' }, end(2)], 2)).toMatchObject({ offered: 1, card: 'auto', sides: [3, 2.5, 2.5], after: 'pass 6/6' });

    const section = (cm: number, extra = {}) => ({ margins: all(cm), paragraphIndex: 20, ...extra }) as any;
    const title = section(3, { titlePages: true }), maybe = { maybeTitlePage: true };
    const flags = (evaluate: typeof evaluateMargins) => [[title, section(3, maybe), section(2)], [title, section(3), section(2)], [title, section(2, maybe), section(2)]]
      .map((s) => evaluate(s, { margins: all(2.5), coverMarginsCm: all(3) }, 0.05).check.coverOnly === true);
    expect(flags(evaluateMargins)).toEqual([true, false, false]);
    const flag = (from: string, to: string) => withMutants([{ relative: 'src/scoring/evaluate/margins.ts', mutate: (s) => once(s, from, to) }], (m) => flags(m.evaluateMargins));
    expect(await flag('unsafe = true;', '')).toEqual([false, false, false]);
    expect(await flag('sections[i].maybeTitlePage && ', '')).toEqual([true, true, false]);
    expect(await flag('sections[i].maybeTitlePage && hasCoverMargins(margins, cover)', 'sections[i].maybeTitlePage')).toEqual([true, false, true]);
    // Ni prikaz neprekršenih stavki ne smije ponuditi takav zahvat.
    const file = buildDocxFile({ paragraphs: [...hr, end(3), ...enShort, end(3), ...body], marginsCm: all(2) } as DocSpec, 'rad.docx');
    const result: any = await analyzeFixture(file, { profileId: ID });
    const offered = buildAllRepairableItems({ result, profile: resolveProfile(ID), entries: repairEntriesFor(ID), titleTemplate: null, includeNonViolated: true });
    expect(offered.some((i) => i.fixerId === 'margins-fixer')).toBe(false);
  });

  it('sadržaj, sažetak, popis ili poglavlje s marginama 3,0 cm ne gase popravak tijela', async () => {
    const toc = [{ text: 'Sadržaj' }, { text: 'Uvod\t1' }, { text: 'Zaključak\t9' }];
    const summary = [{ text: 'Sažetak' }, { text: 'Tekst sažetka.' }];
    const chapter = body.slice(1, 8);
    const shapes: [string, ParaSpec[], number, number][] = [
      ['sadržaj', [...toc, end(3)], 2, 3], ['cijeli rad 3,0', [...toc, end(3)], 3, 3],
      ['sažetak i sadržaj', [...summary, end(3), ...toc, end(3)], 3, 4], ['poglavlja', [...chapter, end(3), ...chapter, end(3)], 3, 4],
      ['sadržaj i popis tablica', [...toc, end(3), { text: 'Popis tablica' }, { text: 'Tablica A' }, end(3)], 2, 4],
      ['poglavlje i odjeljak s tablicom', [...chapter, end(3), { text: 'Tablica 1: Odaziv' }, TABLE, end(3)], 2, 4], ['prazna stranica', [{ text: '' }, end(3)], 2, 3],
    ];
    for (const [name, middle, cm, count] of shapes) {
      expect(await repair([...hr, end(3), ...middle], cm), name).toMatchObject({ offered: 1, card: 'auto', auto: true, sides: [3, ...Array(count - 1).fill(2.5)], after: 'pass 6/6' });
    }
    // Zadnji odjeljak nikad nije naslovnica, ni kad je kratak.
    expect(await repair([...hr, end(3), ...body.slice(1, 3), end(3)], 3, { extra: [end(2), { text: 'Prilog' }] })).toMatchObject({ offered: 1, sides: [3, 2.5, 2.5, 2.5] });

    // Odjeljci po redcima: naslovnica, ispitivani odjeljak, kratak odjeljak iza njega, tijelo.
    const middles = [['Ana Anić'], [''], ['Sažetak'], ['Ovo je obična rečenica teksta rada.'], Array(26).fill('Redak')];
    const observe = (m: typeof pages) => middles.map((middle) => {
      const parts = [hr.map((p) => p.text), middle, ['Popis'], ['Kraj']];
      let index = 0;
      const sections: any[] = [];
      const paragraphs = parts.flatMap((rows, i) => {
        const out = rows.map((text: string, j: number) => ({ index: ++index, text, align: i ? null : 'center', pageEnd: j === rows.length - 1 }));
        sections.push({ paragraphIndex: index });
        return out;
      });
      m.markTitleSections(sections, paragraphs);
      return sections.map((s) => (s.titlePages === true ? 'n' : s.titlePages ? 'p' : s.maybeTitlePage ? 'm' : '-')).join('');
    });
    const expected = ['nmm-', 'n-m-', 'n---', 'n---', 'n---'];
    expect(observe(pages)).toEqual(expected);
    for (const [i, from, to] of [[2, 'isProse(p) || opensOtherPart(p));\n\ninterface', 'isProse(p));\n\ninterface'], [3, 'isProse(p) || opensOtherPart(p));\n\ninterface', 'opensOtherPart(p));\n\ninterface'],
      [4, 'rows.length <= MAX_TITLE_LINES && ', '']] as const) {
      const seen = await withMutants([{ relative: 'src/analysis/inner-title-page.ts', mutate: (s) => once(s, from, to) }], observe);
      expect(seen, from).toEqual(expected.map((v, j) => (j === i ? 'nmm-' : v)));
    }
    const late = await withMutants([{ relative: 'src/analysis/inner-title-page.ts', mutate: (s) => once(s, 'rows.length && front && ', 'rows.length && ') }], observe);
    expect(late).toEqual(['nmm-', 'n-m-', 'n-m-', 'n-m-', 'n-m-']);
  });

  it('mutacije popravka diraju naslovne stranice ili skrivaju ručni nalaz', async () => {
    const zip = await readZip(new Uint8Array(await buildDocxFile({ paragraphs: [...hr, end(3), ...en, end(3), ...body], marginsCm: all(2) } as DocSpec, 'r.docx').arrayBuffer()));
    const part = (name: string) => new TextDecoder().decode(zip.find((p) => p.name === name)?.data);
    const xml = part('word/document.xml');
    const left = (m: { patchMargins: typeof patchMargins; titlePagesEndOffset: typeof titlePagesEndOffset }) =>
      [...m.patchMargins(xml, { left: 1417 }, { titlePagesEndAt: m.titlePagesEndOffset(xml, part('word/styles.xml')) }).xml.matchAll(/w:left="(\d+)"/g)].map((x) => Number(x[1]) === 1417);
    expect(left({ patchMargins, titlePagesEndOffset })).toEqual([false, false, true]);
    const run = (mutate: (s: string) => string) => withMutants([{ relative: 'src/repair/xml-patch.ts', mutate }], left);
    expect(await run((s) => s)).toEqual([false, false, true]);
    expect(await run((s) => once(s, 'titled = sections + 1', 'titled = 1'))).toEqual([false, true, true]);
    expect(await run((s) => once(s, 'tags.filter((t) => t.section > skippedSections)', 'tags'))).toEqual([true, true, true]);

    const section = (cm: number, paragraphIndex: number, titlePages?: true | 'partial') => ({ margins: all(cm), paragraphIndex, ...(titlePages ? { titlePages } : {}) }) as any;
    const flags = (evaluate: typeof evaluateMargins) => [[section(2, 90)], [section(3, 14, true), section(2, 90)], [section(3, 14, true), section(3, 20, 'partial'), section(2.5, 90)]]
      .map((s) => evaluate(s, { margins: all(2.5), coverMarginsCm: all(3) }, 0.05).check.coverOnly === true);
    expect(flags(evaluateMargins)).toEqual([true, false, true]);
    const flag = (mutate: (s: string) => string) => withMutants([{ relative: 'src/scoring/evaluate/margins.ts', mutate }], (m) => flags(m.evaluateMargins));
    expect(await flag((s) => once(s, 'separated && i > 0 && !sections[i].titlePages', 'true'))).toEqual([false, false, false]);
    expect(await flag((s) => once(s, 'repairable = true;', 'repairable = false;'))).toEqual([true, true, true]);
  });

  it('mutacije izvora ruše granicu naslovnih stranica i izuzeće', async () => {
    const at = (specs: ParaSpec[]) => specs.map((p, i) => ({ index: i + 1, text: p.text, align: p.jc ?? null, pageBreakAfter: p === BREAK }));
    const docs = [[...hr, BREAK, ...en, BREAK, ...body], [...hr, BREAK, { text: 'Zahvala' }, ...en, BREAK, ...body], [...hr, BREAK, ...body, BREAK], [...hr, BREAK, ...lines('Zagreb, 2026.', 'Mentor: Iva'), BREAK, ...body]].map(at);
    const observe = (m: typeof pages) => docs.map((d) => m.titlePagesEnd(d));
    expect(observe(pages)).toEqual([14, 7, 7, 7]);
    const run = (mutate: (s: string) => string) => withMutants([{ relative: 'src/analysis/inner-title-page.ts', mutate }], observe);
    expect(await run((s) => s)).toEqual([14, 7, 7, 7]);
    expect(await run((s) => once(s, 'if (text.some(opensOtherPart)) return false;', ''))).not.toEqual([14, 7, 7, 7]);
    expect(await run((s) => once(s, 'text.some(isInstitution) && ', ''))).not.toEqual([14, 7, 7, 7]);

    const section = (cm: number, paragraphIndex: number, titlePages?: true) => ({ margins: all(cm), paragraphIndex, ...(titlePages ? { titlePages } : {}) }) as any;
    const profile = { margins: all(2.5), coverMarginsCm: all(3) };
    const score = (evaluate: typeof evaluateMargins) => [[section(3, 14, true), section(2.5, 90)], [section(3, 14), section(2.5, 90)], [section(3.5, 14, true), section(2.5, 90)]].map((s) => evaluate(s, profile, 0.05).check.earned);
    expect(score(evaluateMargins)).toEqual([6, 0, 0]);
    const runMargins = (mutate: (s: string) => string) => withMutants([{ relative: 'src/scoring/evaluate/margins.ts', mutate }], (m) => score(m.evaluateMargins));
    expect(await runMargins((s) => s)).toEqual([6, 0, 0]);
    expect(await runMargins((s) => once(s, 'sections[i].titlePages === true', 'true'))).not.toEqual([6, 0, 0]);
  });
});

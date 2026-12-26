// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { analyzeDocx } from '../src/analysis/analyze-docx';
import { resolveProfile } from '../src/analysis/golden-entry';
import { composeAnalysisProfile } from '../src/profiles/compose-profile';
import { findVerifiedProfile } from '../src/profiles/profile-registry';
import type { Check } from '../src/scoring/checks';
import { buildDocxFile, documentXml } from './helpers/docx-builder';
import { once, withMutants } from './helpers/source-mutant';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const law = 'pravo-integrirani-diplomski';
const text = 'Ovo je sintetički odlomak za mjerenje oblikovanja istog teksta u različitim stilovima.';
const run = (r = '', n = 1) => `<w:r><w:rPr>${r}</w:rPr><w:t>${text.repeat(n)}</w:t></w:r>`;
const para = (p = '', runs = run()) => `<w:p><w:pPr>${p}</w:pPr>${runs}</w:p>`;
const font = (name: string) => `<w:rFonts w:ascii="${name}" w:hAnsi="${name}"/>`;
const tnr = font('Times New Roman'), calibri = font('Calibri');
const theme = '<w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi"/>';
const size = (pt: number) => `<w:sz w:val="${pt * 2}"/>`;
const line = (n: number) => `<w:spacing w:line="${n}" w:lineRule="auto"/>`;
const jc = (align: string) => `<w:jc w:val="${align}"/>`;
const good = line(360) + jc('both'), bad = line(240) + jc('left');
const child = '<w:pStyle w:val="Child"/>';
const style = (id: string, r: string, p = '', base = '', flag = '', type = 'paragraph') =>
  `<w:style w:type="${type}" w:styleId="${id}" ${flag ? `w:default="${flag}"` : ''}><w:name w:val="${id}"/>` +
  (base ? `<w:basedOn w:val="${base}"/>` : '') + `<w:pPr>${p}</w:pPr><w:rPr>${r}</w:rPr></w:style>`;
const base = style('Tijelo', tnr + size(12), good, '', '1');
const themed = base + style('Child', theme, '', 'Tijelo');
const noteRun = run(tnr + size(10));
const noteGood = para(line(240) + jc('both'), noteRun);
const noteBad = para(line(360) + jc('left'), noteRun);
const hidden = run('<w:vanish/>', 8);
const filePart = (name: string, xml: string) => ({ name, data: new TextEncoder().encode(xml) });
const themePart = filePart('word/theme/theme1.xml',
  '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office">' +
  '<a:themeElements><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Cambria"/></a:majorFont>' +
  '<a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>');

type Input = { id?: string; styles?: string; body?: string; note?: string; marginXml?: string };
async function measure({ id = 'fpzg-politologija-diplomski', styles = base, body = para(), note, marginXml }: Input, analyze = analyzeDocx) {
  const definition = findVerifiedProfile(id)!;
  const workType = definition.workTypes[0], citationStyle = String(definition.rules.recommendedCitation ?? 'fpzg');
  const profile = { ...resolveProfile(id), ...composeAnalysisProfile({ definition, workType, citationStyle }) };
  const parts = [themePart];
  if (note) parts.push(filePart('word/footnotes.xml', `<w:footnotes ${W}><w:footnote w:id="1">${note}</w:footnote></w:footnotes>`));
  const paragraphs = [{ text: '', raw: body }];
  if (marginXml !== undefined) {
    const doc = documentXml({ paragraphs });
    const marginTag = /<w:pgMar\b[^>]*\/>/g;
    expect(doc.match(marginTag)).toHaveLength(1);
    parts.push(filePart('word/document.xml', doc.replace(marginTag, marginXml)));
  }
  const file = buildDocxFile({
    paragraphs, stylesXml: `<w:styles ${W}>${styles}</w:styles>`, footnotes: note ? [text] : [],
  }, 'stilovi.docx', parts);
  const result = await analyze(file, profile, {
    profileId: id, workType, citationStyle, strictness: 'standard', language: 'hr', methodology: 'auto', selectionIds: {},
  }, () => {});
  const pick = (key: string) => result.checks.find((c: Check) => c.id === key);
  return {
    font: pick('format.font.dominant'), size: pick('format.size.body'), spacing: pick('format.spacing.body'),
    align: pick('format.justify.body'), space: pick('format.spacing.paragraph'), notes: pick('footnote.format'),
    margins: pick('page.margins'),
  };
}

function inherited(key: 'before' | 'after', parent: number, fallback: number, direct = ''): Input {
  const gap = (v: number) => `<w:spacing w:${key}="${v}"/>`;
  const defaults = `<w:docDefaults><w:pPrDefault><w:pPr>${gap(fallback)}</w:pPr></w:pPrDefault></w:docDefaults>`;
  const styles = defaults + style('Parent', tnr, gap(parent)) + style('Child', '', jc('both'), 'Parent');
  return { id: law, styles, body: para(child + direct).repeat(5) };
}

const correct = para(good, run(tnr + size(12)));
const wrong = para(bad, run(calibri + size(10)));
const table = (cells: string) => `<w:tbl><w:tr><w:tc>${cells}</w:tc></w:tr></w:tbl>`;
const inControl = (cells: string) => `<w:tbl><w:tr><w:sdt><w:sdtContent><w:tc>${cells}</w:tc></w:sdtContent></w:sdt></w:tr></w:tbl>`;
const minority = para(good).repeat(4) + para(jc('left')).repeat(3) + para(jc('center')).repeat(3);

describe('DAN-1612, stilovi i mjerenje vidljivog teksta', () => {
  it.each(['fpzg-politologija-zavrsni', law, 'efst-seminarski', 'ffos-jezikoslovlje-doktorski',
    'fpzg-specijalisticki-odnosi-s-javnoscu'])('%s prepoznaje tematski font izvedenog stila', async (id) => {
    const actual = await measure({ id, styles: themed, body: para(child) });
    expect(actual.font).toMatchObject({ status: 'fail', earned: 1, max: 8, detail: 'Calibri (100% analiziranog teksta)' });
    expect(actual.spacing).toMatchObject({ status: 'pass', earned: 6 });
    expect(actual.align).toMatchObject({ status: 'pass', earned: 4 });
  });

  it('tema znakovnog stila nadjačava roditelja, a izričiti font na runu nadjačava temu', async () => {
    const styles = base + style('Base', tnr, '', '', '', 'character') + style('Child', theme, '', 'Base', '', 'character');
    const ref = '<w:rStyle w:val="Child"/>';
    const actual = await measure({ styles, body: para('', run(ref)) });
    expect(actual.font).toEqual((await measure({ body: para('', run(calibri)) })).font);
    expect((await measure({ styles, body: para('', run(ref + tnr)) })).font).toMatchObject({ status: 'pass', earned: 8 });
    expect((await measure({ styles: themed + style('Last', tnr, '', 'Child'), body: para('<w:pStyle w:val="Last"/>') })).font)
      .toMatchObject({ status: 'pass', earned: 8 });
  });

  it.each(['1', 'true', 'on'])('zadani stil %s vrijedi i bez pStyle', async (flag) => {
    const styles = style('Tijelo', tnr + size(12), good, '', flag) + style('Lažni', calibri, bad, '', 'false');
    const result = await measure({ styles });
    expect([result.font.earned, result.size.earned, result.spacing.earned, result.align.earned]).toEqual([8, 6, 6, 4]);
  });

  it.each(['before', 'after'] as const)('nasljeđuje %s, uključujući izričitu nulu', async (key) => {
    expect((await measure(inherited(key, 120, 0))).space).toMatchObject({ status: 'warn', earned: 2, max: 3 });
    expect((await measure(inherited(key, 0, 120))).space).toMatchObject({ status: 'pass', earned: 3 });
    expect((await measure(inherited(key, 120, 120, `<w:spacing w:${key}="0"/>`))).space).toMatchObject({ status: 'pass', earned: 3 });
  });

  it('skriveni tekst ne mijenja bodove ni u tijelu ni u fusnoti, a izričito otkriveni tekst ih mijenja', async () => {
    const input = (extra: string) => ({
      id: law, body: wrong.repeat(4) + para(good, run() + extra),
      note: noteBad.repeat(4) + para(line(240) + jc('both'), noteRun + extra),
    });
    const clean = await measure(input(''));
    expect(clean).toMatchObject({ spacing: { earned: 1 }, align: { earned: 2 }, notes: { earned: 2, max: 6 } });
    expect(await measure(input(hidden))).toEqual(clean);
    const visible = await measure(input(run(tnr + size(10) + '<w:vanish w:val="0"/>', 8)));
    expect(visible).toMatchObject({ spacing: { earned: 6 }, align: { earned: 4 }, notes: { earned: 6, max: 6 } });
    const none = await measure({ body: para(good, hidden) });
    expect(none).toMatchObject({ spacing: { status: 'unmeasurable', max: 0 }, align: { status: 'unmeasurable', max: 0 } });
  });

  it('različiti dopušteni fontovi ostaju različiti, a oba obostrana poravnanja vrijede zajedno', async () => {
    const body = para('', run(tnr, 6) + run(font('Arial'), 4));
    expect((await measure({ id: 'efzg-zavrsni', body })).font).toMatchObject({ status: 'pass', detail: 'Times New Roman (60% analiziranog teksta)' });
    const mixed = para(jc('left')).repeat(4) + para(jc('both')).repeat(3) + para(jc('distribute')).repeat(3);
    expect((await measure({ body: mixed })).align).toMatchObject({ status: 'pass', earned: 4 });
  });

  it('točno izjednačenje ne ovisi o poretku odlomaka, ni u fusnoti', async () => {
    for (const reverse of [true, false]) {
      const result = await measure({ id: law, body: reverse ? wrong + correct : correct + wrong,
        note: reverse ? noteBad + noteGood : noteGood + noteBad });
      for (const c of [result.font, result.size, result.spacing, result.align]) {
        expect(c).toMatchObject({ status: 'unmeasurable', earned: 0, max: 0 });
      }
      expect(result.notes).toMatchObject({ status: 'pass', earned: 3, max: 3 });
      expect(result.notes.detail).toContain('nije izmjereno: prored, poravnanje');
      const invisible = para(line(480) + jc('center'), hidden);
      const note = reverse ? invisible + noteBad + noteGood : noteGood + noteBad + invisible;
      expect((await measure({ id: law, note })).notes).toEqual(result.notes);
    }
  });

  it.each([4, 6])('pogrešna dominanta u %i odlomaka prema 3 i 3 ostaje odstupanje', async (n) => {
    const third = para(line(480) + jc('center'), run(font('Arial') + size(14)));
    const result = await measure({ body: wrong.repeat(n) + correct.repeat(3) + third.repeat(3) });
    expect(result).toMatchObject({ font: { earned: 1 }, size: { earned: 1 }, spacing: { earned: 1 }, align: { earned: 2 } });
    const extra = para(line(480) + jc('center'), noteRun);
    const notes = await measure({ id: law, note: noteBad.repeat(n) + noteGood.repeat(3) + extra.repeat(3) });
    expect(notes.notes).toMatchObject({ status: 'warn', earned: 2, max: 6 });
  });

  it('fiksni prored ne glasa za omjer, a njegov se tekst računa u pokrivenost', async () => {
    const fixed = para('<w:spacing w:line="480" w:lineRule="exact"/>');
    expect((await measure({ body: fixed.repeat(3) + correct.repeat(2) })).spacing).toMatchObject({ status: 'unmeasurable', max: 0 });
    expect((await measure({ body: fixed.repeat(2) + correct.repeat(3) })).spacing).toMatchObject({ status: 'pass', earned: 6 });
  });

  it('prored i poravnanje mjere se izvan tablica, a rad složen u tablici mjeri se cijeli', async () => {
    for (const wrap of [table, inControl]) {
      expect(await measure({ body: correct.repeat(2) + wrap(wrong.repeat(5)) })).toMatchObject({ spacing: { status: 'pass', earned: 6 }, align: { status: 'pass', earned: 4 } });
      // Ispravne ćelije ne smiju sakriti pogrešno tijelo.
      expect(await measure({ body: wrong.repeat(2) + wrap(correct.repeat(5)) })).toMatchObject({ spacing: { earned: 1 }, align: { earned: 2 } });
    }
    expect(await measure({ body: table(wrong.repeat(5)) })).toMatchObject({ spacing: { earned: 1 }, align: { earned: 2 } });
    expect(await measure({ body: correct + table(wrong.repeat(9)) })).toMatchObject({ spacing: { earned: 1 }, align: { earned: 2 } });
  });
});

const marginProfile = 'grf-doktorski';
const partial = '<w:pgMar w:top="1418"/>';
const invalid = '<w:pgMar w:top="nepoznato"/>';
const zero = '<w:pgMar w:top="0"/>';
describe('DAN-1612, očitanje rubova stranice', () => {
  it.each(['', '<w:pgMar/>', '<w:pgMar w:header="284"/>', invalid, partial])('ne potvrđuje nepotpune margine %s', async (marginXml) => {
    const result = await measure({ id: marginProfile, marginXml });
    expect(result.margins).toMatchObject({ status: 'unmeasurable', scored: false, earned: 0, max: 0 });
    expect(result.margins.detail).not.toContain('NaN');
  });

  it('nula je izmjereno odstupanje, a četiri nule daju pad', async () => {
    const one = await measure({ id: marginProfile, marginXml: zero });
    expect(one.margins).toMatchObject({ status: 'warn', earned: 4.5, max: 6, detail: '1. sekcija: gore 0,00 cm' });
    const all = await measure({ id: marginProfile, marginXml: '<w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0"/>' });
    expect(all.margins).toMatchObject({ status: 'fail', earned: 0, max: 6 });
  });

  it('prazna sekcija ne preuzima prolaz druge ni kad je prva naslovnica', async () => {
    const body = para('<w:sectPr><w:pgMar/></w:sectPr>') + para();
    expect((await measure({ id: marginProfile, body })).margins).toMatchObject({ status: 'unmeasurable', max: 0 });
  });

  it('čuva potpune margine, najmanje dopuštene rubove i profil bez pravila', async () => {
    const wide = '<w:pgMar w:top="1701" w:right="1701" w:bottom="1701" w:left="1701"/>';
    expect((await measure({ id: marginProfile })).margins).toMatchObject({ status: 'pass', earned: 6 });
    expect((await measure({ id: 'forenzika-diplomski', marginXml: wide })).margins).toMatchObject({ status: 'pass', earned: 6 });
    expect((await measure({ id: marginProfile, marginXml: wide })).margins).toMatchObject({ status: 'fail', earned: 0, max: 6 });
    expect((await measure({ marginXml: zero })).margins).toMatchObject({ status: 'informational', max: 0 });
  });
});

const analyzer = 'src/analysis/analyze-docx.ts';
const parser = 'src/docx/parser.ts';
const evaluator = 'src/scoring/evaluate/formatting.ts';
const marginEvaluator = 'src/scoring/evaluate/margins.ts';
const coverage = 'src/scoring/evaluate/dominant-coverage.ts';

// Ista provjera pokreće cijelu analizu nad izvornikom i izdvojenim kopijama s jednom promjenom.
async function problems(analyze: typeof analyzeDocx) {
  const issues: string[] = [];
  const read = (input: Input) => measure(input, analyze);
  const family = run(tnr, 3) + run(font('TIMES NEW ROMAN'), 3) + run(calibri, 4);
  if ((await read({ styles: themed, body: para(child) })).font.earned !== 1) issues.push('tema');
  if ((await read({ styles: style('Tijelo', tnr, good, '', 'true') })).spacing.earned !== 6) issues.push('zadani stil');
  if ((await read(inherited('after', 120, 0))).space.earned !== 2) issues.push('naslijeđeni razmak');
  if ((await read({ body: para('', family) })).font.detail !== 'Times New Roman (60% analiziranog teksta)') issues.push('isti font');
  const mixed = await read({ body: wrong.repeat(4) + para(good, run() + hidden) });
  if (mixed.spacing.earned !== 1 || mixed.align.earned !== 2) issues.push('skriveni tekst');
  const foot = await read({ id: law, note: noteBad.repeat(4) + para(line(240) + jc('both'), noteRun + hidden) });
  if (foot.notes.earned !== 2) issues.push('skrivena fusnota');
  if ((await read({ body: minority })).align.status !== 'unmeasurable') issues.push('manjina');
  if ((await read({ body: wrong + correct })).spacing.status !== 'unmeasurable') issues.push('izjednačenje');
  if ((await read({ body: correct.repeat(2) + table(wrong.repeat(5)) })).spacing.earned !== 6) issues.push('prored u tablici');
  if ((await read({ body: correct.repeat(2) + table(wrong.repeat(5)) })).align.earned !== 4) issues.push('poravnanje u tablici');
  if ((await read({ body: correct + table(wrong.repeat(9)) })).spacing.earned !== 1) issues.push('rad u tablici');
  if ((await read({ id: marginProfile, marginXml: partial })).margins.max !== 0) issues.push('nepotpun rub');
  if ((await read({ id: marginProfile, marginXml: invalid })).margins.max !== 0) issues.push('nečitljiv rub');
  if ((await read({ id: marginProfile, marginXml: zero })).margins.earned !== 4.5) issues.push('nulti rub');
  return issues;
}

function copy(target = '', before = '', after = '') {
  return withMutants([analyzer, parser, evaluator, coverage, marginEvaluator].map((relative) => ({
    relative, mutate: relative === target ? (src: string) => once(src, before, after) : undefined,
  })), (m) => problems(m.analyzeDocx));
}

describe('DAN-1612, mutacije kaskade i ponderiranja', () => {
  it('izvorni kod i nemutirana kopija prolaze', async () => {
    expect(await problems(analyzeDocx)).toEqual([]);
    expect(await copy()).toEqual([]);
  });
  it.each([
    [parser, 'if (s.r.fontTheme) delete o.r.font;', '', 'tema'],
    [parser, '/^(?:1|true|on)$/i', '/^1$/', 'zadani stil'],
    [parser, 'if (layer.after != null) result.after = layer.after;', '', 'naslijeđeni razmak'],
    [analyzer, 'formattingMode(fontMap, _bodyRunW, normalize)', 'formattingMode(fontMap, _bodyRunW)', 'isti font'],
    [analyzer, 'const visibleWeight = visibleText.trim().length;\n if (!level', 'const visibleWeight = t.length;\n if (!level', 'skriveni tekst'],
    [analyzer, 'const visibleWeight = visibleText.trim().length;\n _fnParaW', 'const visibleWeight = t.length;\n _fnParaW', 'skrivena fusnota'],
    [evaluator, 'const gap = dominantGap(dominantAlign, justified);', 'const gap = null;', 'manjina'],
    [coverage, "if (mode.tied === true) return 'no-majority';", '', 'izjednačenje'],
    [analyzer, 'formattingMode(_nonTable.spacing, _nonTable.weight)', 'formattingMode(spacingMap, _bodyParaW)', 'prored u tablici'],
    [analyzer, 'formattingMode(_nonTable.align, _nonTable.weight, alignmentKey)', 'formattingMode(alignMap, _bodyParaW, alignmentKey)', 'poravnanje u tablici'],
    [analyzer, '_nonTable.weight >= _bodyParaW * MIN_NON_TABLE_SHARE && ', '', 'rad u tablici'],
    [marginEvaluator, '!Number.isFinite(s.margins?.[side])',
      's.margins?.[side] != null && !Number.isFinite(s.margins[side])', 'nepotpun rub'],
    [marginEvaluator, 'got == null || !Number.isFinite(got)', 'got == null', 'nečitljiv rub'],
    [marginEvaluator, 'got == null || !Number.isFinite(got)', '!got', 'nulti rub'],
  ])('mutacija %s, %s', async (file, before, after, issue) => {
    expect(await copy(file, before, after)).toEqual([issue]);
  });
});

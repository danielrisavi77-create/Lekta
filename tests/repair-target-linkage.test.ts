// @vitest-environment node
/**
 * Veza provjera -> stavka popravka -> ishod, u oba smjera.
 *
 * Kvar koji ovo hvata: `paper-size-fixer` je postavio A4, a izvjestaj je istodobno pisao "Ostaje za
 * rucnu provjeru: Format stranice A4, automatski popravak to ne dira", jer stavka nije nosila naslov
 * provjere koju popravlja. Nad stvarnim dokumentima istu klasu cuva `untargetedResolvedChecks` u
 * `tests/real-corpus.test.ts`.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import repairMap from '../data/profiles/repair-map.json';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { classifyFixabilityById, dimensionForCheckId } from '../src/analysis/check-fixer-map';
import { ensureRepairMapHeavy, repairEntriesFor } from '../src/profiles/profile-runtime-maps';
import { applyFixers } from '../src/repair/apply-fixers';
import { buildDefaultRepairRequests, defaultSelectedItems } from '../src/repair/default-selection';
import { ZipReader } from '../src/docx/parser';
import { summarizeRepairOutcome } from '../src/repair/repair-outcome';
import { verifiedOutcomeFrom } from '../src/repair/repair-outcome-verified';
import { clearDirectHeadingAlignment } from '../src/repair/xml-patch';
import { CHECK_ID_BY_TITLE, stableCheckId } from '../src/scoring/check-id-registry';
import { coverParagraphIndices } from '../src/shared/cover-section';
import { headingFormatFixer } from '../src/repair/fixers';
import { buildAllRepairableItems } from '../src/ui/repair-item-assembly';
import * as repairItems from '../src/ui/repair-items';
import { buildFindingViewModels, findingCardHtml } from '../src/ui/finding-view-model';
import { buildDocx, type DocSpec } from './helpers/docx-builder';
import { once, withMutants } from './helpers/source-mutant';
import { untargetedResolvedChecks } from './real-corpus/harness';

beforeAll(() => ensureRepairMapHeavy());

const PAPER_TITLES = ['Format stranice A4', 'Format stranice (A4)', 'Format stranice (A3/A0)', 'Format stranice (A4/A3)'];

/** Vrijednost pravila dovoljna da graditelj slozi stavku. */
const VALUE: Record<string, unknown> = {
  margins: { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 }, font: ['Arial'], 'font-size': [12], 'line-spacing': 1.5, justify: true, 'paper-size': true,
};

function autoFixableDimensions(): string[] {
  const out = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!node || typeof node !== 'object') return;
    const e = node as { checkId?: string; autoFixable?: boolean };
    if (e.checkId && e.autoFixable === true) out.add(e.checkId);
    Object.values(node).forEach(walk);
  };
  walk(repairMap);
  return [...out].sort();
}

/** Pravila ciju prekrsenu provjeru vlastita stavka ne imenuje. */
function unlinkedRules(build: typeof repairItems.buildRepairableItems): string[] {
  const out: string[] = [];
  for (const dimension of autoFixableDimensions()) {
    const titles = dimension === 'paper-size'
      ? PAPER_TITLES
      : Object.entries(CHECK_ID_BY_TITLE).filter(([, id]) => dimensionForCheckId(id) === dimension).map(([title]) => title);
    if (!titles.length) out.push(`${dimension}: nema provjere`);
    for (const title of titles) {
      const id = stableCheckId(title);
      const entry = { ruleId: 'r', checkId: dimension, fixerId: 'font-fixer', autoFixable: true, status: 'verified', value: VALUE[dimension] };
      const [item] = build([{ id, title, status: 'warn', max: 3 }], {}, [entry as never]);
      if (item?.violated !== true || !(item.matchKeys ?? []).some((key) => stableCheckId(key) === id)) out.push(`${dimension}: ${title}`);
    }
  }
  return out;
}

async function repair(spec: DocSpec, profileId: string) {
  const bytes = buildDocx(spec);
  const analyze = (b: Uint8Array) => analyzeFixture(new File([b as BlobPart], 'rad.docx'), { profileId });
  const before: any = await analyze(bytes);
  const items = buildAllRepairableItems({ result: before, profile: resolveProfile(profileId), entries: repairEntriesFor(profileId), titleTemplate: null });
  const requests = buildDefaultRepairRequests(items);
  const applied = await applyFixers(bytes, requests);
  expect(applied.integrityFailure ?? null).toBeNull();
  const unzip = (b: Uint8Array) => new ZipReader(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer).text('word/document.xml');
  const second = await applyFixers(applied.docxBytes, requests);
  expect(second.changelog).toEqual([]);
  const after: any = await analyze(applied.docxBytes);
  const outcome = summarizeRepairOutcome({ before: before.checks, after: after.checks, selected: defaultSelectedItems(items) });
  return { before, after, items, outcome, changelog: applied.changelog, documentXml: String(await unzip(applied.docxBytes)) };
}

const body = (n: number) => Array.from({ length: n }, (_, i) => ({ text: `Običan odlomak rada broj ${i} s dovoljno teksta za mjerenje.`, font: 'Times New Roman', sizePt: 12, jc: 'both' as const, spacing15: true }));

describe('stavka popravka imenuje provjeru koju popravlja', () => {
  it('za svako automatsko pravilo iz repair-mape i svaki oblik naslova formata papira', () => {
    expect(autoFixableDimensions().length).toBeGreaterThanOrEqual(6);
    expect(unlinkedRules(repairItems.buildRepairableItems)).toEqual([]);
  });

  it('MUTANT: naslov samo iz CHECK_TITLES gubi format papira', async () => {
    const out = await withMutants([{
      relative: 'src/ui/repair-items.ts',
      mutate: (s) => once(s, 'findCheckForDimension(checks, dimension)?.title ?? CHECK_TITLE[dimension]', 'CHECK_TITLE[dimension]'),
    }], (mod) => unlinkedRules(mod.buildRepairableItems));
    expect(out).toEqual(PAPER_TITLES.map((title) => `paper-size: ${title}`));
  });

  it('format A4: popravljen, ciljan i nije u rucnim obvezama', async () => {
    const { outcome } = await repair({ paragraphs: body(6), pageCm: { w: 21.59, h: 27.94 } }, 'fpzg-politologija-diplomski');
    const paper = outcome.resolved.filter((id) => id.startsWith('page.size.'));
    expect(paper).toHaveLength(1);
    expect(outcome.manualOnly.filter((id) => id.startsWith('page.size.'))).toEqual([]);
  });

  it('poravnanje naslova: ponudjeno i kad je jedini prekrsaj naslova, i stvarno rijeseno', async () => {
    const stylesXml = '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
      + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
      + '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr></w:style></w:styles>';
    const { before, items, outcome } = await repair({ stylesXml, paragraphs: [{ text: '1. UVOD', styleId: 'Heading1', font: 'Times New Roman', sizePt: 12 }, ...body(6)] }, 'pravo-integrirani-diplomski');
    expect(before.checks.find((c: any) => c.id === 'structure.heading.format').status).toBe('pass');
    expect(before.checks.find((c: any) => c.id === 'structure.heading.align').status).toBe('warn');
    expect(items.find((i) => i.fixerId === 'heading-format-fixer')?.violated).toBe(true);
    expect(items.some((i) => i.fixerId === 'heading-case-fixer' && i.violated)).toBe(false);
    expect(outcome.resolved).toContain('structure.heading.align');
    expect(classifyFixabilityById('structure.heading.align')).toMatchObject({ fixability: 'assisted', fixId: 'heading-format-fixer' });
  });

  const LEFT_STYLES = '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
    + '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="left"/></w:pPr></w:style>'
    + '<w:style w:type="paragraph" w:styleId="Moj"><w:name w:val="Naslov 2"/><w:pPr><w:jc w:val="right"/></w:pPr></w:style></w:styles>';

  it('poravnanje zapisano izravno na naslovu: ocisceno, a izuzeti naslov i velicina ostaju', async () => {
    const heading = (text: string) => ({ text, styleId: 'Heading1', jc: 'center' as const, font: 'Times New Roman', sizePt: 12 });
    const { before, after, items, outcome, changelog, documentXml } = await repair({ stylesXml: LEFT_STYLES, paragraphs: [heading('SAŽETAK'), heading('1. UVOD'), ...body(6)] }, 'pravo-integrirani-diplomski');
    const align = (r: any) => { const c = r.checks.find((x: any) => x.id === 'structure.heading.align'); return [c.status, c.earned, c.max]; };
    expect(align(before)).toEqual(['warn', 1, 3]);
    expect(before.checks.find((c: any) => c.id === 'structure.heading.format').status).toBe('pass');
    const item = items.find((i) => i.fixerId === 'heading-format-fixer')!;
    expect((item.params.targets as object[]).every((t) => Object.keys(t).join() === 'level,alignLeft')).toBe(true);
    expect(align(after)).toEqual(['pass', 3, 3]);
    expect(outcome.resolved).toContain('structure.heading.align');
    const change = changelog.find((c: any) => c.fixerId === 'heading-format-fixer');
    expect(JSON.stringify(change)).toContain('slijeva');
    expect(JSON.stringify(change)).not.toMatch(/\d pt|podebljano/);
    // Od dva centrirana naslova ostaje centriran samo izuzeti.
    const centered = documentXml.match(/<w:p>(?:(?!<\/w:p>)[\s\S])*<w:jc w:val="center"\/>[\s\S]*?<\/w:p>/g) ?? [];
    expect(centered).toHaveLength(1);
    expect(centered[0]).toContain('SAŽETAK');
  });

  it('ciscenje izravnog poravnanja: stil koji nije lijevo, okvir, stara revizija i druga razina', () => {
    const p = (style: string, jc: string, text: string, extra = '') => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${jc}${extra}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
    const center = '<w:jc w:val="center"/>';
    const run = (xml: string, levels = [1, 2]) => clearDirectHeadingAlignment(`<w:body>${xml}</w:body>`, LEFT_STYLES, levels).xml.slice(8, -9);
    expect(run(p('Heading1', center, '1. Uvod'))).toBe(p('Heading1', '', '1. Uvod'));
    expect(run(p('Moj', center, '1.1. Metode'))).toBe(p('Moj', '<w:jc w:val="left"/>', '1.1. Metode'));
    const revision = `<w:pPrChange w:id="1"><w:pPr>${center}</w:pPr></w:pPrChange>`;
    for (const same of [p('Heading1', '', '1. Uvod', revision), p('Normal', center, 'Citat'), p('Heading1', center, 'Sa&#382;etak'), `<w:p><w:r><w:txbxContent>${p('Heading1', center, 'Okvir')}</w:txbxContent></w:r></w:p>`]) expect(run(same)).toBe(same);
    expect(run(p('Moj', center, '1.1. Metode'), [1])).toBe(p('Moj', center, '1.1. Metode'));
  });

  const styles = (h1: string) => '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="24"/></w:rPr></w:style>'
    + `<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>${h1}</w:style></w:styles>`;
  const JC = '<w:jc w:val="center"/>';
  const TITLE = 'USTAVNO SUDOVANJE U NOVIJOJ PRAKSI';
  const rawP = (text: string, pPr: string, brk = '') => ({ text, raw: `<w:p><w:pPr>${pPr}</w:pPr><w:r><w:t>${text}</w:t></w:r>${brk}</w:p>` });
  const H1 = '<w:pStyle w:val="Heading1"/>';
  const coverDoc = (jc: string, chapterJc = jc): DocSpec['paragraphs'] => [
    rawP('Sveučilište u Zagrebu, Pravni fakultet', JC), rawP(TITLE, H1 + jc), rawP('Zagreb, 2026.', JC, '<w:r><w:br w:type="page"/></w:r>'),
    rawP('SAŽETAK', H1 + jc), rawP('1. UVOD', H1 + chapterJc), ...body(6),
  ];
  const paragraphOf = (xml: string, text: string) => xml.match(/<w:p>(?:(?!<\/w:p>)[\s\S])*<\/w:p>/g)!.find((p) => p.includes(text))!;
  const verified = (r: Awaited<ReturnType<typeof repair>>) => verifiedOutcomeFrom({ before: r.before.checks, after: r.after.checks, selected: defaultSelectedItems(r.items), skippedRuleIds: [], integrity: 'passed' });
  const check = (r: any, id: string) => { const c = r.checks.find((x: any) => x.id === id); return [c.status, c.earned, c.max]; };

  it.each([
    ['izravno na odlomku', styles(''), JC, JC],
    ['iz stila koji se mijenja', styles(`<w:pPr>${JC}</w:pPr>`), '', ''],
  ])('naslov rada na naslovnici ostaje centriran: %s', async (_ime, stylesXml, jc, chapterJc) => {
    const r = await repair({ stylesXml, paragraphs: coverDoc(jc, chapterJc) }, 'pravo-integrirani-diplomski');
    expect(check(r.before, 'title.layout')).toEqual(['pass', 3, 3]);
    expect(check(r.before, 'structure.heading.align')).toEqual(['warn', 1, 3]);
    expect(check(r.after, 'structure.heading.align')).toEqual(['pass', 3, 3]);
    expect(check(r.after, 'title.layout')).toEqual(['pass', 3, 3]);
    expect(verified(r)).toMatchObject({ regressedIds: [], recommendRepairedCopy: true });
    expect(paragraphOf(r.documentXml, TITLE)).toContain(JC);
    expect(paragraphOf(r.documentXml, 'SAŽETAK')).toContain(JC);
    expect(paragraphOf(r.documentXml, '1. UVOD')).not.toContain(JC);
  });

  it('centriran je samo naslov na naslovnici: nema prekrsaja ni ponude poravnanja', async () => {
    const r = await repair({ stylesXml: styles(''), paragraphs: coverDoc(JC, '') }, 'pravo-integrirani-diplomski');
    expect(check(r.before, 'structure.heading.align')).toEqual(['pass', 3, 3]);
    expect(paragraphOf(r.documentXml, TITLE)).toContain(JC);
  });

  it('bez pouzdanog prijeloma naslov je nesiguran, a rad koji pocinje poglavljem nema izuzeca', () => {
    const p = (index: number, text: string, headingLevel: number | null, pageBreakAfter = false) => ({ index, text, headingLevel, pageBreakAfter });
    expect([...coverParagraphIndices([p(1, 'Fakultet', null), p(2, 'NASLOV', 1), p(3, 'Zagreb', null, true), p(4, '1. UVOD', 1)])]).toEqual([1, 2, 3]);
    expect([...coverParagraphIndices([p(1, 'Fakultet', null), p(2, 'NASLOV', 1), p(3, 'Zagreb', null)])]).toEqual([2]);
    expect([...coverParagraphIndices([p(1, '1. UVOD', 1), p(2, 'Tekst', null, true)])]).toEqual([]);
    expect([...coverParagraphIndices([p(1, 'Uvod', 1), p(2, 'Tekst', null, true)])]).toEqual([]);
  });

  it('naslovnica zadrzava velicinu i isticanje kad se stil mijenja; stil bez poravnanja ga ne dobiva', () => {
    const wrap = (ps: DocSpec['paragraphs']) => `<w:body>${ps.map((p) => p.raw ?? `<w:p><w:r><w:t>${p.text}</w:t></w:r></w:p>`).join('')}</w:body>`;
    const parts = { documentXml: wrap(coverDoc('')), stylesXml: styles('<w:rPr><w:sz w:val="36"/></w:rPr>') };
    const targets = [{ level: 1, sizeHalfPoints: 24, bold: true, alignLeft: true }];
    const out = headingFormatFixer(parts as never, targets);
    expect(paragraphOf(out.parts.documentXml, TITLE)).toMatch(/<w:b w:val="0"\/>.*<w:sz w:val="36"\/>/);
    expect(paragraphOf(out.parts.documentXml, '1. UVOD')).not.toContain('<w:sz');
    expect(out.parts.stylesXml).not.toContain('<w:jc');
    expect(headingFormatFixer(out.parts, targets)).toMatchObject({ applied: false, reason: 'already-ok' });
  });

  it('zadrzana velicina naslova na naslovnici ne ostavlja oblikovanje nepopravljenim', async () => {
    const r = await repair({ stylesXml: styles('<w:rPr><w:sz w:val="36"/></w:rPr>'), paragraphs: coverDoc(JC, '') }, 'pravo-integrirani-diplomski');
    expect(check(r.before, 'structure.heading.format')).toEqual(['warn', 5, 6]);
    expect(check(r.after, 'structure.heading.format')).toEqual(['pass', 6, 6]);
    expect(verified(r).regressedIds).toEqual([]);
    expect(paragraphOf(r.documentXml, TITLE)).toContain('<w:sz w:val="36"/>');
    expect(paragraphOf(r.documentXml, '1. UVOD')).not.toContain('<w:sz');
  });

  it('naslov zdesna nalijevo ostaje kakav jest', () => {
    const doc = (extra: string) => `<w:body><w:p><w:pPr>${H1}${extra}${JC}</w:pPr><w:r><w:t>1. Naslov</w:t></w:r></w:p></w:body>`;
    expect(clearDirectHeadingAlignment(doc('<w:bidi/>'), LEFT_STYLES, [1]).xml).toBe(doc('<w:bidi/>'));
    expect(clearDirectHeadingAlignment(doc('<w:bidi w:val="0"/>'), LEFT_STYLES, [1]).xml).not.toContain(JC);
  });

  it('MUTANT: bez zastite naslovnice popravak pomice naslov rada', async () => {
    const wrap = (ps: DocSpec['paragraphs']) => `<w:body>${ps.map((p) => p.raw ?? '').join('')}</w:body>`;
    const targets = [{ level: 1, alignLeft: true }];
    const direct = { documentXml: wrap(coverDoc(JC)), stylesXml: styles('') };
    const styled = { documentXml: wrap(coverDoc('')), stylesXml: styles(`<w:pPr>${JC}</w:pPr>`) };
    const run = (mod: any, parts: object) => paragraphOf(mod.headingFormatFixer(parts, targets).parts.documentXml, TITLE).includes(JC);
    for (const parts of [direct, styled]) expect(run({ headingFormatFixer }, parts)).toBe(true);
    expect(await withMutants([{ relative: 'src/repair/fixers.ts' }, { relative: 'src/repair/xml-patch.ts', mutate: (s) => once(s, ' || cover.has(p.index)) continue;', ') continue;') }], (mod) => run(mod, direct))).toBe(false);
    expect(await withMutants([{ relative: 'src/repair/fixers.ts', mutate: (s) => once(s, 'stylesXml, guarded).xml', 'parts.stylesXml, guarded).xml') }], (mod) => run(mod, styled))).toBe(false);
  });

  it('sadrzaj samo u tablici: nema sidra, pa ni ponude', async () => {
    const raw = '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Sadržaj</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
    const { before, items } = await repair({ paragraphs: [{ text: '', raw }, ...body(6)] }, 'fpzg-politologija-diplomski');
    expect(before.details.sadrzajParagraphIndex).toBeNull();
    expect(items.some((i) => i.fixerId === 'toc-field-fixer')).toBe(false);
    expect(buildFindingViewModels(before).find((f) => f.title === 'Nije pronađen sadržaj')?.autoRepairable).toBe(false);
  });

  it('MUTANT: ciscenje bez izuzetih naslova dira sazetak', async () => {
    // Ispred sazetka stoji poglavlje: sazetak na pocetku dokumenta stiti vec granica naslovnice.
    const doc = '<w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>1. Uvod</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="center"/></w:pPr><w:r><w:t>Sažetak</w:t></w:r></w:p></w:body>';
    const out = await withMutants([{
      relative: 'src/repair/xml-patch.ts', mutate: (s) => once(s, ' || isFrontMatterHeading(p.text)) continue;', ') continue;'),
    }], (mod) => mod.clearDirectHeadingAlignment(doc, LEFT_STYLES, [1]).xml);
    expect(clearDirectHeadingAlignment(doc, LEFT_STYLES, [1]).xml).toBe(doc);
    expect(out).not.toBe(doc);
  });

  it('sadrzaj: kartica nudi popravak tocno kad stavka postoji', async () => {
    const run = async (paragraphs: DocSpec['paragraphs']) => {
      const { before, items } = await repair({ paragraphs: [...paragraphs, ...body(6)] }, 'fpzg-politologija-diplomski');
      const finding = buildFindingViewModels(before).find((f) => f.title === 'Nije pronađen sadržaj')!;
      const item = repairItems.pickTargetItem(finding.matchKeys, items);
      const button = findingCardHtml(finding, true).includes('data-finding-repair');
      return [item?.fixerId, finding.fixability, finding.autoRepairable, button];
    };
    expect(await run([{ text: 'Sadržaj', styleId: 'Heading1' }])).toEqual(['toc-field-fixer', 'auto', true, true]);
    expect(await run([])).toEqual([undefined, 'manual', false, false]);
  });

  it('sadrzaj: stavka se veze uz provjeru samo kad provjera pada', () => {
    const check = (status: string, earned: number) => ({ id: 'toc.present', title: 'Sadržaj dokumenta', status, max: 5, earned });
    const item = (c: object) => repairItems.tocFieldItem({ checks: [c], details: { sadrzajParagraphIndex: 3 } }, { requireToc: true })[0];
    expect(item(check('fail', 0)).matchKeys).toEqual(['Sadržaj dokumenta']);
    expect(item(check('pass', 5)).matchKeys).toBeUndefined();
  });
});

describe('ishod: nalaz koji je nestao usput nije rucna obveza', () => {
  const failing = { id: 'page.size.a4', status: 'warn', earned: 1, max: 3 };
  it('rijeseno bez cilja ne ulazi u manualOnly; nerijeseno i neizmjereno ostaju', () => {
    const run = (after: object[]) => summarizeRepairOutcome({ before: [failing], after, selected: [] }).manualOnly;
    expect(run([{ ...failing, status: 'pass', earned: 3 }])).toEqual([]);
    expect(run([failing])).toEqual(['page.size.a4']);
    expect(run([])).toEqual(['page.size.a4']);
  });

  it.each([
    ['0/0', { status: 'warn', earned: 0, max: 0 }],
    ['0/0 pass', { status: 'pass', earned: 0, max: 0 }],
    ['unmeasurable', { status: 'unmeasurable', earned: 0, max: 0 }],
  ])('neizmjereno poslije popravka (%s) nije rijeseno ni u jednom ishodu', (_ime, state) => {
    const after = [{ ...failing, ...state }];
    const selected = [{ ruleId: 'r', matchKeys: ['Format stranice A4'] }];
    expect(summarizeRepairOutcome({ before: [failing], after, selected: [] }).manualOnly).toEqual(['page.size.a4']);
    expect(summarizeRepairOutcome({ before: [failing], after, selected })).toMatchObject({ kind: 'none', resolved: [], unresolved: ['page.size.a4'] });
    expect(verifiedOutcomeFrom({ before: [failing], after, selected, skippedRuleIds: [], integrity: 'passed' })).toMatchObject({ resolvedIds: [], unresolvedIds: ['page.size.a4'], regressedIds: [] });
  });

  it('mjerac nad korpusom prijavljuje rijesenu, a neciljanu provjeru', () => {
    const changes = ['page.size.a4:warn->pass', 'page.margins:fail->pass', 'toc.present:fail->warn', 'scope.words:informational->pass'];
    expect(untargetedResolvedChecks(changes, ['page.margins'])).toEqual(['page.size.a4']);
    expect(untargetedResolvedChecks(changes, ['page.margins', 'page.size.a4'])).toEqual([]);
  });
});

describe('nalaz se veze uz svoju provjeru', () => {
  /** Nalazi o dokumentu bez provjere: kartica bi za njih tvrdila da popravak ne postoji. */
  const orphans = (result: any) => buildFindingViewModels(result)
    .filter((f) => f.kind === 'document' && !f.measured)
    .map((f) => f.title);

  it('margine: izmjereno, hrvatske strane i ponuda popravka', async () => {
    const { before, items } = await repair({ paragraphs: body(6), marginsCm: { top: 2, right: 2, bottom: 2, left: 2 } }, 'grf-diplomski');
    const finding = buildFindingViewModels(before).find((f) => f.title.startsWith('Margine'))!;
    expect(finding.measured).toContain('1. sekcija: gore 2,00 cm');
    expect(`${finding.measured} ${finding.explanation}`).not.toMatch(/\b(?:top|right|bottom|left)\b|\d\.\d/);
    expect(finding.fixability).toBe('auto');
    expect(finding.autoRepairable).toBe(true);
    expect(repairItems.pickTargetItem(finding.matchKeys, items)?.fixerId).toBe('margins-fixer');
  });

  it.each(['grf-diplomski', 'fpzg-politologija-diplomski', 'pravo-integrirani-diplomski', 'ffzg-filozofija-diplomski'])('%s: nijedan nalaz o dokumentu nije bez provjere', async (profileId) => {
    const result: any = await analyzeFixture(new File([buildDocx({
      paragraphs: [{ text: 'Naslov', styleId: 'Heading1' }, { text: 'Skok', styleId: 'Heading3' }, { text: 'Tekst  bez uvoda (Horvat, 2020).', font: 'Calibri', sizePt: 11.5, spacingLine: 240 }],
      marginsCm: { top: 1, right: 1, bottom: 1, left: 1 }, pageCm: { w: 21.59, h: 27.94 }, footnotes: ['Fusnota.'],
    }) as BlobPart], 'los.docx'), { profileId });
    expect(buildFindingViewModels(result).filter((f) => f.kind === 'document').length).toBeGreaterThan(5);
    expect(orphans(result)).toEqual([]);
    // Negativna kontrola na profilu koji boduje margine: bez `checkId` nalaz ostaje sam.
    if (profileId !== 'grf-diplomski') return;
    for (const i of result.issues) delete i.checkId;
    expect(orphans(result)).toEqual([expect.stringMatching(/^Margine/)]);
  });

  it('margine same naslovnice: izmjereno se vidi, popravak se ne obecava', () => {
    const issue = { severity: 'warning', category: 'formatting', title: 'Naslovnica ima druge margine od tijela rada', detail: 'd', where: '', checkId: 'page.margins' };
    const check = { id: 'page.margins', category: 'formatting', title: 'Margine dokumenta', status: 'warn', earned: 5, max: 6, detail: 'izmjereno', issue: null, scored: true, coverOnly: true };
    const triage = { findings: [{ id: 'x', category: 'formatting', title: 'Margine dokumenta', severity: 'warning' as const, fixability: 'auto' as const, fixId: 'margins-fixer' as const, locations: [] }], counts: { auto: 1, assisted: 0, manual: 0, total: 1 } };
    const [finding] = buildFindingViewModels({ issues: [issue], checks: [check], details: { triage } });
    expect(finding).toMatchObject({ measured: 'izmjereno', fixability: 'manual', autoRepairable: false, matchKeys: [issue.title] });
  });
});

describe('tekst nalaza bez internih izraza', () => {
  it('osnovni dijelovi, poravnanje, prored, velicina i papir', async () => {
    const result: any = await analyzeFixture(new File([buildDocx({
      paragraphs: Array.from({ length: 6 }, (_, i) => ({ text: `Odlomak ${i} bez ijednog osnovnog dijela rada.`, font: 'Calibri', sizePt: 11.5, spacingLine: 240 })),
      pageCm: { w: 21.59, h: 27.94 },
    }) as BlobPart], 'los.docx'), { profileId: 'fpzg-politologija-diplomski' });
    const detail = (id: string) => result.checks.find((c: any) => c.id === id).detail as string;
    expect(detail('structure.sections.basic')).toBe('Nije prepoznato: uvod, zaključak, popis literature');
    expect(detail('format.justify.body')).toBe('nije zadano (Word tada poravnava lijevo)');
    expect(detail('format.spacing.body')).toBe('1,00');
    expect(detail('format.size.body')).toBe('11,5 pt');
    const text = [...result.checks, ...result.issues].filter((x: any) => /^format|^page|^structure\.sections/.test(x.id ?? '') || x.category === 'formatting').map((x: any) => x.detail).join('\n');
    expect(text).toContain('Dominantni prored je 1,00, a očekuje se 1,5.');
    expect(text).not.toMatch(/Page Size|\brefs\b|\bintro\b|\bconclusion\b|\bdefault\b|\d\.\d/);
  });
});

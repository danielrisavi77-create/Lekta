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
import { summarizeRepairOutcome } from '../src/repair/repair-outcome';
import { CHECK_ID_BY_TITLE, stableCheckId } from '../src/scoring/check-id-registry';
import { buildAllRepairableItems } from '../src/ui/repair-item-assembly';
import * as repairItems from '../src/ui/repair-items';
import { buildFindingViewModels } from '../src/ui/finding-view-model';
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
  const second = await applyFixers(applied.docxBytes, requests);
  expect(second.changelog).toEqual([]);
  const after: any = await analyze(applied.docxBytes);
  const outcome = summarizeRepairOutcome({ before: before.checks, after: after.checks, selected: defaultSelectedItems(items) });
  return { before, after, items, outcome };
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

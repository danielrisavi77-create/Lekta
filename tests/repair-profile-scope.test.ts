// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { isBodyContentsField, scanDocumentFields } from '../src/analysis/field-integrity';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { composeAnalysisProfile } from '../src/profiles/compose-profile';
import { draftRuleEntriesFor } from '../src/profiles/drafts-runtime';
import { compileEffectiveRules } from '../src/profiles/rule-compiler';
import { ensureRepairMapHeavy, repairEntriesFor } from '../src/profiles/profile-runtime-maps';
import { applyFixers, type FixerRequest } from '../src/repair/apply-fixers';
import { buildDefaultRepairRequests } from '../src/repair/default-selection';
import { resolveRequestParams, staleFormattingRequest } from '../src/repair/param-authority';
import { patchMargins, patchPaperSize } from '../src/repair/xml-patch';
import { readZip } from '../src/repair/zip-codec';
import { ensureTemplatesHeavy, selectTemplate } from '../src/title-pages/template-loader';
import { buildAllRepairableItems } from '../src/ui/repair-item-assembly';
import { buildRepairableItems, introSectionRepairableItem, pageNumberingRepairableItem } from '../src/ui/repair-items';
import { serverRepairRequest } from '../src/ui/server-repair-request';
import { allConformanceCases, buildComposedProfile, departmentCases, MENTOR_OVERRIDE } from './helpers/conformance';
import { buildDocx } from './helpers/docx-builder';
import { visibleParagraphs } from './helpers/visible-text-contract';

beforeAll(async () => { await ensureRepairMapHeavy(); await ensureTemplatesHeavy(); });

function composed(id: string) {
  const match = allConformanceCases().find((c) => c.profileId === id);
  if (!match) throw new Error(id);
  return buildComposedProfile(match);
}

function request(id: string, dimension: string): FixerRequest {
  const entries = repairEntriesFor(id).filter((e) => e.checkId === dimension);
  const [item] = buildRepairableItems([], composed(id), entries, { includeNonViolated: true });
  expect(item, id).toBeDefined();
  const client = item.fixerId === 'font-fixer' ? { ...item.params, deep: true } : item.params;
  const resolved = resolveRequestParams(id, item.ruleId, item.fixerId, client, false);
  expect(resolved.source).toBe('profile');
  return { ruleId: item.ruleId, fixerId: item.fixerId, params: resolved.params };
}

async function documentXml(bytes: Uint8Array) {
  const doc = (await readZip(bytes)).find((p) => p.name === 'word/document.xml');
  if (!doc) throw new Error('Nedostaje dokument');
  return new TextDecoder().decode(doc.data);
}

async function twice(input: Uint8Array, requests: FixerRequest[], changes: number) {
  const first = await applyFixers(input, requests);
  expect(first.integrityFailure ?? null).toBeNull();
  expect(first.changelog).toHaveLength(changes);
  if (!changes) expect(first.docxBytes).toBe(input);
  const xml = await documentXml(first.docxBytes);
  expect(visibleParagraphs(xml)).toEqual(visibleParagraphs(await documentXml(input)));
  const second = await applyFixers(first.docxBytes, requests);
  expect(second.integrityFailure ?? null).toBeNull();
  expect(second.changelog).toEqual([]);
  expect(second.docxBytes).toBe(first.docxBytes);
  return { xml, bytes: first.docxBytes };
}

const body = Array.from({ length: 10 }, () => ({ text: 'Primjer odlomka za provjeru oblikovanja. '.repeat(5) }));
const margin = (x: number) => ({ top: x, right: x, bottom: x, left: x });
const cover = '<w:p><w:pPr><w:sectPr><w:pgMar w:top="1701" w:right="1701" w:bottom="1701" w:left="1701"/></w:sectPr></w:pPr><w:r><w:t>Naslov</w:t></w:r></w:p>';

describe('Zaštita naslovnice i opsega zahvata', () => {
  it('kratka prva sekcija izrijekom se navodi i kada margine tijela već odgovaraju', async () => {
    const req = request('ffrz-diplomski', 'margins');
    const front = cover.replaceAll('1701', '1134').replace('Naslov', 'Predgovor');
    for (const cm of [2, 2.5]) {
      const input = buildDocx({ paragraphs: [{ text: '', raw: front }, ...body], marginsCm: margin(cm) });
      const result = await applyFixers(input, [req]);
      expect(result.integrityFailure ?? null).toBeNull();
      expect(await documentXml(result.docxBytes)).toContain(front);
      expect(result.skippedActions?.[req.ruleId]).toEqual(['Margine kratke prve sekcije nisu mijenjane. Provjeri ih ručno.']);
      if (cm === 2) expect(result.changelog[0].afterLabel).toContain('od 2. sekcije');
      else expect(result.changelog).toEqual([]);
    }
    const single = await applyFixers(buildDocx({ paragraphs: body, marginsCm: margin(2) }), [req]);
    expect(single.changelog[0].afterLabel).not.toContain('od 2. sekcije');
    expect(single.skippedActions).toBeUndefined();
  });

  for (const id of ['ffrz-bakalaureatski', 'ffrz-diplomski']) {
    it(id + ' čuva naslovnicu i ispravlja samo tijelo', async () => {
      const paragraphs = [{ text: '', raw: cover }, ...body];
      const input = buildDocx({ paragraphs, marginsCm: margin(2) });
      const requests = [request(id, 'margins')];
      const { xml, bytes } = await twice(input, requests, 1);
      expect(xml).toContain(cover);
      expect(xml).toContain('w:top="1417"');
      const result = await analyzeFixture(new File([bytes], 'rubovi.docx'), { profileId: id, profile: composed(id) });
      expect(result.checks.find((c: { id: string }) => c.id === 'page.margins')).toMatchObject({ status: 'pass', earned: 6, max: 6 });
      const items = buildRepairableItems(result.checks, composed(id), repairEntriesFor(id));
      expect(items.some((item) => item.fixerId === 'margins-fixer')).toBe(false);
      await twice(buildDocx({ paragraphs, marginsCm: margin(2.5) }), requests, 0);
    });
  }

  it('kod zajedničke sekcije razlikuje službeni predložak od posuđenog', () => {
    const id = 'ffrz-diplomski';
    const profile = composed(id);
    const entries = repairEntriesFor(id);
    const { template } = selectTemplate('ffrz', 'graduate');
    expect(template?.marginsCm?.top).toBe(3);
    const offered = (level: string, last?: number) => {
      const sections = last ? [{ paragraphIndex: last }, { paragraphIndex: 30 }] : [{ paragraphIndex: 30 }];
      const result = { settings: { selectionIds: { unit: 'ffrz' }, workType: level }, details: { sections }, checks: [] };
      return buildAllRepairableItems({ profile, entries, result, titleTemplate: template, includeNonViolated: true })
        .some((it) => it.fixerId === 'margins-fixer');
    };
    const sameSection = { details: { sections: [{ paragraphIndex: 30 }] }, checks: [] };
    expect(buildAllRepairableItems({ profile, entries, result: sameSection, includeNonViolated: true })
      .some((it) => it.fixerId === 'margins-fixer')).toBe(false);
    expect(offered('graduate')).toBe(false);
    expect(offered('graduate', 15)).toBe(false);
    expect(offered('graduate', 3)).toBe(true);
    expect(offered('doctoral')).toBe(true);
  });

  it.each(['ffrz-diplomski', 'mvi-seminarski'])('%s ne dodjeljuje pune bodove bez četiriju mjerenja', async (id) => {
    const partial = cover.replace(' w:left="1701"', '');
    const bytes = buildDocx({ paragraphs: [{ text: '', raw: partial }, ...body], marginsCm: margin(2.5) });
    const result = await analyzeFixture(new File([bytes], 'rubovi.docx'), { profileId: id, profile: composed(id) });
    expect(result.checks.find((c: { id: string }) => c.id === 'page.margins')?.earned).not.toBe(6);
  });

  it('ne izuzima dulju prvu sekciju tijela', async () => {
    const input = buildDocx({ paragraphs: [...body, { text: '', raw: cover }, ...body], marginsCm: margin(2) });
    const { xml } = await twice(input, [request('ffrz-diplomski', 'margins')], 1);
    expect(xml.match(/w:top="1417"/g)).toHaveLength(2);
  });

  it.each(['mvi-diplomski', 'mvi-prijediplomski', 'mvi-seminarski'])('%s popravlja samo preuzak rub', async (id) => {
    const input = buildDocx({ paragraphs: body, marginsCm: { top: 2, right: 3, bottom: 2.5, left: 3.5 } });
    const { xml } = await twice(input, [request(id, 'margins')], 1);
    for (const value of ['top="1417"', 'right="1701"', 'bottom="1418"', 'left="1985"']) expect(xml).toContain('w:' + value);
  });

  it.each(['mvi-diplomski', 'mvi-prijediplomski', 'mvi-seminarski'])('%s priznaje oba kraja raspona i popravlja samo izvan njega', async (id) => {
    const input = buildDocx({ paragraphs: body, marginsCm: { top: 2, right: 3, bottom: 3.5, left: 4 } });
    const check = async (bytes: Uint8Array) => {
      const result = await analyzeFixture(new File([bytes], 'rubovi.docx'), { profileId: id, profile: composed(id) });
      return result.checks.find((c: { id: string }) => c.id === 'page.margins');
    };
    expect(await check(input)).toMatchObject({ earned: 3, max: 6 });
    const req = request(id, 'margins');
    expect(req.params).toMatchObject({ minimum: true, maximum: 3.5 });
    const { xml, bytes } = await twice(input, [req], 1);
    for (const value of ['top="1417"', 'right="1701"', 'bottom="1985"', 'left="1984"']) expect(xml).toContain('w:' + value);
    expect(await check(bytes)).toMatchObject({ status: 'pass', earned: 6 });
    await twice(buildDocx({ paragraphs: body, marginsCm: margin(3.5) }), [req], 0);
    expect(await check(buildDocx({ paragraphs: body, marginsCm: margin(3.51) }))).toMatchObject({ earned: 0 });
  });

  it('ne prenosi gornju granicu na pravilo koje propisuje samo minimum', async () => {
    const req = request('forenzika-diplomski', 'margins');
    expect(req.params.maximum).toBeUndefined();
    await twice(buildDocx({ paragraphs: body, marginsCm: margin(4) }), [req], 0);
  });

  it('ne oprašta pogrešan rub na naslovnici ni u tijelu zbog iznimke', async () => {
    const id = 'ffrz-diplomski';
    const earned = async (title: string, side: number) => {
      const paragraphs = title ? [{ text: '', raw: title }, ...body] : body;
      const bytes = buildDocx({ paragraphs, marginsCm: margin(side) });
      const result = await analyzeFixture(new File([bytes], 'rubovi.docx'), { profileId: id, profile: composed(id) });
      return result.checks.find((c: { id: string }) => c.id === 'page.margins')?.earned;
    };
    expect(await earned(cover.replace('1701', '2100'), 2.5)).toBe(5);
    expect(await earned(cover, 3)).toBe(0);
    expect(await earned('', 3)).toBe(0);
  });

  it('preskače povijesne rubove i format papira čak i kad nedostaje aktivan zapis', () => {
    const old = '<w:sectPrChange w:id="1"><w:sectPr><w:pgMar w:top="900"/><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:sectPrChange>';
    const empty = '<w:sectPr>' + old + '</w:sectPr>';
    const a4 = { w: 11906, h: 16838 };
    expect(patchMargins(empty, { top: 1417 }).applied).toBe(false);
    expect(patchPaperSize(empty, a4).applied).toBe(false);
    const live = '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="900"/>' + old + '</w:sectPr>';
    const next = patchMargins(patchPaperSize(live, a4).xml, { top: 1417 }, { minimum: true });
    expect(next.xml).toBe('<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417"/>' + old + '</w:sectPr>');
  });

  it('razliku zaokruživanja ne prijavljuje kao popravak ni kao nestali rub', () => {
    const xml = '<w:sectPr><w:pgMar w:left="1418"/></w:sectPr>';
    const result = patchMargins(xml, { left: 1417 });
    expect(result.xml).toBe(xml);
    expect(result.applied).toBe(false);
    expect(result.found['w:left']).toBe(true);
  });

  it('minimum nikad ne snižava rub zbog načina zapisa', () => {
    for (const value of ['1&#x37;01', '+1701', ' 1701 ', '3cm']) {
      const tag = '<w:pgMar w:left="' + value + '" w:top="900"/>';
      const xml = '<w:sectPr>' + tag + '</w:sectPr>';
      expect(patchMargins(xml, { top: 1417, left: 1417 }, { minimum: true }).xml).toBe(xml.replace('900', '1417'));
    }
  });
});

describe('Dopuštene vrijednosti u dijelu teksta', () => {
  it('na FESB-u ne uklanja 11 pt dok popravlja 14 pt', async () => {
    const input = buildDocx({ paragraphs: body.map((p, i) => ({ ...p, sizePt: i < 6 ? 14 : 11 })) });
    const { xml } = await twice(input, [request('fesb-zavrsni', 'font-size')], 1);
    expect(xml.match(/<w:sz w:val="22"/g)).toHaveLength(4);
    expect(xml).not.toContain('w:val="28"');
  });

  it('čuva dopušteni Arial u hAnsi i uz drugi prevladavajući font', async () => {
    const valid = '<w:r><w:rPr><w:rFonts w:hAnsi="Arial"/></w:rPr><w:t>Dopušteni font.</w:t></w:r>';
    const paragraphs = [{ text: '', raw: '<w:p><w:r><w:rPr><w:rFonts w:ascii="Calibri"/></w:rPr><w:t>' + body[0].text + '</w:t></w:r>' + valid + '</w:p>' }];
    const req = [request('efzg-zavrsni', 'font')];
    const { xml } = await twice(buildDocx({ paragraphs }), req, 1);
    expect(xml).toContain(valid);
    expect(xml).not.toContain('Calibri');
    await twice(buildDocx({ paragraphs: [{ text: '', raw: '<w:p>' + valid + '</w:p>' }] }), req, 0);
  });
});

describe('Početak numeriranja i shema', () => {
  const profile = { checkPageNumberStartAtIntro: true };
  const make = (index: number, hasAnyPageField: boolean, format = 'decimal') => ({
    checks: [], details: { introParagraphIndex: 3, sections: [
      { paragraphIndex: index }, { paragraphIndex: 8, hasAnyPageField, pageNumbering: { format, start: 5 } }, { paragraphIndex: 11 },
    ] },
  });
  it('izostavlja zahvat bez polja, na krivoj granici i bez ovlasti za promjenu formata', () => {
    for (const data of [make(1, true), make(2, false), make(2, true, 'upperRoman')]) {
      expect(pageNumberingRepairableItem(data, profile)).toEqual([]);
    }
  });
  it('bez prijeloma izričito traži pristanak za dodatno rimsko numeriranje', () => {
    const result = { details: { introParagraphIndex: 3, sections: [{ paragraphIndex: 8 }] }, checks: [] };
    const [option] = introSectionRepairableItem(result, profile);
    expect(option.requiresConfirmation).toBe(true);
    expect(option.confirmationText).toContain('dodatna su mogućnost');
    expect(pageNumberingRepairableItem(result, profile)).toEqual([]);
  });

  it('uz sam početak od 1 ne mijenja ni prednje listove ni prilog', async () => {
    const [item] = pageNumberingRepairableItem(make(2, true), profile);
    expect(item.params.targets).toEqual([{ sectionIndex: 1, fmt: 'decimal', start: 1 }]);
    const split = (fmt: string, start: number) => '<w:p><w:pPr><w:sectPr><w:pgNumType w:fmt="' + fmt + '" w:start="' + start + '"/></w:sectPr></w:pPr><w:r><w:t>Kraj</w:t></w:r></w:p>';
    const front = split('upperRoman', 7);
    const input = buildDocx({ paragraphs: [{ text: 'Naslov' }, { text: '', raw: front }, { text: 'Uvod' }, ...body.slice(0, 4), { text: '', raw: split('decimal', 5) }, ...body.slice(0, 3)] });
    const { xml } = await twice(input, [item], 1);
    expect(xml).toContain(front);
    expect(xml.match(/<w:pgNumType /g)).toHaveLength(2);
    expect(xml).toContain('w:start="1"');
  });
});

describe('Novi i privremeno povučeni zahtjevi', () => {
  for (const id of ['biolos-zavrsni', 'biolos-diplomski', 'iv-zavrsni', 'iv-diplomski']) {
    it(id + ' ne nudi poravnanje iz nacrta', () => {
      expect(repairEntriesFor(id).some((e) => e.checkId === 'justify')).toBe(false);
      const all = buildRepairableItems([], composed(id), repairEntriesFor(id), { includeNonViolated: true });
      expect(all.some((e) => e.fixerId === 'alignment-fixer')).toBe(false);
      expect(all.some((e) => e.fixerId === 'font-fixer')).toBe(true);
    });
  }
  it('VSS prijedlozi ne uključuju novu provjeru numeracije ni umetanje izjave', () => {
    const profile = composed('vss-zavrsni');
    expect(profile.checkPageNumberStartAtIntro).not.toBe(true);
    expect(profile.requiredSections ?? []).not.toContainEqual(expect.objectContaining({ key: 'integrity' }));
  });
  it.each([
    ['pmf-matematika-graduate', 'line-spacing', 'line-spacing-fixer'],
    ['efzg-seminarski', 'line-spacing', 'line-spacing-fixer'],
    ['efzg-seminarski', 'font-size', 'font-fixer'],
    ['fsb-diplomski', 'margins', 'margins-fixer'],
    ['fsb-zavrsni', 'margins', 'margins-fixer'],
    ['arh-diplomski', 'paper-size', 'paper-size-fixer'],
    ['alu-diplomski', 'paper-size', 'paper-size-fixer'],
    ...['unizd-filozofija-diplomski', 'unizd-filozofija-zavrsni', 'unizd-talijanistika-diplomski'].flatMap((id) => [
      [id, 'font', 'font-fixer'], [id, 'font-size', 'font-fixer'], [id, 'line-spacing', 'line-spacing-fixer'],
    ]),
    ...['fer-zavrsni', 'fer-diplomski'].flatMap((id) => [
      [id, 'line-spacing', 'line-spacing-fixer'], [id, 'margins', 'margins-fixer'],
    ]),
  ])('%s ne nudi globalni zahvat za %s ni starom panelu', (id, dimension, fixer) => {
    const rule = id + '--' + dimension;
    expect(repairEntriesFor(id).some((entry) => entry.ruleId === rule)).toBe(false);
    const { source } = resolveRequestParams(id, rule, fixer, { left: 3 }, false);
    expect(staleFormattingRequest(id, rule, fixer, source)).toBe(true);
    expect(staleFormattingRequest(id, 'universal', fixer, 'client')).toBe(false);
    expect(staleFormattingRequest(id, rule, fixer, 'profile')).toBe(false);
  });

  it.each(['gradri-diplomski', 'gradri-zavrsni', 'geof-doktorski', 'alu-doktorski', 'vuka-sigurnost-diplomski', 'vuka-sigurnost-zavrsni', 'fer-diplomski', 'fer-zavrsni'])(
    '%s čuva granicu između nacrta i aktivnih zahvata', (id) => {
      const proposed = draftRuleEntriesFor(id).filter((entry) => entry.status === 'draft');
      expect(proposed.length).toBeGreaterThan(0);
      for (const e of proposed) {
        expect(e).toMatchObject({ verifiedBy: null, sourcePage: null, scored: false });
        expect(repairEntriesFor(id).some((item) => item.ruleId === e.ruleId)).toBe(false);
      }
    },
  );

  it('čita dopuštene raspone iz pravila i odbacuje ih kod točne zamjene', () => {
    const id = 'mvi-diplomski';
    const entry = draftRuleEntriesFor(id).find((e) => e.checkId === 'margins')!;
    const rules = compileEffectiveRules({ id, rules: {}, ruleEntries: [entry] } as never);
    expect(rules).toEqual({ margins: margin(2.5), marginsMinimum: true, marginsMaximum: 3.5 });
    const data = { definition: { id, rules }, workType: 'graduate', citationStyle: 'fpzg' };
    const exact = { margins: margin(2.8) };
    for (const profile of [
      composeAnalysisProfile({ ...data, department: { rules: exact } }),
      composeAnalysisProfile({ ...data, override: { font: 'Arial', sizePt: 12, spacing: 1.5, marginCm: 2.8 } }),
    ]) {
      expect(profile.margins).toEqual(exact.margins);
      expect(profile.marginsMinimum).toBeUndefined();
      expect(profile.marginsMaximum).toBeUndefined();
    }
    const resolved = resolveRequestParams(id, entry.ruleId, 'margins-fixer', { ...margin(2.8), maximum: 3.5 }, true);
    expect(resolved.params).toEqual(exact.margins);
  });

  it.each(['ffrz-bakalaureatski', 'ffrz-diplomski'])('%s iznimku preuzima iz službenog predloška iste razine i izvora', (id) => {
    const profile = composed(id);
    const entry = draftRuleEntriesFor(id).find((e) => e.checkId === 'margins')!;
    const { template } = selectTemplate('ffrz', profile.selection.workType);
    expect(template?.status).toBe('verified');
    expect(template?.id).toBe(entry.coverTemplateId);
    expect(template?.provenance?.status).toBe('official');
    expect(template?.provenance?.sourceIds).toContain(entry.sourceId);
    expect(profile.coverMarginsCm).toEqual(template?.marginsCm);
  });

  it('svaka ponuđena profilna vrijednost oblikovanja ima poslužiteljski cilj i uz mentora', () => {
    const fixers = new Set(['font-fixer', 'line-spacing-fixer', 'alignment-fixer', 'margins-fixer', 'paper-size-fixer']);
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const c of [...allConformanceCases(), ...departmentCases()]) {
      for (const override of [undefined, MENTOR_OVERRIDE]) {
        const profile = buildComposedProfile({ ...c, override });
        profile.selection.mentorOverride = !!override;
        const items = buildRepairableItems([], profile, repairEntriesFor(c.profileId), { includeNonViolated: true });
        for (const item of items) {
          if (!fixers.has(item.fixerId)) continue;
          const req = serverRepairRequest(item, true);
          const { source } = resolveRequestParams(c.profileId, req.ruleId, req.fixerId, req.params, req.mentorOverride);
          seen.add(source);
          if (source !== (req.mentorOverride ? 'mentor-override' : 'profile') ||
              staleFormattingRequest(c.profileId, req.ruleId, req.fixerId, source)) {
            problems.push([c.id, req.ruleId, source, override ? 'mentor' : 'profil'].join(' / '));
          }
        }
      }
    }
    expect(problems).toEqual([]);
    expect(seen).toEqual(new Set(['profile', 'mentor-override']));
  });

  it('stari zahtjev proreda ne prolazi kao slobodna vrijednost klijenta', () => {
    const stale = (id: string, mentor: boolean) => {
      const rule = id + '--line-spacing';
      const fixer = 'line-spacing-fixer';
      const { source } = resolveRequestParams(id, rule, fixer, { multiplier: 1 }, mentor);
      return staleFormattingRequest(id, rule, fixer, source);
    };
    expect(stale('simet-zavrsni', false)).toBe(true);
    expect(stale('simet-zavrsni', true)).toBe(true);
    expect(stale('ffrz-diplomski', false)).toBe(false);
    expect(stale('ffrz-diplomski', true)).toBe(false);
    expect(staleFormattingRequest('simet-zavrsni', 'universal', 'alignment-fixer', 'client')).toBe(false);
  });

  it('SIMET nema stare vrijednosti ni u ponudi svih zahvata', async () => {
    const id = 'simet-zavrsni';
    const profile = composed(id);
    expect(profile.checkSpacing).toBe(false);
    expect(profile.pageMax).toBeUndefined();
    const items = buildRepairableItems([], profile, repairEntriesFor(id), { includeNonViolated: true });
    expect(items.map((e) => e.fixerId)).toEqual(['font-fixer', 'font-fixer', 'paper-size-fixer']);
    for (const spacingLine of [240, 360]) {
      const bytes = buildDocx({ paragraphs: body.map((p) => ({ ...p, spacingLine })) });
      const result = await analyzeFixture(new File([bytes], 'prored.docx'), { profileId: id, profile });
      expect(result.checks.find((c: { id: string }) => c.id === 'format.spacing.body')?.max).toBe(0);
    }
    expect(request('ffrz-diplomski', 'line-spacing').params).toBeDefined();
  });
});

describe('Wordov sadržaj u obveznim dijelovima', () => {
  const field = (switches: string) => '<w:p><w:fldSimple w:instr=" TOC ' + switches + ' "><w:r><w:t>Uvod</w:t></w:r></w:fldSimple></w:p>';
  const content = field('\\o &quot;1-3&quot;');
  it('zaglavlje i popisi slika nisu dokaz sadržaja', () => {
    const scan = scanDocumentFields({ 'word/header1.xml': content, 'word/document.xml': field('\\c Figure') + field('\\a Tablica') });
    expect(scan).toHaveLength(3);
    expect(scan.some(isBodyContentsField)).toBe(false);
  });
  it.each(['iv-zavrsni', 'iv-diplomski', 'umas-zavrsni', 'umas-diplomski'])('%s priznaje živo polje bez natpisa i ne širi bodovanje', async (id) => {
    const profile = composed(id);
    const check = async (raw: string) => {
      const doc = buildDocx({ paragraphs: [{ text: '', raw }, ...body] });
      const result = await analyzeFixture(new File([doc], 'kazalo.docx'), { profileId: id, profile });
      const byId = (id: string) => result.checks.find((c: { id: string }) => c.id === id);
      expect(byId('toc.present')?.max ?? 0).toBe(0);
      const c = byId('structure.sections.profile');
      expect(c?.max).toBe(7);
      return c;
    };
    const absent = await check('<w:p><w:r><w:t>Sadržajna analiza</w:t></w:r></w:p>');
    const table = await check(field('\\c Slika'));
    const present = await check(content);
    expect(absent.detail).toMatch(/sadržaj/i);
    expect(table.detail).toBe(absent.detail);
    expect(present.detail).not.toMatch(/sadržaj/i);
  });
});

const recommendations = {
  'adu-snimanje-diplomski': ['font', 'justify'],
  'ffos-informatologija-seminarski': ['font', 'font-size', 'line-spacing', 'justify'],
  'ffzg-svedski-zavrsni': ['font'],
  'vnt-seminarski': ['font', 'font-size', 'line-spacing', 'justify'],
  'medri-doktorski': ['font'],
  'mefst-doktorski': ['font', 'font-size', 'line-spacing'],
  'pravos-doktorski': ['font'],
  'foozos-doktorski': ['font'],
};
const dimension: Record<string, string> = {
  font: 'format.font.dominant', 'font-size': 'format.size.body',
  'line-spacing': 'format.spacing.body', justify: 'format.justify.body',
};
function formatSample() {
  return buildDocx({
    paragraphs: body.map(p => ({ ...p, font: 'Consolas', sizePt: 17, jc: 'left', spacingLine: 480 })),
    marginsCm: margin(1),
    stylesXml: '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:style w:type="paragraph" w:styleId="Normal" w:default="1"><w:name w:val="Normal"/>' +
      '<w:pPr><w:spacing w:line="480" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr>' +
      '<w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="34"/></w:rPr></w:style></w:styles>',
  });
}

describe('DAN-6, opseg preporuka i odobrenih postupaka', () => {
  it.each(Object.entries(recommendations))('%s ne kažnjava odstupanje od preporuke', async (id, keys) => {
    const profile = composed(id);
    const input = formatSample();
    const analyze = (bytes: Uint8Array) => analyzeFixture(new File([bytes], 'uzorak.docx'), { profileId: id, profile });
    const result = await analyze(input);
    const entries = repairEntriesFor(id);
    const items = buildAllRepairableItems({ profile, entries, result, includeNonViolated: true });
    const requests = buildDefaultRepairRequests(items);
    const ids = keys.map(key => id + '--' + key);
    expect(requests.filter(r => ids.includes(r.ruleId))).toEqual([]);
    const ordinary = await applyFixers(input, requests);
    expect(ordinary.integrityFailure ?? null).toBeNull();
    const after = await analyze(ordinary.docxBytes);
    expect(after.stats.dominantFont).toBe('Consolas');
    if (keys.includes('font-size')) expect(after.stats.dominantSize).toBe('17');
    if (keys.includes('line-spacing')) expect(after.stats.dominantSpacing).toBe('2');
    if (keys.includes('justify')) expect(after.details.measurements.body.align.value).toBe('left');
    for (const key of keys) {
      expect(result.checks.find(c => c.id === dimension[key]), key).toMatchObject({
        status: 'informational', max: 0, earned: 0, scored: false,
      });
      const ruleId = id + '--' + key;
      const item = items.find(row => row.ruleId === ruleId);
      if (!item) throw new Error(ruleId);
      expect(item).toMatchObject({ recommended: true, violated: false, authority: 'faculty-recommendation' });
      const req = serverRepairRequest(item, true);
      const resolved = resolveRequestParams(id, req.ruleId, req.fixerId, req.params, false);
      expect(resolved.source).toBe('profile');
      const fixed = await twice(input, [{ ruleId, fixerId: item.fixerId, params: resolved.params }], 1);
      const chosen = await analyze(fixed.bytes);
      expect(chosen.score).toBe(result.score);
      expect(chosen.stats.dominantFont).toBe(key === 'font' ? item.params.fontName : 'Consolas');
      expect(chosen.stats.dominantSize).toBe(key === 'font-size' ? '12' : '17');
      expect(chosen.stats.dominantSpacing).toBe(key === 'line-spacing' ? '1.5' : '2');
      expect(chosen.details.measurements.body.align.value).toBe(key === 'justify' ? 'both' : 'left');
    }
  });

  it('EFZG zadržava samo jedan cilj za veličinu i prored', async () => {
    const id = 'efzg-seminarski';
    const profile = composed(id);
    const entries = repairEntriesFor(id).filter(e => e.checkId === 'font-size' || e.checkId === 'line-spacing');
    expect(entries.map(e => e.ruleId).sort()).toEqual([id + '--font-size-pravilnik-2011', id + '--line-spacing-pravilnik-2011']);
    const input = formatSample();
    const before = await analyzeFixture(new File([input], 'uzorak.docx'), { profileId: id, profile });
    const requests = buildDefaultRepairRequests(buildRepairableItems(before.checks, profile, entries)).map(r => {
      const resolved = resolveRequestParams(id, r.ruleId, r.fixerId, r.params, false);
      expect(resolved.source).toBe('profile');
      return { ...r, params: resolved.params };
    });
    expect(requests).toHaveLength(2);
    const { bytes } = await twice(input, requests, 2);
    const after = await analyzeFixture(new File([bytes], 'uzorak.docx'), { profileId: id, profile });
    expect(after.stats).toMatchObject({ dominantFont: 'Consolas', dominantSize: '12', dominantSpacing: '1.5' });
  });

  it('FFRI pedagogija primjenjuje 12 pt i četiri margine, bez zamjene pisma i proreda', async () => {
    const id = 'ffri-pedagogija-seminarski';
    const profile = composed(id);
    const input = formatSample();
    const result = await analyzeFixture(new File([input], 'prije.docx'), { profileId: id, profile });
    const items = buildAllRepairableItems({ profile, entries: repairEntriesFor(id), result });
    const requests = buildDefaultRepairRequests(items);
    expect(requests.map(r => r.ruleId).sort()).toEqual([id + '--font-size', id + '--margins']);
    const { bytes } = await twice(input, [request(id, 'font-size'), request(id, 'margins')], 2);
    const after = await analyzeFixture(new File([bytes], 'poslije.docx'), { profileId: id, profile });
    for (const key of ['format.size.body', 'page.margins']) {
      expect(result.checks.find(c => c.id === key)).toMatchObject({ status: 'fail', max: 6 });
      expect(after.checks.find(c => c.id === key)).toMatchObject({ status: 'pass', earned: 6, max: 6 });
    }
    expect(after.stats).toMatchObject({ dominantFont: 'Consolas', dominantSize: '12', dominantSpacing: '2' });
    expect(after.score).toBeGreaterThan(result.score);
    expect(buildDefaultRepairRequests(buildAllRepairableItems({ profile, entries: repairEntriesFor(id), result: after }))).toEqual([]);
  });
});

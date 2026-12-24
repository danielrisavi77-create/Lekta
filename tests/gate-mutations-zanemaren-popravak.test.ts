// @vitest-environment node
/**
 * MUTACIJE: predodabir zanemarenog zahvata i prikaz ocjene bez sluzbenih pravila.
 *
 * Svako mjesto koje bira zadani odabir mutira se ZASEBNO, jer je kvar i nastao tako sto su cetiri
 * mjesta donosila istu odluku. Ispitanik je stvarna funkcija iz mutirane kopije izvora.
 */
import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import * as registar from '../src/ui/results/ignored-repair';
import * as plan from '../src/ui/results/repair-plan';
import * as veza from '../src/ui/repair-workflow-binding';
import * as panel from '../src/ui/repair-panel';
import * as live from '../src/ui/result-live/result-live-model';
import * as ocjena from '../src/ui/official-score';
import { once, withMutants } from './helpers/source-mutant';

// Node okruzenje jer happy-dom ne ucitava mutanta izvan repozitorija; DOM se zato daje rucno.
const prozor = new Window();
Object.assign(globalThis, { window: prozor, document: prozor.document, Event: prozor.Event, HTMLElement: prozor.HTMLElement, HTMLInputElement: prozor.HTMLInputElement });

const M = 'Margine';
const F = 'Font';
const nalaz = (k: string, status: string) => ({ id: k, title: k, matchKeys: [k], status, capabilities: { repair: true }, explanation: '' }) as never;
const stavka = (ruleId: string, matchKeys: string[]) => ({ ruleId, label: ruleId, violated: true, matchKeys, fixerId: 'margins-fixer', params: {} }) as never;

function registarProblems(m: typeof registar): string[] {
  const out: string[] = [];
  if (!m.zahvatZanemaren(stavka('m', [M]), [nalaz(M, 'ignored')])) out.push('zanemaren nije prepoznat');
  if (m.zahvatZanemaren(stavka('m', [M, F]), [nalaz(M, 'ignored'), nalaz(F, 'open')])) out.push('otvoren nalaz ispusten');
  if (m.zahvatZanemaren(stavka('m', []), [nalaz(M, 'ignored')])) out.push('zahvat bez nalaza zanemaren');
  return out;
}
function planProblems(m: typeof plan): string[] {
  const p = m.buildRepairPlan([stavka('m', [M]), stavka('f', [F])], [nalaz(M, 'ignored'), nalaz(F, 'open')], true);
  return m.defaultPlanSelection(p).join() === 'f' ? [] : ['plan'];
}
const COPY = { recommended: () => '', extra: () => '', order: 'recommended-first' } as never;
function vezaProblems(m: typeof veza): string[] {
  const out: string[] = [];
  const spoji = (items: never[]) => m.bindRepairWorkflow<string[]>({
    items, listEl: panel.buildRepairItemList(items, COPY), sessionToken: 's', run: async (x) => x, verify: async () => ({ ok: true }),
  });
  const prije = [stavka('m', [M]), stavka('f', [F])];
  registar.syncIgnoredRepairs(prije, [nalaz(M, 'ignored'), nalaz(F, 'open')]);
  const a = spoji(prije);
  if ([...a.getState().selection].join() !== 'f') out.push('pocetni odabir');
  a.dispose();
  const kasnije = [stavka('m', [M]), stavka('f', [F])];
  const b = spoji(kasnije);
  registar.syncIgnoredRepairs(kasnije, [nalaz(M, 'ignored'), nalaz(F, 'open')]);
  if ([...b.getState().selection].join() !== 'f') out.push('kasno zanemareno');
  b.applySelection(['m', 'f']);
  registar.syncIgnoredRepairs(kasnije, [nalaz(M, 'ignored'), nalaz(F, 'open')]);
  if (!b.getState().selection.has('m')) out.push('izricit odabir pregazen');
  b.applySelection(['f']);
  registar.syncIgnoredRepairs(kasnije, [nalaz(M, 'open'), nalaz(F, 'open')]);
  if (!b.getState().selection.has('m')) out.push('ponistavanje ne vraca');
  b.dispose();
  return out;
}
function panelProblems(m: typeof panel): string[] {
  const items = [stavka('m', [M]), stavka('f', [F])];
  registar.syncIgnoredRepairs(items, [nalaz(M, 'ignored'), nalaz(F, 'open')]);
  const l = m.buildRepairItemList(items, COPY);
  return [...l.querySelectorAll<HTMLInputElement>('input')].map((c) => c.checked).join() === 'false,true' ? [] : ['lista'];
}
function liveProblems(m: typeof live): string[] {
  return [...m.bezZanemarenih(new Set(['m', 'f']), new Set(['m']))].join() === 'f' ? [] : ['ladica'];
}
function ocjenaProblems(m: typeof ocjena): string[] {
  const out: string[] = [];
  if (m.ocjenaZaPrikaz(100, 'fer-diplomski') !== null) out.push('E ima ocjenu');
  if (m.ocjenaZaPrikaz(100, 'fpzg-zavrsni') !== 100 && m.imaSluzbenaPravila('fpzg-zavrsni')) out.push('sluzbeni profil bez ocjene');
  if (m.ocjenaZaPrikaz(100, null) !== 100) out.push('nepoznat profil bez ocjene');
  if (m.ocjenaZapisa([], { score: 100 }) !== null) out.push('zapis bez profila ima ocjenu');
  if ((m.ocjenaZaIzvoz({ score: 100 }, { details: { profileDefinitionId: 'fer-diplomski' } }) as { score: unknown }).score !== null) out.push('E ima ocjenu u izvozu');
  const opca = { score: 77, settings: { rulesUnavailable: true }, details: { profileDefinitionId: null } };
  if (m.sluzbenaOcjena(opca) !== null) out.push('opca provjera se dijeli');
  const fpzg = { unit: 'u', program: 'p', workType: 'final' };
  const reg = [{ id: 'fpzg-zavrsni', unitId: 'u', programs: ['p'], workTypes: ['final'] }] as never;
  if (m.ocjenaZapisa(reg, { score: 77, selectionIds: fpzg }) !== 77) out.push('stari zapis bez ocjene');
  if (m.ocjenaZapisa(reg, { score: 77, opcaProvjera: true, selectionIds: fpzg }) !== null) out.push('opca provjera u povijesti');
  return out;
}

type Red = readonly [string, (m: never) => string[], string, string, string[]];
const REG = 'src/ui/results/ignored-repair.ts';
const VEZA = 'src/ui/repair-workflow-binding.ts';
const REDCI: Red[] = [
  [REG, registarProblems as never, "f.status === 'ignored'", 'false', ['zanemaren nije prepoznat']],
  [REG, registarProblems as never, 'vlastiti.every(', 'vlastiti.some(', ['otvoren nalaz ispusten']],
  [REG, registarProblems as never, 'vlastiti.length > 0 && ', '', ['zahvat bez nalaza zanemaren']],
  ['src/ui/results/repair-plan.ts', planProblems as never, '(s.zanemareno ? odluka : sigurni)', 'sigurni', ['plan']],
  ['src/ui/repair-panel.ts', panelProblems as never, ' && !isIgnoredRepair(item)', '', ['lista']],
  [VEZA, vezaProblems as never, 'selectedByDefault(i) && !isIgnoredRepair(i)', 'selectedByDefault(i)', ['pocetni odabir']],
  [VEZA, vezaProblems as never, 'onIgnoredRepairsChanged(uskladiZanemarene)', 'onIgnoredRepairsChanged(() => {})', ['kasno zanemareno', 'ponistavanje ne vraca']],
  [VEZA, vezaProblems as never, 'if (zanemaren === zanemareniOdabir.has(id)) continue;', 'if (!zanemaren && !zanemareniOdabir.has(id)) continue;', ['izricit odabir pregazen']],
  ['src/ui/result-live/result-live-model.ts', liveProblems as never, '!zanemareni.has(id)', 'true', ['ladica']],
  ['src/ui/official-score.ts', ocjenaProblems as never, "?.claim !== 'E'", "?.claim !== 'X'", ['E ima ocjenu', 'E ima ocjenu u izvozu']],
  ['src/ui/official-score.ts', ocjenaProblems as never, 'id === null || x.opcaProvjera ? null', 'x.opcaProvjera ? null', ['zapis bez profila ima ocjenu']],
  ['src/ui/official-score.ts', ocjenaProblems as never, 'return razlog ? Object', 'return false ? Object', ['E ima ocjenu u izvozu']],
  ['src/ui/official-score.ts', ocjenaProblems as never, 'r?.settings?.rulesUnavailable ?', 'false ?', ['opca provjera se dijeli']],
  ['src/ui/official-score.ts', ocjenaProblems as never, 'id === null || x.opcaProvjera ?', 'id === null ?', ['opca provjera u povijesti']],
  ['src/ui/official-score.ts', ocjenaProblems as never, "?.claim !== 'E'", "?.claim === 'A'", ['nepoznat profil bez ocjene', 'stari zapis bez ocjene']],
];

describe('zanemaren popravak i ocjena bez pravila: gardovi grizu', () => {
  it('BASELINE: stvarni izvori su cisti', () => {
    expect([registarProblems(registar), planProblems(plan), vezaProblems(veza), panelProblems(panel), liveProblems(live), ocjenaProblems(ocjena)].flat()).toEqual([]);
  });
  it.each(REDCI)('MUTACIJA %s', async (rel, problemi, from, to, ocekivano) => {
    const uz = (zamjena: string) => withMutants([{ relative: rel, mutate: (src) => once(src, from, zamjena) }], problemi as (m: unknown) => string[]);
    expect(await uz(from)).toEqual([]);
    expect(await uz(to)).toEqual(ocekivano);
  });
});

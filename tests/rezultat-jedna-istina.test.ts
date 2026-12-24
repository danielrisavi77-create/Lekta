/**
 * REZULTAT NE SMIJE SAM SEBI PROTURJECITI.
 *
 * Vrh ekrana (sazetak, gumb, ograda) i stol ("Lekta ovo popravlja sama") govore o istom: koje
 * otvorene nalaze popravak rjesava bez ijedne korisnikove odluke. Do sada je vrh citao trijazu
 * (`details.triage.counts.auto`), a stol ponudjene stavke, pa je isti rad istodobno imao
 * "Automatski popravci nalaza nisu potvrdjeni" i "U planu" uz prvi nalaz. Mjeri se nad stvarnim
 * radom: sto se tvrdi, popravak i ponovna analiza moraju doista rijesiti.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { ensureRepairMapHeavy, repairEntriesFor } from '../src/profiles/profile-runtime-maps';
import { buildDefaultRepairRequests } from '../src/repair/default-selection';
import { applyFixers } from '../src/repair/apply-fixers';
import { buildAllRepairableItems, splitSeparateConsentItems } from '../src/ui/repair-item-assembly';
import { topFindings, type FindingSessionState } from '../src/ui/finding-view-model';
import { hasRepairTarget } from '../src/ui/results/repair-offer';
import { buildRepairOutlook } from '../src/ui/results/repair-outlook';
import { buildVisualResultModel, type VisualFindingModel } from '../src/ui/results/visual-result-model';
import { renderResultsCockpit } from '../src/ui/results/results-cockpit';
import { deskItems } from '../src/ui/results/desk-model';
import { ulogaNalaza, zahvatiPlana } from '../src/ui/result-live/result-live-model';
import { buildFindingViewModels, findingCardHtml } from '../src/ui/finding-view-model';
import { decisionHtml } from '../src/ui/results/priority-findings';
import { razinaNalaza } from '../src/ui/results/finding-level';

const PROFIL = 'fpzg-novinarstvo-diplomski';
const SADRZAJ = 'Nije pronađen sadržaj';

let r: any;
let ponuda: any[];
let glavne: any[];
let poslije: any;

beforeAll(async () => {
  await ensureRepairMapHeavy();
  const bytes = new Uint8Array(readFileSync('tests/fixtures/docx/fer-diplomski-prazni-odlomci.docx'));
  const analiziraj = (b: Uint8Array) => analyzeFixture(new File([b as BlobPart], 'rad.docx'), { profileId: PROFIL });
  r = await analiziraj(bytes);
  const entries = repairEntriesFor(PROFIL);
  const profile = { ...resolveProfile(PROFIL), ruleEntries: entries };
  const sve = buildAllRepairableItems({ result: r, profile, entries, titleTemplate: null, includeNonViolated: true }).filter(hasRepairTarget);
  const { items, textItems } = splitSeparateConsentItems(sve);
  glavne = items;
  ponuda = [...items, ...textItems];
  const popravljen = await applyFixers(bytes, buildDefaultRepairRequests(glavne));
  expect(popravljen.integrityFailure ?? null).toBeNull();
  poslije = await analiziraj(popravljen.docxBytes);
}, 60_000);

afterEach(() => { document.body.innerHTML = ''; });

const model = (items: any[] = ponuda, states = new Map<string, FindingSessionState>()) =>
  buildVisualResultModel({ ...r, capabilities: { preview: true, repair: true } }, { repairItems: items, states });

/** Nalazi uz koje stol kaze "Lekta ovo popravlja sama". */
function sami(nalazi: readonly VisualFindingModel[], items: any[] = ponuda): string[] {
  const zahvati = zahvatiPlana(items, true);
  return nalazi.filter((f) => {
    const u = ulogaNalaza(f, zahvati);
    return f.status !== 'ignored' && u.kind === 'zahvat' && zahvati.some((z) => z.vrsta === 'siguran' && u.ruleIds.includes(z.ruleId));
  }).map((f) => f.title);
}

function crtaj(m = model(), items: any[] = ponuda) {
  const mount = document.createElement('section');
  document.body.append(mount);
  renderResultsCockpit(mount, m, {
    repairAvailable: true,
    repairOutlook: buildRepairOutlook(r.checks, r.score, buildDefaultRepairRequests(items).length),
    desk: { items: deskItems(topFindings(m.findings.document, 99) as VisualFindingModel[], []), planItems: items, mountDocument: async () => null },
  });
  return mount;
}

describe('vrh rezultata i stol broje isti skup', () => {
  it('popravak doista rjesava ono sto stol naziva "sama"', () => {
    expect(sami(model().findings.document)).toEqual([SADRZAJ]);
    expect(r.issues.map((i: any) => i.title)).toContain(SADRZAJ);
    expect(poslije.issues.map((i: any) => i.title)).not.toContain(SADRZAJ);
  });

  it('vrh tvrdi isto: broj, gumb i bez recenice da nema potvrdjenih popravaka', () => {
    const m = model();
    expect(m.signals.automaticFixes).toBe(sami(m.findings.document).length);
    const mount = crtaj(m);
    expect(mount.querySelector('.fsum-auto')?.textContent).toBe('od toga 1 mogu popraviti automatski');
    expect(mount.textContent).not.toContain('Automatski popravci nalaza nisu potvrđeni');
    expect(mount.textContent).not.toContain('Nema potvrđenih automatskih popravaka');
    expect(mount.querySelector('[data-cockpit-primary]')?.textContent).toContain('Napravi plan popravka');
  });

  it('strop koji ne racuna na zahvat sadrzaja se ne ispisuje, a ocjena stvarno raste', () => {
    expect(poslije.score).toBeGreaterThan(r.score);
    expect(crtaj().querySelector('.fsum-auto')?.textContent).not.toContain('najviše');
  });

  it('zanemaren nalaz se i dalje oduzima', () => {
    const id = model().findings.document.find((f) => f.title === SADRZAJ)!.id;
    const m = model(ponuda, new Map([[id, { status: 'ignored', ignoredReason: 'razlog' } as FindingSessionState]]));
    expect(sami(m.findings.document)).toEqual([]);
    expect(m.signals.automaticFixes).toBe(0);
  });

  it('bez ponudjene stavke vrh ne obecava nista, ma sto trijaza tvrdila', () => {
    const lazna = { ...r, details: { ...r.details, triage: { ...r.details.triage, counts: { auto: 3, assisted: 0, manual: 0, total: 3 } } } };
    const m = buildVisualResultModel({ ...lazna, capabilities: { preview: true, repair: true } }, { repairItems: [] });
    expect(m.signals.automaticFixes).toBe(0);
  });
});

describe('"Pregledaj nalaze" i plosnati popis govore isto sto i stol', () => {
  const klik = (mount: HTMLElement) => mount.querySelector<HTMLButtonElement>('[data-cockpit-action="open-findings"]')!.click();

  it('uz stol vodi na stol, a ne na drugi popis', () => {
    const radnje: string[] = [];
    const mount = document.createElement('section');
    document.body.append(mount);
    const m = model();
    renderResultsCockpit(mount, m, {
      repairAvailable: true,
      onAction: (a) => radnje.push(a.kind),
      desk: { items: deskItems(topFindings(m.findings.document, 99) as VisualFindingModel[], []), planItems: ponuda, mountDocument: async () => null },
    });
    const doskocio: Element[] = [];
    const izvorno = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) { doskocio.push(this); };
    try { klik(mount); } finally { Element.prototype.scrollIntoView = izvorno; }
    expect(radnje).toEqual([]);
    expect(doskocio).toEqual([mount.querySelector('.cockpit-priority--stol')]);
    expect(mount.querySelector('.cockpit-priority--stol')!.contains(document.activeElement)).toBe(true);
  });

  it('bez stola ostaje put na plosnati popis', () => {
    const radnje: string[] = [];
    const mount = document.createElement('section');
    renderResultsCockpit(mount, model(), { repairAvailable: true, onAction: (a) => radnje.push(a.kind) });
    klik(mount);
    expect(radnje).toEqual(['open-findings']);
  });

  const dom = (html: string): HTMLElement => Object.assign(document.createElement('div'), { innerHTML: html });
  const natpis = (html: string): string => dom(html).querySelector('.finding-priority')!.textContent!;

  it.each([true, false])('razina na plosnatom popisu je ona sa stola (autoritativno=%s)', (autoritativno) => {
    const nalazi = buildFindingViewModels(r);
    for (const severity of ['error', 'warning', 'info'] as const) {
      const f = { ...nalazi[0], severity, authoritative: autoritativno };
      expect(natpis(findingCardHtml(f, false))).toBe(razinaNalaza(severity, autoritativno).natpis);
    }
  });

  it('bez podatka o autoritetu nista ne "blokira predaju"', () => {
    const f = { ...buildFindingViewModels(r)[0], severity: 'error' as const, authoritative: undefined };
    expect(natpis(findingCardHtml(f, false))).toBe('Provjeri prije predaje');
  });

  it('autoritet dolazi iz samog rezultata, pa ga pozivatelj ne mora nositi', () => {
    const uz = (profileStatus: string, ruleAuthority: string) =>
      buildFindingViewModels({ ...r, profileStatus, details: { ...r.details, ruleAuthority } })[0].authoritative;
    expect(uz('verified', 'official')).toBe(true);
    expect(uz('research', 'official')).toBe(false);
    expect(uz('verified', 'generic')).toBe(false);
  });

  it('rucna potvrda ima jedan naziv na stolu i na popisu', () => {
    const f = { ...buildFindingViewModels(r)[0], status: 'open' as const, autoRepairable: false };
    const gumb = (html: string) => dom(html).querySelector('[data-finding-confirm]')!.textContent;
    expect(gumb(findingCardHtml(f, false))).toBe(gumb(decisionHtml(model().findings.document[0])));
  });
});

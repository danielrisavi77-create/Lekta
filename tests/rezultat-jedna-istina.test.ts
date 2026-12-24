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

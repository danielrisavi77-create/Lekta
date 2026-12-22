/**
 * ZANEMAREN NALAZ NE IDE NA POPRAVAK SAM OD SEBE.
 *
 * "Zanemari uz razlog" je odluka da se nesto NE mijenja, a do sada su sva cetiri mjesta koja biraju
 * zadani odabir (plan Z8, plan Z34, lista panela, kontroler toka) gledala samo je li pravilo
 * prekrseno. Dokazuje se cijeli lanac kroz stvarni kokpit: zanemareno prije plana, zanemareno
 * nakon sto je plan slozen, ponisteno zanemarivanje i izricito ukljucivanje.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildVisualResultModel } from '../src/ui/results/visual-result-model';
import { renderResultsCockpit, type ResultsCockpitAction } from '../src/ui/results/results-cockpit';
import { deskItems } from '../src/ui/results/desk-model';
import { topFindings, type FindingSessionState } from '../src/ui/finding-view-model';
import { bindRepairWorkflow, type RepairWorkflowBinding } from '../src/ui/repair-workflow-binding';
import { buildRepairItemList, type RepairableItem } from '../src/ui/repair-panel';
import { pocetniOdabir, zahvatiPlana } from '../src/ui/result-live/result-live-model';

const MARGINA = 'Desna margina odstupa od profila';
const FONT = 'Font osnovnog teksta';

function rezultat() {
  return {
    score: 80, scoredChecks: 9, profile: 'Izmisljeni profil', profileStatus: 'verified', file: { name: 'rad.docx' },
    capabilities: { preview: true, repair: true },
    issues: [
      { severity: 'error', category: 'formatting', title: MARGINA, detail: 'Izmjereno 2,0 cm, očekivano 2,5 cm.', where: 'Postavke stranice' },
      { severity: 'warning', category: 'formatting', title: FONT, detail: 'Izmjereno Arial.', where: 'Cijeli dokument' },
    ],
    checks: [], categories: {}, details: { ruleAuthority: 'official-source' },
  } as never;
}
const stavke = (): RepairableItem[] => [
  { ruleId: 'margine', label: 'Margine', violated: true, matchKeys: [MARGINA], fixerId: 'margins-fixer', params: { right: 2.5 } },
  { ruleId: 'font', label: 'Font', violated: true, matchKeys: [FONT], fixerId: 'font-fixer', params: { font: 'Calibri' } },
] as unknown as RepairableItem[];

const COPY = { recommended: () => 'Preporuke', extra: () => 'Ostalo', order: 'recommended-first' } as never;

class Ekran {
  readonly items = stavke();
  readonly states = new Map<string, FindingSessionState>();
  readonly mount = document.createElement('section');
  readonly akcije: ResultsCockpitAction[] = [];
  veza!: RepairWorkflowBinding<string[]>;
  list!: HTMLElement;
  constructor(readonly live: boolean) { document.body.append(this.mount); }
  id(naslov: string): string { return buildVisualResultModel(rezultat()).findings.document.find((f) => f.title === naslov)!.id; }
  zanemari(naslov: string): void { this.states.set(this.id(naslov), { status: 'ignored', ignoredReason: 'Mentor je odobrio.' }); }
  vrati(naslov: string): void { this.states.delete(this.id(naslov)); }
  crtaj(): void {
    const model = buildVisualResultModel(rezultat(), { states: this.states, repairItems: this.items as never });
    const items = deskItems(topFindings(model.findings.document, model.findings.document.length) as typeof model.findings.document, []);
    renderResultsCockpit(this.mount, model, {
      repairAvailable: true,
      onAction: (a) => this.akcije.push(a),
      ...(items.length ? { desk: {
        items, planItems: this.items, mountDocument: async () => null,
        ...(this.live ? { live: { preview: null, storedPages: null, analysisKey: 'k' } } : {}),
      } } : {}),
    });
  }
  panel(): void {
    this.list = buildRepairItemList(this.items, COPY);
    document.body.append(this.list);
    this.veza = bindRepairWorkflow<string[]>({ items: this.items, listEl: this.list, sessionToken: 's', run: async (x) => x, verify: async () => ({ ok: true }) });
  }
  salje(): string[] { return this.veza.selectedItems(this.items).map((i) => i.ruleId); }
  kucice(): string[] { return [...this.list.querySelectorAll<HTMLInputElement>('input:checked')].map((c) => this.items[Number(c.dataset.idx)].ruleId); }
}

afterEach(() => { document.body.innerHTML = ''; });

describe('zanemaren nalaz nije predodabran', () => {
  it('KONTROLA: bez zanemarivanja oba zahvata idu na popravak', () => {
    const e = new Ekran(false); e.crtaj(); e.panel();
    expect(e.salje()).toEqual(['margine', 'font']);
    expect(e.kucice()).toEqual(['margine', 'font']);
  });

  it('zanemareno PRIJE gradnje panela: ni lista ni kontroler ga ne biraju', () => {
    const e = new Ekran(false); e.zanemari(MARGINA); e.crtaj(); e.panel();
    expect(e.kucice()).toEqual(['font']);
    expect(e.salje()).toEqual(['font']);
  });

  it('zanemareno NAKON sto je plan slozen: zahvat izlazi iz odabira, ponistavanje ga vraca', () => {
    const e = new Ekran(false); e.crtaj(); e.panel();
    e.zanemari(MARGINA); e.crtaj();
    expect(e.salje()).toEqual(['font']);
    expect(e.kucice()).toEqual(['font']);
    e.vrati(MARGINA); e.crtaj();
    expect(e.salje()).toEqual(['margine', 'font']);
  });

  it('zanemareni zahvat koji je korisnik vec bio ISKLJUCIO ostaje iskljucen i nakon ponistavanja', () => {
    const e = new Ekran(false); e.crtaj(); e.panel();
    e.veza.applySelection(['font']);
    e.zanemari(MARGINA); e.crtaj(); e.vrati(MARGINA); e.crtaj();
    expect(e.salje()).toEqual(['font']);
  });

  it('izricito ukljucivanje zanemarenog prezivi daljnja crtanja', () => {
    const e = new Ekran(false); e.crtaj(); e.panel();
    e.zanemari(MARGINA); e.crtaj();
    e.veza.applySelection(['margine', 'font']);
    e.crtaj(); e.crtaj();
    expect(e.salje()).toEqual(['margine', 'font']);
  });

  it('i kad su SVI nalazi zanemareni (bez stola), nista nije odabrano', () => {
    const e = new Ekran(false); e.crtaj(); e.panel();
    e.zanemari(MARGINA); e.zanemari(FONT); e.crtaj();
    expect(e.salje()).toEqual([]);
  });

  it('tijekom izvrsenja odabir ostaje zamrznut, a zanemarivanje se primijeni pri sljedecem crtanju', async () => {
    const e = new Ekran(false); e.crtaj();
    e.list = buildRepairItemList(e.items, COPY); document.body.append(e.list);
    let gotovo: (v: string[]) => void = () => {};
    e.veza = bindRepairWorkflow<string[]>({
      items: e.items, listEl: e.list, sessionToken: 's', run: () => new Promise((r) => { gotovo = r; }), verify: async () => ({ ok: true }),
    });
    const p = e.veza.controller.start();
    e.zanemari(MARGINA); e.crtaj();
    expect(e.veza.getState().selection.has('margine'), 'odabir je zamrznut dok posao traje').toBe(true);
    gotovo([]); await p;
    e.crtaj();
    expect(e.salje()).toEqual(['font']);
  });

  it('zahvat koji pokriva i OTVOREN nalaz ostaje odabran', () => {
    const e = new Ekran(false);
    (e.items[0] as { matchKeys: string[] }).matchKeys = [MARGINA, FONT];
    e.zanemari(MARGINA); e.crtaj(); e.panel();
    expect(e.salje()).toEqual(['margine', 'font']);
  });

  it('stol Z8: plan ga nudi pod odlukom s razlogom, neoznacen, i ne salje ga', () => {
    const e = new Ekran(false); e.zanemari(MARGINA); e.crtaj();
    e.mount.querySelector<HTMLElement>('[data-desk-plan-open]')!.click();
    const cb = e.mount.querySelector<HTMLInputElement>('[data-repair-plan-item="margine"]')!;
    expect(cb.checked).toBe(false);
    expect(cb.closest('li')!.textContent).toContain('zanemaren');
    e.mount.querySelector<HTMLElement>('[data-repair-plan-go]')!.click();
    expect(e.akcije.at(-1)).toMatchObject({ kind: 'repair-safe', ruleIds: ['font'] });
  });

  it('primarni gumb ne nosi zanemaren nalaz kao metu popravka', () => {
    const e = new Ekran(false); e.zanemari(MARGINA); e.crtaj();
    expect(e.mount.querySelector<HTMLElement>('[data-cockpit-primary]')!.dataset.findingId).toBe(e.id(FONT));
  });
});

describe('zanemaren nalaz u stolu Z34', () => {
  const spreman = (e: Ekran) => vi.waitFor(() => expect(e.mount.dataset.rlReady).toBe('true'));
  const posalji = (e: Ekran): unknown => {
    document.querySelector<HTMLElement>('[data-rl-plan-go]')!.click();
    return (e.akcije.at(-1) as { ruleIds?: string[] }).ruleIds;
  };

  it('zadani plan ga ne ukljucuje', () => {
    expect([...pocetniOdabir(zahvatiPlana(stavke(), true))]).toEqual(['margine', 'font']);
  });

  it('ladica: zanemareno prije montaze, kasno zanemareno i ponisteno', async () => {
    const e = new Ekran(true); e.zanemari(MARGINA); e.crtaj(); await spreman(e);
    expect(posalji(e)).toEqual(['font']);
    e.vrati(MARGINA); e.crtaj(); await spreman(e);
    expect((posalji(e) as string[]).sort()).toEqual(['font', 'margine']);
    e.zanemari(FONT); e.crtaj(); await spreman(e);
    expect(posalji(e)).toEqual(['margine']);
  });

  it('i nakon rucne promjene plana kasno zanemaren zahvat izlazi, a ponistavanje ga vraca', async () => {
    const e = new Ekran(true); e.crtaj(); await spreman(e);
    // Rucna promjena: iskljuci pa ukljuci prvi zahvat, pa odabir vise nije zadani nego korisnikov.
    e.mount.querySelector<HTMLElement>('[data-rl-toggle]')!.click();
    e.mount.querySelector<HTMLElement>('[data-rl-toggle]')!.click();
    e.zanemari(MARGINA); e.crtaj(); await spreman(e);
    expect(posalji(e)).toEqual(['font']);
    e.vrati(MARGINA); e.crtaj(); await spreman(e);
    expect((posalji(e) as string[]).sort()).toEqual(['font', 'margine']);
  });
});

describe('zanemareni nalazi ostaju vidljivi u kokpitu', () => {
  it.each([false, true])('popis nosi razlog i povratak (Z34: %s)', async (live) => {
    const e = new Ekran(live); e.zanemari(MARGINA); e.crtaj();
    if (live) await vi.waitFor(() => expect(e.mount.dataset.rlReady).toBe('true'));
    const popis = e.mount.querySelector<HTMLElement>('[data-cockpit-ignored]')!;
    expect(popis.textContent).toContain('Zanemareni nalazi (1)');
    expect(popis.textContent).toContain(MARGINA);
    expect(popis.textContent).toContain('Mentor je odobrio.');
    expect(popis.textContent).toContain('nije riješen');
    e.akcije.length = 0;
    popis.querySelector<HTMLElement>('[data-finding-reopen]')!.click();
    expect(e.akcije).toEqual([{ kind: 'reopen', findingId: e.id(MARGINA) }]);
  });

  it('bez zanemarenih nema popisa', () => {
    const e = new Ekran(false); e.crtaj();
    expect(e.mount.querySelector('[data-cockpit-ignored]')).toBeNull();
  });
});

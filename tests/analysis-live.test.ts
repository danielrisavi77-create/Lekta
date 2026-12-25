/**
 * ANALIZA UZIVO (ALIGNMENT Z33): model, prikaz i gardovi.
 *
 * Ono sto se ovdje dokazuje je ISTINITOST, ne izgled: dok analiza traje ekran pokazuje samo ono sto
 * motor tada zna (prag faze), a kad rezultat stigne ekran rezultata preuzima odmah, bez ijednog
 * cekanja (vlasnik 2026-12-24, F31). Izgled, tok i rok od 300 ms u pregledniku mjeri
 * `tests/ux/analysis-live.spec.ts`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { doneText, readingFrame } from '../src/ui/analysis-live/analysis-live-model';
import { mountAnalysisLive } from '../src/ui/analysis-live/analysis-live';
import { SCAN_PHASES } from '../src/ui/progress-scan';
import { copyProblems, liveBoundaryProblems, motionCssProblems } from './helpers/analysis-live-guard';

const read = (rel: string): string => readFileSync(resolve(__dirname, '..', rel), 'utf8').replace(/\r/g, '');

const ROW_ORDER = ['font', 'margine', 'prored', 'uvlaka', 'brojevi', 'naslovi', 'citati', 'opseg'];

function check(category: string, title: string, status: string, earned: number, max: number, detail: string, issue: unknown = null) {
  return { category, title, status, earned, max, detail, issue, scored: max > 0 };
}
function issue(severity: string, category: string, title: string, where = 'Dokument') {
  return { severity, category, title, detail: 'Opis.', where };
}

/** Generator: rezultat sa SEDAM otvorenih nalaza u sest redaka (vise od sest mjesta) i jednim ogranicenjem. */
function sampleResult() {
  const iFont = issue('warning', 'formatting', 'Font nije po pravilniku');
  const iMarg = issue('warning', 'formatting', 'Lijeva margina je preuska');
  const iPror = issue('warning', 'formatting', 'Prored je jednostruk');
  const iBroj = issue('error', 'structure', 'Stranice nisu numerirane');
  const iNasl = issue('warning', 'structure', 'Naslov 2.3 nije u sadržaju');
  const iCit = issue('error', 'citations', '(Novak, 2022) nema zapis u literaturi');
  const iDat = issue('warning', 'citations', 'Tri mrežna izvora nemaju datum pristupa');
  const checks = [
    check('formatting', 'Dominantni font', 'warn', 4, 8, 'Calibri 11 pt', iFont),
    check('formatting', 'Margine dokumenta', 'warn', 4, 6, 'Lijeva margina: 2,0 cm', iMarg),
    check('formatting', 'Prored osnovnog teksta', 'warn', 3, 6, '1,0', iPror),
    check('formatting', 'Poravnanje osnovnog teksta', 'pass', 4, 4, 'Obostrano'),
    check('structure', 'Brojevi stranica', 'fail', 0, 4, 'PAGE polje nije pronađeno', iBroj),
    check('structure', 'Naslovi dokumenta ↔ sadržaj', 'warn', 2, 4, '1 naslov izvan sadržaja', iNasl),
    check('citations', 'Citirano → literatura', 'fail', 3, 10, '1 citatnica bez podudaranja', iCit),
    check('citations', 'Datumi pristupa mrežnim izvorima', 'warn', 3, 5, '3 izvora bez datuma', iDat),
    check('structure', 'Profilni opseg riječi', 'pass', 5, 5, '11.240 riječi'),
  ];
  const earned = checks.reduce((s, c) => s + c.earned, 0);
  const max = checks.reduce((s, c) => s + c.max, 0);
  return {
    file: { name: 'rad.docx', size: 1 },
    profile: 'FPZG · Politologija · Diplomski',
    profileStatus: 'verified',
    score: Math.round((earned / max) * 100),
    checks,
    issues: [iFont, iMarg, iPror, iBroj, iNasl, iCit, iDat, issue('info', 'structure', 'Profil nije potpun', 'Odabrani profil')],
    stats: { words: 11240, storedPages: 41, references: 38 },
    preview: { paragraphs: [{ index: 0, text: '2. Teorijski okvir', headingLevel: 1 }, { index: 1, text: 'Prvi odlomak rada.' }] },
    details: { ruleAuthority: 'official-source', sources: [{ title: 'Pravilnik o diplomskom radu', url: 'https://example.org' }], triage: { counts: { auto: 3 } } },
  };
}

describe('Z33 model: dok analiza traje ne izmislja nista', () => {
  it('nema nalaza, brojki, ocjene ni presude; ✓ i ✗ ne postoje', () => {
    for (const pct of [0, 8, 35, 52, 68, 96, 100]) {
      const f = readingFrame(pct);
      expect(Object.keys(f).sort()).toEqual(['rows', 'statusLine']);
      expect(f.rows.some((r) => r.icon !== '○' && r.icon !== '●')).toBe(false);
      expect(f.statusLine).toBe('PROVJERA 0 / 8');
    }
    expect(readingFrame(0).rows.every((r) => r.icon === '○')).toBe(true);
    expect(readingFrame(35).rows.map((r) => r.icon)).toEqual(['●', '●', '●', '●', '○', '○', '○', '○']);
    expect(readingFrame(52).rows.map((r) => r.icon)).toEqual(['●', '●', '●', '●', '●', '●', '○', '●']);
  });

  it('pragovi redaka su stvarni pragovi faza motora', () => {
    const pragovi = SCAN_PHASES.map((p) => p.pct);
    for (const pct of [35, 52, 68]) expect(pragovi).toContain(pct);
  });

  it('tijelo obavijesti cita ocjenu i broj nalaza iz rezultata', () => {
    expect(doneText(sampleResult())).toBe(`Provjera je gotova: ocjena ${sampleResult().score}, 7 nalaza.`);
    expect(doneText({ file: { name: 'x.docx' }, checks: [], issues: [] })).toBe('Provjera je gotova: 0 nalaza.');
  });
});

describe('Z33 prikaz', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function view(): HTMLElement {
    document.body.innerHTML = '<div id="progressView" role="status" aria-live="polite"><p class="pv-file">rad.docx</p><h3>Provjeravam rad</h3><p class="sr-only" id="progressMessage">Gotovo</p><p class="pv-local">x</p></div>';
    return document.getElementById('progressView')!;
  }

  it('ekran nosi profil i retke, a ne nosi ocjenu, nalaze, presudu ni gumbe otkrivanja', () => {
    const v = view();
    const h = mountAnalysisLive(v);
    h.start({ name: 'FPZG · Politologija · Diplomski', sources: [{ title: 'Pravilnik' }] });
    h.progress(52);
    expect(v.querySelector('[data-z33="profile"]')?.textContent).toBe('FPZG · Politologija · Diplomski');
    expect(v.querySelector('[data-z33="source"]')?.textContent).toBe('Pravilnik');
    expect(v.querySelectorAll('.z33-row')).toHaveLength(8);
    expect(v.querySelectorAll('.z33-row[data-state="active"]').length).toBeGreaterThan(0);
    expect([...v.querySelectorAll('.z33 button')].map((b) => b.textContent)).toEqual(['Javi mi kad bude gotovo']);
    expect(v.querySelector('.z33')!.textContent).not.toMatch(/ocjena|NALAZ|PRESUDA|Preskoči|Pregledaj|plan popravka/);
    expect(v.getAttribute('aria-live')).toBe('off');
    expect(v.querySelector('#progressMessage')?.getAttribute('aria-live')).toBe('polite');
  });

  function lazna(): string[] {
    const poslano: string[] = [];
    class FakeNotification {
      static permission: NotificationPermission = 'default';
      static requestPermission = vi.fn(async (): Promise<NotificationPermission> => { FakeNotification.permission = 'granted'; return 'granted'; });
      constructor(_naslov: string, opcije?: NotificationOptions) { poslano.push(opcije?.body ?? ''); }
    }
    vi.stubGlobal('Notification', FakeNotification);
    return poslano;
  }

  it('dopustenje za obavijest se trazi tek na klik; gotova provjera salje tocno jednu i vise je ne obecava', async () => {
    const poslano = lazna();
    const v = view();
    const h = mountAnalysisLive(v);
    h.start(null);
    const btn = v.querySelector<HTMLButtonElement>('[data-z33="notify"]')!;
    expect(btn.hidden).toBe(false);
    expect(Notification.requestPermission).not.toHaveBeenCalled();
    btn.click();
    await vi.waitFor(() => expect(btn.textContent).toBe('Javit ću ti kad bude gotovo ✓'));
    expect(Notification.requestPermission).toHaveBeenCalledTimes(1);
    vi.useFakeTimers();
    h.finish(sampleResult());
    expect(poslano).toEqual([doneText(sampleResult())]);
    expect(btn.hidden, 'provjera je gotova; "Javit ću ti" vise ne smije stajati').toBe(true);
    expect(vi.getTimerCount(), 'nema odgode ni drzanja nakon rezultata').toBe(0);
    h.start(null);
    expect(btn.hidden).toBe(false);
    expect(poslano).toHaveLength(1);
  });

  it('bez ukljucene obavijesti nista se ne salje', () => {
    const poslano = lazna();
    const h = mountAnalysisLive(view());
    h.start(null);
    h.finish(sampleResult());
    expect(poslano).toEqual([]);
  });
});

describe('Z33 gardovi (baseline; mutacije u gate-mutations.test.ts)', () => {
  it('CSS Z33 animira samo transform, opacity i clip-path, bez backdrop-filter', () => {
    expect(motionCssProblems(read('src/ui/analysis-live/analysis-live.css'))).toEqual([]);
  });

  it('natpisi gumba su doslovno iz predloska; uklanjanje otkrivanja je zapisano uz F31', () => {
    expect(copyProblems(read('src/ui/analysis-live/analysis-live.ts'), read('design/templates/analysis/Analysis.dc.html'), [])).toEqual([]);
    const f31 = read('docs/agents/orchestrator-backlog.md').split('\n').find((l) => l.startsWith('| F31 |')) ?? '';
    expect(f31).toContain('2026-12-24');
  });

  it('kod Z33 ulazi samo dinamickim uvozom', () => {
    const izvori = {
      'src/ui/progress-scan.ts': read('src/ui/progress-scan.ts'),
      'src/ui/app.ts': read('src/ui/app.ts'),
      'src/routes/workspace/main.ts': read('src/routes/workspace/main.ts'),
    };
    expect(liveBoundaryProblems(izvori, 'src/ui/progress-scan.ts')).toEqual([]);
  });
});

/**
 * Z33-02 i Z33-03: LIJENI MODUL. `progress-scan.ts` drzi stanje modula, pa svaki test uvozi svjez
 * primjerak (`vi.resetModules`) uz podmetnut modul Z33: onaj koji NIKAD ne stigne, onaj koji stigne
 * kasno i onaj koji baci pri montazi.
 */
describe('Z33-02/03: rezultat ne ceka lijeni modul', () => {
  const MODUL = '../src/ui/analysis-live/analysis-live';
  afterEach(() => {
    vi.doUnmock(MODUL);
    vi.resetModules();
    vi.useRealTimers();
    document.body.innerHTML = '';
    delete document.documentElement.dataset.motion;
  });
  function ekranProvjere(): HTMLElement {
    document.body.innerHTML = '<div id="progressView" role="status" aria-live="polite"><h3>Provjeravam rad</h3>'
      + '<p class="sr-only" id="progressMessage">Gotovo</p><p class="pv-local">x</p></div>';
    return document.getElementById('progressView')!;
  }
  it('modul koji nikad ne stigne: rezultat stize odmah, kompaktni popis faza ostaje', async () => {
    vi.resetModules();
    vi.doMock(MODUL, () => new Promise(() => {}));
    const v = ekranProvjere();
    const ps = await import('../src/ui/progress-scan');
    ps.startLiveAnalysis(null);
    ps.renderProgressScan(0);
    ps.renderProgressScan(52);
    expect(ps.finishLiveAnalysis(sampleResult()), 'predaja rezultata nema sto cekati').toBeUndefined();
    expect(v.querySelector('.pscan')).not.toBeNull();
    expect(v.querySelector('.z33')).toBeNull();
    expect(v.dataset.z33).toBeUndefined();
  });

  it('modul koji baci pri montazi: rezultat stize, analiza ne pada', async () => {
    vi.resetModules();
    vi.doMock(MODUL, () => ({ mountAnalysisLive: () => { throw new Error('montaza pala'); } }));
    ekranProvjere();
    const ps = await import('../src/ui/progress-scan');
    ps.startLiveAnalysis(null);
    ps.renderProgressScan(0);
    await new Promise((r) => { setTimeout(r, 0); });
    expect(() => ps.finishLiveAnalysis(sampleResult())).not.toThrow();
  });

  /** Modul koji stigne tek na `pusti()`; do tada uvoz visi. */
  function kasniModul(): () => void {
    let pusti: () => void = () => {};
    const stigao = new Promise<void>((r) => { pusti = r; });
    vi.doMock(MODUL, async () => { await stigao; return vi.importActual(MODUL); });
    return pusti;
  }
  const pricekajUvoz = (): Promise<void> => new Promise((r) => { setTimeout(r, 300); });

  it('KONTROLA: modul stigne dok analiza traje, a korisnik nije skrolao: prikaz uzivo preuzima ekran', async () => {
    vi.resetModules();
    const pusti = kasniModul();
    const v = ekranProvjere();
    const ps = await import('../src/ui/progress-scan');
    ps.startLiveAnalysis(null);
    ps.renderProgressScan(8);
    expect(v.querySelector('.z33')).toBeNull();
    pusti();
    await pricekajUvoz();
    expect(v.querySelector('.z33')).not.toBeNull();
    expect(v.querySelector('.z33-row')).not.toBeNull();
  });

  it('modul stigne nakon sto je korisnik skrolao: nema zamjene pod prstom; sljedeca analiza ga koristi odmah', async () => {
    vi.resetModules();
    const pusti = kasniModul();
    document.documentElement.dataset.motion = 'reduce';
    const v = ekranProvjere();
    const ps = await import('../src/ui/progress-scan');
    ps.startLiveAnalysis(null);
    ps.renderProgressScan(8);
    expect(v.querySelector('.pscan'), 'prijelazni kompaktni prikaz').not.toBeNull();
    window.dispatchEvent(new Event('touchmove'));
    pusti();
    await pricekajUvoz();
    ps.renderProgressScan(52);
    expect(v.querySelector('.z33'), 'veliki prikaz je zamijenio popis usred skrola').toBeNull();
    expect(v.dataset.z33).toBeUndefined();
    ps.finishLiveAnalysis(sampleResult());
    // Sljedeca analiza: modul je tu, montaza je sinkrona, bez prijelaza.
    ps.startLiveAnalysis(null);
    expect(v.querySelector('.z33')).not.toBeNull();
  });

  it('modul stigne tek nakon rezultata: rezultat ga ne ceka, a kasni modul ne preuzima ekran', async () => {
    vi.resetModules();
    const pusti = kasniModul();
    const v = ekranProvjere();
    const ps = await import('../src/ui/progress-scan');
    ps.startLiveAnalysis(null);
    ps.renderProgressScan(52);
    ps.finishLiveAnalysis(sampleResult());
    pusti();
    await pricekajUvoz();
    expect(v.querySelector('.z33')).toBeNull();
  });

  // Runda 2 (Codex Z33-02): odbijen uvoz se ne pamti, a viseci uvoz ima rok.
  it('odbijen uvoz se ne pamti: sljedeca analiza pokusava ponovno i montira prikaz', async () => {
    vi.resetModules();
    let pokusaja = 0;
    vi.doMock(MODUL, async () => {
      pokusaja += 1;
      if (pokusaja === 1) throw new Error('mreza pala');
      return vi.importActual(MODUL);
    });
    const v = ekranProvjere();
    const ps = await import('../src/ui/progress-scan');
    ps.startLiveAnalysis(null);
    ps.renderProgressScan(8);
    await pricekajUvoz();
    expect(v.querySelector('.z33'), 'odbijen uvoz ne smije montirati prikaz').toBeNull();
    ps.finishLiveAnalysis(sampleResult());
    // Mreza se oporavila: nova analiza u istoj kartici.
    ps.startLiveAnalysis(null);
    await pricekajUvoz();
    expect(pokusaja, 'sljedeca analiza mora ponovno pokusati uvoz').toBe(2);
    expect(v.querySelector('.z33')).not.toBeNull();
  });

  it('viseci uvoz: nakon ROK_UVOZA slusaci skrola su uklonjeni, kasni modul ne preuzima tu analizu, a sljedeca ga koristi', async () => {
    vi.resetModules();
    const pusti = kasniModul();
    const v = ekranProvjere();
    const ps = await import('../src/ui/progress-scan');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const skinuto = vi.spyOn(window, 'removeEventListener');
    const skinutiSkrol = (): string[] => skinuto.mock.calls.map((c) => String(c[0])).filter((d) => ['wheel', 'touchmove', 'keydown'].includes(d));
    ps.startLiveAnalysis(null);
    ps.renderProgressScan(8);
    await vi.advanceTimersByTimeAsync(ps.ROK_UVOZA - 1);
    expect(skinutiSkrol(), 'KONTROLA: prije roka slusaci stoje').toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(skinutiSkrol()).toEqual(['wheel', 'touchmove', 'keydown']);
    skinuto.mockRestore();
    vi.useRealTimers();
    pusti();
    await pricekajUvoz();
    expect(v.querySelector('.z33'), 'modul nakon roka ne smije preuzeti tekucu analizu').toBeNull();
    ps.startLiveAnalysis(null);
    expect(v.querySelector('.z33'), 'kasni modul mora ostati zapamcen za sljedecu analizu').not.toBeNull();
  });

  it('cekanje na pravila uklanja prikaz prethodne analize, pokaze sto ceka, a sljedeci pomak montira svjez', async () => {
    vi.resetModules();
    const v = ekranProvjere();
    v.insertAdjacentHTML('beforeend', '<p class="sr-only" id="progressMessage">staro</p>');
    const ps = await import('../src/ui/progress-scan');
    ps.startLiveAnalysis(null);
    ps.renderProgressScan(68);
    await pricekajUvoz();
    expect(v.querySelector('.z33'), 'KONTROLA: prethodna analiza ima prikaz uzivo').not.toBeNull();
    ps.showRulesWait('rad.docx');
    const poruka = v.querySelector('#progressMessage') as HTMLElement;
    expect(v.querySelector('.z33')).toBeNull();
    expect(v.dataset.z33).toBeUndefined();
    expect(poruka.textContent).toBe(ps.PORUKA_CEKAM_PRAVILA);
    expect(poruka.classList.contains('sr-only')).toBe(false);
    expect([...v.querySelectorAll<HTMLElement>('.pscan__phase')].map((li) => li.dataset.state))
      .toEqual(SCAN_PHASES.map(() => 'pending'));
    ps.startLiveAnalysis(null);
    expect(v.querySelectorAll('.z33')).toHaveLength(1);
  });
});

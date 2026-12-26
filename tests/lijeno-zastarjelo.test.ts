/**
 * LIJENI KOD KOJI ZAKASNI NE SMIJE PRIKAZATI TUDJI RAD.
 *
 * Kod rezultata dolazi zasebnim dohvatom, pa izmedju zavrsene analize i prikaza postoji prozor u
 * kojem korisnik prekine, ucita drugi rad, promijeni fakultet ili zatrazi primjer. Ovdje se dohvat
 * drzi otvorenim (`vrata`) i mjeri tko na kraju dobije ekran.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../src/shared/browser-storage';
import { ubaciStranicu } from './helpers/dom-fixture';

vi.mock('../src/shared/ui-boot', () => ({}));

const docx = (ime: string) => readFileSync(resolve(__dirname, 'fixtures/docx', ime));
const RAD_A = docx('lo-fpzg-zavrsni-neuskladjen.docx');
const RAD_B = docx('ffzg-filozofija-diplomski.docx');

const $ = <T extends HTMLElement = HTMLElement>(s: string): T => document.querySelector<T>(s)!;
const skriven = (s: string) => $(s).classList.contains('hidden');
const ponovi = () => $<HTMLButtonElement>('#dropError [data-part-retry]');

let otvori: () => void;
let rezultati: Array<{ file?: { name?: string } }>;
let otkriveno: string[];

function vrataRezultata(): void {
  const vrata = new Promise<void>((r) => { otvori = r; });
  vi.doMock('../src/ui/result-parts', async (izvornik) => { await vrata; return izvornik(); });
}
function dohvatPada(): void {
  vi.doMock('../src/ui/result-parts', () => { throw new Error('komad ne postoji'); });
}

async function pokreniStranicu(): Promise<void> {
  localStorage.setItem(STORAGE_KEYS.production, JSON.stringify({ profileRulesEndpoint: '', supabaseUrl: '', analyticsEndpoint: '', errorEndpoint: '' }));
  const klijent = await import('../src/analysis/analyze-docx-client');
  const izvorna = klijent.analyzeDocxOffThread;
  vi.spyOn(klijent, 'analyzeDocxOffThread').mockImplementation(async (...a) => { const r = await izvorna(...a); rezultati.push(r as never); return r; });
  const sken = await import('../src/ui/progress-scan');
  vi.spyOn(sken, 'finishLiveAnalysis').mockImplementation((r) => { otkriveno.push(String((r as { file?: { name?: string } }).file?.name)); });
  ubaciStranicu();
  const { initAnalyzerApp } = await import('../src/ui/app');
  initAnalyzerApp(document);
}
function odaberi(sel: string, v: string): void {
  const el = $<HTMLSelectElement>(sel);
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
function ucitaj(bajtovi: Buffer, ime: string): void {
  const input = $<HTMLInputElement>('#fileInput');
  Object.defineProperty(input, 'files', { configurable: true, value: [new File([new Uint8Array(bajtovi)], ime)] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
function profil(program = 'Prijediplomski studij Novinarstvo'): void {
  odaberi('#institutionSelect', 'unizg');
  odaberi('#unitSelect', 'fpzg');
  odaberi('#programSelect', program);
  odaberi('#workType', 'final');
}
async function analiziraj(bajtovi: Buffer, ime: string): Promise<void> {
  ucitaj(bajtovi, ime);
  const btn = $<HTMLButtonElement>('#analyzeBtn');
  await vi.waitFor(() => expect(btn.disabled).toBe(false), 20_000);
  profil();
  await vi.waitFor(() => {
    if (!skriven('#progressView') || ponovi()) return;
    btn.click();
    throw new Error('analiza jos nije krenula');
  }, { timeout: 30_000, interval: 300 });
}
const izracunato = (n: number) => vi.waitFor(() => expect(rezultati.length).toBeGreaterThanOrEqual(n), 40_000);

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('bez mreze'); }));
  rezultati = [];
  otkriveno = [];
});
afterEach(() => {
  vi.doUnmock('../src/ui/result-parts');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('zakasnjeli kod rezultata', () => {
  it('prekinuti rad se ne otkriva pod imenom drugoga', async () => {
    vrataRezultata();
    await pokreniStranicu();
    await analiziraj(RAD_A, 'prvi.docx');
    await izracunato(1);
    $('#cancelAnalysisBtn').click();
    await analiziraj(RAD_B, 'drugi.docx');
    await izracunato(2);
    otvori();
    await vi.waitFor(() => expect(skriven('#resultView')).toBe(false), 20_000);
    expect(otkriveno).toEqual(['drugi.docx']);
    expect($('#resultFileName').textContent).toContain('drugi.docx');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.history) ?? '[]')).toHaveLength(1);
  }, 120_000);

  it('dok se ceka kod rezultata pise da se rezultat priprema, a ne samo da je gotovo', async () => {
    vrataRezultata();
    await pokreniStranicu();
    await analiziraj(RAD_A, 'prvi.docx');
    await izracunato(1);
    await new Promise((r) => setTimeout(r, 50));
    expect($('#progressMessage').textContent).toBe('Analiza je gotova. Rezultat se priprema.');
    expect($('#progressMessage').classList.contains('sr-only'), 'poruka je i vidljiva').toBe(false);
    otvori();
    await vi.waitFor(() => expect(skriven('#resultView')).toBe(false), 20_000);
  }, 120_000);

  it('primjer koji zakasni ne preuzima ekran korisniku koji je ucitao svoj rad', async () => {
    vrataRezultata();
    window.history.replaceState(null, '', '/rad/?demo=1');
    const { loadResultParts } = await import('../src/ui/result-parts-loader');
    try {
      await pokreniStranicu();
      await new Promise((r) => setTimeout(r, 400)); // primjer je zatrazen i ceka kod
      ucitaj(RAD_A, 'moj-rad.docx');
      await vi.waitFor(() => expect($<HTMLButtonElement>('#analyzeBtn').disabled).toBe(false), 20_000);
      otvori();
      await loadResultParts();
      await new Promise((r) => setTimeout(r, 100));
      expect(skriven('#resultView')).toBe(true);
      expect($('#selectedName').textContent).toBe('moj-rad.docx');
    } finally { window.history.replaceState(null, '', '/'); }
  }, 120_000);

  it('primjer se bez vlastitog rada i dalje prikaze (kontrola prethodnog testa)', async () => {
    vrataRezultata();
    window.history.replaceState(null, '', '/rad/?demo=1');
    try {
      await pokreniStranicu();
      await new Promise((r) => setTimeout(r, 400));
      otvori();
      await vi.waitFor(() => expect(skriven('#resultView')).toBe(false), 20_000);
      expect(skriven('#demoBar')).toBe(false);
    } finally { window.history.replaceState(null, '', '/'); }
  }, 120_000);
});

describe('ponovni pokusaj nakon pada', () => {
  it('uz promijenjen studij stari rezultat se ne prikazuje, nego se rad analizira ponovno', async () => {
    dohvatPada();
    await pokreniStranicu();
    await analiziraj(RAD_A, 'rad.docx');
    await vi.waitFor(() => expect(ponovi()).not.toBeNull(), 40_000);
    const prije = rezultati.length;
    vi.doUnmock('../src/ui/result-parts');
    odaberi('#workType', 'graduate');
    expect($<HTMLSelectElement>('#workType').value).toBe('graduate');
    ponovi().click();
    await vi.waitFor(() => expect(skriven('#resultView')).toBe(false), 40_000);
    expect(rezultati.length).toBe(prije + 1);
    expect((rezultati.at(-1) as { settings?: { workType?: string } }).settings?.workType).toBe('graduate');
  }, 120_000);

  it('dok traje vidi se priprema, fokus ostaje na stranici, a uspjeh mice poruku', async () => {
    dohvatPada();
    await pokreniStranicu();
    await analiziraj(RAD_A, 'rad.docx');
    await vi.waitFor(() => expect(ponovi()).not.toBeNull(), 40_000);
    expect(document.activeElement).toBe(ponovi());
    vrataRezultata();
    ponovi().click();
    expect(skriven('#progressView')).toBe(false);
    expect($('#progressMessage').textContent).toContain('Rezultat se priprema');
    expect(document.activeElement).toBe($('#progressView'));
    otvori();
    await vi.waitFor(() => expect(skriven('#resultView')).toBe(false), 20_000);
    expect($('#resultView').contains(document.activeElement)).toBe(true);
    expect(ponovi()).toBeNull();
    expect(skriven('#dropError')).toBe(true);
  }, 120_000);

  it('poruka nestaje i kad se rad provjeri ponovno preko glavnog gumba', async () => {
    dohvatPada();
    await pokreniStranicu();
    await analiziraj(RAD_A, 'rad.docx');
    await vi.waitFor(() => expect(ponovi()).not.toBeNull(), 40_000);
    vi.doUnmock('../src/ui/result-parts');
    $('#analyzeBtn').click();
    await vi.waitFor(() => expect(skriven('#resultView')).toBe(false), 40_000);
    expect(ponovi()).toBeNull();
    expect(skriven('#dropError')).toBe(true);
  }, 120_000);
});

describe('provjere i zadaci iz izvjestaja', () => {
  const panel = async (sad: () => unknown) => {
    document.body.innerHTML = '<div id="spellcheckSummary"></div><div id="legalCitationSummary"></div><div id="referencesExistence"></div>';
    const { createLanguagePanels } = await import('../src/ui/results/language-panels');
    return createLanguagePanels({
      $: (s) => document.querySelector(s), trackEvent: () => undefined, recipeUnlocked: () => true, paywallGateActive: () => false,
      paywallLockHtml: () => '', wireLockCtas: () => undefined, currentResult: sad, contactEmail: () => undefined,
    });
  };
  const rezultat = (ime: string) => ({ file: { name: ime }, preview: { paragraphs: [{ index: 1, text: 'Tekst rada.' }] }, details: { references: [{ raw: 'Horvat, I. (2020). Naslov.', p: 1 }] } });

  it.each([['drugi rad', false], ['isti rad (kontrola)', true]])('nalaz pravopisa ide samo u svoj izvjestaj: %s', async (_ime, isti) => {
    let zavrsi!: (v: unknown) => void;
    vi.doMock('../src/audits/spellcheck-lekta', () => ({ runHrSpellcheck: () => new Promise((r) => { zavrsi = r; }) }));
    const a = rezultat('a.docx'), b = rezultat('b.docx');
    let sad = a;
    const p = await panel(() => sad);
    p.renderFormattingPanels(a);
    $('#runSpellcheck').click();
    await vi.waitFor(() => expect(zavrsi).toBeTypeOf('function'));
    if (!isti) { sad = b; p.renderFormattingPanels(b); }
    zavrsi({ findings: [{ word: 'krivorijec', count: 1, suggestions: [], paragraphIndex: 1 }], summary: { flaggedDistinct: 1, checkedDistinct: 2, truncated: false } });
    await vi.waitFor(() => expect($<HTMLButtonElement>('#runSpellcheck').disabled).toBe(false));
    expect($('#spellcheckList').textContent!.includes('krivorijec')).toBe(isti);
    vi.doUnmock('../src/audits/spellcheck-lekta');
  });

  it.each([['drugi rad', false], ['isti rad (kontrola)', true]])('verdikt izvora ide samo u svoj izvjestaj: %s', async (_ime, isti) => {
    let zavrsi!: (v: unknown) => void;
    vi.doMock('../src/citations/verify-existence', () => ({ verifyReferences: () => new Promise((r) => { zavrsi = r; }) }));
    const a = rezultat('a.docx'), b = rezultat('b.docx');
    let sad = a;
    const p = await panel(() => sad);
    p.renderCitationPanels(a);
    $('#verifyExistence').click();
    await vi.waitFor(() => expect(zavrsi).toBeTypeOf('function'));
    if (!isti) { sad = b; p.renderCitationPanels(b); }
    zavrsi([{ verdict: 'found' }]);
    await vi.waitFor(() => expect($<HTMLButtonElement>('#verifyExistence').disabled).toBe(false));
    expect($('#existenceList .exist-badge').innerHTML !== '').toBe(isti);
    vi.doUnmock('../src/citations/verify-existence');
  });

  it('mentorovi komentari prethodnog rada ne pojave se nakon promjene rada', async () => {
    const { mountMentorTasks } = await import('../src/ui/results/mentor-tasks');
    const paket = new Uint8Array(docx('synthetic-mentor-komentari.docx'));
    const mount = document.createElement('div');
    let vrijedi = true;
    const ceka = mountMentorTasks(mount, paket, [], { isCurrent: () => vrijedi });
    vrijedi = false;
    expect(await ceka).toBe(false);
    expect(mount.innerHTML).toBe('');
    vrijedi = true;
    expect(await mountMentorTasks(mount, paket, [], { isCurrent: () => vrijedi })).toBe(true);
  });
});

/**
 * Tokovi koji traze placeni posluzitelj ili zapis sesije mjere se redoslijedom u izvoru: nakon
 * zadnjeg navedenog cekanja, a prije posljedice, mora stajati provjera da je rad jos isti.
 */
describe('redoslijed provjere u izvoru', () => {
  const izvor = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8').replace(/\r\n?/g, '\n');
  const APP = 'src/ui/app.ts', RUTA = 'src/routes/workspace/main.ts';
  const drziRedoslijed = (tekst: string, koraci: readonly string[]): boolean => {
    let od = 0;
    for (const k of koraci) { const i = tekst.indexOf(k, od); if (i < 0) return false; od = i + k.length; }
    return true;
  };
  it.each([
    ['prilozi prekinutog rada ne prepisuju priloge novoga', APP, ['async function runAnalysis(', 'docxCoreMetadata(docxFile)', 'if(token!==_analyzeToken||selectedDocx!==docxFile)return;', 'currentPdfAudit=pdfAudit;']],
    ['profil se cita za rad na koji je kliknuto', APP, ['async function runAnalysis(', 'await ensureRulesForCurrentSelection(', 'if(selectedDocx!==trazen||token!==_analyzeToken)return;', 'buildAnalysisSettings(']],
    ['otkljucan izvjestaj ostaje uz svoj rezultat', APP, ['async function handleUnlockReport(', 'const r=currentResult,file=resultFile;', 'await unlockReportRequest(r,', 'r.fullReport=out.report;', "if(r===currentResult&&$('#progressView').classList.contains('hidden')){renderResult(r);"]],
    ['maknuti rad se ne salje na popravak', APP, ['function renderServerRepairPanel(', 'await file.arrayBuffer()', 'if(poslan.result!==currentResult||selectedDocx!==poslan.file||RP.repairSuperseded(poslan))return;', 'binding.controller.start()']],
    ['popravljeni rad se provjerava profilom svojeg izvjestaja', APP, ['function renderServerRepairPanel(', 'const analyzed=analyzedProfile;', 'analyzeDocxOffThread(f,analyzed,r.settings']],
    ['priblizavanje se ne dodaje zatvorenom pregledu', APP, ["await import('../preview/facsimile-zoom');", 'if(_previewCtx!==ctx||_previewCtx.mode!==mode)return;', 'attachFacsimileZoom(']],
    ['obnova sesije ne zamjenjuje rad koji je korisnik ucitao', RUTA, ['await openWorkspace(', 'if (outcome.session && !selectedDocument()) {', "await import('./intake-confirmation')", 'if (selectedDocument()) return;', 'await restoreDocument(']],
  ] as const)('%s', (_ime, put, koraci) => {
    const tekst = izvor(put);
    expect(drziRedoslijed(tekst, koraci)).toBe(true);
    // Negativna kontrola: bez provjere (predzadnji korak) redoslijed ne vrijedi.
    expect(drziRedoslijed(tekst.replaceAll(koraci.at(-2)!, ''), koraci)).toBe(false);
  });
});

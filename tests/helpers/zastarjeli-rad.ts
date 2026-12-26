/**
 * Tokovi radne povrsine koji cekaju posluzitelj, lijeni kod ili popravak dok korisnik ode na drugi rad.
 *
 * Svaki scenarij dize pravu `/rad/` stranicu i pravi `app.ts` (ili njegovu kopiju s jednom izmjenom),
 * drzi odgovor otvorenim, promijeni rad i vrati popis uocenih problema. Posluzitelj je uvijek lazan.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { transformSync } from 'esbuild';
import { vi } from 'vitest';
import { STORAGE_KEYS } from '../../src/shared/browser-storage';
import { ubaciStranicu } from './dom-fixture';

const KORIJEN = resolve(__dirname, '..', '..');
const APP = join(KORIJEN, 'src/ui/app.ts');
export const IZVOR_APP = readFileSync(APP, 'utf8').replace(/\r\n?/g, '\n');
export type Izmjena = readonly [staro: string, novo: string];

const docx = (ime: string) => new Uint8Array(readFileSync(join(KORIJEN, 'tests/fixtures/docx', ime)));
const RAD_A = docx('lo-fpzg-zavrsni-neuskladjen.docx');
const RAD_B = docx('ffzg-filozofija-diplomski.docx');
/** Ima nalaz vezan uz mjesto u tekstu. */
const RAD_S_MJESTOM = docx('fer-diplomski-prazni-odlomci.docx');
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

type App = typeof import('../../src/ui/app');
const $ = <T extends HTMLElement = HTMLElement>(s: string): T => document.querySelector<T>(s)!;
const skriven = (s: string) => $(s).classList.contains('hidden');
const mirno = (ms = 60) => new Promise<void>((r) => { setTimeout(r, ms); });
const kad = <T>(f: () => T) => vi.waitFor(f, { timeout: 40_000, interval: 25 });
const mora = (uvjet: unknown, poruka: string): void => { if (!uvjet) throw new Error(poruka); };

function zadrzano<T>(): { obecanje: Promise<T>; pusti: (v: T) => void } {
  let pusti!: (v: T) => void;
  const obecanje = new Promise<T>((r) => { pusti = r; });
  return { obecanje, pusti };
}

/**
 * Izmijenjeni `app.ts` izvodi se iz memorije, a svi uvozi idu kroz Vitest, pa vrijede isti lazni moduli
 * kao za stvarni kod. Datoteka izvan repozitorija se u web okolini ne moze uvesti.
 */
async function uveziApp(izmjena?: Izmjena): Promise<App> {
  if (!izmjena) return import('../../src/ui/app');
  const [staro, novo] = izmjena;
  mora(IZVOR_APP.split(staro).length === 2, `mutirani redak mora postojati tocno jednom: ${staro}`);
  const kod = transformSync(IZVOR_APP.replace(staro, () => novo), {
    loader: 'ts', format: 'cjs', target: 'es2022', define: { 'import.meta.env.DEV': 'true' },
  }).code.replace(/\bimport\(/g, '__uvezi(');
  const uvezi = (put: string): Promise<unknown> => import(/* @vite-ignore */ resolve(dirname(APP), put));
  const staticki = new Map<string, unknown>();
  for (const [, put] of kod.matchAll(/\brequire\("([^"]+)"\)/g)) staticki.set(put, await uvezi(put));
  const modul = { exports: {} };
  new Function('module', 'exports', 'require', '__uvezi', kod)(modul, modul.exports, (put: string) => staticki.get(put), uvezi);
  return modul.exports as App;
}

interface Otvaranje {
  vrsta?: string;
  studij?: string;
  /** Rad je na redu za analizu, prije nego sto je rezultat prikazan. */
  tijekom?: () => Promise<void> | void;
  naknadno?: (f: File) => void;
}
interface Radna { app: App; analize: unknown[][]; otvori: (bajtovi: Uint8Array, ime: string, o?: Otvaranje) => Promise<void> }

async function digni(izmjena: Izmjena | undefined, konfiguracija: Record<string, unknown>): Promise<Radna> {
  localStorage.setItem(STORAGE_KEYS.production, JSON.stringify({ profileRulesEndpoint: '', supabaseUrl: '', analyticsEndpoint: '', errorEndpoint: '', ...konfiguracija }));
  const klijent = await import('../../src/analysis/analyze-docx-client');
  const izvorna = klijent.analyzeDocxOffThread;
  const analize: unknown[][] = [];
  vi.spyOn(klijent, 'analyzeDocxOffThread').mockImplementation((...a) => { analize.push(a); return izvorna(...a); });
  ubaciStranicu();
  const app = await uveziApp(izmjena);
  app.initAnalyzerApp(document);
  const odaberi = (sel: string, v: string) => { const el = $<HTMLSelectElement>(sel); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
  return { app, analize, async otvori(bajtovi, ime, o = {}) {
    if (!skriven('#resultView')) $('#newAnalysis').click();
    const file = new File([bajtovi as Uint8Array<ArrayBuffer>], ime, { type: DOCX_MIME, lastModified: 1_700_000_000_000 });
    mora((await app.loadAnalyzerDocument(file)).kind === 'accepted', `${ime} nije prihvacen`);
    await kad(() => mora(!$<HTMLButtonElement>('#analyzeBtn').disabled, 'gumb je zakljucan'));
    odaberi('#institutionSelect', 'unizg'); odaberi('#unitSelect', 'fpzg');
    odaberi('#programSelect', o.studij ?? 'Prijediplomski studij Novinarstvo'); odaberi('#workType', o.vrsta ?? 'final');
    await o.tijekom?.();
    await vi.waitFor(() => {
      if (!skriven('#resultView')) return;
      if (skriven('#progressView')) $('#analyzeBtn').click();
      throw new Error('rezultat jos nije prikazan');
    }, { timeout: 40_000, interval: 200 });
    mora($('#resultFileName').textContent === ime, `prikazan je ${$('#resultFileName').textContent}`);
    await mirno();
    o.naknadno?.(file);
  } };
}

async function uOkruzenju(rad: () => Promise<string[]>): Promise<string[]> {
  localStorage.clear();
  vi.resetModules();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('bez mreze'); }));
  try { return await rad(); } finally {
    for (const m of ['../../src/report/report-client', '../../src/report/repair-client', '../../src/auth/session', '../../src/ui/repair-panel', '../../src/ui/referral-share-section', '../../src/preview/render-preview']) vi.doUnmock(m);
    vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); document.body.innerHTML = '';
  }
}

const POPRAVLJENO = { kind: 'ok', docxBytes: RAD_A, fileName: 'prvi-popravljeno.docx', changelog: [{ ruleId: 'x', beforeLabel: 'a', afterLabel: 'b' }], skipped: [], unknownFixers: [], jobId: null, storagePending: false, sourceCheck: null, localRepair: null };
const OTKLJUCANO = { kind: 'ok', report: { traceToken: 'trag-prvi', coverageTier: 1, checks: [] }, slotId: null };
const banner = () => !skriven('#fullReportBanner') && $('#fullReportBanner').textContent!.includes('trag-prvi');
const poruke = () => $('#toastWrap').textContent!;

/** Otkljucani izvjestaj prvoga rada ne smije se prikazati uz drugi. `promijeni=false` je kontrola. */
export const otkljucavanje = (izmjena?: Izmjena, promijeni = true) => uOkruzenju(async () => {
  const odgovor = zadrzano<unknown>();
  let zatrazeno = 0;
  vi.doMock('../../src/report/report-client', async (orig) => ({ ...await orig<object>(), unlockFullReport: () => { zatrazeno += 1; return odgovor.obecanje; } }));
  const r = await digni(izmjena, { reportEndpoint: 'https://example.test/report' });
  await r.otvori(RAD_A, 'prvi.docx');
  $('#unlockReport').click();
  await kad(() => mora(zatrazeno === 1, 'otkljucavanje nije zatrazeno'));
  if (promijeni) await r.otvori(RAD_B, 'drugi.docx');
  odgovor.pusti(OTKLJUCANO);
  await mirno();
  const prikazan = banner();
  if (promijeni) return prikazan ? ['izvjestaj prvoga rada prikazan uz drugi'] : [];
  return prikazan ? [] : ['otkljucani izvjestaj nije prikazan'];
});

async function posaljiNaPopravak(izmjena: Izmjena | undefined, uploadRepair: (...a: unknown[]) => Promise<unknown>) {
  vi.doMock('../../src/report/repair-client', async (orig) => ({ ...await orig<object>(), uploadRepair }));
  const r = await digni(izmjena, { repairEndpoint: 'https://example.test/repair' });
  return { r, posalji: async () => {
    const gumb = await kad(() => { const g = $('#repairPanelMount .lekta-repair-panel__download'); mora(g, 'panel popravka nije izgraden'); return g; });
    $<HTMLInputElement>('[data-repair-consent]').click();
    gumb.click();
    await mirno();
    document.querySelector<HTMLButtonElement>('.lekta-repair-panel__confirm-box:not([hidden]) button')?.click();
  } };
}

/** Rad koji je korisnik maknuo prije slanja ne smije otici na posluzitelj. */
export const slanjeMaknutog = (izmjena?: Izmjena, makni = true) => uOkruzenju(async () => {
  let poslano = 0;
  const { r, posalji } = await posaljiNaPopravak(izmjena, async () => { poslano += 1; return { kind: 'invalid_docx' }; });
  const citanje = zadrzano<ArrayBuffer>();
  let cita = 0;
  await r.otvori(RAD_A, 'prvi.docx', { naknadno: (f) => { f.arrayBuffer = () => { cita += 1; return citanje.obecanje; }; } });
  await posalji();
  await kad(() => mora(cita > 0, 'dokument se ne cita za slanje'));
  if (makni) $('#newAnalysis').click();
  citanje.pusti(RAD_A.slice().buffer as ArrayBuffer);
  await mirno();
  if (makni) return poslano ? ['maknuti rad je poslan na popravak'] : [];
  return poslano === 1 ? [] : ['rad koji je i dalje odabran nije poslan'];
});

const imeProfila = (poziv: unknown[] | undefined) => (poziv?.[1] as { definitionId?: string } | null | undefined)?.definitionId ?? null;

/** Popravljeni rad se provjerava profilom izvjestaja iz kojeg je poslan, i kad je korisnik otisao dalje. */
export const provjeraServerskogPopravka = (izmjena?: Izmjena) => uOkruzenju(async () => {
  const odgovor = zadrzano<unknown>();
  let poslano = 0;
  const { r, posalji } = await posaljiNaPopravak(izmjena, () => { poslano += 1; return odgovor.obecanje; });
  await r.otvori(RAD_A, 'prvi.docx');
  const profil = imeProfila(r.analize.at(-1));
  mora(profil, 'izvorna analiza nema profil');
  await posalji();
  await kad(() => mora(poslano === 1, 'popravak nije poslan'));
  const prije = r.analize.length;
  $('#newAnalysis').click();
  odgovor.pusti(POPRAVLJENO);
  await kad(() => mora(r.analize.length > prije, 'popravljeni rad nije ponovno provjeren'));
  return imeProfila(r.analize[prije]) === profil ? [] : ['popravljeni rad provjeren tudjim profilom'];
});

/** Isto za lokalni panel: `reanalyze` ostaje vezan uz profil svojeg izvjestaja. */
export const provjeraLokalnogPopravka = (izmjena?: Izmjena) => uOkruzenju(async () => {
  let ponovno: ((b: Uint8Array) => Promise<unknown>) | undefined;
  vi.doMock('../../src/ui/repair-panel', async (orig) => {
    const pravi = await orig<typeof import('../../src/ui/repair-panel')>();
    return { ...pravi, renderRepairPanel: (o: Parameters<typeof pravi.renderRepairPanel>[0]) => { ponovno = o.reanalyze as typeof ponovno; return pravi.renderRepairPanel(o); } };
  });
  const r = await digni(izmjena, { repairEndpoint: '' });
  await r.otvori(RAD_A, 'prvi.docx');
  const profil = imeProfila(r.analize.at(-1));
  mora(profil, 'izvorna analiza nema profil');
  await kad(() => mora(ponovno, 'lokalni panel nije izgraden'));
  const prije = r.analize.length;
  $('#newAnalysis').click();
  await ponovno!(RAD_A).catch(() => undefined);
  mora(r.analize.length > prije, 'lokalni popravak nije ponovno provjeren');
  return imeProfila(r.analize[prije]) === profil ? [] : ['lokalni popravak provjeren tudjim profilom'];
});

/** Traka preporuke: odgovor za prosli rezultat ne smije se dodati uz odgovor za sadasnji. */
export const trakaPreporuke = (izmjena?: Izmjena) => uOkruzenju(async () => {
  const pozivi: Array<{ mountEl: HTMLElement; pusti: () => void }> = [];
  vi.doMock('../../src/auth/session', async (orig) => ({ ...await orig<object>(), getValidAccessToken: async () => 'test-token' }));
  vi.doMock('../../src/ui/referral-share-section', () => ({ renderReferralShareSection: async ({ mountEl }: { mountEl: HTMLElement }) => {
    const c = zadrzano<void>(), n = pozivi.length + 1;
    pozivi.push({ mountEl, pusti: () => c.pusti() });
    await c.obecanje;
    mountEl.append(`odgovor ${n};`);
  } }));
  const r = await digni(izmjena, { supabaseUrl: 'https://example.test', supabaseAnonKey: 'test' });
  await r.otvori(RAD_A, 'prvi.docx');
  await kad(() => mora(pozivi.length, 'traka nije zatrazena'));
  const starih = pozivi.length;
  await r.otvori(RAD_B, 'drugi.docx');
  await kad(() => mora(pozivi.length > starih, 'traka drugoga rada nije zatrazena'));
  for (const p of pozivi) p.pusti();
  await mirno();
  const tekst = $('#referralShareBar').textContent;
  return tekst === `odgovor ${pozivi.length};` ? [] : [`traka sadrzi stari odgovor: ${tekst}`];
});

/** Skok iz zatvorenog pregleda ne smije se izvesti u pregledu koji je otvorio drugi skok: vrijedi samo zadnji. */
export const skokNaNalaz = (izmjena?: Izmjena, zatvori = true) => uOkruzenju(async () => {
  const vrata = zadrzano<void>();
  vi.doMock('../../src/preview/render-preview', async (orig) => { await vrata.obecanje; return orig(); });
  const r = await digni(izmjena, {});
  await r.otvori(RAD_S_MJESTOM, 'prvi.docx');
  const skok = await kad(() => { const g = document.querySelector<HTMLElement>('#guideOpenPreview,[data-finding-jump]'); mora(g, 'nema skoka na nalaz'); return g!; });
  const skokova: Element[] = [];
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) { if (this.closest('#previewDoc')) skokova.push(this); });
  skok.click();
  if (zatvori) { $('#closePreview').click(); skok.click(); }
  vrata.pusti();
  await kad(() => mora($('#previewDoc').childElementCount, 'pregled nije nacrtan'));
  await mirno();
  const oznaceno = !!document.querySelector('#previewDoc .lekta-flag--active');
  if (!oznaceno) return ['skok nije oznacio nalaz'];
  return skokova.length === 1 ? [] : ['stari skok izveden je u novom pregledu'];
});

export type Trenutak = 'poslije nove analize' | 'tijekom nove analize';

/** Isti rad ponovno analiziran dok otkljucavanje traje: izvjestaj ide na novi rezultat ako za njega vrijedi. */
export const otkljucavanjeIstogRada = (izmjena?: Izmjena, trenutak: Trenutak = 'poslije nove analize', vrsta = 'final') => uOkruzenju(async () => {
  const odgovor = zadrzano<unknown>();
  let zatrazeno = 0;
  vi.doMock('../../src/report/report-client', async (orig) => ({ ...await orig<object>(), unlockFullReport: () => { zatrazeno += 1; return odgovor.obecanje; } }));
  const r = await digni(izmjena, { reportEndpoint: 'https://example.test/report' });
  await r.otvori(RAD_A, 'prvi.docx');
  $('#unlockReport').click();
  await kad(() => mora(zatrazeno === 1, 'otkljucavanje nije zatrazeno'));
  const pusti = async () => { odgovor.pusti(OTKLJUCANO); await mirno(); };
  await r.otvori(RAD_A, 'prvi.docx', { vrsta, tijekom: trenutak === 'tijekom nove analize' ? pusti : undefined });
  await pusti();
  const vrijedi = vrsta === 'final', problemi: string[] = [];
  if (banner() !== vrijedi) problemi.push(vrijedi ? 'izvjestaj nije prikazan na novom rezultatu' : 'izvjestaj prikazan uz druge postavke');
  if (!poruke().includes(vrijedi ? 'Puni izvještaj je otključan.' : 'Izvještaj je otključan, klikni ponovno.')) problemi.push('nema poruke o otkljucanom izvjestaju');
  return problemi;
});

const paneli = () => document.querySelectorAll('#repairPanelMount [data-testid="repair-workflow"]');
const gumbSlanja = () => $<HTMLButtonElement>('#repairPanelMount .lekta-repair-panel__download');
const stigao = () => !!document.querySelector('#repairPanelMount [data-server-delivery],#repairPanelMount .lekta-repair-panel__izlaz');

/**
 * Isti rad ponovno analiziran dok serverski popravak traje: jedan panel, bez drugog slanja i s gotovim radom.
 * `preko` u medjuvremenu otvori drugi rad, koji tudji ishod ne smije dobiti.
 */
export const popravakIstogRada = (izmjena?: Izmjena, trenutak: Trenutak = 'poslije nove analize', preko = false) => uOkruzenju(async () => {
  const odgovor = zadrzano<unknown>();
  let poslano = 0;
  const { r, posalji } = await posaljiNaPopravak(izmjena, () => { poslano += 1; return odgovor.obecanje; });
  const problemi: string[] = [];
  await r.otvori(RAD_A, 'prvi.docx');
  await posalji();
  await kad(() => mora(poslano === 1, 'popravak nije poslan'));
  const pusti = async () => { odgovor.pusti(POPRAVLJENO); await mirno(200); };
  if (preko) {
    await r.otvori(RAD_B, 'drugi.docx');
    await kad(() => mora(paneli().length, 'drugi rad nema panel'));
    if (gumbSlanja().disabled) problemi.push('drugi rad ne moze na popravak');
    await pusti();
    if (stigao() || $('#repairPanelMount').querySelector('[data-repair-earlier]')) problemi.push('drugi rad dobio je tudji ishod');
  }
  await r.otvori(RAD_A, 'prvi.docx', { tijekom: trenutak === 'tijekom nove analize' ? pusti : undefined });
  await kad(() => mora(paneli().length, 'panel nije izgraden'));
  await mirno(200);
  if (paneli().length !== 1) problemi.push('dva panela');
  if (!gumbSlanja().disabled) { problemi.push('novi panel nudi slanje ispocetka'); return problemi; }
  await pusti();
  await vi.waitFor(() => mora(stigao(), 'ceka'), { timeout: 15_000 }).catch(() => { problemi.push('popravljeni rad nije stigao u panel'); });
  if (poslano !== 1) problemi.push('popravak je poslan dvaput');
  return problemi;
});

const PROPALO = {
  '500': { kind: 'error', status: 500, message: 'neocekivani odgovor 500' },
  '401': { kind: 'unauthorized' },
  'prekid veze': { kind: 'error', message: 'mrezna greska' },
} as const;

/**
 * Popravak propadne nakon sto je isti rad analiziran po drugom studiju. Sljedece slanje smije ici samo po
 * novim pravilima. Nakon prekida veze ishod je nepoznat, pa se do provjere popisa ne salje nista.
 */
export const propaoPopravakDrugogProfila = (izmjena: Izmjena | undefined, ishod: keyof typeof PROPALO, promijeni = true) => uOkruzenju(async () => {
  const odgovor = zadrzano<unknown>(), profili: unknown[] = [];
  const { r, posalji } = await posaljiNaPopravak(izmjena, (...a) => { profili.push((a[3] as { profileRef: unknown }).profileRef); return odgovor.obecanje; });
  await r.otvori(RAD_A, 'prvi.docx');
  await posalji();
  await kad(() => mora(profili.length === 1, 'popravak nije poslan'));
  await r.otvori(RAD_A, 'prvi.docx', promijeni ? { studij: 'Prijediplomski studij Politologija' } : {});
  const sada = imeProfila(r.analize.at(-1));
  mora(sada && promijeni === (sada !== profili[0]), 'profil nije kakav test trazi');
  await kad(() => mora(paneli().length, 'panel nije izgraden'));
  odgovor.pusti(PROPALO[ishod]);
  await mirno(300);
  await kad(() => mora(paneli().length, 'panel nije izgraden nakon neuspjeha'));
  if (ishod === 'prekid veze') return gumbSlanja().disabled && profili.length === 1 ? [] : ['nepoznat ishod dopusta drugo slanje'];
  const problemi: string[] = [];
  if (paneli().length !== 1) problemi.push('dva panela');
  if (promijeni && !document.querySelector('#repairPanelMount [data-repair-failed]')) problemi.push('nema poruke o neuspjelom popravku');
  $('#authModal').classList.add('hidden');
  if (promijeni) await posalji(); else gumbSlanja().click();
  await mirno(200);
  document.querySelector<HTMLButtonElement>('.lekta-repair-panel__confirm-box:not([hidden]) button')?.click();
  await vi.waitFor(() => mora(profili.length === 2, 'ceka'), { timeout: 5_000 }).catch(() => { problemi.push('ponovni pokusaj nije poslan'); });
  if (profili.length > 1 && profili[1] !== sada) problemi.push('poslano po starom profilu');
  return problemi;
});

/** Provjera popravljenog rada ceka analizu koju korisnik gleda; klijent bi je inace prekinuo. */
export const provjeraCekaAnalizu = (izmjena?: Izmjena) => uOkruzenju(async () => {
  const odgovor = zadrzano<unknown>(), analiza = zadrzano<void>();
  let poslano = 0;
  const { r, posalji } = await posaljiNaPopravak(izmjena, () => { poslano += 1; return odgovor.obecanje; });
  await r.otvori(RAD_A, 'prvi.docx');
  await posalji();
  await kad(() => mora(poslano === 1, 'popravak nije poslan'));
  const klijent = await import('../../src/analysis/analyze-docx-client');
  const dosad = vi.mocked(klijent.analyzeDocxOffThread).getMockImplementation()!;
  let glavna = false;
  vi.mocked(klijent.analyzeDocxOffThread).mockImplementationOnce(async (...a) => { glavna = true; const x = dosad(...a); await analiza.obecanje; return x; });
  const drugi = r.otvori(RAD_B, 'drugi.docx');
  await kad(() => mora(glavna, 'glavna analiza nije krenula'));
  const prije = r.analize.length;
  odgovor.pusti(POPRAVLJENO);
  await mirno(300);
  const problemi = r.analize.length > prije ? ['provjera popravka krenula je usred glavne analize'] : [];
  analiza.pusti();
  await drugi;
  await kad(() => mora(r.analize.length > prije, 'popravljeni rad nije provjeren'));
  return problemi;
});

type Odgovor = () => Response | Promise<Response>;
export interface PokusajSlanja { odgovor: Odgovor; sesija?: Record<string, unknown>; ponovi?: Odgovor }
export interface StanjeSlanja {
  prijavaOtvorena: boolean; poruka: string; poslano: number; poslanoNakonPonavljanja: number;
  sacuvano: boolean; mozePonovno: boolean; authPutanje: string[];
}

/**
 * Slanje na popravak kad Auth odgovori zadanim odgovorom: sto student vidi i sto ostaje sacuvano.
 * Svi pokusaji idu redom kroz JEDNU stranicu, jer svako ucitavanje `app.ts` trajno trosi memoriju procesa.
 */
export async function slanjeUzAuth(pokusaji: readonly PokusajSlanja[], izmjena?: Izmjena): Promise<StanjeSlanja[]> {
  const stanja: StanjeSlanja[] = [];
  await uOkruzenju(async () => {
    let odgovor: Odgovor = () => { throw new TypeError('bez mreze'); };
    let poslano = 0;
    const authPutanje: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: unknown) => {
      const url = new URL(String(u), 'https://drugdje.test');
      if (url.origin !== 'https://auth.test') throw new TypeError('bez mreze');
      authPutanje.push(url.pathname + url.search);
      return odgovor();
    }));
    vi.doMock('../../src/report/repair-client', async (orig) => ({ ...await orig<object>(), uploadRepair: async () => { poslano += 1; return { kind: 'invalid_docx' }; } }));
    const r = await digni(izmjena, { repairEndpoint: 'https://example.test/repair', supabaseUrl: 'https://auth.test', supabaseAnonKey: 'test' });
    await r.otvori(RAD_A, 'prvi.docx');
    await kad(() => mora($('#repairPanelMount .lekta-repair-panel__download'), 'panel popravka nije izgraden'));
    const kucice = () => [...document.querySelectorAll<HTMLInputElement>('#repairPanelMount input[type=checkbox]')];
    // Odabir se razlikuje od zadanog, da bi se vracanje na zadano vidjelo kao gubitak.
    const iskljuciva = kucice().find((k) => k.checked);
    mora(iskljuciva, 'nema odabrane stavke');
    iskljuciva!.click();
    $<HTMLInputElement>('[data-repair-consent]').click();
    const snimka = () => JSON.stringify(kucice().map((k) => k.checked));
    const prije = snimka();
    mora(JSON.parse(prije).filter(Boolean).length > 1, 'uz privolu mora ostati barem jedna stavka');
    const sazetak = () => $('#repairPanelMount .lekta-repair-panel__summary');
    for (const p of pokusaji) {
      odgovor = p.odgovor;
      const poslanoPrije = poslano;
      authPutanje.length = 0;
      sazetak().hidden = true; sazetak().replaceChildren();
      // `null` je odjava; uklonjen kljuc bi vratio sesiju iz memorije (browser-storage.ts).
      localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(p.sesija ?? null));
      gumbSlanja().click();
      await mirno();
      document.querySelector<HTMLButtonElement>('.lekta-repair-panel__confirm-box:not([hidden]) button')?.click();
      await kad(() => mora(!skriven('#authModal') || !sazetak().hidden, 'slanje nema ishoda'));
      await kad(() => mora(!gumbSlanja().disabled, 'gumb je ostao zakljucan'));
      const stanje: StanjeSlanja = {
        prijavaOtvorena: !skriven('#authModal'), poruka: sazetak().textContent ?? '', poslano: poslano - poslanoPrije, poslanoNakonPonavljanja: 0,
        sacuvano: snimka() === prije, mozePonovno: !!document.querySelector('#repairPanelMount [data-repair-retry]:not([disabled])'), authPutanje: [...authPutanje],
      };
      if (p.ponovi && stanje.mozePonovno) {
        odgovor = p.ponovi;
        $('[data-repair-retry]').click();
        await kad(() => mora(poslano > poslanoPrije + stanje.poslano, 'ponovni pokusaj nije poslan'));
        await kad(() => mora(!gumbSlanja().disabled, 'gumb je ostao zakljucan'));
      }
      stanje.poslanoNakonPonavljanja = poslano - poslanoPrije;
      if (stanje.prijavaOtvorena) $('#closeAuth').click();
      stanja.push(stanje);
    }
    return [];
  });
  return stanja;
}

export type Radnja = 'otvori' | 'povuci' | 'obrisi' | 'preuzmi';
/** `auth` je odgovor Autha; `funkcija` odgovor Edge funkcije ili Storagea; `sesija` stanje prije radnje. */
export interface PokusajPopisa { radnja: Radnja; auth: Odgovor; funkcija?: Odgovor; sesija?: Record<string, unknown> }
export interface StanjePopisa { prijavaOtvorena: boolean; popis: string; poruka: string; toast: string; funkcije: string[]; gumbRadi: boolean }

/** "Moji popravci" kad token nije dobiven ili radnja ne uspije, sve kroz jednu stranicu. */
export async function popravciUzAuth(pokusaji: readonly PokusajPopisa[]): Promise<StanjePopisa[]> {
  const stanja: StanjePopisa[] = [];
  const odgovori = (tijelo: unknown) => new Response(JSON.stringify(tijelo), { status: 200 });
  await uOkruzenju(async () => {
    let trenutno: PokusajPopisa | null = null;
    const funkcije: string[] = [];
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('open', () => ({ location: { href: '' }, close: () => {} }));
    vi.stubGlobal('fetch', vi.fn(async (u: unknown) => {
      const url = new URL(String(u), 'https://drugdje.test');
      if (url.origin !== 'https://auth.test') throw new TypeError('bez mreze');
      if (url.pathname.startsWith('/auth/')) return trenutno!.auth();
      if (url.pathname.endsWith('/repair_jobs')) return odgovori([{ id: 'j1', work_type: 'final', label: 'Moj rad', status: 'done', result_path: 'u/j1/fixed.docx', created_at: '2026-12-01T10:00:00Z' }]);
      if (url.pathname.endsWith('/corpus_contributions')) return odgovori([{ id: 'c1', repair_job_id: 'j1', created_at: '2026-12-01T10:00:00Z' }]);
      if (!url.pathname.startsWith('/functions/') && !url.pathname.startsWith('/storage/')) throw new TypeError('bez mreze');
      funkcije.push(url.pathname);
      return (trenutno!.funkcija ?? (() => { throw new TypeError('Failed to fetch'); }))();
    }));
    await digni(undefined, { repairEndpoint: 'https://auth.test/functions/v1/repair-docx', supabaseUrl: 'https://auth.test', supabaseAnonKey: 'test', corpusContribution: true });
    const VALJANA = { accessToken: 'jwt', refreshToken: 'r', expiresAt: Date.now() + 3_600_000, email: 'student@example.test', userId: 'u', isAnonymous: false };
    const popis = () => $('#repairHistoryList');
    const kvar = () => popis().querySelector('[role="alert"]')?.textContent ?? '';
    for (const p of pokusaji) {
      trenutno = p;
      funkcije.length = 0;
      $('#toastWrap').replaceChildren();
      const sesija = (v: unknown) => localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(v ?? null));
      let gumb: HTMLButtonElement | null = null;
      if (p.radnja === 'otvori') {
        sesija(p.sesija);
        $('#repairHistoryBtn').click();
        await kad(() => mora(!popis().textContent!.includes('Učitavam'), 'popis se jos ucitava'));
      } else {
        sesija(VALJANA);
        $('#repairHistoryBtn').click();
        gumb = await kad(() => { const g = popis().querySelector<HTMLButtonElement>({ povuci: '[data-corpus-withdraw]', obrisi: '[data-repair-del]', preuzmi: '[data-repair-download]' }[p.radnja as 'povuci']); mora(g, 'nema gumba radnje'); return g!; });
        sesija(p.sesija ?? VALJANA);
        gumb.click();
        await kad(() => mora(!skriven('#authModal') || poruke() || kvar(), 'radnja nema ishoda'));
      }
      await mirno();
      stanja.push({ prijavaOtvorena: !skriven('#authModal'), popis: popis().textContent ?? '', poruka: kvar(), toast: poruke(), funkcije: [...funkcije], gumbRadi: !!gumb?.isConnected && !gumb.disabled });
      if (!skriven('#authModal')) $('#closeAuth').click();
      $('#closeRepairHistory').click();
      await mirno(10);
    }
    return [];
  });
  return stanja;
}

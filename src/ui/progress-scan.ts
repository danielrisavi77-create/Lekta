// Progres analize: POPIS FAZA, ne predstava.
//
// Do 2026-09-07 je ovdje bio i "rendgen": snop od 12 listova kroz koji putuje ravnina skena.
// Vlasnikov brif ga uklanja ("ne bih stavljao fake scanner preko cijelog viewporta"), a s njim
// su otisli i spinner, traka napretka i postotak. Ostaje ono sto korisniku govori istinu: koja
// je faza gotova, koja traje, koje jos nisu na redu.
//
// POSTENJE, jer je ovo ekran koji lako pocne lagati:
//   1. Faze idu po STVARNOM postotku iz analyze-docx.ts (osam pravih onProgress poziva), nikad
//      po tajmeru. Ako analiza stane, stane i prikaz.
//   2. Popis je doslovno taj popis poruka. `label` je bajt-identican izvoru i gard
//      (tests/progress-scan.test.ts) to usporeduje; `gotovo` je SAMO prikaz istog dogadaja u
//      proslom vremenu, pa taj ugovor ne dira.
//   3. Postotak se vise NIGDJE ne ispisuje. Motor ga daje kao pragove faza, ne kao mjeru
//      preostalog vremena, pa bi "37%" bila brojka koja tvrdi preciznost koju nema.
//   4. #progressMessage ostaje i dalje se azurira: aria-live citac govori istu recenicu, a
//      popis je aria-hidden ukras.

import './progress-scan.css';
import { resultRendererFor } from './results/result-renderer';
import type { LiveHandle } from './analysis-live/analysis-live';

/** Pragovi su DOSLOVNI postoci iz onProgress poziva u src/analysis/analyze-docx.ts.
 *  Ako se ondje promijene, ovdje se mora promijeniti isto (gard: tests/progress-scan.test.ts). */
/** `label` je DOSLOVAN tekst iz motora (gard ga usporeduje); `gotovo` je isti dogadaj u proslom
 *  vremenu, jer "Provjeravam oblikovanje" i "Provjereno oblikovanje" nisu ista tvrdnja. */
export interface ScanPhase { pct: number; label: string; gotovo: string }
export const SCAN_PHASES: readonly ScanPhase[] = [
  { pct: 8, label: 'Otvaram Word strukturu', gotovo: 'Otvoren Word dokument' },
  { pct: 18, label: 'Čitam stilove i odlomke', gotovo: 'Pročitani stilovi i odlomci' },
  { pct: 35, label: 'Provjeravam font, prored i margine', gotovo: 'Provjereni font, prored i margine' },
  { pct: 52, label: 'Provjeravam naslove, sadržaj i numeriranje', gotovo: 'Provjereni naslovi, sadržaj i numeriranje' },
  { pct: 68, label: 'Uspoređujem citatnice i literaturu', gotovo: 'Uspoređene citatnice i literatura' },
  { pct: 83, label: 'Provjeravam tablice, slike i poveznice', gotovo: 'Provjerene tablice, slike i poveznice' },
  { pct: 96, label: 'Izračunavam ocjenu usklađenosti', gotovo: 'Izračunata ocjena usklađenosti' },
];

export type PhaseState = 'done' | 'active' | 'pending';

/**
 * Stanje svake faze za dani postotak. CISTA funkcija, bez DOM-a, da se moze mjeriti.
 * Aktivna je ZADNJA faza ciji je prag dosegnut; sve prije nje su gotove. Na 100% nema
 * aktivne faze, sve su gotove: analiza je zavrsila i prikaz to ne smije prikazivati kao rad
 * koji jos traje.
 */
export function phaseStates(pct: number, phases: readonly ScanPhase[] = SCAN_PHASES): PhaseState[] {
  const value = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
  let activeIndex = -1;
  for (let i = 0; i < phases.length; i += 1) if (value >= phases[i].pct) activeIndex = i;
  return phases.map((_, i) => {
    if (value >= 100 || i < activeIndex) return 'done';
    if (i === activeIndex) return 'active';
    return 'pending';
  });
}

let mounted: { root: HTMLElement; items: HTMLElement[] } | null = null;

function mount(view: HTMLElement): { root: HTMLElement; items: HTMLElement[] } | null {
  if (view.querySelector('.pscan')) return mounted;

  const root = document.createElement('div');
  root.className = 'pscan';

  // Popis je citljiv oku, ali NE i citacu: `#progressView` je vec `role=status` s `aria-live`,
  // pa bi svaka promjena stanja inace bila izgovorena sedam puta. Recenicu nosi #progressMessage.
  const list = document.createElement('ol');
  list.className = 'pscan__phases';
  list.setAttribute('aria-hidden', 'true');
  const items = SCAN_PHASES.map((phase) => {
    const li = document.createElement('li');
    li.className = 'pscan__phase';
    li.dataset.state = 'pending';
    // Dva teksta stoje u DOM-u, a CSS bira koji se vidi: prebacivanje `textContent` po fazi
    // izgubilo bi potez koji tece preko elementa i trzalo bi prijelaz.
    const sad = document.createElement('span');
    sad.className = 'pscan__sad';
    sad.textContent = phase.label;
    const bilo = document.createElement('span');
    bilo.className = 'pscan__bilo';
    bilo.textContent = phase.gotovo;
    li.append(sad, bilo);
    list.append(li);
    return li;
  });

  root.append(list);
  // Ide iza naslova, prije napomene o lokalnosti; oboje su u markupu rute.
  const sidro = view.querySelector('.pv-local');
  if (sidro) sidro.before(root); else view.append(root);
  return { root, items };
}

/**
 * ANALIZA UZIVO (ALIGNMENT Z33) zamjenjuje ovaj popis faza. Njezin kod i CSS zive u LIJENOM
 * modulu `./analysis-live/analysis-live`, koji se ucitava tek kad analiza pocne, pa statican graf
 * rute `/rad/` raste samo za ovih nekoliko redaka. Iza `?resultRenderer=legacy` ostaje stari
 * popis faza, kao i stari ekran rezultata. Gard granice: tests/analysis-live.test.ts.
 *
 * REZULTAT NIKAD NE CEKA NI MODUL NI PRIKAZ (Codex Z33-02/03, vlasnik 2026-12-24). Dok modul ne stigne, ekran provjere je ovaj
 * kompaktni popis faza. Modul koji stigne dok analiza jos traje i prije nego je korisnik sam
 * pomaknuo prikaz preuzima ekran; inace ceka SLJEDECU analizu, da se veliki prikaz ne umetne pod
 * prstom ili usred rezultata. Modul koji nikad ne stigne ili baci pri montazi ostavlja kompaktni
 * popis faza.
 *
 * ROK UVOZA (Codex Z33-02, runda 2). Odbijen uvoz se ne pamti: sljedeca analiza pokusava ponovno
 * (npr. nakon oporavka mreze). Uvoz koji ne zavrsi u `ROK_UVOZA` otpusta slusace skrola i vise ne
 * preuzima OVU analizu; sljedeca analiza pokusava ponovno, a modul koji ipak stigne kasnije ostaje
 * zapamcen za nju.
 */
type Montaza = (view: HTMLElement) => LiveHandle;
const SKROL_TIPKE = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const SKROL_DOGADAJI = ['wheel', 'touchmove', 'keydown'] as const;
/** Koliko analiza ceka lijeni modul prije nego odustane od njega za sebe (rezultat ga nikad ne ceka). */
export const ROK_UVOZA = 10_000;
let modul: Promise<Montaza | null> | null = null;
let montaza: Montaza | null = null;
let handle: LiveHandle | null = null;
/** Prikaz uzivo OVE analize; `null` znaci kompaktni popis faza. */
let aktivan: LiveHandle | null = null;
let generacija = 0;
/** Rezultat ove analize je stigao: kasni modul vise ne preuzima ekran. */
let rezultatStigao = false;
let zadnjiPct = 0;

export const PORUKA_CEKAM_PRAVILA = 'Dohvaćam pravila fakulteta';

/**
 * EKRAN PROVJERE ODMAH (vlasnik 2026-12-24): na klik, prije nego pravila fakulteta stignu. Analiza
 * ceka pravila, ekran ne. Prikaz uzivo prethodne analize se uklanja (nosio bi njezin profil i retke),
 * a recenica sto se ceka je vidljiva dok je prvi pomak analize ne zamijeni.
 */
export function showRulesWait(fileName: string): void {
  generacija += 1;
  aktivan = null;
  handle = null;
  const view = document.getElementById('progressView');
  if (!view) return;
  view.querySelector(':scope > .z33')?.remove();
  delete view.dataset.z33;
  const file = view.querySelector<HTMLElement>('#progressFileName');
  if (file) { file.textContent = fileName; file.title = fileName; }
  const message = view.querySelector('#progressMessage');
  if (message) { message.textContent = PORUKA_CEKAM_PRAVILA; message.classList.remove('sr-only'); }
  renderProgressScan(0);
  view.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
}

/** Poziva se iz runAnalysis u app.ts kad analiza krene; `profile` je profil po kojem se mjeri. */
export function startLiveAnalysis(profile: unknown): void {
  generacija += 1;
  aktivan = null;
  rezultatStigao = false;
  zadnjiPct = 0;
  const view = document.getElementById('progressView');
  if (!view || resultRendererFor(document) === 'legacy') return;
  const moja = generacija;
  const pokreni = (m: Montaza | null): void => {
    if (!m || moja !== generacija) return;
    try {
      handle ??= m(view);
      handle.start(profile);
      handle.progress(zadnjiPct);
      aktivan = handle;
    } catch {
      // Prikaz ne smije srusiti analizu: ostaje popis faza.
      aktivan = null;
    }
  };
  if (montaza) { pokreni(montaza); return; }
  let skrolao = false;
  const naSkrol = (e: Event): void => {
    if (e.type !== 'keydown' || SKROL_TIPKE.has((e as KeyboardEvent).key)) skrolao = true;
  };
  for (const d of SKROL_DOGADAJI) window.addEventListener(d, naSkrol, { passive: true });
  if (!modul) {
    const pokusaj: Promise<Montaza | null> = import('./analysis-live/analysis-live').then(
      (m) => (montaza = m.mountAnalysisLive),
      () => {
        // Odbijen uvoz se ne pamti: sljedeca analiza pokusava ponovno.
        if (modul === pokusaj) modul = null;
        return null;
      },
    );
    modul = pokusaj;
  }
  const ovaj = modul;
  let otpusten = false;
  const otpusti = (): void => {
    otpusten = true;
    window.clearTimeout(rok);
    for (const d of SKROL_DOGADAJI) window.removeEventListener(d, naSkrol);
  };
  const rok = window.setTimeout(() => {
    otpusti();
    // Viseci uvoz: sljedeca analiza pokusava ponovno; kasni modul se ipak zapamti u `montaza`.
    if (modul === ovaj && !montaza) modul = null;
  }, ROK_UVOZA);
  void ovaj.then((m) => {
    if (otpusten) return;
    otpusti();
    if (!skrolao && !rezultatStigao) pokreni(m);
  });
}

/**
 * Rezultat stigao: ekran rezultata preuzima ODMAH, pa ovo ne vraca nista sto bi se cekalo (vlasnik
 * 2026-12-24). Prikaz uzivo samo posalje obavijest koju je korisnik zatrazio.
 */
export function finishLiveAnalysis(result: unknown): void {
  rezultatStigao = true;
  try { aktivan?.finish(result); } catch { /* prikaz ne smije srusiti analizu */ }
}

/** Poziva se iz progress() u app.ts uz svaki stvarni pomak analize. */
export function renderProgressScan(pct: number): void {
  const view = document.getElementById('progressView');
  if (!view) return;
  zadnjiPct = Number.isFinite(pct) ? pct : 0;
  try { aktivan?.progress(zadnjiPct); } catch { aktivan = null; }
  if (!mounted) mounted = mount(view);
  if (!mounted) return;
  const states = phaseStates(Number.isFinite(pct) ? pct : 0);
  mounted.items.forEach((li, i) => { li.dataset.state = states[i]; });
}

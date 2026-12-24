import { uploadCapBytes } from '../../repair/docx-budget';
import { IndexedDbDocumentSessionStore } from '../../session/indexeddb-document-session-store';
import { createLocalDocumentSession, sessionFragment } from '../../session/local-document-session';
import { mountIntakeController } from './intake-controller';
import { mountIntakeLive } from './intake-live';
import { prikaziUlazniListBroj } from './list-number';
import { playIntakeEntry } from './intake-motion';
import { mountPromoVideo } from './promo-video';
import { mountReadingProgress } from '../../ui/reading-progress';
import '../../shared/ui-boot';
// ULAZ NOSI TOCNO DVA GLASA, i to je odluka vlasnika, ne propust. Z7 papir ima mete koje
// `design/README.md` drzi podatkovnim glasom (broj lista, oznake zaglavlja, pecat, brojevi
// koraka), ali nalog Z7 zabranjuje dodavanje webfonta, pa se te mete crtaju `var(--ui)`-jem uz
// mjeru i razmak slova. Gard: `tests/entry-fonts.test.ts`.
import '../../shared/page-chrome.css';  // ulaz NE uvozi radnu povrsinu: vidi mjerenje u tom listu
import './intake.css';
// Prazan stol pod lampom: postojeci sloj dubine (snop, prasina, sjene) BEZ demo dokumenta i bez
// sekvence. Papir za ucitavanje je jedini predmet na stolu.
import '../../ui/hero-depth';

/**
 * ULAZ RUTE `/`: samo ucitavanje dokumenta.
 *
 * Nakon sto dokument prodje lokalni intake gate i spremi se u IndexedDB, preglednik ide na
 * `/rad/#session=<uuid>`. Sve ostalo (profil, analiza, nalaz, popravak, narudzba, prijava) zivi na
 * `/rad/`. Ova stranica NE UVOZI `src/ui/app.ts` i to je cijela poanta: analizator nosi pola
 * megabajta grafa, a ulazu treba jedna zona i jedan zapis.
 *
 * Intake gate se uvozi LIJENO, tek na prvi odabir: prije toga stranici ne treba nista sto cita
 * ZIP. Isti ugovor je imala grana `feature/intake-first-live`, ciji je ovo port.
 */

interface NavigatorWithDeviceMemory extends Navigator { readonly deviceMemory?: number }

function uploadLimitForCurrentDevice(): number {
  const deviceMemory = (navigator as NavigatorWithDeviceMemory).deviceMemory;
  const coarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return uploadCapBytes({ deviceMemory, coarsePointer });
}

function showUploadLimit(doc: Document, maxUploadBytes: number): void {
  const limit = Math.round(maxUploadBytes / (1024 * 1024));
  doc.querySelectorAll<HTMLElement>('[data-upload-limit]').forEach((element) => { element.textContent = `${limit} MB`; });
}

function openStore(): IndexedDbDocumentSessionStore | null {
  try {
    const factory = globalThis.indexedDB;
    return factory ? new IndexedDbDocumentSessionStore({ indexedDB: factory }) : null;
  } catch {
    return null;
  }
}

/** Pohrana koja ne postoji odbija zapis kao `unavailable`; kontroler tada nudi rad bez sesije. */
const refusingStore = {
  async put(): Promise<void> { throw Object.assign(new Error('IndexedDB nije dostupan'), { code: 'unavailable' }); },
  async delete(): Promise<void> { /* nema sto brisati */ },
};

/**
 * TIHA POVEZNICA "NASTAVI" za povratnika: `/` uvijek prikazuje upload, a ispod stoji jedna recenica
 * s imenom nedovrsenog rada. Korisnik bira; nista se ne preusmjerava samo od sebe.
 */
async function offerContinuation(doc: Document, store: IndexedDbDocumentSessionStore | null): Promise<void> {
  const host = doc.getElementById('intakeContinue');
  if (!host || !store) return;
  try {
    await store.deleteExpired();
    const [latest] = await store.list();
    if (!latest) return;
    const link = doc.createElement('a');
    link.href = `/rad/${sessionFragment(latest.id)}`;
    link.textContent = 'nastavi';
    const name = doc.createElement('strong');
    name.textContent = latest.name;
    host.replaceChildren('Imaš nedovršen rad: ', name, ' · ', link);
    host.hidden = false;
  } catch {
    // Nedostupna pohrana ovdje nije greska korisnika; poveznica se jednostavno ne nudi.
  }
}

function start(): void {
  // PANEL "PRILAGODI PRIKAZ" SE OD F10 (2026-09-23) MONTIRA U `shared/ui-boot.ts`, JEDNIM POZIVOM
  // ZA SVE RUTE, pa poziva odavde vise nema. Uvjet zbog kojeg je stajao prvi (postavke prije nego
  // se bilo sto animira, da korisnik s `data-motion="reduce"` ne vidi ulaznu sekvencu) je ocuvan:
  // `ui-boot` se uvozi IZNAD ovog modula i njegov `boot()` se izvrsi prije `start()`, a atribute
  // `data-motion`/`data-contrast`/`data-reading-font` ionako upisuje pre-paint skripta u <head>,
  // dakle prije prvog kadra, neovisno o montazi panela.
  const maxUploadBytes = uploadLimitForCurrentDevice();
  showUploadLimit(document, maxUploadBytes);
  // Broj ulaznog lista (Z7) ide PRIJE sekvence: zamjena "0001" -> stvaran broj mora se dogoditi
  // dok se papir jos slaze, a ne kao vidljiv skok nakon njega. Sirina je rezervirana u CSS-u
  // (tabularne znamenke), pa se redak ne trzne ni kad broj poraste na cetiri znamenke.
  prikaziUlazniListBroj(document);
  // Sekvenca ide PRIJE montaze kontrolera samo po redoslijedu poziva:
  // kontrolera samo po redoslijedu poziva: papir je klikabilan od prvog kadra jer se animiraju
  // iskljucivo `opacity` i `transform`.
  playIntakeEntry(document);
  const store = openStore();
  // ZIVI LIST (Z32): pribor uz list i vrata ubacivanja montiraju se PRIJE kontrolera, jer
  // kontroler od prvog klika pita smije li primiti dokument. Isti `location.search` koji putuje
  // na `/rad/` odlucuje i o predodabiru fakulteta, pa kartica i odrediste ne mogu tvrditi razlicito.
  const live = mountIntakeLive(document, { search: window.location.search });

  const controller = mountIntakeController(document, {
    maxUploadBytes,
    async inspectFile(file) {
      const { inspectDocxIntake } = await import('../../docx/intake-gate');
      return inspectDocxIntake(file);
    },
    async prepareFile(file) {
      const { prepareUpload } = await import('../../import/document-import');
      return (await prepareUpload(file)).file;
    },
    createSession: createLocalDocumentSession,
    persistentStore: store ?? refusingStore,
    // Kontekst sa SEO stranice fakulteta (`/?unit=...&utm_source=...`) putuje dalje na `/rad/`,
    // gdje ga `urlSelection` vec zna procitati. Bijelu listu i granice drzi `handoff-query.ts`.
    handoffSearch: () => window.location.search,
    navigate(path) { window.location.assign(path); },
    canAccept: live.canAccept,
    onBlocked: live.onBlocked,
    onFileChosen: live.onFileChosen,
    onSessionStored: live.onSessionStored,
  });
  // Ispustanje bilo gdje na ekranu (Z32 tocka 4) ide istim tokom kao ispustanje na list.
  live.poveziOdabir((file) => { void controller.selectFile(file); });

  void offerContinuation(document, store);
  // Promo ispod ulaza je neovisan o kontroleru; montira se zadnji jer nista od ulaza ne ceka na njega.
  mountPromoVideo(document);
  mountReadingProgress();
  // Isti marker kao na `/rad/` i u alatu za citate: slusaci su vezani, odabrana datoteka se ne gubi.
  document.documentElement.setAttribute('data-lekta-ready', '1');
}

start();

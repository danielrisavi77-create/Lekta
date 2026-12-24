import { unsupportedUploadMessage, uploadKind } from '../../import/upload-format';
import type { IntakeOk, IntakeVerdict } from '../../docx/intake-gate';
import {
  sessionFragment,
  type LocalDocumentSessionStore,
  type LocalDocumentSessionV1,
} from '../../session/local-document-session';
import { buildHandoffQuery } from './handoff-query';

/**
 * KONTROLER ULAZA na `/`: jedan dokument, lokalna provjera, zapis u IndexedDB, pa navigacija na
 * `/rad/#session=<uuid>`. Nista drugo. Portano s grane `feature/intake-first-live` (2026-08), gdje
 * je nosio 14 testova o utrkama i redoslijedu; ugovor je zadrzan, promijenjen je samo fallback.
 *
 * TRI UGOVORA KOJI SE NE SMIJU OLABAVITI:
 *
 * 1. NAVIGACIJA TEK NAKON USPJESNOG `put`. Poveznica na sesiju koja nije zapisana vodi u prazan
 *    zaslon; korisnik bi to dozivio kao izgubljen dokument. Zato se URL ne mijenja dok IndexedDB ne
 *    potvrdi zapis, a odbijen dokument OSTAJE na `/` s konkretnim razlogom.
 *
 * 2. UTRKE PO TOKENU. Sporiji stari odabir ne smije prebrisati noviji: svaki `selectFile` uzima nov
 *    token i svaki `await` ga ponovno provjerava. Kasno spremljena sesija napustenog odabira se
 *    brise, best-effort, i nikad ne blokira noviji dokument.
 *
 * 3. FALLBACK BEZ SPA HACKA. Grana je pri kvaru pohrane fetchala `/rad/`, brisala `<script>`ove i
 *    montirala radni prostor u istoj kartici (memory-workspace, 200 redaka). Plan to izricito
 *    odbacuje: degradirani slucaj ima jednostavan istinit odgovor. Ovdje se korisniku KAZE da
 *    pohrana nije dostupna i ponudi otvaranje `/rad/`, gdje dokument moze ubaciti ponovno i raditi
 *    u kartici bez spremanja. Dokument se ne prenosi kroz navigaciju: `File` ne prezivi
 *    `location.assign`, a lazno "nastavi" bez dokumenta bilo bi gore od iskrenog dodatnog klika.
 *
 * Ime datoteke ide iskljucivo kroz `textContent` (nikad HTML) i nikad se ne logira.
 */

export interface IntakeControllerDependencies {
  maxUploadBytes: number;
  inspectFile(file: File): Promise<IntakeVerdict>;
  /** Lokalna pretvorba `.odt` i PDF-a u interni `.docx`; greska nosi poruku za studenta. */
  prepareFile?(file: File): Promise<File>;
  createSession(file: File, intake: IntakeOk): Promise<LocalDocumentSessionV1>;
  persistentStore: Pick<LocalDocumentSessionStore, 'put' | 'delete'>;
  navigate(path: string): void;
  /**
   * Sirovi `location.search` ulazne stranice. Kroz `buildHandoffQuery` se iz njega prenosi samo
   * bijela lista (`unit`, `work`, `project`, `utm_*`) na `/rad/`, jer SEO stranice fakulteta vode
   * na `/?unit=...` a odrediste te kljuceve vec cita (`src/ui/selection-entry.ts`). Izostavljeno
   * ili prazno znaci: nema sto prenijeti, odrediste ostaje tocno kakvo je i prije bilo.
   */
  handoffSearch?: string | (() => string);
  /** Koliko se ceka izmedju "spremno" i navigacije, da prijelaz bude vidljiv; testovi daju 0. */
  transitionDelayMs?: number;
  /**
   * PRIBOR UZ LIST (Z32): smije li se korisnicka radnja (klik, tipka, ispustanje) pretvoriti u
   * odabir. Vrata otvara SAMO rok (odluka vlasnika 2026-09-27: fakultet nije uvjet, aplikacija ga
   * prepoznaje iz rada, a korisnik moze odabrati sam, `src/shared/intake-choice.ts`). Dok rok nije
   * odlucen, odgovor je `false` i kontroler ne otvara odabir datoteke ni ne prima ispusteni
   * dokument, nego zove `onBlocked`. Izostavljeno znaci "uvijek smije", pa kontroler bez pribora
   * (testovi, stari DOM) radi tocno kao prije.
   * Programski `selectFile` se NE gata: vrata su korisnicka radnja, ne tok provjere.
   */
  canAccept?(): boolean;
  /** Korisnik je pokusao ubaciti dokument prije nego je pribor spreman. */
  onBlocked?(): void;
  /** Ime odabrane datoteke, za zaglavlje lista (Z32 tocka 4). Zove se prije provjere. */
  onFileChosen?(name: string): void;
  /**
   * Sesija je POTVRDJENO zapisana i ovaj odabir je jos zivi; zove se prije prijelaza i navigacije.
   * Ulaz ovdje veze potvrdu fakulteta za id sesije, pa `/rad/` zna da je potvrda za ovaj rad.
   */
  onSessionStored?(sessionId: string): void;
}

export interface IntakeController {
  selectFile(file: File): Promise<void>;
  destroy(): void;
}

/** Odrediste kad pohrana ne radi: radna povrsina bez sesije, dokument se ubacuje ondje. */
export const WORKSPACE_WITHOUT_SESSION = '/rad/';

interface IntakeElements {
  stage: HTMLElement;
  dropzone: HTMLElement;
  input: HTMLInputElement;
  fileName: HTMLElement;
  status: HTMLElement;
  error: HTMLElement;
  memoryAction: HTMLButtonElement;
}

function requiredElement<T extends HTMLElement>(doc: Document, id: string): T {
  const element = doc.getElementById(id);
  if (!(element instanceof HTMLElement)) throw new Error(`Nedostaje intake element #${id}.`);
  return element as T;
}

function intakeElements(doc: Document): IntakeElements {
  return {
    stage: requiredElement(doc, 'intakeStage'),
    dropzone: requiredElement(doc, 'intakeDropzone'),
    input: requiredElement<HTMLInputElement>(doc, 'intakeFile'),
    fileName: requiredElement(doc, 'intakeFileName'),
    status: requiredElement(doc, 'intakeStatus'),
    error: requiredElement(doc, 'intakeError'),
    memoryAction: requiredElement<HTMLButtonElement>(doc, 'intakeMemoryAction'),
  };
}

function storageErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  return typeof error.code === 'string' ? error.code : null;
}

function formatBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10} MB`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function mountIntakeController(
  doc: Document,
  dependencies: IntakeControllerDependencies,
): IntakeController {
  const elements = intakeElements(doc);
  let selectionToken = 0;
  let storageRefused = false;
  // Racuna se pri navigaciji: izbor profila u traci (spremanje ili uklanjanje) mijenja
  // `location.search` (uklanja unit i work), pa montazna kopija bi vratila uklonjeni profil.
  // Oba odredista (sesija i rad bez pohrane) i dalje nose ISTI kontekst. Prazan query ostavlja
  // putanje bajt u bajt onakvima kakve su bile prije prijenosa.
  const handoffQuery = (): string => {
    const search = dependencies.handoffSearch;
    return buildHandoffQuery(typeof search === 'function' ? search() : search);
  };

  const setState = (state: string, statusText: string): void => {
    elements.stage.dataset.intakeState = state;
    elements.dropzone.setAttribute('aria-busy', state === 'checking' || state === 'saving' ? 'true' : 'false');
    elements.status.textContent = statusText;
  };

  const clearError = (): void => {
    elements.error.textContent = '';
    elements.error.hidden = true;
  };

  const showError = (message: string): void => {
    elements.stage.dataset.intakeState = 'error';
    elements.dropzone.setAttribute('aria-busy', 'false');
    elements.status.textContent = '';
    elements.error.textContent = message;
    elements.error.hidden = false;
    // Poruka stoji na listu, ali je odabir ili ispustanje moglo krenuti s pomaknute stranice.
    // `nearest` ne pomice nista kad se poruka vec vidi, a fokus se ne dira: cita je `role="alert"`.
    elements.error.scrollIntoView?.({ block: 'nearest' });
  };

  const resetStorageChoice = (): void => {
    storageRefused = false;
    elements.memoryAction.hidden = true;
    elements.memoryAction.disabled = false;
  };

  const selectFile = async (chosen: File): Promise<void> => {
    let file = chosen;
    const token = ++selectionToken;
    resetStorageChoice();
    clearError();
    elements.stage.classList.remove('intake-leaving');
    elements.fileName.textContent = file.name;
    dependencies.onFileChosen?.(file.name);
    // Velicina je NEOBAVEZNA meta: kontroler mora raditi i nad minimalnim DOM-om iz testova, gdje
    // je kartica dokumenta ne postoji. Ime ide kroz `textContent` kao i dosad, nikad kroz HTML.
    const fileSize = doc.getElementById('intakeFileSize');
    if (fileSize) fileSize.textContent = formatBytes(file.size);

    const kind = uploadKind(file.name);
    if (kind === 'unsupported' || (kind !== 'docx' && !dependencies.prepareFile)) {
      showError(unsupportedUploadMessage(file.name));
      return;
    }
    if (file.size > dependencies.maxUploadBytes) {
      showError(`Datoteka je prevelika. Najveća dopuštena veličina je ${formatBytes(dependencies.maxUploadBytes)}. Smanji slike u radu i spremi ga ponovno.`);
      return;
    }
    if (kind !== 'docx' && dependencies.prepareFile) {
      setState('checking', kind === 'pdf' ? 'Čitam PDF na tvom uređaju.' : 'Pripremam LibreOffice dokument na tvom uređaju.');
      try {
        file = await dependencies.prepareFile(file);
      } catch (error) {
        if (token === selectionToken) showError(error instanceof Error && error.message ? error.message : 'Rad nije moguće pročitati. Izvezi ga kao .docx i pokušaj ponovno.');
        return;
      }
      if (token !== selectionToken) return;
    }

    setState('checking', 'Provjeravam je li dokument siguran i spreman za lokalnu analizu.');
    let verdict: IntakeVerdict;
    try {
      verdict = await dependencies.inspectFile(file);
    } catch {
      if (token === selectionToken) {
        showError('Dokument trenutačno nije moguće provjeriti. Pokušaj ga ponovno odabrati.');
      }
      return;
    }
    if (token !== selectionToken) return;
    if (verdict.kind === 'reject') {
      showError(verdict.message);
      return;
    }

    let session: LocalDocumentSessionV1;
    try {
      session = await dependencies.createSession(file, verdict);
    } catch {
      if (token === selectionToken) {
        showError('Dokument nije moguće pripremiti za lokalni radni prostor.');
      }
      return;
    }
    if (token !== selectionToken) return;

    setState('saving', 'Spremam privatnu lokalnu sesiju u ovaj preglednik.');
    try {
      await dependencies.persistentStore.put(session);
    } catch (error) {
      if (token !== selectionToken) return;
      storageRefused = true;
      const quota = storageErrorCode(error) === 'quota';
      showError(quota
        ? 'Preglednik nema dovoljno prostora za sigurnu lokalnu pohranu ovog dokumenta.'
        : 'Privatna lokalna pohrana preglednika nije dostupna.');
      elements.memoryAction.hidden = false;
      return;
    }
    if (token !== selectionToken) {
      try {
        await dependencies.persistentStore.delete(session.id);
      } catch {
        // Best effort: kasno spremljena napustena sesija ne smije blokirati noviji odabir.
      }
      return;
    }

    // Veza potvrde i sesije ide PRIJE prijelaza: navigacija moze krenuti cim prijelaz istekne, a
    // `/rad/` cita vezu pri prvom ucitavanju. Kvar pisaca ne smije zaustaviti dokument koji je
    // vec siguran u pohrani; `/rad/` tada samo ne zna za potvrdu i pita kao i dosad.
    try {
      dependencies.onSessionStored?.(session.id);
    } catch {
      // Best effort: potvrda je udobnost, zapis dokumenta je ugovor.
    }
    clearError();
    setState('ready', 'Dokument je spreman. Otvaram korektorski stol.');
    elements.stage.classList.add('intake-leaving');
    // 420 ms, ne 180: odlazak papira traje 340 ms (`intake.css`), a to je jedini trenutak u kojem
    // korisnik vidi da je ISTI dokument presao u radni prostor. Kraca stanka rezala je animaciju
    // na pola, pa je prijelaz izgledao kao obicna navigacija. Testovi predaju 0 i ne cekaju nista.
    await delay(dependencies.transitionDelayMs ?? 420);
    if (token !== selectionToken) {
      try {
        await dependencies.persistentStore.delete(session.id);
      } catch {
        // Best effort: napustena spremljena sesija ne smije blokirati noviji odabir.
      }
      return;
    }
    dependencies.navigate(`${WORKSPACE_WITHOUT_SESSION}${handoffQuery()}${sessionFragment(session.id)}`);
  };

  const accepts = (): boolean => {
    if (!dependencies.canAccept || dependencies.canAccept()) return true;
    dependencies.onBlocked?.();
    return false;
  };

  // Gumb za rad bez pohrane stoji NA listu, pa njegov klik i tipka stizu i do plohe; ondje ne
  // smiju otvoriti odabir datoteke ni (kroz `preventDefault`) ponistiti radnju samog gumba.
  const fromMemoryAction = (event: Event): boolean => event.target === elements.memoryAction;

  const openPicker = (event: Event): void => {
    if (fromMemoryAction(event) || !accepts()) return;
    elements.input.click();
  };

  const onDropzoneKeydown = (event: KeyboardEvent): void => {
    if (fromMemoryAction(event) || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    openPicker(event);
  };

  const onInputChange = (): void => {
    const file = elements.input.files?.item(0);
    if (file) void selectFile(file);
    elements.input.value = '';
  };

  const onDragOver = (event: DragEvent): void => {
    event.preventDefault();
    elements.dropzone.classList.add('is-dragging');
  };

  const onDragLeave = (event: DragEvent): void => {
    event.preventDefault();
    elements.dropzone.classList.remove('is-dragging');
  };

  const onDrop = (event: DragEvent): void => {
    event.preventDefault();
    elements.dropzone.classList.remove('is-dragging');
    const file = event.dataTransfer?.files[0];
    if (file && accepts()) void selectFile(file);
  };

  const onMemoryAction = (): void => {
    // Samo nakon sto je pohrana STVARNO odbila zapis, i samo za trenutni odabir: kasni klik iz
    // starog stanja ne smije nikamo voditi.
    if (!storageRefused) return;
    elements.memoryAction.disabled = true;
    setState('memory-only', 'Otvaram korektorski stol bez spremanja. Ubaci dokument ondje; radi u ovoj kartici.');
    dependencies.navigate(`${WORKSPACE_WITHOUT_SESSION}${handoffQuery()}`);
  };

  elements.dropzone.addEventListener('click', openPicker);
  elements.dropzone.addEventListener('keydown', onDropzoneKeydown);
  elements.dropzone.addEventListener('dragover', onDragOver);
  elements.dropzone.addEventListener('dragleave', onDragLeave);
  elements.dropzone.addEventListener('drop', onDrop);
  elements.input.addEventListener('change', onInputChange);
  elements.memoryAction.addEventListener('click', onMemoryAction);

  return {
    selectFile,
    destroy(): void {
      selectionToken += 1;
      storageRefused = false;
      elements.dropzone.removeEventListener('click', openPicker);
      elements.dropzone.removeEventListener('keydown', onDropzoneKeydown);
      elements.dropzone.removeEventListener('dragover', onDragOver);
      elements.dropzone.removeEventListener('dragleave', onDragLeave);
      elements.dropzone.removeEventListener('drop', onDrop);
      elements.input.removeEventListener('change', onInputChange);
      elements.memoryAction.removeEventListener('click', onMemoryAction);
    },
  };
}

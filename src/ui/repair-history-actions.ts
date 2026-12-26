/**
 * Radnje u "Mojim popravcima": preuzimanje, brisanje i povlacenje privole za prilog korpusu.
 *
 * Prijava se otvara samo kad je potvrdjeno potrebna; svaki drugi neuspjeh dobiva poruku s uzrokom.
 * Neuspjeh ostaje napisan na kartici: toast nosi zelenu oznaku i nestaje, pa bi izgledao kao uspjeh.
 * Uspjeh se javlja iskljucivo uz potvrdu posluzitelja, jer je povlacenje privole i brisanje pravo korisnika.
 */
import type { ToastTone } from './toast';
import type { AccessAttempt } from '../auth/anonymous-session-flight';
import { awaitAbortable } from '../shared/await-abortable';
import { accessCause } from './repair-history-view';

export interface RepairHistoryActionDeps {
  access: (signal: AbortSignal) => Promise<AccessAttempt>;
  openAuth: (afterSignIn: () => void) => void;
  reload: () => void;
  toast: (message: string, tone: ToastTone) => void;
  signDownload: (token: string, path: string) => Promise<string>;
  deleteJob: (token: string, id: string) => Promise<{ ok: boolean }>;
  withdrawConsent: (token: string, id: string) => Promise<{ ok: boolean }>;
}

const ACCESS_TIMEOUT_MS = 30_000;

/** Poruka o neuspjehu na kartici posla; prazna poruka brise prethodnu. */
function showFailure(button: HTMLElement, message = ''): void {
  const card = button.closest('.history-card') ?? button.parentElement;
  card?.querySelector('[data-history-failure]')?.remove();
  if (!card || !message) return;
  const note = document.createElement('div');
  note.className = 'drop-error';
  note.dataset.historyFailure = '';
  note.setAttribute('role', 'alert');
  note.textContent = message;
  card.append(note);
}

/** Token (prazan kad prijava nije konfigurirana) ili `null` kad je razlog vec prikazan. */
async function tokenFor(button: HTMLElement, deps: RepairHistoryActionDeps, notDone: string): Promise<string | null> {
  showFailure(button);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ACCESS_TIMEOUT_MS);
  try {
    const { token, failure } = await awaitAbortable(deps.access(controller.signal), controller.signal);
    if (!failure) return token ?? '';
    showFailure(button, `${notDone} ${accessCause(failure)}`);
    if (failure === 'sign_in_required') deps.openAuth(deps.reload);
  } catch {
    showFailure(button, `${notDone} ${accessCause('unavailable')}`);
  } finally {
    clearTimeout(timer);
  }
  return null;
}

async function withdraw(button: HTMLButtonElement, deps: RepairHistoryActionDeps): Promise<void> {
  if (!confirm('Povući privolu za prilog korpusu? Pseudonimizirana kopija bit će obrisana sa servera.')) return;
  button.disabled = true;
  let done = false;
  try {
    const token = await tokenFor(button, deps, 'Privola nije povučena.');
    if (token === null) return;
    done = (await deps.withdrawConsent(token, button.dataset.corpusWithdraw || '').catch(() => ({ ok: false }))).ok === true;
    // Prekid nakon slanja ne govori je li posluzitelj zahtjev izvrsio, pa se ne tvrdi ni jedno ni drugo.
    if (!done) {
      showFailure(button, 'Nemamo potvrdu da je privola povučena. Pokušaj ponovno za koji trenutak.');
      return;
    }
    deps.toast('Privola je povučena, kopija je obrisana.', 'ok');
    deps.reload();
  } finally {
    if (!done) button.disabled = false;
  }
}

async function remove(button: HTMLButtonElement, deps: RepairHistoryActionDeps): Promise<void> {
  const token = await tokenFor(button, deps, 'Popravak nije obrisan.');
  if (token === null) return;
  if (!confirm('Trajno obrisati ovaj popravak? Original i popravljena datoteka bit će uklonjeni sa servera.')) return;
  button.disabled = true;
  const { ok } = await deps.deleteJob(token, button.dataset.repairDel || '').catch(() => ({ ok: false }));
  if (ok) {
    deps.toast('Popravak je obrisan.', 'ok');
    deps.reload();
  } else {
    button.disabled = false;
    showFailure(button, 'Nemamo potvrdu da je popravak obrisan. Pokušaj ponovno za koji trenutak.');
  }
}

async function download(button: HTMLButtonElement, deps: RepairHistoryActionDeps): Promise<void> {
  const token = await tokenFor(button, deps, 'Preuzimanje nije uspjelo.');
  if (token === null) return;
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Pripremam…';
  // RE-39: a.click() nakon mreznog poziva cesto je blokiran, pa se prazan tab otvara prije dohvata URL-a.
  const win = window.open('', '_blank');
  try {
    let url = await deps.signDownload(token, button.dataset.path || '');
    url += `${url.includes('?') ? '&' : '?'}download=${encodeURIComponent(button.dataset.name || 'popravljeno.docx')}`;
    if (win) {
      win.location.href = url;
    } else {
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.click();
    }
  } catch {
    win?.close();
    showFailure(button, 'Preuzimanje trenutačno nije moguće.');
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

export async function handleRepairHistoryClick(event: Event, deps: RepairHistoryActionDeps): Promise<void> {
  const find = (selector: string) => (event.target as Element).closest<HTMLButtonElement>(selector);
  const withdrawButton = find('[data-corpus-withdraw]');
  if (withdrawButton) return withdraw(withdrawButton, deps);
  const downloadButton = find('[data-repair-download]');
  if (downloadButton) return download(downloadButton, deps);
  const deleteButton = find('[data-repair-del]');
  if (deleteButton) return remove(deleteButton, deps);
}

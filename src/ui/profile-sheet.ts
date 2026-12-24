// LIST PROFILA. Isti put kao ostali modali (`trapModal`/`releaseModal`): zamka fokusa, inertna
// pozadina, povratak fokusa na okidac. Do 2026-09-07 su se kontrole samo OTKRIVALE na mjestu
// klasom `lek-izmjena`, pa nije bilo ni zamke fokusa ni izlaza tipkovnicom, a Tab je nastavljao
// u sadrzaj iza njih. Okidac u zajednickoj navigaciji (`data-site-chrome-profile`) nosi
// `aria-expanded` uskladjen sa stanjem lista.
//
// Izdvojeno iz src/ui/app.ts (2026-11-21) jer app.ts ima ratchet velicine
// (tests/ui-module-budget.test.ts): nova logika ide u zaseban modul, ne u app.ts.
import { missingProfileField } from './faculty-choice';
import { trapModal, releaseModal } from './modal-utils';

const profileTrigger = (): Element | null => document.querySelector('[data-site-chrome-profile]');

function setProfileSheet(open: boolean): void {
  const sheet = document.querySelector<HTMLElement>('#profileSheet');
  profileTrigger()?.setAttribute('aria-expanded', String(open));
  sheet?.classList.toggle('hidden', !open);
  clearMissingNote();
  if (open) trapModal(sheet);
  else releaseModal(sheet);
}

/** Poruka uz polje po id-ju izbornika: ista dva polja koja vraca `missingProfileField`. */
const MISSING_TEXT: Record<string, string> = { unitSelect: 'Odaberi fakultet', programSelect: 'Odaberi studij' };

let marked: HTMLSelectElement | null = null;

function describedBy(field: Element, id: string, add: boolean): void {
  const ids = (field.getAttribute('aria-describedby') ?? '').split(' ').filter((other) => other && other !== id);
  if (add) ids.push(id);
  if (ids.length) field.setAttribute('aria-describedby', ids.join(' '));
  else field.removeAttribute('aria-describedby');
}

function clearMissingNote(): void {
  if (!marked) return;
  const id = `${marked.id}Error`;
  document.getElementById(id)?.remove();
  describedBy(marked, id, false);
  marked.removeAttribute('aria-invalid');
  marked = null;
}

// Izbornikov vlastiti `onchange` (app.ts) izvrsi se prije ovoga, pa je stanje polja vec novo.
function dropStaleNote(): void {
  if (marked && marked !== missingProfileField()) clearMissingNote();
}

/** Fokus na izbornik koji jos trazi odabir, uz poruku sto nedostaje; `false` kad je profil potpun. */
export function focusMissingProfileField(): boolean {
  clearMissingNote();
  const field = missingProfileField();
  if (!field) return false;
  const note = document.createElement('p');
  note.id = `${field.id}Error`;
  note.className = 'field-error';
  note.textContent = MISSING_TEXT[field.id] ?? '';
  field.after(note);
  field.setAttribute('aria-invalid', 'true');
  describedBy(field, note.id, true);
  marked = field;
  document.querySelector('#profileSheet')?.addEventListener('change', dropStaleNote);
  field.focus();
  return true;
}

export function openProfileSheet(): void {
  setProfileSheet(true);
  // `trapModal` za 30 ms fokusira gumb za zatvaranje; isti rok zadan poslije njega dolazi iza.
  // Otvaranje samo fokusira: poruka dolazi tek na "Gotovo".
  setTimeout(() => missingProfileField()?.focus(), 30);
}

export function closeProfileSheet(): void {
  setProfileSheet(false);
}

/** Spaja okidac lista profila iz zajednicke navigacije; poziva se jednom pri pokretanju app.ts. */
export function wireProfileTrigger(): void {
  profileTrigger()?.addEventListener('click', openProfileSheet);
  // Mobilna navigacija skriva plocicu, pa tijelo /rad/ nosi vlastiti gumb za isti list.
  document.querySelector('#radProfilBtn')?.addEventListener('click', openProfileSheet);
}

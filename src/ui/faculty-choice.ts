/**
 * NEUTRALNO STANJE FAKULTETA: prazna vrijednost `#unitSelect` znaci "nije odabran".
 *
 * Katalog je do sada otvarao obrazac na FPZG-u, pa je student ciji dokument nije prepoznat vidio
 * karticu FPZG-a kao da je prepoznata. Stanje zivi u samom izborniku, bez zastavice sa strane:
 * svaki stvarni izvor (zapamcene postavke, `?unit=`, ulaz, sesija, detekcija, klik) upisuje
 * vrijednost, a dok je nitko ne upise, kartica i list profila ne imenuju nijedan fakultet.
 */
import { escapeHtml } from '../utils/helpers';
import { syncLevelHint } from './level-mismatch';

type Izbornik = HTMLSelectElement | null;

export function placeholderOption(text: string): string {
  return `<option value="" disabled selected>${text}</option>`;
}

/** Puni izbornik fakulteta; ustanova s jednom jedinicom nema izbora, inace se ceka odabir. */
export function fillUnitSelect(select: HTMLSelectElement, options: readonly string[]): void {
  select.innerHTML = (options.length === 1 ? '' : placeholderOption('Odaberi fakultet')) + options.join('');
}

export function facultyMissing(doc: Document = document): boolean {
  const unit = doc.querySelector('#unitSelect') as Izbornik;
  return !!unit && !unit.value;
}

/** Izbornik koji jos trazi odabir: prvo fakultet, zatim studij kad ih je vise. */
export function missingProfileField(doc: Document = document): HTMLSelectElement | null {
  if (facultyMissing(doc)) return doc.querySelector('#unitSelect');
  const program = doc.querySelector('#programSelect') as Izbornik;
  return program && program.options.length > 1 && !program.value ? program : null;
}

let detected = '';

/** Pamti fakultet koji je u obrazac donijela samo detekcija; ostali izvori ga ne biljeze. */
export function noteDetectedUnit(previous: string, unit: string): void {
  if (previous !== unit) detected = unit;
}

/**
 * Fakultet koji je ostao iz prethodnog dokumenta, bez ijedne potvrde korisnika, ne vrijedi za novi
 * rad: prazni ustanovu i vraca `true`, a pozivatelj ponovno puni fakultete.
 */
export function dropStaleUnit(doc: Document = document): boolean {
  const institution = doc.querySelector('#institutionSelect') as Izbornik;
  if (!detected || !institution || (doc.querySelector('#unitSelect') as Izbornik)?.value !== detected) return false;
  detected = '';
  institution.value = '';
  return true;
}

/** Izricit odabir u izborniku nadjacava porijeklo iz detekcije. */
export function forgetDetectedUnit(): void {
  detected = '';
}

/** Sazetak u listu profila dok fakultet nije odabran. */
const UNKNOWN_FACULTY_NOTE = '<div class="pcard-label">Tvoj profil</div>'
  + '<p>Fakultet još nije odabran. Upiši njegov naziv ili ga pronađi na popisu.</p>';

/** Kartica bez fakulteta, statusa pravila i stila citiranja: nijedan od njih jos nije poznat. */
export function renderUnknownFacultyCard(reading: boolean, institutionChosen: boolean): string {
  if (reading) {
    return '<div class="ap-kartica"><div class="ap-tijelo"><div class="ap-ustanova">Tražim fakultet u dokumentu…</div></div></div>';
  }
  return '<div class="ap-kartica ap-nesigurno"><div class="ap-tijelo">'
    // Odabrano sveuciliste bez fakulteta je korisnikov medjukorak, ne ishod citanja dokumenta.
    + `<div class="ap-ustanova">${institutionChosen ? 'Fakultet nije odabran' : 'Fakultet nije prepoznat'}</div></div>`
    + `<p class="ap-upozorenje" role="status">${institutionChosen ? '' : 'U dokumentu nije pronađen naziv fakulteta. '}`
    + 'Odaberi svoj fakultet i studij prije provjere.</p>'
    + '<div class="ap-akcije">'
    + '<button class="btn btn-ghost btn-sm" type="button" data-change-profile>Otvori profil</button>'
    + '</div></div>';
}

/** Crta neutralno stanje na karticu i u list profila; `false` kad je fakultet odabran. */
export function showUnknownFaculty(reading: boolean, doc: Document = document): boolean {
  if (!facultyMissing(doc)) return false;
  syncLevelHint(doc); // bez studija nema ni proturjecja; stara napomena se uklanja
  const note = doc.querySelector('#profileNote');
  if (note) note.innerHTML = UNKNOWN_FACULTY_NOTE;
  const card = doc.querySelector('#analyzeProfile');
  const institution = doc.querySelector('#institutionSelect') as Izbornik;
  if (card) card.innerHTML = renderUnknownFacultyCard(reading, !!institution?.value);
  return true;
}

/** Znacka u listu profila s onim sto je detekcija prepoznala; vraca istu recenicu za obavijest. */
export function showDetectedContext(parts: ReadonlyArray<string | null>, doc: Document = document): string {
  const sentence = `Prepoznato iz dokumenta: ${parts.filter(Boolean).join(' · ')}.`;
  const badge = doc.querySelector('#detectBadge');
  if (badge) {
    badge.innerHTML = `<i data-lucide="info"></i> ${escapeHtml(sentence)} Provjeri i ispravi po potrebi.`;
    badge.classList.remove('hidden');
    window.__lektaIcons?.();
  }
  return sentence;
}

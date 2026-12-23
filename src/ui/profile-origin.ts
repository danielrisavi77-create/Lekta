/**
 * PORIJEKLO ODABIRA: sto je korisnik potvrdio u ovom posjetu, sto pise u dokumentu, a sto je samo
 * pretpostavka. Zapamcene postavke, ranija detekcija i pocetne vrijednosti obrasca smiju popuniti
 * izbornike, ali ne smiju izgledati kao prepoznate ni bez klika odrediti po kojim se pravilima
 * rad ocjenjuje. Izmjereno: ista datoteka pod FFRI pravilima daje 92 kao diplomski rad i 98 kao
 * seminarski, a 92 uz Harvard i 90 uz Vancouver, pa ni vrsta rada ni stil nisu bezazleni.
 *
 * `chosen` pise samo korisnikova radnja (izbornik, "Gotovo", gumb provjere), poveznica te profil
 * s ulaza ili iz sesije. Usporedba ide po vrijednosti, pa nova verzija istog rada ne pita ponovno.
 */
import type { CoverReading } from './cover-reading';
import type { DetectedContext } from './profile-detect';

/** Recenice za korisnika; prazno znaci da nema sto potvrditi. */
export interface Assumptions {
  readonly faculty: string;
  readonly work: string;
  readonly style: string;
}

const NO_READING: CoverReading = { ctx: null, work: '', university: false };
const NOTHING = { unit: '', program: '', work: '', style: '' };
let chosen = { ...NOTHING };
let faculty = '';
let documentWork = '';
let read = false;
let carriedWork = false;
let documentProgram = '';

const field = (doc: Document, id: string): HTMLSelectElement | null => doc.querySelector(`#${id}`);
const value = (doc: Document, id: string): string => field(doc, id)?.value ?? '';
const label = (doc: Document, id: string): string => field(doc, id)?.selectedOptions[0]?.textContent?.trim() ?? '';

const facultyChosen = (doc: Document): boolean => !!chosen.unit
  && chosen.unit === value(doc, 'unitSelect') && chosen.program === value(doc, 'programSelect');

function facultyNote({ ctx, university }: CoverReading, interrupted: boolean, locked: string | null, doc: Document): string {
  const unit = value(doc, 'unitSelect');
  if (locked && (locked === unit || locked === ctx?.unitId)) return '';
  if (ctx && !interrupted) {
    if (!ctx.unitAssumed || ctx.unitId === chosen.unit) return '';
    const place = ctx.institutionName && ctx.institutionName !== ctx.unitName ? ctx.institutionName : ctx.unitName;
    // Ime uz mentora ili u naslovu rada isto je pretpostavka, a sveuciliste tada moze pisati.
    return university
      ? `Dokument ne potvrđuje kojem fakultetu rad pripada. Pretpostavljeno je: ${ctx.unitName}, ${place}.`
      : `Sveučilište nije navedeno u dokumentu. Pretpostavljeno je: ${place}.`;
  }
  if (!unit || facultyChosen(doc) || (ctx?.unitId === unit && !ctx.unitAssumed)) return '';
  const previous = `Ponuđen je prethodni odabir: ${label(doc, 'unitSelect')}.`;
  return ctx
    ? `U dokumentu je pronađen drugi fakultet ili sveučilište nije jasno. ${previous}`
    : `Fakultet nije pronađen u dokumentu. ${previous}`;
}

/**
 * Biljezi sto dokument kaze, prije nego se obrazac popuni. `interrupted`: korisnik je mijenjao
 * obrazac dok se dokument citao, pa se nalaz ne primjenjuje. `locked`: fakultet potvrden na ulazu.
 */
export function noteReading(reading: CoverReading | null, interrupted: boolean, locked: string | null, doc: Document = document): void {
  const known = reading ?? NO_READING;
  const work = value(doc, 'workType');
  carriedWork = read && work !== documentWork && work !== chosen.work;
  read = true;
  faculty = facultyNote(known, interrupted, locked, doc);
  documentWork = known.work;
  if (!interrupted && known.ctx?.program) documentProgram = known.ctx.program;
}

/** Vrsta rada koja pise u ucitanom dokumentu; jaca je od zadane vrste po razini studija. */
export const workInDocument = (): string => documentWork;

/** Vrsta rada u obrascu je nepotvrdena pretpostavka iz prethodnog dokumenta, pa ne proturjeci novom. */
export const workWasAssumed = (): boolean => carriedWork;

/** Vrsta rada koju je korisnik u ovom posjetu potvrdio uz prikazani fakultet i studij. */
export const chosenWork = (doc: Document = document): string => (facultyChosen(doc) ? chosen.work : '');

/** Studij koji je korisnik u ovom posjetu potvrdio na tom fakultetu; nova verzija ga ne gubi. */
export const chosenProgram = (unit: string): string => (chosen.unit === unit ? chosen.program : '');

/** Je li prikazani studij dosao iz dokumenta ili od korisnika, a ne kao prvi s popisa. */
export const programKnown = (doc: Document = document): boolean =>
  facultyChosen(doc) || (!!documentProgram && documentProgram === value(doc, 'programSelect'));

/** Smije li popunjen obrazac vrijediti bez klika: studij pise u dokumentu ili ga je korisnik vec potvrdio. */
export const readingStands = (ctx: DetectedContext, doc: Document = document): boolean =>
  !faculty && (!!ctx.program || facultyChosen(doc));

/** Klik na "Gotovo" ili gumb provjere potvrduje sve sto kartica u tom trenutku prikazuje. */
export function confirmShown(doc: Document = document): void {
  chosen = {
    unit: value(doc, 'unitSelect'), program: value(doc, 'programSelect'),
    work: value(doc, 'workType'), style: value(doc, 'citationStyle'),
  };
  if (faculty) doc.querySelector('#detectBadge')?.classList.add('hidden');
  faculty = '';
}

/** Primijenjen je odabir s poveznice, ulaza, iz sesije ili povijesti; vrijedi samo ono sto je obrazac prihvatio. */
export function confirmApplied(ids: Record<string, string | undefined>, doc: Document = document): void {
  if (ids.unit && ids.unit === value(doc, 'unitSelect')) {
    chosen.unit = ids.unit;
    chosen.program = value(doc, 'programSelect');
    faculty = '';
  }
  if (ids.workType && ids.workType === value(doc, 'workType')) chosen.work = ids.workType;
  if (ids.citation && ids.citation === value(doc, 'citationStyle')) chosen.style = ids.citation;
}

/** Promjena jednog izbornika potvrduje samo njega: druga vrsta rada nije potvrda fakulteta. */
export function confirmField(selector: string, doc: Document = document): void {
  if (selector === '#workType') chosen.work = value(doc, 'workType');
  if (selector === '#citationStyle') chosen.style = value(doc, 'citationStyle');
  if (selector === '#institutionSelect' || selector === '#unitSelect') faculty = '';
  if (!faculty && /institution|unit|program/.test(selector)) {
    chosen.unit = value(doc, 'unitSelect');
    chosen.program = value(doc, 'programSelect');
  }
}

/** Sto kartica mora reci prije provjere. `styleAssumed`: stil je pocetna vrijednost koju profil ne propisuje. */
export function assumptions(styleAssumed: boolean, doc: Document = document): Assumptions {
  const work = value(doc, 'workType');
  return {
    faculty,
    work: work && work !== documentWork && work !== chosen.work
      ? `Vrsta rada nije pronađena u dokumentu. Pretpostavljeno je: ${label(doc, 'workType')}.` : '',
    style: styleAssumed && value(doc, 'citationStyle') !== chosen.style
      ? `Pravila profila ne određuju stil citiranja. Pretpostavljeno je: ${label(doc, 'citationStyle')}.` : '',
  };
}

export const NO_ASSUMPTIONS: Assumptions = { faculty: '', work: '', style: '' };

/** Samo za testove: novi posjet. */
export function resetOrigin(): void {
  chosen = { ...NOTHING };
  faculty = documentWork = documentProgram = '';
  read = carriedWork = false;
}

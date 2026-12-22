/**
 * RASPORED OBRANA FPZG-a: cista logika nad `data/submission/fpzg-calendar.json`.
 *
 * Pravilo koje ovaj modul drzi: ISTEKAO ROK SE NIKAD NE NUDI kao aktivan i nikad ne blokira. Do
 * 2026-12-22 je izbornik bez buducih rokova birao zadnji prosli (`entries.at(-1)`), pa je paket
 * datoteka bio trajno "NIJE SPREMNO" bez ijednog nacina da se to popravi. Kad buducih rokova nema,
 * odgovor je `null` i sucelje to kaze (`NEMA_ROKOVA`), umjesto da posudi proslogodisnji datum.
 *
 * `now` se prima, ne cita, da test ne ovisi o danu pokretanja.
 */
export type FpzgScheduleType = 'final' | 'graduate';

export interface FpzgDeadlineEntry {
  id: string;
  label: string;
  /** Zavrsni rad: razdoblje obrana. */
  start?: string;
  end?: string;
  cohorts?: string[];
  /** Diplomski rad: zakljucavanje popisa i obrane. */
  cutoff?: string;
  defenseStart?: string;
  defenseEnd?: string;
  mentorDraftDeadline?: string;
}

export interface FpzgCalendar {
  academicYear: string;
  sourceDate: string;
  sources: Array<{ title: string; url: string }>;
  final: { topicDeadline: string; windows: FpzgDeadlineEntry[] };
  graduate: { topicDeadline: string; sessions: FpzgDeadlineEntry[] };
}

export type DeadlineStateKey = 'closed' | 'active' | 'cutoff' | 'upcoming';
export interface DeadlineState { key: DeadlineStateKey; label: string }

export const NEMA_ROKOVA = 'Za ovu akademsku godinu nema unesenih rokova. Datume provjeri u Studentskoj referadi.';

const krajDana = (iso: string): number => new Date(`${iso}T23:59:59`).getTime();
const prvi = (x: FpzgDeadlineEntry): string => String(x.defenseStart || x.start || '');
const zadnji = (x: FpzgDeadlineEntry): string => String(x.defenseEnd || x.end || '');

export function deadlineState(entry: FpzgDeadlineEntry, now: number = Date.now()): DeadlineState {
  const cutoff = entry.cutoff ? new Date(entry.cutoff).getTime() : null;
  if (now > krajDana(zadnji(entry))) return { key: 'closed', label: 'rok završen' };
  if (now >= new Date(`${prvi(entry)}T00:00:00`).getTime()) return { key: 'active', label: 'obrane u tijeku' };
  if (cutoff !== null && now > cutoff) return { key: 'cutoff', label: 'rok prijave prošao' };
  return { key: 'upcoming', label: 'nadolazeći rok' };
}

/** Rokovi koji jos nisu zavrsili, redom iz kalendara. Prazan niz znaci da nema sto ponuditi. */
export function openDeadlines(
  calendar: FpzgCalendar,
  type: FpzgScheduleType | null,
  cohort: string,
  now: number = Date.now(),
): FpzgDeadlineEntry[] {
  const svi = type === 'final' ? calendar.final.windows.filter((x) => x.cohorts?.includes(cohort))
    : type === 'graduate' ? calendar.graduate.sessions
      : [];
  return svi.filter((x) => deadlineState(x, now).key !== 'closed');
}

/** Izbor korisnika ako jos vrijedi, inace prvi rok za koji se jos moze prijaviti, inace `null`. */
export function chosenDeadline(
  entries: readonly FpzgDeadlineEntry[],
  id: string | null | undefined,
  now: number = Date.now(),
): FpzgDeadlineEntry | null {
  return entries.find((x) => x.id === id)
    ?? entries.find((x) => !(x.cutoff && now > new Date(x.cutoff).getTime()))
    ?? entries[0]
    ?? null;
}

/** Godina prije kalendarske: "2026./2027." daje "2025./2026.". */
export function previousAcademicYear(year: string): string {
  const pocetak = Number.parseInt(year, 10);
  return `${pocetak - 1}./${pocetak}.`;
}

export function hrDate(value: string | null | undefined, withTime = false): string {
  if (!value) return '?';
  const d = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return new Intl.DateTimeFormat('hr-HR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(d);
}

export function dateRange(a: string | undefined, b: string | undefined): string {
  return `${hrDate(a)} do ${hrDate(b)}`;
}

const MJESECI = ['siječnja', 'veljače', 'ožujka', 'travnja', 'svibnja', 'lipnja', 'srpnja', 'kolovoza', 'rujna', 'listopada', 'studenoga', 'prosinca'];

/** "23. siječnja 2027." iz ISO datuma, bez vremenske zone (cita se zapisani dan). */
export function hrLongDate(iso: string): string {
  const [g, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d}. ${MJESECI[(m ?? 1) - 1]} ${g}.`;
}

/**
 * FPZG kalendar predaje (CLAUDE.md backlog 1 i 3). Hidrira
 * data/submission/fpzg-calendar.json. Engine ga cita dinamicki (rokovi po vrsti
 * rada); oblik drzi `FpzgCalendar`, pa krivo ime polja rusi tsc.
 */
import rawCalendar from '../../data/submission/fpzg-calendar.json';
import rawDeadlines from '../../data/submission/academic-deadlines.json';
import type { FpzgCalendar } from './fpzg-schedule';
import type { AcademicDeadlineEntry } from './types';

export const FPZG_SUBMISSION_CALENDAR: FpzgCalendar = rawCalendar;

/**
 * Registar potvrdenih rokova predaje (data/submission/academic-deadlines.json).
 * Prazan niz je ispravno pocetno stanje; findConfirmedDeadline vrati null dok se
 * ne unesu potvrdeni rokovi, pa se toggle podsjetnika ne prikazuje. Vidi README.
 */
export const ACADEMIC_DEADLINES = rawDeadlines as AcademicDeadlineEntry[];

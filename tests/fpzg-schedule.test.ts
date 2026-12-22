/**
 * Istekao rok se nikad ne nudi, a godine i datumi u tekstu dolaze iz kalendara (2026-12-22).
 * Kvar: svi rokovi 2025./2026. su prosli, izbornik je nudio zadnji prosli i "Datoteke" su bile
 * trajno NIJE SPREMNO.
 */
import { describe, expect, it } from 'vitest';
import calendarJson from '../data/submission/fpzg-calendar.json';
import evidence from '../data/submission/fpzg-calendar-evidence.json';
import deadlines from '../data/submission/academic-deadlines.json';
import {
  chosenDeadline, deadlineState, hrLongDate, NEMA_ROKOVA, openDeadlines, type FpzgCalendar, type FpzgScheduleType,
} from '../src/submission/fpzg-schedule';
import { addFpzgProcedure } from '../src/submission/fpzg-procedure';
import { deadlineBoard, deadlineBoardHtml, renderDeadlineFields } from '../src/ui/deadline-calendar-view';
import { findUpcomingDeadline } from '../src/submission/deadline-registry';
import type { AcademicDeadlineEntry } from '../src/submission/types';

const calendar = calendarJson as FpzgCalendar;
const DAN = 86_400_000;
const at = (iso: string): number => new Date(iso).getTime();

function items(type: FpzgScheduleType, cal: FpzgCalendar, now: number, mode: 'text' | 'av' = 'text') {
  const out: Array<{ id: string; label: string; description: string; section?: string }> = [];
  addFpzgProcedure({
    profileId: 'p', kind: { type, label: 'x', mode }, calendar: cal,
    deadline: chosenDeadline(openDeadlines(cal, type, 'current', now), null, now), before: true, after: true,
  }, (id, label, description, _blocking, section) => out.push({ id, label, description, section }));
  return out;
}

/** Isti kalendar, sve pomaknuto godinu unatrag: tocno stanje koje je proizvelo kvar. */
const prosla = JSON.parse(JSON.stringify(calendar).replaceAll('2027', '2025').replaceAll('2026', '2024')) as FpzgCalendar;

describe('FPZG rokovi', () => {
  it('ni jedan dan u godini ne nudi zavrsen rok, a ponudjeni je onaj za koji se jos moze prijaviti', () => {
    for (let now = at('2026-12-22T12:00:00'); now < at('2027-12-01T12:00:00'); now += DAN) {
      for (const [type, cohort] of [['final', 'current'], ['final', 'carried'], ['graduate', 'current']] as const) {
        const open = openDeadlines(calendar, type, cohort, now);
        expect(open.every((x) => deadlineState(x, now).key !== 'closed')).toBe(true);
        const izbor = chosenDeadline(open, 'final-special', now); // proslogodisnji id iz spremljenih postavki
        expect(izbor === null).toBe(open.length === 0);
        const prijavljiv = open.find((x) => !x.cutoff || at(x.cutoff) >= now);
        if (prijavljiv) expect(izbor?.id).toBe(prijavljiv.id);
      }
    }
  });

  it('danas ima buducih rokova, novoupisani zavrsni nema prvi integrirani', () => {
    const now = at('2026-12-22T12:00:00');
    expect(openDeadlines(calendar, 'final', 'current', now).map((x) => x.id)[0]).toBe('final-2027-integrated-2');
    expect(openDeadlines(calendar, 'final', 'carried', now).map((x) => x.id)[0]).toBe('final-2027-integrated-1');
    expect(chosenDeadline(openDeadlines(calendar, 'graduate', 'current', now), null, now)?.id).toBe('grad-2027-february');
  });

  it('bez buducih rokova sucelje to kaze, upucuje u referadu i ne trazi potvrdu proslog datuma', () => {
    for (const type of ['final', 'graduate'] as const) {
      expect(chosenDeadline(openDeadlines(prosla, type, 'current'), 'final-2025-special')).toBeNull();
      const html = deadlineBoardHtml(deadlineBoard(prosla, type, 'current', null), 'FPZG');
      expect(html).toContain(NEMA_ROKOVA);
      expect(html).not.toMatch(/20\d\d/);
      const rokovi = items(type, prosla, Date.now()).filter((x) => x.section === 'Rokovi');
      expect(rokovi[0]?.description).toBe(NEMA_ROKOVA);
      expect(rokovi.map((x) => x.label + x.description).join(' ')).not.toMatch(/20\d\d/);
    }
  });

  it('izbornik: prosli rokovi nisu opcije, a natpisi kohorte prate godinu kalendara', () => {
    document.body.innerHTML = `<div id="fpzgCohortField"><label>Status završnog rada u 2025./2026.</label><select id="fpzgCohort"><option value="current">a</option><option value="carried">b</option></select></div>
      <div id="fpzgDeadlineField"><select id="fpzgDeadline"></select><div id="fpzgDeadlineHelp"></div></div>`;
    renderDeadlineFields(document, prosla, 'final', false, 'current');
    const select = document.getElementById('fpzgDeadline') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['']);
    expect(select.disabled).toBe(true);
    expect(document.getElementById('fpzgDeadlineHelp')?.textContent).toBe(NEMA_ROKOVA);
    renderDeadlineFields(document, calendar, 'final', false, 'current');
    expect(document.getElementById('fpzgCohortField')?.textContent).toContain('2026./2027.');
    expect(document.getElementById('fpzgCohortField')?.textContent).toContain('prenesen iz 2025./2026.');
  });

  it('datumi u tekstu obveza dolaze iz kalendara', () => {
    const now = at('2026-12-22T12:00:00');
    const pomaknut = JSON.parse(JSON.stringify(calendar).replaceAll('2027', '2031').replaceAll('2026', '2030')) as FpzgCalendar;
    for (const type of ['final', 'graduate'] as const) {
      const tekst = items(type, pomaknut, now).map((x) => `${x.id} ${x.label} ${x.description} ${x.section}`).join('\n');
      expect(tekst).toContain(hrLongDate(pomaknut[type].topicDeadline));
      expect([...tekst.matchAll(/20\d\d/g)].map((m) => m[0]).filter((g) => g !== '2030' && g !== '2031')).toEqual([]);
    }
  });

  it('svaki unos ima doslovan citat s istim danima, a oznake iz prosle godine se ne vracaju', () => {
    const claims = new Map(evidence.claims.map((c) => [c.target, c]));
    const dan = (iso: string): string => `${Number(iso.slice(8, 10))}.`;
    for (const x of [...calendar.final.windows, ...calendar.graduate.sessions]) {
      expect(x.id).toMatch(/-2027-/); // rucne potvrde se spremaju pod ovim id-em
      const c = claims.get(x.id);
      expect(c?.locator, x.id).toBeTruthy();
      const uCitatu = [x.end, x.defenseStart, x.defenseEnd, x.cutoff, x.mentorDraftDeadline].filter((v): v is string => !!v);
      for (const d of uCitatu) expect(c?.quote, `${x.id} ${d}`).toContain(dan(d));
    }
    for (const t of ['final', 'graduate'] as const) expect(claims.get(`${t}.topicDeadline`)?.quote).toContain(hrLongDate(calendar[t].topicDeadline));
  });

  it('registar podsjetnika ima iste krajnje rokove kao kalendar, oznacene kao neprovjerene rukom', () => {
    const nadolazeci = findUpcomingDeadline({ facultyId: 'fpzg', workType: 'diplomski' }, deadlines as AcademicDeadlineEntry[], new Date('2026-12-22T12:00:00Z'));
    expect(nadolazeci?.deadlineDate).toBe('2027-01-29');
    expect(nadolazeci?.confirmed).toBe(false);
    const novi = new Set(deadlines.filter((x) => x.facultyId === 'fpzg' && x.academicYear === '2026/2027').map((x) => x.deadlineDate));
    expect([...novi].sort()).toEqual(calendar.graduate.sessions.map((x) => x.cutoff!.slice(0, 10)).sort());
  });
});

/** Prikaz FPZG rokova: izbornik uz profil i ploca u spremnosti za predaju. Logika: `submission/fpzg-schedule`. */
import { escapeHtml } from '../utils/helpers';
import {
  chosenDeadline, dateRange, deadlineState, hrDate, NEMA_ROKOVA, openDeadlines, previousAcademicYear,
  type FpzgCalendar, type FpzgDeadlineEntry, type FpzgScheduleType,
} from '../submission/fpzg-schedule';

export interface DeadlineBoard {
  academicYear: string;
  type: FpzgScheduleType;
  cohort: string;
  selectedId: string | null;
  milestones: Array<{ label: string; date: string }>;
  entries: FpzgDeadlineEntry[];
}

export function deadlineBoard(
  calendar: FpzgCalendar, type: FpzgScheduleType, cohort: string, deadline: FpzgDeadlineEntry | null,
): DeadlineBoard {
  return {
    academicYear: calendar.academicYear,
    type,
    cohort,
    selectedId: deadline?.id ?? null,
    milestones: type === 'final'
      ? [{ label: 'Tema i mentor odobreni', date: calendar.final.topicDeadline }]
      : [{ label: 'Tema i obrazac D1', date: calendar.graduate.topicDeadline }],
    entries: openDeadlines(calendar, type, cohort),
  };
}

export function deadlineBoardHtml(board: DeadlineBoard | null | undefined, profileLabel: string): string {
  if (!board) return '';
  const naslov = `Godišnji rokovi · ${escapeHtml(profileLabel || 'FPZG')}`;
  if (!board.entries.length) return `<section class="deadline-board"><div class="deadline-board-head"><div><h3>${naslov}</h3><p>${escapeHtml(NEMA_ROKOVA)}</p></div></div></section>`;
  const milestones = board.milestones.map((m) => `<span class="deadline-milestone"><strong>${escapeHtml(m.label)}:</strong> ${escapeHtml(hrDate(m.date))}</span>`).join('');
  const cards = board.entries.map((x) => {
    const state = deadlineState(x);
    const selected = x.id === board.selectedId;
    const cutoff = x.cutoff ? `<p><strong>Krajnji rok:</strong> ${escapeHtml(hrDate(x.cutoff, true))}</p>` : '<p><strong>Prijava:</strong> najmanje 3 radna dana prije obrane</p>';
    const mentor = x.mentorDraftDeadline ? `<p><strong>Završna verzija mentoru:</strong> ${escapeHtml(hrDate(x.mentorDraftDeadline))}</p>` : '';
    return `<article class="deadline-card ${selected ? 'selected' : ''}"><h4>${escapeHtml(x.label)}</h4>${cutoff}${mentor}<p><strong>Obrane:</strong> ${escapeHtml(dateRange(x.defenseStart || x.start, x.defenseEnd || x.end))}</p><span class="deadline-status ${escapeHtml(state.key)}">${escapeHtml(state.label)}${selected ? ' · odabrano' : ''}</span></article>`;
  }).join('');
  const cohort = board.type === 'final'
    ? ` · ${board.cohort === 'carried' ? `prenesen iz ${previousAcademicYear(board.academicYear)}` : `upisan u ${board.academicYear}`}`
    : '';
  return `<section class="deadline-board"><div class="deadline-board-head"><div><h3>${naslov}</h3><p>Službeni raspored obrana i krajnjih rokova za odabrani profil${escapeHtml(cohort) || '.'}</p></div><span class="deadline-year">${escapeHtml(board.academicYear)}</span></div><div class="deadline-milestones">${milestones}</div><div class="deadline-grid">${cards}</div><div class="deadline-foot"><strong>Napomena:</strong> status se računa prema datumu na uređaju. Ručna potvrda ostaje potrebna jer aplikacija ne može znati je li prijava već predana.</div></section>`;
}

/** Izbornici uz profil. Godine u natpisima dolaze iz kalendara, ne iz HTML-a rute. */
export function renderDeadlineFields(
  doc: Document, calendar: FpzgCalendar, type: FpzgScheduleType | null, documentOnly: boolean, cohort: string,
): void {
  const show = !!type && !documentOnly;
  const cohortField = doc.getElementById('fpzgCohortField');
  cohortField?.classList.toggle('hidden', !(show && type === 'final'));
  doc.getElementById('fpzgDeadlineField')?.classList.toggle('hidden', !show);
  doc.getElementById('fpzgPhaseHint')?.classList.toggle('hidden', !(type && !show));
  const godina = calendar.academicYear;
  const natpis = cohortField?.querySelector('label');
  if (natpis) natpis.textContent = `Status završnog rada u ${godina}`;
  const kohorte = doc.getElementById('fpzgCohort');
  const opcija = (v: string, t: string): void => { const o = kohorte?.querySelector(`option[value="${v}"]`); if (o) o.textContent = t; };
  opcija('current', `Završni rad upisan u ${godina}`);
  opcija('carried', `Završni rad prenesen iz ${previousAcademicYear(godina)}`);

  const select = doc.getElementById('fpzgDeadline') as HTMLSelectElement | null;
  if (!show || !select) return;
  const entries = openDeadlines(calendar, type, cohort);
  const izbor = chosenDeadline(entries, select.value);
  select.disabled = !entries.length;
  select.innerHTML = entries.length
    ? entries.map((x) => `<option value="${escapeHtml(x.id)}">${escapeHtml(x.label)} · ${escapeHtml(dateRange(x.defenseStart || x.start, x.defenseEnd || x.end))}</option>`).join('')
    : '<option value="">Nema unesenih rokova</option>';
  select.value = izbor?.id ?? '';
  const help = doc.getElementById('fpzgDeadlineHelp');
  if (help) help.textContent = !entries.length ? NEMA_ROKOVA
    : type === 'final' ? 'Datum obrane mora biti radni dan unutar odabranog razdoblja, a prijava najmanje tri radna dana ranije.'
      : 'Odabrani rok određuje krajnji datum D2 obrasca, uvezanog rada i dokumentacije te razdoblje obrane.';
}

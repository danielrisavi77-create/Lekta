import { zemrisAdvice } from './zemris.ts';
import { near } from '../../audits/metrics.ts';
import { TITLE_PAGE_MAX_PARAGRAPHS } from '../../shared/cover-section.ts';
import { issue, makeCheck, unmeasurableCheck } from '../checks.ts';
import { hrNumber, MARGIN_SIDE_LABEL } from './display.ts';
import type { SectionMeasurement } from './measurements.ts';

const sides = ['top', 'right', 'bottom', 'left'] as const;
type Margins = Record<(typeof sides)[number], number>;
type MarginProfile = {
  definitionId?: string;
  explicitLayout?: boolean;
  checkMargins?: boolean;
  margins: Margins;
  marginsMinimum?: boolean;
  marginsMaximum?: number;
  coverMarginsCm?: Margins;
};

// Mjerenje u analyze-docx čita twipe dijeljenjem s 567. Word sprema 1440 twipa po inču.
const measuredTwips = (cm: number) => Math.round(cm * 567);
const targetTwips = (cm: number) => Math.round(cm / 2.54 * 1440);

// Opci orijentir, NE pravilo fakulteta: izvan ovog raspona gotovo je sigurno slucajna postavka.
const NEOBICNO_ISPOD = 1.9, NEOBICNO_IZNAD = 3.6;

function neobicneMargine(sections: readonly SectionMeasurement[]): string[] {
  return sections.flatMap(({ margins }, i) => sides.flatMap((side) => {
    const got = margins?.[side];
    if (typeof got !== 'number' || !Number.isFinite(got) || (got >= NEOBICNO_ISPOD && got <= NEOBICNO_IZNAD)) return [];
    return [`${i + 1}. sekcija: ${MARGIN_SIDE_LABEL[side]} ${hrNumber(got, 2)} cm`];
  }));
}

const hasCoverMargins = (margins: SectionMeasurement['margins'], cover: Margins): boolean => sides.every((side) => {
  const actual = margins?.[side];
  return actual != null && Math.abs(measuredTwips(actual) - targetTwips(cover[side])) <= 1;
});

export function evaluateMargins(sections: readonly SectionMeasurement[], profile: MarginProfile, strict: number) {
  const title = 'Margine dokumenta';
  const measured = sections.filter((s) => s?.margins).length;
  const issues: ReturnType<typeof issue>[] = [];
  if (zemrisAdvice(profile)) {
    const outside: string[] = [];
    let incomplete = !sections.length;
    sections.forEach(({ margins }, i) => {
      for (const side of sides) {
        const cm = margins?.[side];
        if (cm == null || !Number.isFinite(cm)) { incomplete = true; continue; }
        // Word rounds cm to twips. The binding edge may be wider than 3 cm.
        if (measuredTwips(cm) < targetTwips(2.5) - 1 ||
            (side !== 'left' && measuredTwips(cm) > targetTwips(3) + 1)) {
          outside.push(`${i + 1}. sekcija, ${MARGIN_SIDE_LABEL[side]} ${hrNumber(cm, 2)} cm`);
        }
      }
    });
    const advice = 'ZEMRIS preporučuje 2,5–3 cm i dodatni prostor lijevo za uvez (primjerice 3 cm ili više).';
    const detail = [advice, ...outside.slice(0, 8), incomplete ? 'Nisu očitani svi rubovi.' : ''].filter(Boolean).join(' ');
    const check = incomplete && !outside.length ? unmeasurableCheck('formatting', title, detail)
      : makeCheck('formatting', title, 'informational', 0, 0, detail);
    if (outside.length) issues.push({ ...issue('info', 'formatting', 'Margine odstupaju od preporuke ZEMRIS-a', detail), checkId: check.id });
    return { check, issues };
  }
  if (profile.checkMargins === false) {
    const neobicne = neobicneMargine(sections);
    return { check: makeCheck('formatting', title, 'pass', 0, 0,
      'Informativno: brojčane margine nisu potvrđene kao obvezno pravilo za ovaj profil',
      neobicne.length ? issue('info', 'formatting', 'Margine su neuobičajene',
        `${neobicne.slice(0, 8).join('; ')} · za ovaj profil nema potvrđene brojčane vrijednosti, pa provjeri upute svog studija`,
        'Postavke stranice') : null), issues };
  }
  if (!measured) {
    return { check: unmeasurableCheck('formatting', title,
      'Nijedna sekcija dokumenta nema zapisane margine (w:pgMar), pa ih nije moguće usporediti s profilom.'), issues };
  }
  const minimum = profile.marginsMinimum === true;
  const maximum = minimum ? profile.marginsMaximum : undefined;
  const fits = (got: number, want: number) => {
    if (maximum != null) return measuredTwips(got) >= targetTwips(want) && measuredTwips(got) <= targetTwips(maximum) + 1;
    return minimum ? got >= want - strict * 3 : near(got, want, strict * 3);
  };
  const bad: string[] = [], coverBad: string[] = [];
  const firstEnd = sections[0].paragraphIndex;
  const shortFirst = sections.length > 1 && (firstEnd == null || firstEnd <= TITLE_PAGE_MAX_PARAGRAPHS);
  const cover = profile.coverMarginsCm;
  // Popravak smije u tijelo samo kad je naslovnica pouzdano u drugom odjeljku; odjeljke s naslovnim stranicama ne dira (`patchMargins`).
  const separated = sections.length > 1 && (!!sections[0].titlePages || (firstEnd != null && firstEnd > 0 && firstEnd <= TITLE_PAGE_MAX_PARAGRAPHS));
  let repairable = false, maybeTitlePage = false;
  const incomplete = sections.some((s) => sides.some((side) => !Number.isFinite(s.margins?.[side])));
  sections.forEach(({ margins }, i) => {
    if (!margins) return;
    const isCover = i === 0 && shortFirst;
    const titled = i < sections.length - 1 && sections[i].titlePages === true;
    // Puni bodovi samo za zasebne, izmjerene naslovne stranice sa službenim marginama.
    if ((titled || (isCover && firstEnd != null && firstEnd > 0)) && cover && hasCoverMargins(margins, cover)) return;
    for (const side of sides) {
      const got = margins[side];
      if (got == null || !Number.isFinite(got)) continue;
      if (!fits(got, profile.margins[side])) {
        if (separated && i > 0 && !sections[i].titlePages) repairable = true;
        // Neprepoznat srednji odjeljak s točnim marginama naslovnice možda je naslovna stranica: popravak bi ga prepisao.
        if (cover && i > 0 && i < sections.length - 1 && !sections[i].titlePages && hasCoverMargins(margins, cover)) maybeTitlePage = true;
        (isCover ? coverBad : bad).push(`${i + 1}. sekcija: ${MARGIN_SIDE_LABEL[side]} ${hrNumber(got, 2)} cm`);
      }
    }
  });
  if (maybeTitlePage) repairable = false;
  if (incomplete && !bad.length && !coverBad.length) {
    return { check: unmeasurableCheck('formatting', title,
      'U barem jednoj sekciji nisu očitana sva četiri ruba stranice pa nije moguće potvrditi margine.'), issues };
  }
  const earned = bad.length ? Math.max(0, 6 - bad.length * 1.5) : coverBad.length ? 5 : 6;
  const success = maximum != null ? 'unutar su propisanog raspona'
    : minimum ? 'nisu manje od profilom propisanog najmanjeg ruba' : 'približno odgovaraju profilu';
  let detail = `Sve izmjerene sekcije (${measured}) ${success}`;
  if (bad.length) {
    detail = bad.slice(0, 8).join(' · ');
    const warning = maximum != null ? 'Margine su izvan dopuštenog raspona'
      : minimum ? 'Margine su uže od najmanjih dopuštenih' : 'Margine nisu jednake očekivanim postavkama';
    const rubovi = sides.map((side) => `${MARGIN_SIDE_LABEL[side]} ${hrNumber(profile.margins[side])} cm`).join(', ');
    const trazi = maximum != null ? `od ${rubovi}; najviše ${hrNumber(maximum)} cm`
      : minimum ? `najmanje ${rubovi}` : rubovi;
    issues.push(issue('warning', 'formatting', warning, `Profil očekuje: ${trazi}. Promijeni ih u postavkama stranice.${cover && !repairable
      ? ' Naslovne stranice imaju vlastite margine: ako su u istom odjeljku s tekstom, prvo ih odvoji prijelomom odjeljka.' : ''}`, 'Postavke stranice'));
  } else if (coverBad.length) {
    const body = incomplete ? 'Nije moguće potvrditi sve rubove tijela rada.' : 'Tijelo rada odgovara profilu.';
    detail = `Naslovnica (1. sekcija) ima druge margine: ${coverBad.slice(0, 8).join(' · ')}. ${body}`;
    issues.push(issue('warning', 'formatting', 'Naslovnica ima druge margine od tijela rada',
      'Mnoge upute naslovnicu izuzimaju, pa ovo nije pad nego napomena. Provjeri upute svog studija.', 'Postavke stranice'));
  }
  if (maximum != null && sides.every((k) => profile.margins[k] === profile.margins.top)) {
    detail += ` · Dopušteno od ${hrNumber(profile.margins.top)} do ${hrNumber(maximum)} cm`;
  }
  const check = makeCheck('formatting', title, earned === 6 ? 'pass' : earned >= 3 ? 'warn' : 'fail', earned, 6, detail);
  if (cover ? (bad.length || coverBad.length) && !repairable : !bad.length && coverBad.length) check.coverOnly = true;
  // Nalaz ide izravno u popis (redoslijed je ugovor), pa vezu s provjerom nosi `checkId`.
  for (const found of issues) found.checkId = check.id;
  return { check, issues };
}

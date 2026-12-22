/**
 * Deterministicki prijedlog rokova predaje: bez modela i bez pogadjanja.
 *
 * Prijedlog nastaje samo kad jedan odlomak (ili stupac tablice) govori o PREDAJI RADA, imenuje jednu
 * vrstu rada i nosi tocno jedan potpun datum. Sve ostalo (raspon, datum bez godine, prijava teme,
 * termin obrane, spojene celije, skenirani PDF) ide na rucni pregled, nikad u prijedlog.
 */
import { createHash } from 'node:crypto';
import { fold, hasFirstName, squash } from './text.mjs';

const MONTHS = ['sijecnja', 'veljace', 'ozujka', 'travnja', 'svibnja', 'lipnja', 'srpnja', 'kolovoza', 'rujna', 'listopada', 'studenog', 'prosinca'];
const MONTH_RE = '(sije[cč]nja|velja[cč]e|o[zž]ujka|travnja|svibnja|lipnja|srpnja|kolovoza|rujna|listopada|studenoga?|prosinca)';

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** Oblik za usporedbu citata i teksta: isti postupak kao gard citata Upisnika. */
export function quoteForm(text) {
  return squash(text.replace(/(\p{L})-\r?\n(?=\p{L})/gu, '$1'))
    .replace(/[\u2018\u2019\u201a\u201b\u02bc]/g, "'").replace(/[\u201c\u201d\u201e\u201f]/g, '"').toLocaleLowerCase('hr');
}

// --- Akademska godina -------------------------------------------------------------------------

/** Tekuca akademska godina, a od svibnja i sljedeca: odluke za novu godinu izlaze od svibnja nadalje. */
export function targetYears(todayIso) {
  const [year, month] = todayIso.split('-').map(Number);
  const start = month >= 10 ? year : year - 1;
  return month >= 5 && month < 10 ? [start, start + 1] : [start];
}
export const yearLabel = (start) => `${start}/${start + 1}`;

export function mentionedYears(text) {
  const out = new Set();
  for (const m of text.matchAll(/(?<!\d)(20\d{2})\s?[./_\-\u2013 ]{1,3}\s?(?:(20\d{2})|(\d{2}))(?!\d)/g)) {
    const start = Number(m[1]);
    if (Number(m[2] ?? `20${m[3]}`) === start + 1) out.add(start);
  }
  return [...out];
}

function academicStart(iso) {
  const [year, month] = iso.split('-').map(Number);
  return month >= 10 ? year : year - 1;
}

// --- Datumi -----------------------------------------------------------------------------------

/** `dates` su potpuni valjani datumi; `loose` znaci raspon, nepotpun ili nemoguc datum. */
export function findDates(text) {
  const dates = [];
  let loose = false;
  let rest = text;
  const take = (re, monthOf) => {
    rest = rest.replace(re, (whole, d, m, y) => {
      const month = monthOf(m);
      const day = Number(d);
      const date = new Date(Date.UTC(Number(y), month - 1, day));
      if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) loose = true;
      else dates.push(date.toISOString().slice(0, 10));
      return ' # ';
    });
  };
  take(/(?<!\d)(\d{1,2})\.\s?(\d{1,2})\.\s?(20\d{2})(?!\d)\.?/g, Number);
  take(new RegExp(`(?<!\\d)(\\d{1,2})\\.\\s?${MONTH_RE}\\s+(20\\d{2})(?!\\d)\\.?`, 'gi'), (m) => MONTHS.indexOf(fold(m).replace('studenoga', 'studenog')) + 1);
  // Ostatak datuma (raspon 15.-19., "15. i 16.", "15. rujna" bez godine) cini odlomak dvosmislenim.
  if (/\d{1,2}\.\s?(?:[-\u2013,]|i\b|do\b)?\s*(?:\d{1,2}\.\s?)*#/.test(rest) || /#\s*[-\u2013]/.test(rest)
    || /(?<!\d)\d{1,2}\.\s?\d{1,2}\.(?!\d)/.test(rest) || new RegExp(`\\d{1,2}\\.\\s?${MONTH_RE}`, 'i').test(rest)) loose = true;
  return { dates: [...new Set(dates)], loose };
}

// --- Odlomci ----------------------------------------------------------------------------------

const SUBMIT = /\b(?:predaj[aeiu]\w*|predati|predaju|dostav[ai]\w*)\s+(?:(?!molb|zahtjev|prijav|tem[aeu]\b|obrasc|dokument)[a-z,()-]+\s+){0,5}?rad(?:a|ova|ove)?\b|zakljucava(?:nje|\s+se)?\s+popis\w*/;
const OTHER_STEP = /molb|zahtjev|prijav|\btem[aeu]\b|obran|upis|seminar|nacrt|sinops|natjecaj|stipendij|naknad|konzultac|ispravk|recenzij|povjerenstv|prije\s+rok/;
const PERSONAL = /\b(?:dr|mr)\.?\s*sc\b|\bprof\.|\bdoc\.|mentor|pristupni|kandidat|doktorand|\bstudent(?:ica)?\s*:|jmbag|\boib\b|@|\btel\b/i;

// Izmedju "predaja rada" i datuma smije stajati samo vezivni tekst. Bez toga bi spojeni redci PDF
// kalendara ("... predaja diplomskog rada Pocetak semestra 1.3.2027.") dali datum tudjeg dogadjaja.
const GAP_WORD = /^(?:je|jest|su|do|najkasnije|zakljucno|sa|s|se|i|u|na|za|od|dana|dan|datum|rok|roka|roku|zadnji|posljednji|krajnji|ponedjelj\w*|utor\w*|srijed\w*|cetvrt\w*|pet(?:ak|ka)|subot\w*|nedjelj\w*|referad\w*|studentsk\w*|sluzb\w*|studij\w*|student\w*|sveucilisn\w*|strucn\w*|pri?je?diplomsk\w*|preddiplomsk\w*|diplomsk\w*|zavrsn\w*|akademsk\w*|godin\w*|moraju|treba\w*|potrebno|duzni|obvezni|ljetni|zimski|jesenski|h|sati)$/;
const gapIsPlain = (gap) => (gap.match(/[a-z]+/g) ?? []).every((word) => GAP_WORD.test(word));

function dateBelongsToSubmission(foldedQuote) {
  const marked = foldedQuote.replace(/(?<!\d)\d{1,2}\.\s?(?:\d{1,2}\.|[a-z]+)\s?20\d{2}(?!\d)\.?/, '#');
  const at = marked.indexOf('#');
  const step = SUBMIT.exec(marked);
  if (at < 0 || !step) return false;
  const end = step.index + step[0].length;
  return gapIsPlain(at >= end ? marked.slice(end, at) : marked.slice(at + 1, step.index));
}

export const looksPersonal = (text) => PERSONAL.test(text) || hasFirstName(text);

/** Vrsta rada istim imenima kao registar rokova; vise vrsta ili nijedna = null. */
function workTypeOf(text) {
  const t = fold(text);
  const kinds = [];
  if (/specijalist/.test(t)) kinds.push('specijalisticki');
  if (/doktorsk|disertacij/.test(t)) kinds.push('doktorski');
  if (/(?<!poslije)diplomsk/.test(t.replace(/(?:pri?je|pred)diplomsk/g, ''))) kinds.push('diplomski');
  if (/zavrsn/.test(t)) kinds.push('zavrsni');
  return kinds.length === 1 ? kinds[0] : null;
}

/** null = odlomak ne govori o predaji rada. */
function readSegment(quote, extra) {
  const t = fold(quote);
  const { dates, loose } = findDates(quote);
  if (!SUBMIT.test(t) || (dates.length === 0 && !loose)) return null;
  if (looksPersonal(quote)) return { reason: 'odlomak možda sadrži osobne podatke' };
  if (OTHER_STEP.test(t)) return { reason: 'odlomak uz predaju rada spominje i drugi korak (prijava, obrana, zahtjev)' };
  if (loose || dates.length !== 1) return { reason: 'više datuma, raspon ili datum bez godine' };
  if (!dateBelongsToSubmission(t)) return { reason: 'datum nije izravno uz rok predaje rada' };
  const workType = workTypeOf(quote);
  if (!workType) return { reason: 'nije jasno na koju se vrstu rada rok odnosi' };
  return { proposal: { workType, deadlineDate: dates[0], quote, ...extra } };
}

const sentences = (text) => squash(text)
  .split(/(?<=[\p{L})]\.)\s+(?=\p{Lu})|(?<=20\d\d\.)\s+(?=\p{Lu})|\s*[;•\u25cf\u25aa]\s*/u)
  .filter((s) => s.length >= 12 && s.length <= 400);

/** `doc.blocks`: [{ text, locator }]; `doc.tables`: [{ rows, merged, locator }]. */
export function proposeDeadlines(doc, { todayIso, docYears = [] }) {
  const proposals = [];
  const reasons = new Set();
  let past = 0;
  const accept = (result) => {
    if (!result) return;
    if (result.reason) { reasons.add(result.reason); return; }
    const p = result.proposal;
    const start = academicStart(p.deadlineDate);
    if (docYears.length && !docYears.includes(start)) { reasons.add('datum nije u akademskoj godini iz naslova dokumenta'); return; }
    if (p.deadlineDate < todayIso) { past += 1; return; }
    if (!targetYears(todayIso).includes(start)) { reasons.add('datum je izvan tekuće i sljedeće akademske godine'); return; }
    const weekday = new Date(`${p.deadlineDate}T00:00:00Z`).getUTCDay();
    const { folded, ...rest } = p;
    const notes = [...(weekday % 6 === 0 ? ['datum pada u vikend'] : []), ...(folded ? ['na stranici je u sklopljenom dijelu, vidi se tek nakon klika'] : [])];
    proposals.push({ ...rest, academicYear: yearLabel(start), notes });
  };
  for (const block of doc.blocks) for (const s of sentences(block.text)) accept(readSegment(s, { locator: block.locator, folded: block.folded }));
  for (const table of doc.tables) for (const r of readTable(table)) accept(r);
  return { proposals, reasons: [...reasons], past };
}

function readTable({ rows, merged, locator, folded }) {
  const out = [];
  const header = rows[0] ?? [];
  const columns = header.flatMap((cell, i) => (SUBMIT.test(fold(cell)) && findDates(cell).dates.length === 0 ? [i] : []));
  if (columns.length && merged) return [{ reason: 'tablica sa spojenim ćelijama' }];
  for (const column of columns) {
    if (OTHER_STEP.test(fold(header[column]))) { out.push({ reason: 'stupac uz predaju rada spominje i drugi korak (prijava, obrana, zahtjev)' }); continue; }
    rows.slice(1).forEach((row, i) => {
      if (row.length !== header.length) { out.push({ reason: 'redak tablice nema isti broj ćelija kao zaglavlje' }); return; }
      // Citat su samo zaglavlje i celija s datumom: ostatak retka moze nositi imena.
      const quote = `${header[column]} | ${row[column]}`;
      if (row[column]) out.push(readSegment(quote, { locator: `${locator}, redak ${i + 2}, stupac ${column + 1}`, folded }));
    });
  }
  if (!columns.length && !merged) {
    rows.forEach((row, i) => { if (row.length === 2) out.push(readSegment(row.join(' | '), { locator: `${locator}, redak ${i + 1}`, folded })); });
  }
  return out;
}

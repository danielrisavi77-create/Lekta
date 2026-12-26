/**
 * Deterministicki prijedlog rokova predaje: bez modela i bez pogadjanja.
 *
 * Prijedlog nastaje samo kad jedan odlomak (ili stupac tablice) govori o PREDAJI RADA, imenuje jednu
 * vrstu rada i nosi tocno jedan potpun datum. Iznimke su dva uzastopna dana predaje (vrijedi zadnji) i
 * redak "Predaja radova:" u kojem su samo datumi. Sve ostalo (raspon, datum bez godine, prijava teme,
 * termin obrane, spojene celije) ide na rucni pregled, nikad u prijedlog.
 */
import { createHash } from 'node:crypto';
import { fold, hasFirstName, mightNamePerson, squash } from './text.mjs';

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

/** Jedna godina u nazivu datoteke ("DR_2027_uputa_o_rokovima.pdf"); mapa i datum objave se ne gledaju. */
export function namedYears(url, text = '') {
  const name = `${url.replace(/[?#].*$/, '').split('/').at(-1)} ${text}`.replace(/(?<!\d)20\d{2}\s?[./_\-\u2013 ]{1,3}\s?(?:20)?\d{2}(?!\d)/g, ' ');
  return [...new Set([...name.matchAll(/(?<!\d)(20[2-9]\d)(?!\d)/g)].map((m) => Number(m[1])))];
}

/** Kratki par na kraju adrese (`rokovi_21_22.pdf`); u tekstu bi isti oblik mogao biti raspon dana. */
export function shortYears(url) {
  const name = url.replace(/[?#].*$/, '').split('/').at(-1);
  return [...name.matchAll(/(?<!\d|\d[._-])([2-3]\d)[_-]([2-3]\d)(?!\d|[._-]\d)/g)].filter((m) => Number(m[2]) === Number(m[1]) + 1).map((m) => 2000 + Number(m[1]));
}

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

// "17. i 18. 2. 2027.": dva uzastopna dana u istom mjesecu.
const TWO_DAYS = new RegExp(`(?<![\\d.])(\\d{1,2})\\.\\s?(?:i|[-\u2013])\\s?(?=(\\d{1,2})\\.\\s?(?:\\d{1,2}\\.|${MONTH_RE})\\s?20\\d{2}(?!\\d))`, 'gi');

/** `dates` su potpuni valjani datumi; `loose` znaci raspon, nepotpun ili nemoguc datum; `twoDays` da je od dva dana uzet zadnji. */
export function findDates(text) {
  const dates = [];
  let loose = false;
  let twoDays = false;
  let rest = text.replace(TWO_DAYS, (whole, first, last) => {
    if (Number(last) !== Number(first) + 1) return whole;
    twoDays = true;
    return '';
  });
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
  return { dates: [...new Set(dates)], loose, ...(twoDays ? { twoDays } : {}) };
}

// --- Odlomci ----------------------------------------------------------------------------------

const SUBMIT = /\b(?:predaj[aeiu]\w*|predati|predaju|dostav[ai]\w*)\s+(?:(?!molb|zahtjev|prijav|tem[aeu]\b|obrasc|dokument)[a-z,()-]+\s+){0,5}?rad(?:a|ova|ove)?\b|zakljucava(?:nje|\s+se)?\s+popis\w*/;
const OTHER_STEP = /molb|zahtjev|prijav|\btem[aeu]\b|obran|upis|seminar|nacrt|sinops|natjecaj|stipendij|naknad|konzultac|ispravk|recenzij|povjerenstv|prije\s+rok|prijedlog|verzij|sazet|naslov|knjiznic|repozitorij/;
const CANCELLED = /otkaz|ponist|ukin|ukida|odgad|odgod|\bnije\b|\bnisu\b|\bne\b|pomic|pomak|umjesto|prijasnj/;
// Izmedju "predaja" i "rada" smije stajati samo opis cijelog rada; sve drugo moze biti njegov dio ili nacrt.
const WHOLE_WORK = /^(?:i|ili|zavrsn\w*|diplomsk\w*|doktorsk\w*|specijalistick\w*|strucn\w*|sveucilisn\w*|(?:poslije|prije|pred|prije?)diplomsk\w*|pisan\w*|gotov\w*|uvezan\w*|dovrsen\w*|izraden\w*|studentsk\w*|primjer\w+|kopij\w*|elektronick\w*|tiskan\w*|konacn\w*|popis\w*|se|studenata|radova)$/;
// Rok jedne osobe ("za studenticu ...") i inicijal s prezimenom; u nazivu dokumenta ("Izjava studenta") nisu znak osobe.
const ONE_STUDENT = /\bstudent(?:a|u|ica|ice|ici|icu|om|icom)\b/i;
const INITIAL = /(?<![\p{L}.])\p{Lu}\.\s?\p{Lu}\p{Ll}{2,}/u;
const PERSONAL = /\b(?:dr|mr)\.?\s*sc\b|\bprof\.|\bdoc\.|mentor|pristupni|kandidat|doktorand|\bstudent(?:ica)?\s*:|jmbag|\boib\b|@|\btel\b/i;

// Izmedju "predaja rada" i datuma smije stajati samo vezivni tekst. Bez toga bi spojeni redci PDF
// kalendara ("... predaja diplomskog rada Pocetak semestra 1.3.2027.") dali datum tudjeg dogadjaja.
const GAP_WORD = /^(?:je|jest|su|do|najkasnije|iskljucivo|zakljucno|sa|s|se|i|u|na|za|od|dana|dan|datum|rok|roka|roku|zadnji|posljednji|krajnji|ponedjelj\w*|utor\w*|srijed\w*|cetvrt\w*|pet(?:ak|ka)|subot\w*|nedjelj\w*|referad\w*|studentsk\w*|sluzb\w*|studij\w*|student\w*|sveucilisn\w*|strucn\w*|pri?je?diplomsk\w*|preddiplomsk\w*|diplomsk\w*|zavrsn\w*|akademsk\w*|godin\w*|moraju|treba\w*|potrebno|duzni|obvezni|ljetni|zimski|jesenski|h|sati)$/;
const gapIsPlain = (gap) => (gap.match(/[a-z]+/g) ?? []).every((word) => GAP_WORD.test(word));

/**
 * Samo dio od predaje do datuma, prosiren na susjedne vezivne rijeci ("Rok za"). Ostatak odlomka ne ide u
 * citat, pa u njega ne moze uci ime. null = datum nije izravno uz predaju ili se ne predaje cijeli rad.
 */
function submissionQuote(quote) {
  const t = fold(quote);
  // Bez iste duljine polozaji u sazetom i izvornom tekstu ne bi odgovarali.
  if (t.length !== quote.length) return null;
  const date = /(?<!\d)(?:\d{1,2}\.\s?(?:i|[-\u2013])\s?)?\d{1,2}\.\s?(?:\d{1,2}\.|[a-z]+)\s?20\d{2}(?!\d)\.?/.exec(t);
  const step = SUBMIT.exec(t);
  if (!date || !step) return null;
  const inner = step[0].match(/[a-z]+/g).slice(1, -1);
  if (/^zakljucava/.test(step[0]) ? false : !inner.every((w) => WHOLE_WORK.test(w))) return null;
  const [stepEnd, dateEnd] = [step.index + step[0].length, date.index + date[0].length];
  if (!gapIsPlain(date.index >= stepEnd ? t.slice(stepEnd, date.index) : t.slice(dateEnd, step.index))) return null;
  let from = Math.min(step.index, date.index);
  for (;;) {
    const before = /([a-z]+)\s+$/.exec(t.slice(Math.max(0, from - 40), from));
    if (!before || !/^(?:rok|roka|datum|dan|za|zadnji|posljednji|krajnji)$/.test(before[1])) break;
    from -= before[0].length;
  }
  return quote.slice(from, Math.max(stepEnd, dateEnd));
}

/** Uvjeti uz rok kao zatvoren popis izraza, pa ni u napomenu ne moze uci tudji slobodni tekst. */
const CONDITION = /za\s+(?:redovit|izvanredn)\p{L}+\s+student\p{L}*|isključivo(?:\s+(?:na dan|osobno|elektronički|u referadi))?|(?<!\p{L})(?:najkasnije\s+)?(?:do|od|u)\s+\d{1,2}(?:[.:]\d{2})?\s*(?:h|sati|sata)(?!\p{L})|(?<!\p{L})(?:do|od|u)\s+\d{1,2}:\d{2}(?!\d)/giu;
const conditionsOf = (text) => [...new Set((text.match(CONDITION) ?? []).map((c) => squash(c).toLowerCase()))];

/** Napomena stane u 300 znakova; sto ne stane, najavi se umjesto da se presuti. */
function conditionNote(all) {
  const text = `uvjet u izvoru: ${all.join(', ')}`;
  if (text.length <= 300) return text;
  const more = '; ima i drugih uvjeta, pogledaj izvor';
  return `${text.slice(0, text.lastIndexOf(', ', 300 - more.length))}${more}`;
}

/** Moze li odlomak imenovati osobu: vezivne rijeci i datumi ne broje se kao nepoznate. */
export const namesPerson = (text) => looksPersonal(text) || ONE_STUDENT.test(text) || INITIAL.test(text)
  || mightNamePerson(text.normalize('NFC').replace(/[|/]/g, ' 0 ').replace(/\p{L}+/gu, (w) => (GAP_WORD.test(fold(w)) || SENTENCE_WORD.test(fold(w)) ? '0' : w)));
const SENTENCE_WORD = /^(?:sluzbeni\w*|moze\w*|mogu|bit[ic]e?|bude|biti|ce|ured\w*|putem|tekst\w*|cjelovit\w*|osobno|elektronick\w*|isprint\w*|tiskan\w*|uvezan\w*|primjer\w*|predaj\w*|predati|dostav\w*|zakljucava\w*|popis\w*|dvorana|soba|izvanredn\w*|redovit\w*|vrijedi|sve|svi|sat|sata|prv\w*|drug\w*|trec\w*|cetvrt\w*|pet\w*|izvanredni|jesensk\w*|proljetn\w*|ozujsk\w*|lipanjsk\w*|srpanjsk\w*|rujansk\w*|veljac\w*|pocet\w*|zavrset\w*|tijekom)$/;

export const looksPersonal = (text) => PERSONAL.test(text) || hasFirstName(text);

/** Vrste rada koje tekst spominje, istim imenima kao registar rokova. */
function workTypesOf(text) {
  // "Zavrsna (radna) verzija diplomskog rada" je konacna verzija, a ne zavrsni rad.
  const t = fold(text).replace(/zavrsn\w+\s+(?:[a-z]+\s+)?verzij\w*/g, '');
  const kinds = [];
  if (/specijalist/.test(t)) kinds.push('specijalisticki');
  if (/doktorsk|disertacij/.test(t)) kinds.push('doktorski');
  if (/(?<!poslije)diplomsk/.test(t.replace(/(?:pri?je|pred)diplomsk/g, ''))) kinds.push('diplomski');
  if (/zavrsn/.test(t)) kinds.push('zavrsni');
  return kinds;
}
const only = (kinds) => (kinds.length === 1 ? kinds[0] : null);
const workTypeOf = (text) => only(workTypesOf(text));
const FROM_DOCUMENT = 'vrsta rada nije uz datum, nego je uzeta iz ostatka dokumenta';

// Znak zalijepljen ispred dana ("1/7. rujna") znaci da slika nije cisto procitana, pa je i dan nesiguran.
const MISREAD = new RegExp(`[^\\s(\\d]\\d{1,2}\\.\\s*(?:\\d{1,2}\\.|${MONTH_RE})`, 'i');

/** null = odlomak ne govori o predaji rada. */
function readSegment(segment, extra, { ocr = false, docType = null } = {}) {
  const t = fold(segment);
  const { dates, loose, twoDays } = findDates(segment);
  if (!SUBMIT.test(t) || (dates.length === 0 && !loose)) return null;
  if (namesPerson(segment)) return { reason: 'odlomak možda sadrži osobne podatke' };
  if (CANCELLED.test(t)) return { reason: 'odlomak možda otkazuje ili pomiče rok' };
  if (OTHER_STEP.test(t)) return { reason: 'odlomak uz predaju rada spominje i drugi korak (prijava, obrana, zahtjev)' };
  if (ocr && MISREAD.test(segment)) return { reason: 'datum na slici nije jasno očitan' };
  if (loose || dates.length !== 1) return { reason: 'više datuma, raspon ili datum bez godine' };
  const quote = submissionQuote(segment);
  if (!quote) return { reason: 'datum nije izravno uz predaju cijelog rada' };
  const named = workTypesOf(segment);
  const workType = named.length ? only(named) : docType;
  if (!workType) return { reason: 'nije jasno na koju se vrstu rada rok odnosi' };
  const remarks = [...(twoDays ? ['predaja traje dva dana, upisan je zadnji'] : []), ...(named.length ? [] : [FROM_DOCUMENT])];
  return { proposal: { workType, deadlineDate: dates[0], quote, conditions: conditionsOf(segment), remarks, ...extra } };
}

/**
 * Redak "Predaja radova: 12.5.2027. u 12:00 3.9.2027. u 12:00": svaki je datum svoj rok, a vrsta rada je u
 * najblizem naslovu iznad. U retku ne smije biti nicega osim datuma i sata. Vraca i tekst bez tih redaka.
 */
function readDateRows(text, extra, { ocr = false } = {}) {
  const found = [];
  const rest = [];
  let heading = null;
  for (const line of text.split('\n')) {
    const row = squash(line);
    const { dates, loose, twoDays } = findDates(row);
    const label = /^predaj[ae] (?:[a-z]+ )?radova? ?:/.exec(fold(row));
    const plain = label && !fold(row.slice(label[0].length)).replace(/\d{1,2}\. ?(?:\d{1,2}\.|[a-z]+) ?20\d{2}\.?|\bu \d{1,2}[:.]\d{2}|\bu \d{1,2} ?(?:h|sati)\b|[,;| ]/g, '');
    if (label && dates.length > 1) {
      // Dio retka ne smije tiho otpasti, pa necist redak cijeli ide na rucni pregled.
      if (!plain || loose || twoDays || row.length > 300 || (ocr && MISREAD.test(row))) { found.push({ reason: 'redak s datumima predaje nije jednoznačan' }); continue; }
      const inRow = workTypesOf(label[0]);
      const workType = inRow.length ? only(inRow) : heading;
      if (workType) for (const deadlineDate of dates) found.push({ proposal: { workType, deadlineDate, quote: row, conditions: conditionsOf(row), remarks: inRow.length ? [] : [FROM_DOCUMENT], ...extra } });
      else found.push({ reason: 'nije jasno na koju se vrstu rada rok odnosi' });
      continue;
    }
    const kinds = workTypesOf(row);
    if (kinds.length && !dates.length) heading = only(kinds);
    rest.push(line);
  }
  return { found, rest: rest.join('\n') };
}

const sentences = (text) => squash(text)
  .split(/(?<=[\p{L})]\.)\s+(?=\p{Lu})|(?<=20\d\d\.)\s+(?=\p{Lu})|\s*[;•\u25cf\u25aa]\s*/u)
  .filter((s) => s.length >= 12 && s.length <= 400);

/** `doc.blocks`: [{ text, locator }]; `doc.tables`: [{ rows, merged, locator }]; `doc.ocr`: tekst je ocitan sa slike. */
export function proposeDeadlines(doc, { todayIso, docYears = [] }) {
  const proposals = [];
  const reasons = new Set();
  let past = 0;
  // Samo za PDF: na mreznoj stranici izbornik spominje sve vrste radova ili samo onu koja nije na redu.
  const context = { ocr: doc.ocr, docType: doc.format === 'pdf' ? workTypeOf(doc.text) : null };
  // Uvjet cesto stoji u zasebnoj recenici bez datuma ("Rad se predaje iskljucivo na dan ... do 13 h").
  const general = doc.blocks.flatMap((block) => sentences(block.text)).flatMap((text) => {
    const t = fold(text);
    const found = /\brad\w*\s+se\s+preda|\bpreda\w+\s+(?:se\s+)?(?:[a-z]+\s+){0,2}rad/.test(t) && !findDates(text).dates.length ? conditionsOf(text) : [];
    return found.length ? [{ found, workType: workTypeOf(text) }] : [];
  });
  const accept = (result) => {
    if (!result) return;
    if (result.reason) { reasons.add(result.reason); return; }
    const p = result.proposal;
    const start = academicStart(p.deadlineDate);
    if (docYears.length && !docYears.includes(start)) { reasons.add('datum nije u akademskoj godini iz naslova dokumenta'); return; }
    if (p.deadlineDate < todayIso) { past += 1; return; }
    if (!targetYears(todayIso).includes(start)) { reasons.add('datum je izvan tekuće i sljedeće akademske godine'); return; }
    const weekday = new Date(`${p.deadlineDate}T00:00:00Z`).getUTCDay();
    const { folded, conditions, remarks, ...rest } = p;
    const all = [...new Set([...conditions, ...general.filter((g) => !g.workType || g.workType === p.workType).flatMap((g) => g.found)])];
    const notes = [...(doc.ocr ? ['datum je očitan sa slike, usporedi ga s dokumentom'] : []), ...remarks, ...(weekday % 6 === 0 ? ['datum pada u vikend'] : []), ...(folded ? ['na stranici je u sklopljenom dijelu, vidi se tek nakon klika'] : []), ...(all.length ? [conditionNote(all)] : [])];
    proposals.push({ ...rest, academicYear: yearLabel(start), notes });
  };
  for (const block of doc.blocks) {
    const extra = { locator: block.locator, folded: block.folded };
    const { found, rest } = readDateRows(block.text, extra, context);
    found.forEach(accept);
    for (const s of sentences(rest)) accept(readSegment(s, extra, context));
  }
  for (const table of doc.tables) for (const r of readTable(table)) accept(r);
  return { proposals, reasons: [...reasons], past, mentioned: doc.blocks.some((b) => SUBMIT.test(fold(squash(b.text)))) };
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

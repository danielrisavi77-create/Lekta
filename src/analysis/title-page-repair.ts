import { isCoverLine, isPlaceYear, titlePageParagraphs } from '../shared/cover-section';
import { normalize } from '../utils/helpers';
import { buildTitlePage, type TitlePageInput, type TitlePageModel } from '../tools/title-page';
import type { TitlePageTemplate } from '../title-pages/template-schema';

export interface TitlePageRepairValues extends TitlePageInput {
  university?: string;
  faculty?: string;
  study?: string;
}

export interface TitlePageRepairPlan {
  paragraphCount: number;
  /** Tekst koji je sada na naslovnici, redak po redak. */
  currentLines: string[];
  values: TitlePageRepairValues;
  model: TitlePageModel;
  warnings: string[];
  outdated: boolean;
  logoRequired: boolean;
  logoAvailable: boolean;
}

const SUPPORTED_FIELDS: Array<keyof TitlePageRepairValues> = [
  'university', 'faculty', 'study', 'author', 'title', 'workType', 'mentor',
  'comentor', 'academicYear', 'place', 'year', 'studentId',
];

function clean(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

const STUDENT = 'student(?:ica)?|autor(?:ica)?|kandidat(?:kinja)?|ime i prezime(?: (?:student|autor|kandidat)\\p{L}*)?';
const MENTOR = '(?:mentor(?:ica)?|supervisor)(?: rada)?|ime i prezime mentor\\p{L}*';
const COMENTOR = '(?:komentor(?:ica)?|co[- ]?mentor)(?: rada)?|ime i prezime komentor\\p{L}*';
const STUDENT_ID = 'jmbag|mati[čc]ni broj';
/** Redak u kojem je samo oznaka osobe ("Mentorica:", "Studentica"). */
const PERSON_LABEL = new RegExp(`^(?:${STUDENT}|${MENTOR}|${COMENTOR}|${STUDENT_ID})\\s*:?$`, 'iu');
const YEAR = /\b(?:19|20)\d{2}\b/;
/** "2025./2026.", "2025/26": godina nastave, ne godina predaje rada. */
const ACADEMIC_YEAR = /\b((?:19|20)\d{2})\.?\s*[/\u2013\u2014-]\s*((?:19|20)\d{2}|\d{2})(?!\d)\.?/;
const ACADEMIC_LABEL = /^(?:\p{L}+,?\s+)?(?:akademsk\p{L}*|akad\.|ak\.|školsk\p{L}*|škol\.|šk\.|studijsk\p{L}*)\s*(?:godin\p{L}*|god\.?|g\.)\s*:?$/iu;
const MONTH = /^(?:\d{1,2}\.\s*)?(?:siječ|velja|ožu|trav|svib|lip|srp|kolovoz|ruj|listopad|stude|prosin)\p{L}*$/iu;
/** Sjedista visokih ucilista; drugi redak iznad datuma moze biti smjer ili predmet. */
const CITY = /^(?:zagreb|split|rijeka|osijek|zadar|pula|dubrovnik|varaždin|koprivnica|karlovac|šibenik|požega|slavonski brod|vukovar|knin|čakovec|bjelovar|gospić|krapina|križevci|opatija|velika gorica|virovitica|zaprešić|petrinja|sisak)$/iu;

const isWorkLine = (text: string): boolean => isCoverLine({ index: 0, text, headingLevel: null });
const coverLinesOnly = (front: any[]): string[] => front.filter((paragraph) => paragraph.headingLevel == null).map((paragraph) => clean(paragraph.text));

/**
 * Ime i prezime, uz titulu ili bez nje ("prof. dr. sc. Iva Uzorak", "Ana Primjer, univ. bacc. pol."). Redak bez
 * oznake prihvaca se samo ako sigurno izgleda kao ime: naziv kolegija ili smjera nije osoba.
 */
function isPersonName(text: string): boolean {
  if (/[:\d]/.test(text) || PERSON_LABEL.test(text) || isWorkLine(text)) return false;
  const name = text.replace(/,[^,]*\.[^,]*$/, '').replace(/(?:^|\s)(?:\p{L}+\.\s*(?:-\s*)?)+(?=\s|\p{L})/gu, ' ').trim();
  const parts = name.split(/\s+/);
  return parts.length >= 2 && parts.length <= 4 && parts.every((part) => /^\p{Lu}[\p{L}\p{M}'’]+(?:-\p{Lu}[\p{L}\p{M}'’]+)*$/u.test(part))
    && !/^(?:republika|grad|odsjek|odjel|katedra|zavod|studij|smjer|modul|usmjerenje|kolegij|predmet|povjerenstvo|sveučiliš|diplomski|završni|seminarski|hrvatska|zagreb)/iu.test(name);
}

const isBareLabel = (text: string | undefined): boolean => PERSON_LABEL.test(text ?? '') && !text!.endsWith(':');

/** Ime iznad oznake bez dvotocke ("Iva Uzorak / Mentorica"): ne zna se pripada li oznaci ispod ili iznad. */
function nameBelongsBelow(lines: string[], label: number): boolean {
  for (let i = label; ; i += 2) {
    if (!isPersonName(lines[i + 1] ?? '')) return i > label;
    if (!isBareLabel(lines[i + 2])) return false;
  }
}

/** Je li ime u retku `at` vec vrijednost oznake iznad sebe ("Student:" pa "Ana Primjer"). */
function isLabelled(lines: string[], at: number): boolean {
  return PERSON_LABEL.test(lines[at - 1] ?? '') && !new RegExp(`^(?:${STUDENT_ID})`, 'iu').test(lines[at - 1]) && (lines[at - 1].endsWith(':') || !isPersonName(lines[at - 2] ?? '') || isLabelled(lines, at - 2));
}

/**
 * Osoba uz oznaku ("Mentorica: Ime"), s oznakom kako je zapisana. Kad u retku stoji samo oznaka, vrijednost je
 * sljedeci redak ako sigurno izgleda kao ime i nije jasno da pripada drugoj oznaci. U sumnji nema vrijednosti:
 * krivo upisana osoba gora je od praznog polja.
 */
function labelled(lines: string[], label: string, titleKnown: boolean): { label: string; value: string; below: boolean } | null {
  const pattern = new RegExp(`^(${label})(?:\\s*[:\\-\\u2013]\\s*|\\s+)(.*[\\p{L}\\p{N}].*)$`, 'iu');
  for (const line of lines) {
    const match = line.match(pattern);
    if (match && !match[2].includes(':') && (/^\s*[:\-\u2013]/.test(line.slice(match[1].length)) || isPersonName(match[2]))) return { label: match[1], value: match[2], below: false };
  }
  const at = lines.findIndex((line) => new RegExp(`^(?:${label})\\s*:?$`, 'iu').test(line));
  const value = lines[at + 1] ?? '';
  if (at < 0 || !isPersonName(value) || PERSON_LABEL.test(lines[at - 1] ?? '')) return null;
  const own = lines[at].replace(/\s*:$/, '');
  // Ime velikim slovima ne razlikuje se od naslova rada, osim kad je naslov poznat, a tako je pisana i oznaka.
  if (value === value.toUpperCase() && (!titleKnown || own !== own.toUpperCase())) return null;
  if (isBareLabel(lines[at]) && isPersonName(lines[at - 1] ?? '') && !isLabelled(lines, at - 1)) return null;
  return nameBelongsBelow(lines, at) ? null : { label: own, value, below: true };
}

/** Broj uz oznaku, u istom ili sljedecem retku. */
function studentIdFrom(lines: string[]): string {
  const at = lines.findIndex((line) => new RegExp(`^(?:${STUDENT_ID})\\b`, 'iu').test(line));
  const same = lines[at]?.match(/^\D*?[\s:]\s*(\d[\d ]*)$/)?.[1];
  return at < 0 ? '' : same ?? (/^\D+$/.test(lines[at]) && /^\d[\d ]*$/.test(lines[at + 1] ?? '') ? lines[at + 1] : '');
}

/** Dvije uzastopne godine; "1990.-2000." je razdoblje. */
function isSchoolYear(line: string): boolean {
  const match = line.match(ACADEMIC_YEAR);
  return !!match && Number(match[2].slice(-2)) === (Number(match[1]) + 1) % 100;
}

/**
 * Akademska godina prenosi se kao cijeli redak, i to samo uz rijec "akademska godina" ili srodnu. Goli raspon
 * vrijedi samo uz tu oznaku u retku iznad, ili uz redak s mjestom i godinom koja mu pripada: inace je podnaslov.
 */
function academicYearFrom(lines: string[]): string {
  for (const [i, line] of lines.entries()) {
    if (!isSchoolYear(line)) continue;
    const rest = line.replace(ACADEMIC_YEAR, '').trim();
    if (ACADEMIC_LABEL.test(rest)) return line;
    if (rest) continue;
    if (ACADEMIC_LABEL.test(lines[i - 1] ?? '')) return `${lines[i - 1]} ${line}`;
    const [, from] = line.match(ACADEMIC_YEAR)!;
    if ([lines[i - 1], lines[i + 1]].some((near) => near && isPlaceYear(near) && !ACADEMIC_YEAR.test(near) && [from, String(Number(from) + 1)].includes(near.match(YEAR)![0]))) return line;
  }
  return '';
}

/**
 * Mjesto i godina s dna naslovnice ("Zagreb, 2026.", "Zagreb" pa "rujan 2026."). Redak iznad vrste rada, studenta ili
 * mentora ("Izbori 2024") dio je naslova, a datum obrane nije datum predaje. Ispod smiju biti samo potpis i ime.
 */
function placeYearFrom(all: string[], academicYear: string): { place: string; year: string } {
  const lines = all.slice(all.map(isWorkLine).lastIndexOf(true) + 1)
    .filter((line) => line !== academicYear && !/:|^(?:obran|predan|datum|upis)|akad|\bak\.|školsk|^\(|^[^\p{L}\d]*$/iu.test(line) && !isPersonName(line));
  const placed = (line: string): boolean => ACADEMIC_YEAR.test(line) && /^\p{Lu}[\p{L} ]*,\s*$/u.test(line.replace(ACADEMIC_YEAR, '')) && line.split(' ').length <= 3;
  const at = [
    (line: string, i: number) => i === lines.length - 1 && isPlaceYear(line) && !ACADEMIC_YEAR.test(line),
    placed,
    (line: string, i: number) => i === lines.length - 1 && /^(?:[\p{L}\d. ]{0,30}\s)?(?:19|20)\d{2}\.?$/u.test(line) && line.split(' ').length <= 4,
  ].map((test) => lines.map(test).lastIndexOf(true)).find((i) => i >= 0) ?? -1;
  if (at < 0) return { place: '', year: '' };
  const year = (placed(lines[at]) ? lines[at].match(ACADEMIC_YEAR) : lines[at].match(YEAR))![0];
  const place = clean(lines[at].slice(0, lines[at].indexOf(year)).replace(/[\s,.\-]+$/, ''));
  if (!MONTH.test(place)) return { year, place };
  // Mjesec nije mjesto; mjesto je u retku iznad ako je to poznat grad, inace ga upisuje korisnik.
  const above = lines[at - 1] ?? '';
  return { year, place: CITY.test(above) ? `${above}, ${place}` : '' };
}

/**
 * Naslov i autor uzimaju se samo iz teksta naslovnice. Metapodatak datoteke (`dc:title`, `dc:creator`) smije
 * samo potvrditi redak koji ondje vec stoji: autor datoteke je cesto ime racunala. Nepoznato ostaje prazno.
 */
function inferValues(front: any[], result: any, profile: any): TitlePageRepairValues {
  const all = front.map((paragraph) => clean(paragraph.text));
  const matching = (value: unknown): string => {
    const wanted = normalize(value);
    return wanted ? all.find((line) => normalize(line) === wanted) ?? '' : '';
  };
  const headings = front.filter((paragraph) => paragraph.headingLevel != null && !isCoverLine(paragraph));
  const title = matching(result?.documentStructure?.title) || (headings.length === 1 ? clean(headings[0].text) : '');
  // Naslov rada nije izvor nijednog drugog podatka.
  const lines = coverLinesOnly(front).filter((line) => !title || normalize(line) !== normalize(title));
  const academicYear = academicYearFrom(lines);
  const { place: foundPlace, year } = placeYearFrom(lines, academicYear);
  const terms = Array.isArray(profile?.titlePageRequirements) ? profile.titlePageRequirements : [];
  const placeTerm = terms.find((entry: any) => /mjesto|zagreb|grad/i.test(String(entry?.label ?? '')));
  const placeHint = Array.isArray(placeTerm?.terms) ? clean(placeTerm.terms[0]) : '';
  const place = foundPlace || (placeHint && new RegExp(placeHint, 'i').test(all.join(' ')) ? placeHint : '');
  const workTerms: unknown[] = Array.isArray(profile?.titleWorkTerms) ? profile.titleWorkTerms : [];
  const workType = workTerms.map(matching).find(Boolean) || clean(workTerms[0]) || clean(result?.details?.titlePageWorkType);
  const labelledStudent = labelled(lines, STUDENT, !!title);
  // Nastavnicko zvanje ispod oznake studenta: ime je mentorovo.
  const student = labelledStudent?.below && /\b(?:prof|doc)\./i.test(labelledStudent.value) ? null : labelledStudent;
  const known = matching(result?.documentStructure?.author);
  // Oznaka ("Student:") ostaje uz ime i kad je u svojem retku.
  const author = student && (!known || normalize(known) === normalize(student.value))
    ? lines.find((line) => line.startsWith(student.label) && line.endsWith(student.value)) ?? `${student.label}: ${student.value}`
    : known;
  /** Ime ispod oznake moze biti i student bez oznake: kad je jedino ime na naslovnici, ne zna se cije je. */
  const other = (label: string) => {
    const found = labelled(lines, label, !!title);
    const sure = !found?.below || normalize(found.value) !== normalize(known) && (!!author || lines.some((line) => line !== found.value && line !== line.toUpperCase() && isPersonName(line)));
    return found && sure ? found : null;
  };
  const mentor = other(MENTOR);
  const comentor = other(COMENTOR);

  return {
    university: '',
    faculty: '',
    study: lines.find((line) => /\bstudij(?!\p{L})|\bstudijsk\p{L}* (?:program|smjer)/iu.test(line) && !/fakultet|sveučilište u|\d/i.test(line)) ?? clean(result?.selection?.program),
    author,
    title,
    workType,
    mentor: mentor?.value ?? '',
    ...(mentor ? { mentorLabel: mentor.label } : {}),
    comentor: comentor?.value ?? '',
    ...(comentor ? { comentorLabel: comentor.label } : {}),
    place,
    year,
    ...(academicYear ? { academicYear } : {}),
    studentId: studentIdFrom(lines),
  };
}

/**
 * Sastavlja asistirani plan za naslovnicu. Plan se nudi samo za verificirani službeni
 * predložak i pouzdano omeđenu prvu stranicu. Tekst se ne šalje u analizu niti se mijenja
 * prije korisničke potvrde.
 */
export function buildTitlePageRepairPlan(
  result: any,
  profile: any,
  template: TitlePageTemplate | null,
): TitlePageRepairPlan | null {
  if (!template || template.status !== 'verified' || template.provenance.status !== 'official') return null;
  if (profile?.checkTitlePage !== true) return null;

  const paragraphs = titlePageParagraphs<any>(result?.preview?.paragraphs ?? []);
  const textParagraphs = paragraphs.filter((paragraph: any) => paragraph && typeof paragraph.text === 'string' && paragraph.text.trim());
  if (!paragraphs.length || !textParagraphs.length || !paragraphs.confident) return null;
  if (paragraphs.some((paragraph: any) => paragraph?.cell)) return null;

  const values = inferValues(textParagraphs, result, profile);
  const model = buildModel(values, template);
  const warnings: string[] = [];
  if (template.level !== null && template.level !== (result?.settings?.workType ?? result?.selection?.workType)) {
    warnings.push('Predložak je preuzet iz druge vrste rada istog fakulteta. Provjeri ga prije primjene.');
  }
  if (template.supersededBy || template.outdated === true) {
    warnings.push('Za ovaj profil postoji novija ili označena zastarjela verzija naslovnice.');
  }
  if (template.logoRequired === true) {
    warnings.push(template.logoAvailable === true
      ? 'Službeni logo je obvezan prema profilu, ali neće biti umetnut bez zasebno verificirane datoteke.'
      : 'Službeni profil traži logo. Lekta ga neće umetnuti bez verificiranog službenog izvora.');
  }
  const missingSupported = template.elements
    .filter((element) => element.required && SUPPORTED_FIELDS.includes(element.role as keyof TitlePageRepairValues))
    .some((element) => !model.lines.some((line) => line.role === element.role));
  if (missingSupported) warnings.push('Neka obvezna polja naslovnice nisu prepoznata. Potvrdi ih u obrascu prije primjene.');

  return {
    paragraphCount: paragraphs.length,
    currentLines: textParagraphs.map((paragraph: any) => clean(paragraph.text)),
    values,
    model,
    warnings,
    outdated: template.supersededBy !== undefined || template.outdated === true,
    logoRequired: template.logoRequired === true,
    logoAvailable: template.logoAvailable === true,
  };
}

function buildModel(values: TitlePageRepairValues, template: TitlePageTemplate): TitlePageModel {
  return buildTitlePage(values, template);
}

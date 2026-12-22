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

const PERSON_LABEL = /^(?:student(?:ica)?|autor(?:ica)?|kandidat(?:kinja)?|ime i prezime|(?:ko)?mentor(?:ica)?|co[- ]?mentor|supervisor|jmbag|mati[čc]ni broj)\s*:?$/iu;

/**
 * Osoba uz oznaku ("Mentorica: Ime"), s oznakom kako je zapisana. Kad u retku stoji samo oznaka, vrijednost je
 * sljedeci redak, osim ako su oznake slozene jedna do druge ("Student:", "Mentor:") pa se ne zna cije je ime.
 */
function labelled(lines: string[], label: string): { label: string; value: string } | null {
  const pattern = new RegExp(`^(${label})(?![\\p{L}])\\s*[:\\-]?\\s*(.*[\\p{L}\\p{N}].*)$`, 'iu');
  const match = lines.map((line) => line.match(pattern)).find(Boolean);
  if (match) return { label: match[1], value: match[2] };
  const alone = new RegExp(`^(${label})\\s*:?$`, 'iu');
  const at = lines.findIndex((line) => alone.test(line));
  const value = lines[at + 1] ?? '';
  if (at < 0 || !value || PERSON_LABEL.test(lines[at - 1] ?? '') || PERSON_LABEL.test(value)
    || YEAR.test(value) || isCoverLine({ index: 0, text: value, headingLevel: null })) return null;
  return { label: lines[at].match(alone)![1], value };
}

const YEAR = /\b(?:19|20)\d{2}\b/;
/** "2025./2026.", "2025/26": godina nastave, ne godina predaje rada. */
const ACADEMIC_YEAR = /\b(?:19|20)\d{2}\.?\s*[/\u2013\u2014-]\s*(?:(?:19|20)\d{2}|\d{2})(?!\d)\.?/;

/** Redak s akademskom godinom prenosi se cijeli. Raspon godina u naslovu rada nije akademska godina. */
function academicYearFrom(lines: string[]): string {
  return lines.find((line) => ACADEMIC_YEAR.test(line)
    && (/akad|\bak\.|škol|studijsk/i.test(line) || !/[\p{L}\p{N}]/u.test(line.replace(ACADEMIC_YEAR, '')))) ?? '';
}

/** Mjesto i godina iz retka "Zagreb, 2026."; inace iz zadnjeg kratkog retka koji zavrsava godinom. Godina iz naslova rada se ne uzima. */
function placeYearFrom(front: any[], academicYear: string): { place: string; year: string } {
  const lines = front.filter((paragraph) => paragraph.headingLevel == null).map((paragraph) => clean(paragraph.text)).filter((line) => line !== academicYear);
  const academicPlace = lines.find((line) => ACADEMIC_YEAR.test(line) && /^\p{Lu}[\p{L} ]*,?\s*$/u.test(line.replace(ACADEMIC_YEAR, '')) && line.split(' ').length <= 3);
  const line = [...lines].reverse().find(isPlaceYear) ?? academicPlace
    ?? [...lines].reverse().find((text) => text.split(' ').length <= 4 && /(?:19|20)\d{2}\.?$/.test(text) && !ACADEMIC_YEAR.test(text)) ?? '';
  const year = (line === academicPlace ? line.match(ACADEMIC_YEAR) : line.match(YEAR))?.[0] ?? '';
  return { year, place: year ? clean(line.slice(0, line.indexOf(year)).replace(/[\s,.\-]+$/, '')) : '' };
}

/**
 * Naslov i autor uzimaju se samo iz teksta naslovnice. Metapodatak datoteke (`dc:title`, `dc:creator`) smije
 * samo potvrditi redak koji ondje vec stoji: autor datoteke je cesto ime racunala. Nepoznato ostaje prazno.
 */
function inferValues(front: any[], result: any, profile: any): TitlePageRepairValues {
  const lines = front.map((paragraph) => clean(paragraph.text));
  const matching = (value: unknown): string => {
    const wanted = normalize(value);
    return wanted ? lines.find((line) => normalize(line) === wanted) ?? '' : '';
  };
  const academicYear = academicYearFrom(lines);
  const { place: foundPlace, year } = placeYearFrom(front, academicYear);
  const terms = Array.isArray(profile?.titlePageRequirements) ? profile.titlePageRequirements : [];
  const placeTerm = terms.find((entry: any) => /mjesto|zagreb|grad/i.test(String(entry?.label ?? '')));
  const placeHint = Array.isArray(placeTerm?.terms) ? clean(placeTerm.terms[0]) : '';
  const place = foundPlace || (placeHint && new RegExp(placeHint, 'i').test(lines.join(' ')) ? placeHint : '');
  const workTerms: unknown[] = Array.isArray(profile?.titleWorkTerms) ? profile.titleWorkTerms : [];
  const workType = workTerms.map(matching).find(Boolean) || clean(workTerms[0]) || clean(result?.details?.titlePageWorkType);
  const headings = front.filter((paragraph) => paragraph.headingLevel != null && !isCoverLine(paragraph));
  const title = matching(result?.documentStructure?.title) || (headings.length === 1 ? clean(headings[0].text) : '');
  const student = labelled(lines, 'student(?:ica)?|autor(?:ica)?|kandidat(?:kinja)?|ime i prezime');
  const known = matching(result?.documentStructure?.author);
  // Oznaka ("Student:") ostaje uz ime i kad je u svojem retku.
  const author = student && (!known || normalize(known) === normalize(student.value))
    ? lines.find((line) => line.startsWith(student.label) && line.endsWith(student.value)) ?? `${student.label}: ${student.value}`
    : known;
  const mentor = labelled(lines, 'mentor(?:ica)?|supervisor');
  const comentor = labelled(lines, 'komentor(?:ica)?|co[- ]?mentor');

  return {
    university: '',
    faculty: '',
    study: lines.find((line) => /\bstudij/i.test(line) && !/fakultet|sveučilište u/i.test(line)) ?? clean(result?.selection?.program),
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
    studentId: labelled(lines, 'jmbag|mati[čc]ni broj')?.value ?? '',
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

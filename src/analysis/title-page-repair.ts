import { isCoverLine, titlePageParagraphs } from '../shared/cover-section';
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
  'comentor', 'place', 'year', 'studentId',
];

function clean(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

/** Osoba uz oznaku ("Mentorica: Ime"), s oznakom kako je zapisana; prazna oznaka bez imena nije podatak. */
function labelled(lines: string[], label: string): { label: string; value: string } | null {
  const pattern = new RegExp(`^(${label})(?![\\p{L}])\\s*[:\\-]?\\s*(.*[\\p{L}\\p{N}].*)$`, 'iu');
  const match = lines.map((line) => line.match(pattern)).find(Boolean);
  return match ? { label: match[1], value: match[2] } : null;
}

function yearFrom(lines: string[]): string {
  const hit = lines.join(' ').match(/\b(19\d{2}|20\d{2})\b/);
  return hit?.[1] ?? '';
}

function placeFrom(lines: string[], year: string): string {
  const candidate = lines.find((line) => year && line.includes(year)) ?? '';
  if (!candidate) return '';
  return clean(candidate.replace(year, '').replace(/[\s,.\-]+$/, ''));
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
  const year = yearFrom(lines);
  const terms = Array.isArray(profile?.titlePageRequirements) ? profile.titlePageRequirements : [];
  const placeTerm = terms.find((entry: any) => /mjesto|zagreb|grad/i.test(String(entry?.label ?? '')));
  const placeHint = Array.isArray(placeTerm?.terms) ? clean(placeTerm.terms[0]) : '';
  const place = placeFrom(lines, year) || (placeHint && new RegExp(placeHint, 'i').test(lines.join(' ')) ? placeHint : '');
  const workTerms: unknown[] = Array.isArray(profile?.titleWorkTerms) ? profile.titleWorkTerms : [];
  const workType = workTerms.map(matching).find(Boolean) || clean(workTerms[0]) || clean(result?.details?.titlePageWorkType);
  const headings = front.filter((paragraph) => paragraph.headingLevel != null && !isCoverLine(paragraph));
  const title = matching(result?.documentStructure?.title) || (headings.length === 1 ? clean(headings[0].text) : '');
  const student = labelled(lines, 'student(?:ica)?|autor(?:ica)?|kandidat(?:kinja)?|ime i prezime');
  const author = matching(result?.documentStructure?.author)
    || (student ? lines.find((line) => line.startsWith(student.label) && line.endsWith(student.value)) ?? '' : '');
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

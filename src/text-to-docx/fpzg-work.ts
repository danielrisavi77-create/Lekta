/**
 * Izbor FPZG profila, predloska naslovnice i sheme brojeva za "tekst u Word" (prototip).
 *
 * Pravila idu kroz composeAnalysisProfile, isti put kojim ih dobiva analiza. Pozivatelj prije poziva
 * mora ucitati teske dijelove: pravila profila, ensureRepairMapHeavy i ensureTemplatesHeavy.
 */
import { composeAnalysisProfile } from '../profiles/compose-profile';
import { repairEntriesFor } from '../profiles/profile-runtime-maps';
import { VERIFIED_PROFILE_REGISTRY } from '../profiles/profile-registry';
import { findTitlePageTemplate, selectTemplate } from '../title-pages/template-loader';
import type { TitlePageInput } from '../tools/title-page';
import type { NumberingRule, WorkDocxInput } from './build-work-docx';

const UNIT = 'fpzg';
export const WORK_TYPES = { seminar: 'Seminarski rad', final: 'Završni rad', graduate: 'Diplomski rad' } as const;
export type FpzgWorkType = keyof typeof WORK_TYPES;

export interface FpzgMeta extends TitlePageInput {
  /** `seminar`, `final` ili `graduate`. */
  vrsta: FpzgWorkType;
  /** Tocan naziv studija iz kataloga; odreduje profil. */
  program?: string;
  /** Izricit profil; nuzan kad studij ima vise varijanti (npr. novinarstvo, tekstualni ili AV rad). */
  profil?: string;
}

export function resolveFpzgWork(meta: FpzgMeta) {
  if (!Object.hasOwn(WORK_TYPES, meta.vrsta)) throw new Error(`Nepoznata vrsta rada "${meta.vrsta}"; dopušteno: ${Object.keys(WORK_TYPES).join(', ')}.`);
  if (!meta.title?.trim() || !meta.author?.trim()) throw new Error('Naslovnica traži barem "title" i "author".');
  const candidates = VERIFIED_PROFILE_REGISTRY.filter((p) => p.unitId === UNIT && p.workTypes.includes(meta.vrsta));
  const matches = candidates.filter((p) => (meta.profil ? p.id === meta.profil : !!meta.program && p.programs.includes(meta.program)));
  if (matches.length !== 1) {
    throw new Error(`Profil nije jednoznačan (${matches.length} pogodaka). Zadaj "program" ili "profil":\n` +
      candidates.map((p) => `  ${p.id}: ${p.programs.join(' | ')}`).join('\n'));
  }
  const definition = matches[0];
  const citationStyle = String((definition.rules as Record<string, unknown>).recommendedCitation || 'fpzg');
  const profile = composeAnalysisProfile({ definition: definition as never, unitId: UNIT, workType: meta.vrsta, citationStyle });
  const numbering = (repairEntriesFor(definition.id).find((e) => e.checkId === 'section-surgery-rules' && e.status === 'verified')?.value ?? null) as NumberingRule | null;

  const { template, provenance, levelReused } = selectTemplate(UNIT, meta.vrsta);
  const fixed = (role: string) => template?.elements.find((e) => e.role === role)?.fixedText;
  const official = (role: string) => findTitlePageTemplate(UNIT, 'graduate')?.elements.find((e) => e.role === role)?.fixedText;
  const { vrsta, program, profil: _profil, ...own } = meta;
  const titlePage: TitlePageInput = {
    ...own,
    university: own.university ?? official('university'),
    faculty: own.faculty ?? official('faculty'),
    study: own.study ?? program,
    // Predlozak preuzet iz druge vrste rada nosi njezinu oznaku ("DIPLOMSKI RAD"), pa je ne smijemo naslijediti.
    workType: own.workType ?? (fixed('worktype') && !levelReused ? undefined : WORK_TYPES[vrsta]),
  };
  const titleNote = provenance === 'official' && !levelReused ? null
    : `Naslovnica: službeni predložak za ovu vrstu rada nije potvrđen (${levelReused ? 'preuzet iz druge vrste rada' : provenance === 'derived' ? 'izveden iz javnih radova' : 'opći raspored'}).`;
  const input: Omit<WorkDocxInput, 'text'> = { titlePage, template, profile, numbering };
  return { definition, citationStyle, titleNote, input };
}

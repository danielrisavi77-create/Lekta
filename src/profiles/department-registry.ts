/**
 * Uza pravila od fakultetskih: hrvatske pravne katedre i odsjeci ili predmeti drugih zemalja.
 * Vrijede samo kad ih korisnik odabere (ili ih naslovnica doslovno imenuje) i nikad se ne prenose
 * na cijeli fakultet. Zapis bez `unitId` je naslijedjena katedra Pravnog fakulteta u Zagrebu.
 */
import { LEGAL_DEPARTMENT_REGISTRY } from './profile-registry';
import type { LegalDepartment, WorkType } from './profile-schema';

const { default: raw } = await import('../../data/profiles/svijet-departments.json');
export const WORLD_DEPARTMENT_REGISTRY = raw as unknown as LegalDepartment[];

export function departmentsFor(unitId: string, program: string, workType: string): LegalDepartment[] {
  const own = unitId === 'pravo' ? LEGAL_DEPARTMENT_REGISTRY : WORLD_DEPARTMENT_REGISTRY.filter((d) => d.unitId === unitId);
  return own.filter((d) => d.programs.includes(program) && d.workTypes.includes(workType as WorkType));
}

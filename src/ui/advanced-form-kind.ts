/**
 * IMA LI STAVKA POPRAVKA NAPREDNU FORMU, I KOJU. Cista odluka, bez ijednog crtanja: pita je i
 * pamcenje odabira (`routes/workspace/repair-selection.ts`), koje zivi u pocetnom paketu rute
 * `/rad/`, dok su same forme u `repair-panel.ts`, u lijenom dijelu. Redoslijed je prioritet.
 */
import type { RepairableItem } from './repair-panel';

const ADVANCED_FORM_FIELDS = [
  'titlePageForm', 'elementCaptionForm', 'bibliographyForm', 'citationBibliographySyncForm',
  'legalFootnoteRepairForm', 'finalDocumentInspectorForm', 'tableFigureRescueForm',
  'sectionSurgeryForm', 'fieldIntegrityForm', 'croatianTypographyForm', 'consistencyForm',
  'requiredSectionsForm', 'linkDoiForm', 'crossFileSubmissionForm',
] as const satisfies readonly (keyof RepairableItem)[];

export function hasAdvancedForm(item: RepairableItem): boolean {
  return Boolean(item.headingCandidates?.length || item.headingNumberingPlan?.mappings?.length)
    || ADVANCED_FORM_FIELDS.some((field) => Boolean(item[field]));
}

/**
 * Scenariji za razlog u nalazu "Dijelovi verificiranog profila" (B7). Vraca popis problema; prazan je cist.
 */
import type { addMissingPlaceReason } from '../../src/analysis/required-section-reason';
import { MANY_INTROS, NO_PLACE } from '../../src/analysis/required-sections-structure';

type Part = { label: string; present?: boolean; warnings?: string[]; anchor?: boolean };

const LISTED = 'Nije prepoznato: uvod, sažetak, ključne riječi';
const UPUTA = 'Provjeri ima li rad te dijelove.';
const PLACE = 'pa mjesto umetanja nije sigurno.';
const NO_INTRO = `u radu nije prepoznat naslov „Uvod” ni susjedni obvezni dio, ${PLACE}`;

const CASES: Array<{ name: string; offered?: boolean; parts: Part[]; expect: string }> = [
  { name: 'dva dijela, isti razlog', parts: [{ label: 'sažetak', warnings: [NO_PLACE] }, { label: 'ključne riječi', warnings: [NO_PLACE] }],
    expect: `${UPUTA} Naslove „sažetak” i „ključne riječi” popravak ne umeće: ${NO_INTRO} Dodaj ih ručno.` },
  { name: 'jedan dio, vise uvoda', parts: [{ label: 'sažetak', warnings: [MANY_INTROS] }, { label: 'ključne riječi', present: true }],
    expect: `${UPUTA} Naslov „sažetak” popravak ne umeće: u radu je više naslova „Uvod”, ${PLACE} Dodaj ga ručno.` },
  { name: 'dva razlicita razloga', parts: [{ label: 'sažetak', warnings: [NO_PLACE] }, { label: 'ključne riječi', warnings: ['više mogućih sidara'] }],
    expect: `${UPUTA} Naslov „sažetak” popravak ne umeće: ${NO_INTRO} Dodaj ga ručno. Naslov „ključne riječi” popravak ne umeće: u radu nije pronađeno pouzdano mjesto, ${PLACE} Dodaj ga ručno.` },
  { name: 'jedan dio ima mjesto', parts: [{ label: 'sažetak', anchor: true }, { label: 'ključne riječi', warnings: [NO_PLACE] }], expect: UPUTA },
  { name: 'profil ne nudi umetanje', offered: false, parts: [{ label: 'sažetak', warnings: [NO_PLACE] }], expect: UPUTA },
  { name: 'dio kojeg nalaz ne spominje', parts: [{ label: 'prilozi', warnings: [NO_PLACE] }], expect: UPUTA },
];

export function reasonProblems(add: typeof addMissingPlaceReason): string[] {
  return CASES.flatMap(({ name, offered = true, parts, expect }) => {
    const issue = { detail: UPUTA };
    const candidates = parts.map(({ label, present = false, warnings = [], anchor }) => ({
      label, present, warnings, ...(anchor ? { insertionAnchor: { paragraphIndex: 1, anchorFingerprint: 'x', position: 'before' } } : {}),
    }));
    add({ checks: [{ id: 'structure.sections.profile', detail: LISTED, issue }], details: { requiredSectionsStructure: { candidates } } } as never, { sectionInsertOffered: offered });
    return issue.detail === expect ? [] : [`${name}: ${issue.detail}`];
  });
}

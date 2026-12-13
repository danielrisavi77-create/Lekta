import { buildDefaultRepairRequests } from '../../repair/default-selection';
import type { RepairableItem } from '../repair-panel';

export interface SectionOfferItem {
  fixerId?: string | null;
  violated?: boolean;
  recommended?: boolean;
  requiredSectionsForm?: RepairableItem['requiredSectionsForm'];
}

/** Samo mjesta koja je analiza doista pronasla, ne svaki moguci naslov iz profila. */
function targets(item: SectionOfferItem) {
  return item.requiredSectionsForm?.candidates.filter(({ confidence, insertionAnchor: anchor }) =>
    (confidence === 'medium' || confidence === 'high') && anchor && Number.isInteger(anchor.paragraphIndex) && anchor.paragraphIndex >= 1
    && (anchor.position === 'before' || anchor.position === 'after') && !!anchor.anchorFingerprint?.trim(),
  ) ?? [];
}

export function hasRepairTarget(item: SectionOfferItem): boolean {
  return item.fixerId !== 'required-section-fixer' || targets(item).length > 0;
}

/** Bez podataka o ponudi ostaje stara klasifikacija. Prazna ponuda je poznata nula. */
export function availableSections(items?: readonly SectionOfferItem[]): number | undefined {
  if (!items) return undefined;
  const kinds = new Set<string>();
  for (const item of items) {
    if (item.fixerId !== 'required-section-fixer' || item.recommended || item.violated !== true) continue;
    for (const candidate of targets(item)) kinds.add(candidate.kind);
  }
  return kinds.size;
}

/** Dok se sastavlja ponuda drugog rada, stari panel ne pripada tom rezultatu. */
export function currentRepairOffer(
  result: unknown, panelResult: unknown, items: readonly RepairableItem[], textItems: readonly RepairableItem[],
) {
  if (!result || result !== panelResult) return { items: [], preselected: 0 };
  const main = items.filter(hasRepairTarget);
  return {
    items: [...main, ...textItems],
    // Tekstualni zahvati prikazuju se izdvojeno i ne ulaze u zadani odabir.
    preselected: buildDefaultRepairRequests(main).length,
  };
}

import type { FixerId, FixerRequest } from '../../src/repair/apply-fixers';
import { buildDefaultRepairRequests, type DefaultSelectableItem } from '../../src/repair/default-selection';

/** Samo za testove motora koji traže određene, pojedinačno odobrene zahvate. */
export function confirmedRepairRequests(items: DefaultSelectableItem[], approved: readonly FixerId[]): FixerRequest[] {
  return items.flatMap((item) => {
    const normal = buildDefaultRepairRequests([item]);
    if (normal.length || !item.requiresConfirmation || item.recommended || item.violated === false) return normal;
    const fixerId = approved.find((id) => id === item.fixerId);
    return fixerId ? [{ fixerId, ruleId: item.ruleId, params: item.params }] : [];
  });
}

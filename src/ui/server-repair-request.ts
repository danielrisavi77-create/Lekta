/**
 * Jedna odabrana stavka popravka kao zahtjev prema serverskom popravku (`repair-docx`).
 *
 * `deep` siri opseg samo za fixere koji ga razumiju. `mentorOverride: true` putuje SAMO kad je
 * graditelj stavki (src/ui/repair-items.ts) u `params` stavio mentorovu vrijednost; server je bez
 * te oznake zamjenjuje fakultetskom (src/repair/param-authority.ts, `resolveRequestParams`).
 */
import type { RepairFixerRequest } from '../report/repair-client';
import { DEEP_CAPABLE } from '../repair/default-selection';
import type { RepairableItem } from './repair-panel';

export function serverRepairRequest(
  item: Pick<RepairableItem, 'fixerId' | 'ruleId' | 'params' | 'mentorOverride'>,
  deep: boolean,
): RepairFixerRequest {
  return {
    fixerId: item.fixerId,
    ruleId: item.ruleId,
    params: deep && DEEP_CAPABLE.has(item.fixerId) ? { ...item.params, deep: true } : item.params,
    ...(item.mentorOverride === true ? { mentorOverride: true as const } : {}),
  };
}

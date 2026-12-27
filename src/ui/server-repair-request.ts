/**
 * Jedna odabrana stavka popravka kao zahtjev prema serverskom popravku (`repair-docx`).
 *
 * `deep` siri opseg samo za fixere koji ga razumiju. `mentorOverride: true` putuje SAMO kad je
 * graditelj stavki (src/ui/repair-items.ts) u `params` stavio mentorovu vrijednost; server je bez
 * te oznake zamjenjuje fakultetskom (src/repair/param-authority.ts, `resolveRequestParams`).
 */
import type { RepairFixerRequest } from '../report/repair-client';
import { REPAIR_MAX_REFERENCES } from '../report/repair-contract';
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

// K4: literatura za provjeru postojanja u hrvatskom korpusu (placeni dodatak uz popravak). Naslov se
// izvlaci ISTIM parserom kao besplatna CrossRef provjera, pa oba puta gledaju isti podatak. Reference
// bez naslova ispadaju ODMAH ovdje, jer server indeksira pogotke po poziciji u POSLANOM nizu: kad bi
// se filtriralo tek u buildRepairMeta, prikaz bi „tvoj navod” vezao uz krivu referencu.
interface RepairReference { title: string; year: number | null; raw: string }

export async function repairReferencesFrom(r: { details?: { references?: Array<{ raw?: unknown; year?: unknown } | null> } }): Promise<RepairReference[]> {
  const [{ parseReference }, { godinaIzvanPristupa }] = await Promise.all([import('../citations/parse-reference'), import('../citations/zapis-datumi')]);
  return (r.details?.references || [])
    .flatMap((x) => {
      const raw = x?.raw ? String(x.raw) : '';
      if (!x || !raw.trim()) return [];
      const f = parseReference(raw, 'auto').fields;
      const year = Number(f.year || godinaIzvanPristupa(raw, x.year) || NaN);
      const title = String(f.title || '').trim();
      return title ? [{ title, year: Number.isFinite(year) ? year : null, raw }] : [];
    })
    .slice(0, REPAIR_MAX_REFERENCES);
}

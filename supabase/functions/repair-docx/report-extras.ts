// supabase/functions/repair-docx/report-extras.ts
//
// T69: aditivna polja izvjestaja koja serverski put do sada nije prenosio. Lokalni put ih vec
// prikazuje (repair-panel.ts classifyRepairReport), pa je bez njih serverski izvjestaj tvrdio manje
// nego sto je fixer stvarno javio:
//  - skippedActions: trazene akcije koje fixer namjerno nije proveo; bez njih stavka s djelomicno
//    preskocenom akcijom izgleda kao "vec uskladjeno",
//  - removedPackageParts: dijelovi paketa koje je fixer namjerno uklonio; bez njih korisnik ne zna
//    da je, primjerice, prazan word/comments.xml nestao iz dokumenta.
// Oba polja izostaju kad su prazna, isti obrazac kao `unknownFixers`.

import type { ApplyFixersResult } from '../../../src/repair/apply-fixers.ts';

export function repairReportExtras(
  result: Pick<ApplyFixersResult, 'skippedActions' | 'removedPackageParts'>,
): { skippedActions?: Record<string, string[]>; removedPackageParts?: string[] } {
  const out: { skippedActions?: Record<string, string[]>; removedPackageParts?: string[] } = {};
  if (result.skippedActions && Object.keys(result.skippedActions).length) out.skippedActions = result.skippedActions;
  if (result.removedPackageParts?.length) out.removedPackageParts = result.removedPackageParts;
  return out;
}

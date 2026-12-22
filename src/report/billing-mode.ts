/**
 * NACIN NAPLATE: jedna Edge tajna (`REPAIR_FREE_MODE`) za sve posluziteljske funkcije.
 *
 * Odluka vlasnika 2026-12-22: dok traje beta popravak je besplatan uz granice; kad naplata krene, besplatnog
 * popravka nema ni za koga, ni kroz nagradu. Zato istu tajnu citaju repair-docx (naplatni gate),
 * create-checkout (dok je popravak besplatan, nista se ne prodaje), dodjela nagrada i health (javni nacin,
 * koji scripts/check-billing-mode.mjs usporedjuje s paketom prije objave). Postupak: docs/GO_LIVE_NAPLATA.md.
 */

/** Besplatno je SAMO tocno `true`. Prazno, tipfeler ili druga vrijednost znaci naplatu. */
export function isRepairFree(raw: string | null | undefined): boolean {
  return raw === 'true';
}

/**
 * Je li pravo nastalo kao nagrada, bez uplate: `provider` `internal` i `order_id` `reward:...` (preporuke,
 * rulebook, 0006). Redak bez jednog od ta dva podatka se NE smatra placenim: oba stupca su NOT NULL, pa njihov
 * izostanak znaci krivi upit, a ne placeno pravo.
 */
export function isUnpaidReward(row: { provider?: unknown; order_id?: unknown }): boolean {
  if (typeof row.provider !== 'string' || typeof row.order_id !== 'string') return true;
  return row.provider === 'internal' && row.order_id.startsWith('reward:');
}

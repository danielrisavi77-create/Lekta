/**
 * TEKSTOVI O KUPNJI SMIJU SE POJAVITI SAMO KAD JE NAPLATA UKLJUCENA.
 *
 * U besplatnoj beti je server mogao vratiti 409 `tier_mismatch` ili 402, a prijava je u HTML-u imala
 * jednu recenicu, pa je student citao "Kupi ispravnu vrstu rada", cijenu i "za kupnju paketa" za
 * nesto sto se ne prodaje. `live` je uvijek `paidOffersLive()`; cijena se ni ne slaze dok je `false`.
 */
export function tierMismatchCopy(live: boolean): string {
  return live
    ? 'Odabrana vrsta rada je niža od stvarne. Kupi ispravnu vrstu rada, ili nastavi svejedno ovim popravkom.'
    : 'Odabrana je druga vrsta rada, pa se popravak možda ravna po krivim pravilima. Vrati se na profil i promijeni vrstu rada, ili nastavi svejedno.';
}

/** `lockPanel` nosi cijenu i dogadjaj "paywall_viewed", pa se poziva samo kad je naplata ukljucena. */
export function paywallCopy(live: boolean, lockPanel: () => string): string {
  return live
    ? `<p>Za popravak je potrebna kupnja odgovarajuće vrste rada.</p>${lockPanel()}`
    : '<p><strong>Popravak trenutačno nije dostupan za ovaj rad.</strong> Beta je besplatna i ništa se ne naplaćuje. Dokument nije promijenjen; pokušaj ponovno kasnije.</p>';
}

export function authIntroCopy(live: boolean): string {
  return `${live ? 'Za kupnju paketa i puni izvještaj' : 'Za pristup računu i povijesti popravaka'} potrebna je kratka prijava e-mailom. Šaljemo jednokratni kod, bez lozinke.`;
}

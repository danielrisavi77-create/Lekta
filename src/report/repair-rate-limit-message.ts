/**
 * Poruka za 429 iz repair-docx po razlogu (RE-33, T84 RD-2). Odvojeno od app.ts da poruka ne tvrdi
 * "besplatnih" kad je posrijedi placeni strop, dijeljeni IP ili strop pokusaja bez izmjena (kada
 * besplatna kvota NIJE potrosena).
 */
export type RepairRateLimitReason = 'free_user' | 'free_ip' | 'free_total' | 'paid_daily' | 'attempts_daily' | 'recheck_slot' | undefined;

export function repairRateLimitMessage(reason: RepairRateLimitReason): string {
  switch (reason) {
    case 'attempts_daily':
      return '<strong>Dnevni limit pokušaja bez izmjena je dosegnut.</strong> Dokument je već usklađen, nije ga bilo moguće sigurno popraviti ili zahtjev nije uspio, pa ni kvota ni pravo nisu potrošeni. Prozor je 24 sata, pa pokušaj ponovno sutra.';
    case 'paid_daily':
      return '<strong>Dnevni limit zahtjeva je iskorišten.</strong> Prozor je 24 sata, pa pokušaj ponovno sutra.';
    case 'recheck_slot':
      return '<strong>Dnevni limit ponovnih popravaka ovog rada je dosegnut.</strong> Novo pravo nije potrošeno. Prozor je 24 sata, pa pokušaj ponovno sutra.';
    case 'free_total':
      return '<strong>Besplatni popravci za danas su potrošeni.</strong> Dnevni broj besplatnih popravaka zajednički je za sve i danas je iskorišten. Pokušaj ponovno sutra. Analiza i dalje radi, a tvoj dokument nije izgubljen ni mijenjan.';
    case 'free_ip':
      return '<strong>Dnevni limit besplatnih popravaka za ovu mrežu/uređaj je iskorišten.</strong> Prozor je 24 sata; pokušaj ponovno sutra ili s drugog uređaja.';
    case 'free_user':
      return '<strong>Dnevni limit besplatnih popravaka je iskorišten.</strong> Prozor je 24 sata, pa pokušaj ponovno sutra. Ručne upute iznad i dalje vrijede.';
    // Nepoznat razlog ne smije spominjati besplatno: uz naplatu besplatnih popravaka nema.
    default:
      return '<strong>Dnevni limit popravaka je iskorišten.</strong> Prozor je 24 sata, pa pokušaj ponovno sutra. Ručne upute iznad i dalje vrijede.';
  }
}

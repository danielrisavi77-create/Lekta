/**
 * "PRIKAZI NOVI IZVJESTAJ KAO GLAVNI" poslije popravka.
 *
 * Do 2026-12-22 je gumb samo ocistio ekran i ucitao popravljenu datoteku, pa je student umjesto
 * obecanog izvjestaja dobio pocetak i morao ponovno pokrenuti analizu. Izvjestaj u tom trenutku VEC
 * postoji: popravak se provjerava ponovnom analizom istim pravilima, i taj se rezultat prikazuje.
 */
export interface RepairedReport { file: File; result: unknown }

export interface RepairedReportHost {
  /** PDF i ostali prilozi pripadaju staroj verziji rada. */
  clearAttachments(): void;
  /** Isti profil kao u izvornom izvjestaju; bez toga bi prijem ponovno pogadjao fakultet. */
  confirmProfile(): void;
  /** Gotov rezultat preuzima mjesto pozadinske analize, da se isti rad ne analizira ponovno. */
  adopt(report: RepairedReport): void;
  admit(file: File): Promise<{ kind: string }>;
  present(report: RepairedReport): Promise<void>;
}

/** Vraca `false` kad popravljeni rad nije prosao prijem; tada se izvjestaj ne prikazuje. */
export async function showRepairedReport(report: RepairedReport, host: RepairedReportHost): Promise<boolean> {
  host.clearAttachments();
  host.confirmProfile();
  host.adopt(report);
  if ((await host.admit(report.file)).kind !== 'accepted') return false;
  await host.present(report);
  return true;
}

/** Bez uspjele ponovne analize nema novog izvjestaja, pa gumb ne smije obecati da postoji. */
export function repairedReportLabel(report: RepairedReport | null): string {
  return report ? 'Prikaži novi izvještaj kao glavni' : 'Provjeri popravljeni dokument';
}

/**
 * VRSTA ZAHVATA I NALAZI KOJE ON RJESAVA SAM. Jedno pravilo za vrh rezultata (sazetak, gumb,
 * ograda) i za stol ("Lekta ovo popravlja sama"): dok su citali razlicite izvore (trijazu i
 * ponudjene stavke), isti je ekran istodobno tvrdio da popravka nema i da je nalaz u planu.
 *
 * Zaseban modul jer ga treba i staticni graf rute (`visual-result-model`) i lijeni stol.
 */
import { selectedByDefault } from '../../repair/default-selection';

interface Stavka {
  readonly violated?: boolean;
  readonly recommended?: boolean;
  readonly requiresConfirmation?: boolean;
  readonly matchKeys?: readonly string[];
}

/** `siguran` je zadano u planu; `odluka` trazi izricitu potvrdu; `null` se ne nudi. */
export function vrstaZahvata(s: Stavka): 'siguran' | 'odluka' | null {
  if (s.requiresConfirmation === true) return 'odluka';
  if (selectedByDefault(s)) return 'siguran';
  return s.recommended === true ? 'odluka' : null;
}

/** Ima li ijedan zadani zahvat koji pokriva nalaz. Veza je `matchKeys`, ista kao na stolu i u planu. */
export function rjesavaSeSam(nalaz: { readonly matchKeys: readonly string[] }, stavke: readonly Stavka[]): boolean {
  return stavke.some((s) => vrstaZahvata(s) === 'siguran' && s.matchKeys?.some((k) => nalaz.matchKeys.includes(k)));
}

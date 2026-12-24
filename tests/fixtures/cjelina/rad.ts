/**
 * Slaganje izmisljenog rada iz kratkog zapisa (L10). Nijedan redak nije iz studentskog rada.
 * Redak: "# " naslov razine 1, "## " razine 2, "#! " naslov s automatskim brojem, "| " celija tablice,
 * sve ostalo je odlomak. Indeksi su od 1, kao u `preview.paragraphs`.
 */
import type { LektaParagraph } from '../../../src/core/index.ts';

const ISPUNA = 'Ovaj odlomak donosi izmišljen tekst koji popunjava poglavlje i dovoljno je dug da se ne može zamijeniti s naslovom ili stavkom popisa.';

export function odlomci(retci: readonly string[]): LektaParagraph[] {
  return retci.map((redak, i) => {
    const naslov = /^(#{1,3})(!?) (.*)$/.exec(redak);
    if (naslov) return { index: i + 1, text: naslov[3] as string, headingLevel: (naslov[1] as string).length, numbered: naslov[2] === '!' };
    return redak.startsWith('| ') ? { index: i + 1, text: redak.slice(2), inTable: true } : { index: i + 1, text: redak };
  });
}

/** Rad s uvodom `uvod` i poglavljima `naslovi`; prvi naslov je uvod. Naslov bez oznake razine je razina 1. */
export function rad(uvod: string | readonly string[], naslovi: readonly string[]): string[] {
  return naslovi.flatMap((n, i) => [/^#/.test(n) ? n : `# ${n}`, ...(i === 0 ? [uvod].flat() : [ISPUNA])]);
}

export const tijelo = ISPUNA;

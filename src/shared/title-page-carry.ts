/**
 * Cisti ugovor zamjene naslovnice: svaki postojeci redak mora se, rijec po rijec i istim redom, naci u novima.
 * Velika i mala slova i interpunkcija se ne racunaju; dijakritici se racunaju. Dijele ga fixer (odbija zamjenu)
 * i obrazac (kaze sto bi nestalo).
 */
const words = (text: string): string[] => text.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** Postojeci reci koji u novima nedostaju; svaka rijec novog retka pokriva samo jednu postojecu. */
export function lostTitlePageText(existing: readonly string[], next: readonly string[]): string[] {
  const available: Array<string | null> = next.flatMap(words);
  return existing.filter((line) => line.trim()).filter((line) => {
    const wanted = words(line);
    if (!wanted.length) return true;
    const at = available.findIndex((_word, i) => wanted.every((word, k) => available[i + k] === word));
    if (at < 0) return true;
    available.fill(null, at, at + wanted.length);
    return false;
  });
}

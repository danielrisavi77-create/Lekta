/** Srpska i makedonska cirilica: jedino mjesto prijepisa u latinicu, za naslovnice i nazive odjeljaka. */
const PAIRS: Readonly<Record<string, string>> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ђ: 'đ', е: 'e', ж: 'ž', з: 'z', и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj',
  м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ћ: 'ć', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'č', џ: 'dž', ш: 'š',
  ѓ: 'gj', ќ: 'kj', ѕ: 'dz',
};

/** Cirilica u latinicu; latinicni tekst ostaje isti. */
export function toLatin(text: string): string {
  return text.normalize('NFC').replace(/[\u0400-\u04ff]/g, (ch) => {
    const lower = ch.toLowerCase();
    const latin = PAIRS[lower];
    if (!latin) return ch;
    return ch === lower ? latin : latin[0].toUpperCase() + latin.slice(1);
  });
}

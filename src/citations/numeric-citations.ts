/** Brojcane citatnice "[1]", "[3, 5]", "[2-4]", "[7, str. 12]" i oznake zapisa u numeriranoj literaturi. */
export interface NumericCitation {
  broj: number;
  p: number;
  raw: string;
  /** Jedini broj u zagradi i odvojen od rijeci. U "[3, 45]" drugi broj moze biti stranica, a "a[1]" kod. */
  siguran: boolean;
}

const SKUPINA = /\[\s?(\d{1,3}(?:\s?[-\u2013,;]\s?\d{1,3}){0,20})(?:\s?[,;:]\s?(?:str|pp|p|s|pogl|sl|fig)\.\s?\d{1,4}(?:\s?[-\u2013]\s?\d{1,4})?|\s?:\s?\d{1,4}(?:\s?[-\u2013]\s?\d{1,4})?)?\s?\]/gi;

export function extractNumericCitations(paragraphs: ReadonlyArray<{ text?: string }>): NumericCitation[] {
  const out: NumericCitation[] = [];
  paragraphs.forEach((paragraph, i) => {
    const text = String(paragraph.text || '');
    for (const m of text.matchAll(SKUPINA)) {
      const brojevi: number[] = [];
      for (const dio of m[1].split(/[,;]/)) {
        const [od, doo] = dio.split(/[-\u2013]/).map((x) => Number(x.trim()));
        if (doo === undefined) brojevi.push(od);
        else if (od < doo && doo - od <= 50) for (let n = od; n <= doo; n++) brojevi.push(n);
        else brojevi.push(0);
      }
      // Nula ili obrnut raspon nisu citatnica (interval, indeks polja).
      if (brojevi.some((n) => n < 1)) continue;
      const uzRijec = /[\p{L}\p{N}_)]/u.test(text.charAt(m.index - 1));
      for (const broj of new Set(brojevi)) out.push({ broj, p: i + 1, raw: m[0], siguran: brojevi.length === 1 && !uzRijec });
    }
  });
  return out;
}

export interface ReferenceNumbers {
  /** Redni brojevi istim redom kao zapisi; null kad se zapis i broj ne mogu pouzdano povezati. */
  brojevi: number[] | null;
  /** Oznaka je u tekstu zapisa, a ne iz Wordova automatskog popisa. */
  uTekstu: boolean;
}

type Zapis = { text: string; p: number; ps?: number[] };
type Odlomak = { pProps?: { numId?: string | null; numIlvl?: number | null } | null };

export function referenceNumbers(refs: readonly Zapis[], paragraphs: readonly Odlomak[]): ReferenceNumbers {
  const nista: ReferenceNumbers = { brojevi: null, uTekstu: false };
  if (!refs.length) return nista;
  const oznake = refs.map((r) => /^\s*(?:\[(\d{1,3})\]|(\d{1,3})[.)])\s*(?=\D)/.exec(r.text));
  if (oznake.every((m) => m)) {
    const brojevi = oznake.map((m) => Number(m![1] ?? m![2]));
    // Preskok, ponavljanje ili jos jedna oznaka unutar zapisa: popis nije procitan zapis po zapis.
    const redom = brojevi.every((n, i) => n === i + 1);
    const spojeni = refs.some((r, i) => r.text.includes(`[${brojevi[i] + 1}]`) || new RegExp(`\\s${brojevi[i] + 1}\\.\\s\\p{Lu}`, 'u').test(r.text));
    return { brojevi: redom && !spojeni ? brojevi : null, uTekstu: true };
  }
  if (oznake.some((m) => m)) return nista;
  const popisi = refs.map((r) => (r.ps ?? [r.p]).map((p) => paragraphs[p - 1]?.pProps).filter((x) => x?.numId && x.numId !== '0'));
  const prvi = popisi[0][0];
  const jedan = !!prvi && popisi.every((x) => x.length === 1 && x[0]!.numId === prvi.numId && (x[0]!.numIlvl ?? 0) === (prvi.numIlvl ?? 0));
  return jedan ? { brojevi: refs.map((_r, i) => i + 1), uTekstu: false } : nista;
}

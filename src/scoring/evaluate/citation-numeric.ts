/**
 * Rad koji citira brojevima ("[1]") uz profil autor-godina. Bez ovoga ispada "nijedna citatnica" i
 * "svi izvori necitirani", sto je neistina. Broj se prati samo kad je veza broja i zapisa pouzdana;
 * inace su provjere NEMJERLJIVE. Trazi li ustanova autor-godinu, ne presudjuje se ovdje.
 */
import { extractNumericCitations, referenceNumbers, type NumericCitation } from '../../citations/numeric-citations.ts';
import { atParagraphs, issue, makeCheck, unmeasurableCheck, type Check } from '../checks.ts';

type Zapis = { text: string; p: number; ps?: number[] };
type Odlomak = { text?: string; pProps?: { numId?: string | null; numIlvl?: number | null } | null };

export interface NumericCoverage<T> {
  checks: Check[];
  missing: Array<{ author: string; year: string; raw: string; p: number }>;
  uncited: T[];
}

/** null kad rad ne citira brojevima; tada vrijede postojece autor-godina provjere. */
export function numericCoverage<T extends Zapis>(body: readonly Odlomak[], paragraphs: readonly Odlomak[], refs: readonly T[], authorYearCount: number): NumericCoverage<T> | null {
  const citati = extractNumericCitations(body);
  const { brojevi, uTekstu } = referenceNumbers(refs, paragraphs);
  const sigurni = new Set(citati.filter((c) => c.siguran).map((c) => c.broj));
  if (sigurni.size < 2 || citati.length <= authorYearCount) return null;
  // Bez numerirane literature dvije uglate zagrade mogu biti bilo sto, osim kad autor-godine uopce nema.
  if (!brojevi && !uTekstu && authorYearCount > 0) return null;

  const prepoznate = unmeasurableCheck('citations', 'Prepoznate citatnice', `Rad citira brojevima u uglatim zagradama (${citati.length} oznaka), a ova provjera broji autor-godina citatnice. Provjeri traži li uputa taj stil.`);
  const izvan = (c: NumericCitation) => c.siguran && c.broj > refs.length;
  // Wordov popis ne nosi pocetni broj u tekstu, pa je broj izvan popisa ondje znak krivog citanja.
  if (!brojevi || (!uTekstu && citati.some(izvan))) {
    const razlog = 'Rad citira brojevima, a brojevi se ne mogu pouzdano povezati sa zapisima literature.';
    return { checks: [prepoznate, unmeasurableCheck('citations', 'Citirano → literatura', razlog), unmeasurableCheck('citations', 'Literatura → citirano', razlog)], missing: [], uncited: [] };
  }
  const missing = citati.filter(izvan).map((c) => ({ author: `[${c.broj}]`, year: '', raw: c.raw, p: c.p }));
  const oznake = [...new Set(missing.map((c) => c.author))];
  const citirani = new Set(citati.map((c) => c.broj));
  const uncited = refs.filter((_r, i) => !citirani.has(brojevi[i]));
  return {
    missing, uncited,
    checks: [
      prepoznate,
      makeCheck('citations', 'Citirano → literatura', oznake.length ? 'fail' : 'pass', Math.max(0, 10 - oznake.length * 2), 10,
        oznake.length ? `${oznake.length} brojčanih citatnica bez zapisa u literaturi` : 'Svi citirani brojevi postoje u numeriranoj literaturi',
        oznake.length ? atParagraphs(issue('error', 'citations', 'Neke citatnice nisu pronađene u literaturi', oznake.slice(0, 10).join(', ')), missing.map((c) => c.p)) : null),
      makeCheck('citations', 'Literatura → citirano', uncited.length ? 'warn' : 'pass', uncited.length ? Math.max(1, 7 - uncited.length) : 7, 7,
        uncited.length ? `${uncited.length} izvora bez pronađene citatnice` : 'Svi numerirani izvori citirani su u tekstu',
        uncited.length ? atParagraphs(issue('warning', 'citations', 'Neki izvori iz literature nisu pronađeni u tekstu', uncited.slice(0, 10).map((r) => r.text.slice(0, 60)).join('; ')), uncited.map((r) => r.p)) : null),
    ],
  };
}

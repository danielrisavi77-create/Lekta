// DAN-1654: popravak jednog nalaza tipografije (razmaci, navodnici) nad CoreDoc, za Ductura editor.
// Lekta vraca popis izmjena; editor ih primjenjuje jednom transakcijom (i time ima vlastiti undo), a
// `invertEdits` daje tocan povratak. Detektori su isti kao u analizi .docx-a (./typography.ts), s istim
// razrjesavanjem preklapanja, pa editor i Word dobivaju iste prijedloge za isti tekst.
//
// Ugovor vidljivog teksta (src/repair/CLAUDE.md) ovo dopusta kao iznimku `croatian-typography-fixer`:
// mijenja se samo forma (razmak, interpunkcijski znak, oblik navodnika), nikad rijec.
import type { CoreBlockKind, CoreDoc } from './types.ts';
import { categoryForSafe, onlyLinkRisk, profileOccurrences, riskyText, type CroatianTypographyRules, type TypographyCategory } from './typography.ts';

/** Jedna izmjena unutar teksta bloka: raspon [from, to) koji sada glasi `before` postaje `after`. */
export type CoreEdit = {
  readonly block: number;
  readonly from: number;
  readonly to: number;
  readonly before: string;
  readonly after: string;
  readonly category: TypographyCategory;
};

/** Razmaci: nude se uvijek (isti skup koji XML fixer smije primijeniti bez profilnog pravila). */
export const SPACING_FIX_CATEGORIES: ReadonlySet<TypographyCategory> = new Set<TypographyCategory>([
  'multiple-spaces', 'punctuation-spacing', 'missing-space-after-punctuation', 'repeated-punctuation',
]);
/** Navodnici: nude se samo uz profilno pravilo o navodnicima. */
export const QUOTE_FIX_CATEGORIES: ReadonlySet<TypographyCategory> = new Set<TypographyCategory>(['quotation-marks', 'nested-quotes']);

/**
 * Blokovi koje XML analiza ne dira ni u Wordu: tablica (zasticena struktura `w:tbl`) i slika (nema
 * teksta). Naslovi, popisi i citati se citaju kao i obicni odlomci, kao u analizi.
 */
const SKIPPED_KINDS: ReadonlySet<CoreBlockKind> = new Set<CoreBlockKind>(['table', 'figure']);

type Candidate = { category: TypographyCategory; start: number; end: number; proposed: string };

/** Kandidati jednog teksta, razrijeseni kao u `analyzeTypographyStructure`: po pocetku, pa kraju; preklopljeni otpadaju. */
function blockCandidates(text: string, rules: CroatianTypographyRules | null): Candidate[] {
  const besideLink = onlyLinkRisk(text);
  if (riskyText(text) && !besideLink) return [];
  const candidates: Candidate[] = [];
  categoryForSafe(text, (category, start, end, proposed) => {
    // Uz poveznicu samo visestruki razmak, isto kao analiza .docx-a.
    if (!besideLink || category === 'multiple-spaces') candidates.push({ category, start, end, proposed });
  });
  if (rules && !besideLink) profileOccurrences(text, rules, (category, start, end, proposed) => candidates.push({ category, start, end, proposed }));
  candidates.sort((a, b) => a.start - b.start || a.end - b.end);
  const out: Candidate[] = [];
  let lastEnd = -1;
  for (const candidate of candidates) {
    if (candidate.start < lastEnd) continue;
    lastEnd = candidate.end;
    out.push(candidate);
  }
  return out;
}

/**
 * Izmjene za jedan nalaz. `rules` prosljedjuje pozivatelj SAMO kad profil fakulteta ima potvrdeno pravilo
 * o tipografiji; bez njega (`null`) nude se samo razmaci, nikad navodnici. `target.block` suzava na jedan
 * blok (izostavljen: cijeli dokument), `target.category` na jednu kategoriju.
 */
export function proposeTypographyFix(doc: CoreDoc, rules: CroatianTypographyRules | null, target: { readonly block?: number; readonly category?: TypographyCategory } = {}): CoreEdit[] {
  const allowed = new Set<TypographyCategory>(SPACING_FIX_CATEGORIES);
  if (rules?.quotationMarks) for (const c of QUOTE_FIX_CATEGORIES) allowed.add(c);
  const out: CoreEdit[] = [];
  for (const block of doc.blocks) {
    if (target.block !== undefined && block.index !== target.block) continue;
    if (SKIPPED_KINDS.has(block.kind)) continue;
    for (const c of blockCandidates(block.text, rules)) {
      if (!allowed.has(c.category) || (target.category && c.category !== target.category)) continue;
      const before = block.text.slice(c.start, c.end);
      if (before === c.proposed) continue;
      out.push({ block: block.index, from: c.start, to: c.end, before, after: c.proposed, category: c.category });
    }
  }
  return out;
}

/** Izmjene po bloku, uzlazno; baca kad se dvije preklapaju (popis vise ne odgovara jednom stanju teksta). */
function byBlock(edits: readonly CoreEdit[]): Map<number, CoreEdit[]> {
  const groups = new Map<number, CoreEdit[]>();
  for (const e of edits) {
    if (e.from < 0 || e.to < e.from) throw new Error(`neispravan raspon izmjene u bloku ${e.block}`);
    groups.set(e.block, [...(groups.get(e.block) ?? []), e]);
  }
  for (const [block, list] of groups) {
    list.sort((a, b) => a.from - b.from || a.to - b.to);
    for (let i = 1; i < list.length; i += 1) {
      if ((list[i] as CoreEdit).from < (list[i - 1] as CoreEdit).to) throw new Error(`izmjene se preklapaju u bloku ${block}`);
    }
  }
  return groups;
}

/**
 * Primjenjuje izmjene i vraca novi dokument; ulaz se ne mijenja. Kad tekst na mjestu izmjene vise nije
 * `before` (student je u medjuvremenu pisao), BACA umjesto da tiho preskoci: zastarjeli prijedlog treba
 * ponovno izracunati, a djelomicno primijenjen popravak bi lagao o tome sto je promijenjeno.
 */
export function applyEdits(doc: CoreDoc, edits: readonly CoreEdit[]): CoreDoc {
  if (edits.length === 0) return doc;
  const groups = byBlock(edits);
  const known = new Set(doc.blocks.map((b) => b.index));
  for (const block of groups.keys()) if (!known.has(block)) throw new Error(`blok ${block} ne postoji`);
  const blocks = doc.blocks.map((b) => {
    const list = groups.get(b.index);
    if (!list) return b;
    let text = b.text;
    for (const e of [...list].reverse()) {
      if (text.slice(e.from, e.to) !== e.before) throw new Error(`tekst bloka ${b.index} na ${e.from}-${e.to} vise nije "${e.before}"`);
      text = text.slice(0, e.from) + e.after + text.slice(e.to);
    }
    return { ...b, text };
  });
  return { ...doc, blocks };
}

/** Izmjene koje rezultat `applyEdits(doc, edits)` vracaju u `doc`: rasponi su preracunati na novi tekst. */
export function invertEdits(edits: readonly CoreEdit[]): CoreEdit[] {
  const out: CoreEdit[] = [];
  for (const list of byBlock(edits).values()) {
    let shift = 0;
    for (const e of list) {
      const from = e.from + shift;
      out.push({ block: e.block, from, to: from + e.after.length, before: e.after, after: e.before, category: e.category });
      shift += e.after.length - (e.to - e.from);
    }
  }
  return out;
}

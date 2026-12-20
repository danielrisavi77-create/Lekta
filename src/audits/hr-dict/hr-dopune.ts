/**
 * Dopune hrvatskom rjecniku hr-dict (L2 PR-H; preneseno iz Ducture, LEKTA-PRAVOPIS-DOPUNE). Rjecnik
 * hr_HR.aff/hr_HR.dic (LGPL/SISSL, Denis Lackovic 2003) ostaje BAJT PO BAJT nepromijenjen; ovo je zasebna
 * datoteka koja tek u memoriji, nakon ucitavanja rjecnika, dodaje rijeci preko Hunspellova
 * `addWordWithAffix(rijec, model)`. Rijec tako dobiva nastavke postojece rijeci iz rjecnika (model) iste paradigme,
 * pa se sklanja ili spreze. Izvor svakog unosa je u hr-dopune-izvori.tsv.
 *
 * Granica proizvoda: dopune samo smanjuju lazne pravopisne nalaze (forma); nikad ne mijenjaju tekst rada.
 * Izvorni popis i izvori: Ductura packages/lekta/dict/hr-dopune.ts (vlasnik odobrio prijenos).
 */

/** Jedan unos: nova rijec i model, postojeca rijec iz hr-dicta iste paradigme (njezine zastavice se preuzimaju). */
export interface HrDopuna {
  readonly rijec: string;
  readonly model: string;
}

/** Abecedno. Model je iz stupca `model` u hr-dopune-izvori.tsv (test drzi oboje usklađenim). */
export const HR_DOPUNE: readonly HrDopuna[] = [
  { rijec: 'anonimizacija', model: 'kanonizacija' },
  { rijec: 'hermeneutički', model: 'hermetički' },
  { rijec: 'interkvartilni', model: 'diferencijalni' },
  { rijec: 'kurikul', model: 'peristil' },
  { rijec: 'kvartil', model: 'peristil' },
  { rijec: 'metapodatak', model: 'podatak' },
  { rijec: 'preddiplomski', model: 'poslijediplomski' },
  { rijec: 'prijediplomski', model: 'poslijediplomski' },
  { rijec: 'prvostupnica', model: 'pristupnica' },
  { rijec: 'prvostupnik', model: 'učenik' },
  { rijec: 'reakreditacija', model: 'akreditacija' },
  { rijec: 'validacija', model: 'evaluacija' },
  { rijec: 'validnost', model: 'budućnost' },
  { rijec: 'varijanca', model: 'varijanta' },
];

/** Najmanji dio Hunspell sucelja koji dopune trebaju (hunspell-asm ga zadovoljava). */
export interface DopunjivProvjernik {
  addWordWithAffix(word: string, affix: string): void;
}

/** Doda dopune u vec stvoren Hunspell (samo u memoriji; datoteke rjecnika se ne diraju). Vraca broj dodanih. */
export function primijeniHrDopune(hunspell: DopunjivProvjernik, dopune: readonly HrDopuna[] = HR_DOPUNE): number {
  for (const d of dopune) hunspell.addWordWithAffix(d.rijec, d.model);
  return dopune.length;
}

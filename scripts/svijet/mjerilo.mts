import { izdanjaKruga } from '../../discovery/svijet-provjera/usporedi.mjs';
import { odziv, type UzorakDokumenta } from './citanje.mts';

export interface Nalaz extends UzorakDokumenta { ustanova: string; naziv?: string; presuda: string }
export interface Neovisno { fakulteti: { upute?: (UzorakDokumenta & { oblikovanje?: boolean })[] }[] }

/** Vlastiti popis je vec pregledan. Iz neovisne provjere izostavi postupovnike prije brojanja i praga. */
export function ogledniDokumenti(vlastiti: UzorakDokumenta[], fakulteti: Neovisno['fakulteti']): UzorakDokumenta[] {
  const neovisni = fakulteti.flatMap((f) => f.upute ?? []).filter((u) => u.oblikovanje === true);
  return [...neovisni, ...vlastiti].filter((d, i, svi) => svi.findIndex((x) => x.url === d.url) === i);
}

/** OCR vrijedi samo za svoj krug. Nepotvrdeni skenovi i dalje se mogu procitati nakon prolaska praga. */
export function izmjeriKrugove(kod: string, mape: string[], ogledni: UzorakDokumenta[]) {
  const krugovi = mape.map((mapa): { vazeci: Nalaz[]; potvrdeni: Nalaz[] } => izdanjaKruga(mapa, false));
  const pripada = (n: Nalaz): boolean => n.ustanova.startsWith(`${kod}-`);
  const nalazi = krugovi.flatMap((k) => k.vazeci).filter(pripada);
  const potvrdeni = krugovi.flatMap((k) => k.potvrdeni).filter(pripada);
  return { nalazi, mjera: odziv(ogledni, potvrdeni) };
}

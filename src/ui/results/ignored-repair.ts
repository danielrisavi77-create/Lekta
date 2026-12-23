/**
 * ZANEMAREN NALAZ I NJEGOV POPRAVAK.
 *
 * "Zanemari uz razlog" je korisnikova odluka da se nesto NE mijenja. Zadani odabir popravka je do
 * sada gledao samo je li pravilo prekrseno (`default-selection.ts`), pa je zahvat nad zanemarenim
 * nalazom ostajao unaprijed odabran i odlazio na popravak. `default-selection.ts` ostaje netaknut,
 * jer govori o profilu; ovo je druga cinjenica (o odluci korisnika) i zivi na jednom mjestu.
 *
 * REGISTAR PO IDENTITETU STAVKE. Panel, kontroler i kokpit drze ISTE objekte stavki (`offerFor` u
 * app.ts), a nalazi stizu tek pri crtanju kokpita, prije ili poslije gradnje panela. Zato kokpit pri
 * svakom crtanju zapise koje su stavke zanemarene, a panel to cita i slusa. Bez pohrane i bez mreze.
 */
import type { VisualFindingModel } from './visual-result-model';

type Nalaz = Pick<VisualFindingModel, 'matchKeys' | 'status'>;
interface Stavka { readonly matchKeys?: readonly string[] }

/**
 * Zanemareni su SVI nalazi koje zahvat pokriva. Dok je ijedan otvoren, zahvat i dalje ima posao;
 * zahvat bez ijednog nalaza nije zanemaren, jer za njega nitko nije donio odluku.
 */
export function zahvatZanemaren(stavka: Stavka, nalazi: readonly Nalaz[]): boolean {
  const vlastiti = nalazi.filter((f) => stavka.matchKeys?.some((k) => f.matchKeys.includes(k)));
  return vlastiti.length > 0 && vlastiti.every((f) => f.status === 'ignored');
}

export function zanemareniZahvati(stavke: readonly (Stavka & { readonly ruleId: string })[], nalazi: readonly Nalaz[]): Set<string> {
  return new Set(stavke.filter((s) => zahvatZanemaren(s, nalazi)).map((s) => s.ruleId));
}

const zanemareni = new WeakSet<object>();
const slusaci = new Set<() => void>();

export function isIgnoredRepair(stavka: object): boolean {
  return zanemareni.has(stavka);
}

/** Zapisi stanje za sve stavke. Javlja UVIJEK: odabir koji je bio zamrznut ceka iduce crtanje. */
export function syncIgnoredRepairs(stavke: readonly Stavka[], nalazi: readonly Nalaz[]): void {
  for (const s of stavke) {
    if (zahvatZanemaren(s, nalazi)) zanemareni.add(s);
    else zanemareni.delete(s);
  }
  for (const cb of [...slusaci]) cb();
}

export function onIgnoredRepairsChanged(cb: () => void): () => void {
  slusaci.add(cb);
  return () => { slusaci.delete(cb); };
}

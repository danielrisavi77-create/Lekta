/**
 * Lijeni pokretac hrvatske pravopisne provjere za preglednik. Provjernik dolazi iz TVORNICE, a ovaj modul ne
 * poznaje nijedan pogon: Lektin (pravi Hunspell u WASM-u i vendorani rjecnik) registrira Lektin vlastiti ulaz
 * spellcheck-lekta.ts, pa bundler ugradbenog potrosaca koji uvozi samo runner ne povlaci ni hr-dict ni WASM
 * (DAN-1658). Sve je lokalno: doslovni tekst rada nikad ne napusta preglednik, a analiza .docx ovo NIKAD ne zove.
 *
 * Koji provjernik vrijedi:
 *   - `setHrCheckerFactory(tvornica)`: potrosaceva tvornica (L2, DAN-1628);
 *   - `setHrCheckerFactory('disabled')`: pravopisa nema, ni kad je Lektin ulaz registrirao zadanu tvornicu;
 *   - `setHrCheckerFactory(null)` ili nista: zadana tvornica iz `registerDefaultHrChecker`, ako postoji.
 *
 * Bez provjernika `runHrSpellcheck` i `loadHrChecker` ODBIJAJU obecanje; nikad ne vracaju prazan popis nalaza.
 */
import { runSpellcheckHr, type SpellChecker, type SpellParagraph, type SpellResult, type SpellcheckOptions } from './spellcheck-hr';

/** Tvornica provjernika; vraca gotov `SpellChecker` (npr. Hunspell, JS provjera ili poziv API-ja). */
export type HrCheckerFactory = () => Promise<SpellChecker>;

let _factory: HrCheckerFactory | 'disabled' | null = null;
let _defaultFactory: HrCheckerFactory | null = null;
// Jednom ucitan provjernik ostaje u memoriji za ovu sesiju (ponovna provjera je trenutna).
let _checker: SpellChecker | null = null;
let _loading: Promise<SpellChecker> | null = null;

/** Postavi izbor potrosaca (vidi vrh datoteke); vec ucitan provjernik se odbacuje. */
export function setHrCheckerFactory(factory: HrCheckerFactory | 'disabled' | null): void {
  _factory = factory;
  _checker = null;
  _loading = null;
}

/** Zadana tvornica okoline (Lektin ulaz); nikad ne nadjacava izbor iz `setHrCheckerFactory`. */
export function registerDefaultHrChecker(factory: HrCheckerFactory): void {
  _defaultFactory = factory;
}

async function buildChecker(): Promise<SpellChecker> {
  const factory = _factory ?? _defaultFactory;
  if (!factory || factory === 'disabled') throw new Error('Pravopisna provjera nije dostupna.');
  return factory();
}

/** Ucitaj (jednom) i vrati provjernik. Visestruki paralelni pozivi dijele isti loading promise. */
export function loadHrChecker(): Promise<SpellChecker> {
  if (_checker) return Promise.resolve(_checker);
  if (!_loading) {
    const loading = buildChecker().then(
      (c) => {
        if (_loading === loading) _checker = c;
        return c;
      },
      (err) => {
        if (_loading === loading) _loading = null; // dopusti ponovni pokusaj nakon greske (npr. mrezni pad asseta)
        throw err;
      },
    );
    _loading = loading;
  }
  return _loading;
}

/** Lijeno ucitaj hrvatski provjernik i pokreni pravopisnu provjeru nad odlomcima. */
export async function runHrSpellcheck(paragraphs: SpellParagraph[], opts?: SpellcheckOptions): Promise<SpellResult> {
  const checker = await loadHrChecker();
  return runSpellcheckHr(paragraphs, checker, opts);
}

/**
 * Lijeni pokretac hrvatske pravopisne provjere za preglednik. Provjernik dolazi iz TVORNICE: zadano je Lektin
 * pogon (pravi Hunspell u WASM-u i vendorani rjecnik, spellcheck-default-loader.ts), koji se ucitava dinamicki
 * tek na opt-in klik, pa glavni bundle ostaje lagan, a analiza .docx ovo NIKAD ne zove. Sve je lokalno: doslovni
 * tekst rada nikad ne napusta preglednik.
 *
 * L2 (DAN-1628): ugradbeni potrosac (Ductura) postavlja vlastitu tvornicu kroz `setHrCheckerFactory` umjesto
 * zakrpe nad ovim modulom; runner tada ne ucitava ni WASM ni rjecnik. `null` vraca zadani Lektin pogon.
 */
import { runSpellcheckHr, type SpellChecker, type SpellParagraph, type SpellResult, type SpellcheckOptions } from './spellcheck-hr';

/** Tvornica provjernika; vraca gotov `SpellChecker` (npr. Hunspell, JS provjera ili poziv API-ja). */
export type HrCheckerFactory = () => Promise<SpellChecker>;

let _factory: HrCheckerFactory | null = null;
// Jednom ucitan provjernik ostaje u memoriji za ovu sesiju (ponovna provjera je trenutna).
let _checker: SpellChecker | null = null;
let _loading: Promise<SpellChecker> | null = null;

/** Postavi tvornicu provjernika (null vraca zadani Lektin pogon); vec ucitan provjernik se odbacuje. */
export function setHrCheckerFactory(factory: HrCheckerFactory | null): void {
  _factory = factory;
  _checker = null;
  _loading = null;
}

async function buildChecker(): Promise<SpellChecker> {
  if (_factory) return _factory();
  const { buildDefaultHrChecker } = await import('./spellcheck-default-loader');
  return buildDefaultHrChecker();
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

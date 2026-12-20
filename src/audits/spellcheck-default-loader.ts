/**
 * Zadani Lektin pogon hrvatske pravopisne provjere: pravi Hunspell u WASM-u (hunspell-asm) i vendorani hrvatski
 * rjecnik (src/audits/hr-dict, LGPL-2.1/SISSL) preko Vite `?url` asseta. Odvojen je od spellcheck-runner.ts
 * (L2, DAN-1628) da ga runner ucitava DINAMICKI i samo kad ugradbeni potrosac nije postavio vlastitu tvornicu
 * (`setHrCheckerFactory`); tada potrosac ne vuce ni WASM ni rjecnik.
 *
 * KLJUCNO (zasto pravi Hunspell, a ne nspell): hrvatski `.aff` koristi FLAG long + AF alias tablicu +
 * COMPOUND pravila; nspell to ne razrjesuje pa lazno oznacava flektirane oblike (znanost, istrazivanje,
 * automobili...). hunspell-asm implementira puni Hunspell affix pa je pokrivenost ispravna.
 */
import affUrl from './hr-dict/hr_HR.aff?url';
import dicUrl from './hr-dict/hr_HR.dic?url';
import { primijeniHrDopune } from './hr-dict/hr-dopune';
import type { SpellChecker } from './spellcheck-hr';

async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Ne mogu ucitati rjecnik (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Ucitaj Hunspell i hrvatski rjecnik (isto-domenski staticki asseti) i vrati provjernik. */
export async function buildDefaultHrChecker(): Promise<SpellChecker> {
  const [{ loadModule }, aff, dic] = await Promise.all([
    import('hunspell-asm'),
    fetchBytes(affUrl),
    fetchBytes(dicUrl),
  ]);
  const factory = await loadModule();
  const affPath = factory.mountBuffer(aff, 'hr_HR.aff');
  const dicPath = factory.mountBuffer(dic, 'hr_HR.dic');
  const hunspell = factory.create(affPath, dicPath);
  // Dopune (hr-dict/hr-dopune.ts) ulaze samo u memoriju; .aff/.dic ostaju nepromijenjeni.
  primijeniHrDopune(hunspell);
  return {
    correct: (w: string) => hunspell.spell(w),
    suggest: (w: string) => hunspell.suggest(w),
  };
}

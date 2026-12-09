/**
 * Zastita testnog okruzenja od Node-ova ugradenog Web Storagea.
 *
 * Uzrok: od Node 25 (izmjereno na v26.13.1) globalni `localStorage` i `sessionStorage` postoje
 * kao vlastita svojstva `globalThis` i bez `--localstorage-file` su neupotrebljivi (getter baca
 * ili vraca objekt bez metoda). Vitest pri punjenju happy-dom globala preskace svako ime koje
 * vec postoji u `globalThis` (osim popisa KEYS, u kojem Storage nije), pa Nodeov neispravni
 * objekt zasjeni happy-dom pohranu i 198 testova pada. Node 20 i 24 nemaju to svojstvo bez
 * zastavice, pa CI nije vidio kvar.
 *
 * Rjesenje: ako globalna pohrana nije upotrebljiva (zapis i citanje ne rade), zamijeni je
 * happy-dom pohranom. Ispravna okolina se ne dira, pa isti setup vrijedi na svim verzijama.
 */
import { Window } from 'happy-dom';

export type StorageName = 'localStorage' | 'sessionStorage';
export const STORAGE_NAMES: readonly StorageName[] = ['localStorage', 'sessionStorage'];

/** Pun krug zapis, citanje, brisanje; svaka iznimka ili neispravan oblik znaci "neupotrebljivo". */
export function isUsableStorage(target: object, name: StorageName): boolean {
  try {
    const storage = (target as Record<string, unknown>)[name] as Storage | undefined | null;
    if (!storage || typeof storage.setItem !== 'function' || typeof storage.getItem !== 'function') {
      return false;
    }
    const key = '__lekta_storage_probe__';
    storage.setItem(key, '1');
    const ok = storage.getItem(key) === '1';
    storage.removeItem(key);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Pravi happy-dom prozor okoline (da `instanceof Storage` i dijeljeni prototipovi ostanu isti).
 * Vitest `document.defaultView` prepisuje na globalni objekt, ali happy-dom drzi izvorni prozor
 * pod simbolom `defaultView`. Ako ga nema (npr. simulirana meta), vrati nov prozor.
 */
function ownWindow(target: object): Window {
  const doc = (target as { document?: object }).document;
  if (doc) {
    for (const sym of Object.getOwnPropertySymbols(doc)) {
      if (sym.description !== 'defaultView') continue;
      const win = (doc as Record<symbol, unknown>)[sym] as Window | undefined;
      if (win && typeof win === 'object' && isUsableStorage(win, 'localStorage')) return win;
    }
  }
  return new Window({ url: 'http://localhost:3000' });
}

/** Zamijeni neupotrebljive pohrane na `target` happy-dom pohranom. Vraca imena koja je zamijenila. */
export function ensureUsableWebStorage(target: object): StorageName[] {
  const replaced: StorageName[] = [];
  let fallback: Window | undefined;
  for (const name of STORAGE_NAMES) {
    if (isUsableStorage(target, name)) continue;
    fallback ??= ownWindow(target);
    const storage = fallback[name];
    Object.defineProperty(target, name, {
      get: () => storage,
      set: () => {},
      configurable: true,
      enumerable: true,
    });
    replaced.push(name);
  }
  return replaced;
}

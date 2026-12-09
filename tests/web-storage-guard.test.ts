// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  STORAGE_NAMES,
  ensureUsableWebStorage,
  isUsableStorage,
  type StorageName,
} from './setup/web-storage-guard';

/** Simulacija Node 25+ stanja: vlastito svojstvo koje baca (Node 24 sa zastavicom) ili je prazan objekt. */
function shadowed(kind: 'throws' | 'empty'): object {
  const target: Record<string, unknown> = {};
  for (const name of STORAGE_NAMES) {
    Object.defineProperty(target, name, {
      get() {
        if (kind === 'throws') {
          throw new TypeError("The argument '--localstorage-file' is an invalid localStorage location. Received ''");
        }
        return {};
      },
      configurable: true,
    });
  }
  return target;
}

describe('web-storage setup', () => {
  it.each(STORAGE_NAMES)('globalni %s u testovima je upotrebljiva happy-dom pohrana', (name: StorageName) => {
    expect(isUsableStorage(globalThis, name)).toBe(true);
    const storage = globalThis[name];
    storage.setItem('k', 'v');
    expect(window[name].getItem('k')).toBe('v');
    storage.clear();
  });

  // Negativna kontrola: bez zastite zasjenjena pohrana je neupotrebljiva (to je uzrok 198 padova),
  // sa zastitom je upotrebljiva i ispravna okolina ostaje netaknuta.
  it.each(['throws', 'empty'] as const)('zasjenjena pohrana (%s) je neupotrebljiva bez zastite i ispravljena s njom', (kind) => {
    const target = shadowed(kind);
    for (const name of STORAGE_NAMES) expect(isUsableStorage(target, name)).toBe(false);

    expect(ensureUsableWebStorage(target)).toEqual(['localStorage', 'sessionStorage']);
    for (const name of STORAGE_NAMES) {
      expect(isUsableStorage(target, name)).toBe(true);
      const storage = (target as Record<StorageName, Storage>)[name];
      storage.setItem('a', 'b');
      expect(storage.getItem('a')).toBe('b');
    }
  });

  it('ispravnu pohranu ne dira i drugi prolaz je no-op', () => {
    const before = globalThis.localStorage;
    expect(ensureUsableWebStorage(globalThis)).toEqual([]);
    expect(globalThis.localStorage).toBe(before);
    const target = shadowed('throws');
    ensureUsableWebStorage(target);
    expect(ensureUsableWebStorage(target)).toEqual([]);
  });
});

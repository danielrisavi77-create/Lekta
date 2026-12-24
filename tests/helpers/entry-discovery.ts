/**
 * DAN-1658 i DAN-1660: registar mreze i pravopisni runner zadano su zatvoreni, pa Lektin ulaz koji zaboravi
 * registraciju tiho ostaje bez funkcije. Ulazi se zato OTKRIVAJU iz izvora: svaki modul u `src` koji vrijednosno
 * (staticki, re-export ili dinamicki; `import type` se ne broji) uvozi mreznu funkciju ili analitiku mora sam
 * staticki uvesti network-browser prije nje, a pravopisni runner smije uvoziti samo spellcheck-lekta.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { parseSync } from 'vite';

const REGISTRACIJA = 'src/config/network-browser.ts';
const RUNNER = 'src/audits/spellcheck-runner.ts';
const PRAVOPISNI_ULAZ = 'src/audits/spellcheck-lekta.ts';

/** Moduli ciji vrijednosni uvoz vodi do mreze. */
const MREZNI = new Set([
  'src/config/network.ts',
  'src/citations/verify-existence.ts',
  'src/citations/bibliography-enrichment.ts',
  'src/tools/tool-analytics.ts',
  'src/tools/tool-ui.ts',
]);

/** Iznimke: smiju uvesti SAMO navedena imena bez registracije; svako drugo ime ih opet cini ulazom. */
export const IZNIMKE: Record<string, { imena: string[]; razlog: string }> = {
  'src/config/network-browser.ts': { imena: ['registerPlatformNetwork'], razlog: 'to je sama registracija' },
  'src/citations/verify-existence.ts': { imena: ['getNetworkTransport'], razlog: 'jezgra koju uvozi i Ductura' },
  'src/citations/bibliography-enrichment.ts': {
    imena: ['getNetworkTransport', 'normalizeDoi', 'crossrefQueryUrl', 'crossrefWorksUrl'],
    razlog: 'jezgra koju uvozi i Ductura; iz verify-existence uzima samo ciste funkcije',
  },
  'src/tools/tool-analytics.ts': { imena: ['getNetworkTransport'], razlog: 'jezgra koju uvozi i Ductura' },
  'src/tools/tool-ui.ts': { imena: ['trackToolEvent'], razlog: 'uvozi ga i Ductura; registriraju stranice koje ga uvoze' },
  'src/citations/corpus-verify.ts': { imena: ['titleSimilarity'], razlog: 'cista funkcija, bez mreze' },
};

interface Uvoz { cilj: string; imena: string[]; pozicija: number }

function razrijesi(od: string, spec: string, izvori: Record<string, string>): string | undefined {
  if (!spec.startsWith('.')) return undefined;
  const baza = posix.join(posix.dirname(od), spec.split('?')[0]!);
  return [baza, `${baza}.ts`, baza.replace(/\.js$/, '.ts'), `${baza}/index.ts`].find((c) => c in izvori);
}

/** Vrijednosni uvozi modula; dinamicki uvoz ima poziciju `Infinity` (staticka registracija mu uvijek prethodi). */
function uvozi(od: string, izvori: Record<string, string>): Uvoz[] {
  const tekst = izvori[od]!;
  const { module, errors } = parseSync(od, tekst);
  if (errors.length) throw new Error(`${od}: ne mogu parsirati`);
  const out: Uvoz[] = [];
  const dodaj = (spec: string, imena: string[], pozicija: number) => {
    const cilj = razrijesi(od, spec, izvori);
    if (cilj) out.push({ cilj, imena, pozicija });
  };
  for (const i of module.staticImports) {
    const vrijednosti = i.entries.filter((e) => !e.isType);
    if (i.entries.length && !vrijednosti.length) continue;
    dodaj(i.moduleRequest.value, vrijednosti.map((e) => e.importName.name ?? '*'), i.start);
  }
  for (const x of module.staticExports) {
    for (const e of x.entries) {
      if (e.moduleRequest && !e.isType) dodaj(e.moduleRequest.value, [e.importName.name ?? '*'], x.start);
    }
  }
  for (const d of module.dynamicImports) {
    // Specifikator koji nije doslovni niz ne moze se razrijesiti; takvih uvoza mreznih modula u `src` nema.
    const spec = /^['"`]([^'"`$]+)['"`]$/.exec(tekst.slice(d.moduleRequest.start, d.moduleRequest.end))?.[1];
    if (spec) dodaj(spec, ['(dinamicki)'], Number.POSITIVE_INFINITY);
  }
  return out;
}

export function discoverEntries(izvori: Record<string, string>): { ulazi: string[]; problemi: string[] } {
  const ulazi: string[] = [];
  const problemi: string[] = [];
  for (const path of Object.keys(izvori).sort()) {
    const svi = uvozi(path, izvori);
    if (path !== PRAVOPISNI_ULAZ && svi.some((u) => u.cilj === RUNNER)) {
      problemi.push(`${path}: uvozi spellcheck-runner umjesto spellcheck-lekta`);
    }
    const dopusteno = IZNIMKE[path]?.imena ?? [];
    const mrezni = svi.filter((u) => MREZNI.has(u.cilj) && !(u.imena.length && u.imena.every((n) => dopusteno.includes(n))));
    if (!mrezni.length) continue;
    ulazi.push(path);
    const registracija = svi.find((u) => u.cilj === REGISTRACIJA && u.pozicija !== Number.POSITIVE_INFINITY);
    if (!registracija) problemi.push(`${path}: ne uvozi network-browser`);
    else if (mrezni.some((u) => u.pozicija < registracija.pozicija)) problemi.push(`${path}: network-browser dolazi nakon mreznog modula`);
  }
  return { ulazi, problemi };
}

export function realSources(root: string = process.cwd()): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })) {
    const p = `src/${e.replace(/\\/g, '/')}`;
    if (/\.tsx?$/.test(p) && !/\.(test|d)\.tsx?$/.test(p)) out[p] = readFileSync(join(root, p), 'utf8').replace(/\r\n?/g, '\n');
  }
  return out;
}

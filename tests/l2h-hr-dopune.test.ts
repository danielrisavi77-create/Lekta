// @vitest-environment node
/**
 * L2 PR-H: hrvatske dopune rjecniku (src/audits/hr-dict/hr-dopune.ts). Pravi Hunspell (hunspell-asm) nad
 * nepromijenjenim hr_HR.aff/.dic; dopune ulaze samo u memoriji preko addWordWithAffix. Dopune samo smanjuju
 * lazne pravopisne nalaze (forma), ne diraju tekst.
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { loadModule as LoadModule } from 'hunspell-asm';
import { HR_DOPUNE, primijeniHrDopune } from '../src/audits/hr-dict/hr-dopune';
import { once, withMutants } from './helpers/source-mutant';

// hunspell-asm u Nodeu pada na `nanoid is not a function` (CJS interop; u pregledniku to rjesava Vite plugin
// lekta-fix-hunspell-nanoid). Ovdje se nanoid u require cacheu zamijeni pozivnom omotnicom, bez diranja paketa.
const req = createRequire(resolve(__dirname, '../package.json'));
const nanoidId = req.resolve('nanoid');
const nanoidReal = req('nanoid') as { nanoid: (n?: number) => string };
const nanoidFn = Object.assign((n?: number) => nanoidReal.nanoid(n), { __esModule: true, nanoid: nanoidReal.nanoid });
req.cache[nanoidId] = { id: nanoidId, filename: nanoidId, loaded: true, exports: nanoidFn } as unknown as NodeJS.Module;
const loadModule = (req('hunspell-asm') as { loadModule: typeof LoadModule }).loadModule;

const DIR = resolve(__dirname, '../src/audits/hr-dict');
const AFF = new Uint8Array(readFileSync(resolve(DIR, 'hr_HR.aff')));
const DIC = new Uint8Array(readFileSync(resolve(DIR, 'hr_HR.dic')));
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

async function napravi(sDopunama: boolean) {
  const f = await loadModule();
  const h = f.create(f.mountBuffer(AFF, 'hr_HR.aff'), f.mountBuffer(DIC, 'hr_HR.dic'));
  if (sDopunama) primijeniHrDopune(h);
  return h;
}

const IZVORI = readFileSync(resolve(DIR, 'hr-dopune-izvori.tsv'), 'utf8')
  .replace(/\r/g, '').split('\n').filter((r) => r.trim()).slice(1).map((r) => r.split('\t'));

// Rucno zapisani oblici (ne iz koda), da krivi model padne.
const OBLICI: Record<string, { da: string[]; ne: string[] }> = {
  anonimizacija: { da: ['anonimizacije', 'anonimizaciju', 'anonimizacijom'], ne: ['anonimizacijeh'] },
  hermeneutički: { da: ['hermeneutička', 'hermeneutičkog', 'hermeneutičkim'], ne: ['hermeneutičkiju'] },
  interkvartilni: { da: ['interkvartilnog', 'interkvartilna', 'interkvartilnom'], ne: ['interkvartilnoo'] },
  kurikul: { da: ['kurikula', 'kurikulu', 'kurikulom', 'kurikulima'], ne: ['kurikulov'] },
  kvartil: { da: ['kvartila', 'kvartilu', 'kvartilom', 'kvartilima'], ne: ['kvartilov'] },
  metapodatak: { da: ['metapodatka', 'metapodaci', 'metapodataka', 'metapodacima'], ne: ['metapodatkovi'] },
  preddiplomski: { da: ['preddiplomskog', 'preddiplomska', 'preddiplomskom'], ne: ['preddiplomskiju'] },
  prijediplomski: { da: ['prijediplomskog', 'prijediplomska', 'prijediplomskom'], ne: ['prijediplomskiju'] },
  prvostupnica: { da: ['prvostupnice', 'prvostupnicu', 'prvostupnicom'], ne: ['prvostupnicaa'] },
  prvostupnik: { da: ['prvostupnika', 'prvostupniku', 'prvostupnikom', 'prvostupnici'], ne: ['prvostupnikah'] },
  reakreditacija: { da: ['reakreditacije', 'reakreditaciju', 'reakreditacijom'], ne: ['reakreditacijeh'] },
  validacija: { da: ['validacije', 'validaciju', 'validacijom'], ne: ['validacijeh'] },
  validnost: { da: ['validnosti', 'validnošću', 'validnostima'], ne: ['validnostom'] },
  varijanca: { da: ['varijance', 'varijancu', 'varijancom'], ne: ['varijancah'] },
};

describe('dopune: struktura i izvori', () => {
  it('14 unosa, abecedno, bez duplikata, NFC; izvori.tsv se podudara s kodom (rijec, model, https izvor)', () => {
    expect(HR_DOPUNE).toHaveLength(14);
    const rijeci = HR_DOPUNE.map((d) => d.rijec);
    for (const r of rijeci) expect(r).toBe(r.normalize('NFC'));
    expect(new Set(rijeci).size).toBe(rijeci.length);
    expect([...rijeci].sort((a, b) => a.localeCompare(b, 'hr'))).toEqual(rijeci);
    expect(IZVORI.map((r) => [r[0], r[1]])).toEqual(HR_DOPUNE.map((d) => [d.rijec, d.model]));
    for (const [rijec, , izvor, url] of IZVORI) {
      expect(izvor?.trim(), rijec).toBeTruthy();
      expect(url, rijec).toMatch(/^https:\/\/\S+$/u);
    }
  });

  it('svaki model je rijec koju sam rjecnik prihvaca', async () => {
    const h = await napravi(false);
    for (const d of HR_DOPUNE) expect(h.spell(d.model), d.model).toBe(true);
  });
});

const HASH_AFF = '230a7f0ca65159ecf8f3eea4afd79f7436415e83129b1d6b2424892074d8194d';
const HASH_DIC = 'fb436f3a758cd4faf9ef4cd5c2e6e2a1e3abe535ee183095a2f59fd18dad0731';

describe('dopune: ucinak na Hunspell', () => {
  it('(c) rjecnik .aff/.dic je bajt po bajt nepromijenjen', () => {
    expect(sha(AFF)).toBe(HASH_AFF);
    expect(sha(DIC)).toBe(HASH_DIC);
  });

  it('(a) bez dopuna nijedna dopuna ni njezini oblici nisu prepoznati; s dopunama jesu', async () => {
    const bez = await napravi(false);
    const s = await napravi(true);
    for (const [rijec, { da }] of Object.entries(OBLICI)) {
      for (const w of [rijec, ...da]) {
        expect(bez.spell(w), `${w} bez dopuna`).toBe(false);
        expect(s.spell(w), `${w} s dopunama`).toBe(true);
      }
      expect(s.spell(rijec[0]!.toUpperCase() + rijec.slice(1)), `${rijec} na pocetku recenice`).toBe(true);
    }
    expect(Object.keys(OBLICI).sort()).toEqual(HR_DOPUNE.map((d) => d.rijec).sort());
  });

  it('(b) krivi oblici i ocite tipfeleri ne postaju tocni; presude postojecih rijeci se ne mijenjaju', async () => {
    const bez = await napravi(false);
    const s = await napravi(true);
    for (const { ne } of Object.values(OBLICI)) for (const w of ne) expect(s.spell(w), w).toBe(false);
    const tipfeleri = ['validacjia', 'kvarlit', 'metapodatka1x', 'znaonst', 'istrazivnje', 'varijansa', 'prvostupnikk', 'kurikull', 'xqzvw'];
    for (const w of tipfeleri) expect(s.spell(w), w).toBe(false);
    const uzorak = ['znanost', 'istraživanje', 'kuća', 'akreditacija', 'evaluacija', 'poslijediplomski', 'učenik', 'varijanta', 'budućnost',
      'krivo', 'kuče', 'znaonst', 'zadatakk', 'diplomski', 'fakultet', 'rad'];
    for (const w of uzorak) expect(s.spell(w), w).toBe(bez.spell(w));
  });

  it('prijedlozi za tipfeler nude dopunu', async () => {
    const s = await napravi(true);
    expect(s.suggest('validacjia')).toContain('validacija');
  });

  it('(d) mutacija: prazna primjena dopuna ruši dokaz (pozitivna kontrola i mutant)', async () => {
    const f = await loadModule();
    const mk = () => f.create(f.mountBuffer(AFF, 'hr_HR.aff'), f.mountBuffer(DIC, 'hr_HR.dic'));
    const prepoznaje = (primijeni: (h: ReturnType<typeof mk>) => unknown) => {
      const h = mk();
      primijeni(h);
      return Object.keys(OBLICI).every((r) => h.spell(r));
    };
    const FILE = { relative: 'src/audits/hr-dict/hr-dopune.ts' };
    expect(await withMutants([FILE], (m) => prepoznaje((h) => m.primijeniHrDopune(h)))).toBe(true);
    const prazno = await withMutants(
      [{ ...FILE, mutate: (src) => once(src, 'for (const d of dopune) hunspell.addWordWithAffix(d.rijec, d.model);', '') }],
      (m) => prepoznaje((h) => m.primijeniHrDopune(h)),
    );
    expect(prazno).toBe(false);
    const krivModel = await withMutants(
      [{ ...FILE, mutate: (src) => once(src, 'hunspell.addWordWithAffix(d.rijec, d.model)', 'hunspell.addWord(d.rijec)') }],
      (m) => Object.keys(OBLICI).every((r) => (() => { const h = mk(); m.primijeniHrDopune(h); return OBLICI[r]!.da.every((o) => h.spell(o)); })()),
    );
    expect(krivModel).toBe(false);
  });

  it('zadani pogon doista primjenjuje dopune (izvor spellcheck-default-loader.ts)', () => {
    const code = readFileSync(resolve(__dirname, '../src/audits/spellcheck-default-loader.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(code).toMatch(/import \{ primijeniHrDopune \} from '\.\/hr-dict\/hr-dopune';/);
    expect(code).toMatch(/const hunspell = factory\.create\(affPath, dicPath\);\s*primijeniHrDopune\(hunspell\);/);
    const mutant = code.replace('primijeniHrDopune(hunspell);', '');
    expect(mutant).not.toMatch(/primijeniHrDopune\(hunspell\)/);
  });
});

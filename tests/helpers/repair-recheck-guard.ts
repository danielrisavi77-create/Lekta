/**
 * H1 (audit naplate 2026-12): jedan placeni slot davao je besplatan popravak BILO KOJEG drugog rada.
 * repair-docx racuna otisak iz uploadanih bajtova; naslov je najdulji odlomak prije prvog naslova (ili
 * prvi Heading 1), autor je prazan, a jaki match naslova sam je davao 'recheck' koji ne trosi slot.
 * Drugi rad istog naslova i dva rada koja pocinju s "Uvod" bili su "isti rad".
 *
 * Gard IZVRSAVA odluku (decideReportAccess s match: 'repair') nad otiscima izracunatima iz stvarnog
 * document.xml (extractFingerprintInputFromDocx + extractParagraphTextsFromDocx) i vraca popis
 * problema; prazan je cisto. Mutacija u tests/gate-mutations-monetizacija-recheck.test.ts mijenja IZVOR
 * (fingerprint.ts ili slot-logic.ts), prevodi ga esbuildom u memoriji i tvrdi tocan problem.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build, type Plugin } from 'esbuild';
import { extractFingerprintInputFromDocx, extractParagraphTextsFromDocx } from '../../src/fingerprint/extract-from-docx';
import type * as FingerprintModule from '../../src/fingerprint/fingerprint';
import type * as SlotLogicModule from '../../src/report/slot-logic';

const ROOT = process.cwd();
export const FINGERPRINT_SRC = join(ROOT, 'src', 'fingerprint', 'fingerprint.ts');
export const SLOT_LOGIC_SRC = join(ROOT, 'src', 'report', 'slot-logic.ts');
export const REPAIR_DOCX_SRC = join(ROOT, 'supabase', 'functions', 'repair-docx', 'index.ts');

/** Ono sto gard treba od produkcijskih modula (stvarnih ili mutiranih). */
export interface RecheckModules {
  computeFingerprint: typeof FingerprintModule.computeFingerprint;
  decideReportAccess: typeof SlotLogicModule.decideReportAccess;
}

export function readLf(path: string): string {
  return readFileSync(path, 'utf8').replace(/\r\n?/g, '\n');
}

/**
 * Prevedi slot-logic.ts (s fingerprint.ts kao ovisnoscu) esbuildom u memoriji, uz zamjenu teksta
 * zadanih izvora. Kopija izvora ne zivi u repozitoriju.
 */
export async function loadModules(overrides: Record<string, string> = {}): Promise<RecheckModules> {
  const byPath = new Map(Object.entries(overrides).map(([p, t]) => [resolve(p), t]));
  const plugin: Plugin = {
    name: 'mutirani-izvor',
    setup(b) {
      b.onLoad({ filter: /\.ts$/ }, (args) => {
        const t = byPath.get(resolve(args.path));
        return t === undefined ? undefined : { contents: t, loader: 'ts' };
      });
    },
  };
  const entry = `export { decideReportAccess } from ${JSON.stringify(SLOT_LOGIC_SRC)};\nexport { computeFingerprint } from ${JSON.stringify(FINGERPRINT_SRC)};\n`;
  const out = await build({
    stdin: { contents: entry, resolveDir: ROOT, loader: 'ts', sourcefile: 'recheck-entry.ts' },
    bundle: true, format: 'cjs', platform: 'neutral', write: false, plugins: [plugin], logLevel: 'silent',
  });
  const module = { exports: {} as Record<string, unknown> };
  new Function('module', 'exports', out.outputFiles[0].text)(module, module.exports);
  return module.exports as unknown as RecheckModules;
}

// ---------------------------------------------------------------------------------------------
// Generator radova: deterministicki pseudo-tekst (hrvatski rjecnik), document.xml s naslovnicom.
// ---------------------------------------------------------------------------------------------

const RJECNIK = (
  'analiza istrazivanje rezultat metoda uzorak podaci ispitanik hipoteza teorija okvir model razina ' +
  'utjecaj odnos razvoj proces sustav politika drustvo gospodarstvo trziste poduzece rad obrazovanje ' +
  'student nastavnik skola sveuciliste kvaliteta ucinak promjena trend razdoblje godina podrucje regija ' +
  'grad opcina zupanija drzava europska unija zakon propis pravilo norma vrijednost pokazatelj mjera ' +
  'statisticki znacajan pozitivan negativan visok nizak velik malen vazan osnovni kljucni glavni ' +
  'pokazuje potvrdjuje odbacuje upucuje objasnjava opisuje razmatra navodi istice zakljucuje ' +
  'tablica slika prikaz graf korelacija regresija varijabla prosjek odstupanje distribucija ' +
  'digitalizacija tehnologija inovacija informacija komunikacija mreza platforma usluga korisnik ' +
  'energija okolis klima poljoprivreda turizam promet zdravlje bolnica pacijent lijecenje terapija'
).split(' ');

/** Mulberry32: isti niz za isti seed, neovisno o platformi. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `n` odlomaka po 40 do 80 rijeci iz rjecnika, odredjeno seedom. */
export function odlomci(seed: number, n: number): string[] {
  const r = prng(seed);
  const out: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const len = 40 + Math.floor(r() * 40);
    const w: string[] = [];
    for (let j = 0; j < len; j += 1) w.push(RJECNIK[Math.floor(r() * RJECNIK.length)]);
    out.push(w.join(' ') + '.');
  }
  return out;
}

export interface Rad {
  /** Odlomci naslovnice (prije prvog naslova); prazno znaci rad bez naslovnice. */
  naslovnica: string[];
  /** Poglavlja: naslov 1. razine i odlomci tijela. */
  poglavlja: Array<{ naslov: string; tijelo: string[] }>;
}

export const STYLES = '<w:styles><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>';
const p = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
const h = (t: string) => `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;

export function documentXml(rad: Rad): string {
  const body = rad.naslovnica.map(p).join('') + rad.poglavlja.map((c) => h(c.naslov) + c.tijelo.map(p).join('')).join('');
  return `<w:document><w:body>${body}</w:body></w:document>`;
}

/** Otisak kakav racuna repair-docx: iz bajtova document.xml, s otiskom sadrzaja. */
export function repairFingerprint(m: RecheckModules, rad: Rad) {
  const xml = documentXml(rad);
  return m.computeFingerprint({ ...extractFingerprintInputFromDocx(xml, STYLES), bodyParagraphs: extractParagraphTextsFromDocx(xml) });
}

const NASLOV = 'Utjecaj digitalizacije na kvalitetu javnih usluga u Republici Hrvatskoj';
const POGLAVLJA = ['Uvod', 'Teorijski okvir digitalne uprave', 'Metodologija istrazivanja', 'Rezultati ankete', 'Zakljucak'];

/** Rad: naslovnica (ustanova, naslov, autor), pet poglavlja po osam odlomaka iz seeda. */
export function rad(seed: number, naslov = NASLOV, poglavlja = POGLAVLJA, naslovnica = true): Rad {
  const tekst = odlomci(seed, poglavlja.length * 8);
  return {
    naslovnica: naslovnica ? ['Sveuciliste u Zagrebu', naslov, 'Ana Anic'] : [],
    poglavlja: poglavlja.map((n, i) => ({ naslov: n, tijelo: tekst.slice(i * 8, i * 8 + 8) })),
  };
}

/** Ispravci istog rada: svaki `korak`-ti odlomak zamijenjen novim tekstom, `dodano` novih odlomaka na kraju. */
export function ispravljen(r: Rad, seed: number, korak: number, dodano = 0): Rad {
  const novi = odlomci(seed, 200);
  let k = 0;
  const poglavlja = r.poglavlja.map((c) => ({
    naslov: c.naslov,
    tijelo: c.tijelo.map((t, i) => (i % korak === 0 ? novi[k++] : t)),
  }));
  poglavlja[poglavlja.length - 1].tijelo.push(...novi.slice(100, 100 + dodano));
  return { naslovnica: r.naslovnica, poglavlja };
}

// ---------------------------------------------------------------------------------------------
// Scenariji i presuda.
// ---------------------------------------------------------------------------------------------

const NOW = '2026-12-09T12:00:00.000Z';
const PLUS = '2027-02-01T00:00:00.000Z';

type Fp = ReturnType<RecheckModules['computeFingerprint']>;

function odluka(m: RecheckModules, slotFp: Fp, fp: Fp, opts: { count?: number; counts?: 'nema'; match?: 'report' | 'repair' } = {}) {
  const match = opts.match ?? 'repair';
  return m.decideReportAccess({
    now: NOW, workType: 'diplomski', fingerprint: fp,
    activeSlots: [{ id: 'slot-1', workType: 'diplomski', fingerprint: slotFp, slotExpiresAt: PLUS }],
    entitlements: [{ id: 'ent-2', workType: 'diplomski', status: 'active', slotsUsed: 0, slotsTotal: 1, purchaseExpiresAt: PLUS }],
    recentGenerationCount: 0,
    ...(opts.counts === 'nema' ? {} : { recheckCountBySlot: { 'slot-1': opts.count ?? 0 } }),
  }, { match, recheckDailyCap: 10 });
}

/** Otisak bez otiska sadrzaja: slot vezan prije H1 popravka (ili kroz izvjestaj). */
function naslijedjen(fp: Fp): Fp {
  const { content: _c, ...rest } = fp;
  return rest;
}

/**
 * Presuda nad tablicom scenarija. Svaki scenarij imenuje ocekivani ishod; problem je svako odstupanje.
 * Generator je dio presude: pozitivni i negativni slucajevi moraju stvarno nositi otisak sadrzaja,
 * isti naslov i (za "Uvod") genericki naslov, inace gard ne mjeri ciljanu klasu.
 */
export function repairRecheckProblems(m: RecheckModules): string[] {
  const problems: string[] = [];
  const placeni = rad(1);
  const slotFp = repairFingerprint(m, placeni);

  // Generator: ciljana klasa ulaza.
  if (!slotFp.content || slotFp.content.shingles < 1000) problems.push('generator: placeni rad nema otisak sadrzaja (manje od 1000 shinglova)');
  const drugiIstogNaslova = repairFingerprint(m, rad(2));
  if (drugiIstogNaslova.titleNorm !== slotFp.titleNorm || drugiIstogNaslova.titleNorm.length < 20) problems.push('generator: drugi rad nema isti razlikovni naslov');
  const uvodA = repairFingerprint(m, rad(3, NASLOV, ['Uvod', 'Pregled literature', 'Rasprava'], false));
  const uvodB = repairFingerprint(m, rad(4, NASLOV, ['Uvod', 'Empirijski dio', 'Zakljucak'], false));
  if (uvodA.titleNorm !== 'uvod' || uvodB.titleNorm !== 'uvod') problems.push('generator: rad bez naslovnice ne dobiva naslov "uvod"');

  const ocekuj = (ime: string, d: ReturnType<RecheckModules['decideReportAccess']>, ishod: string, extra?: (d: never) => boolean) => {
    const opis = d.decision === 'rate_limited' ? `rate_limited:${String(d.reason)}` : d.decision;
    if (opis !== ishod || (extra && !extra(d as never))) problems.push(`${ime}: ${opis}${d.decision === 'recheck' ? `(bind=${String(d.bindContent)})` : ''}, ocekivano ${ishod}`);
  };

  // Pozitivni: isti rad nakon ispravaka i dalje dobiva besplatan ponovni popravak.
  ocekuj('isti rad bez izmjena', odluka(m, slotFp, repairFingerprint(m, placeni)), 'recheck');
  ocekuj('isti rad, svaki cetvrti odlomak prepisan', odluka(m, slotFp, repairFingerprint(m, ispravljen(placeni, 9, 4))), 'recheck');
  ocekuj('isti rad, svaki treci odlomak prepisan i 20 novih odlomaka', odluka(m, slotFp, repairFingerprint(m, ispravljen(placeni, 10, 3, 20))), 'recheck');
  const novaNaslovnica: Rad = { ...placeni, naslovnica: ['Sveuciliste u Zagrebu', NASLOV, 'Ana Anic', odlomci(11, 1)[0]] };
  ocekuj('isti rad, sazetak dodan na naslovnicu (procjena naslova se mijenja)', odluka(m, slotFp, repairFingerprint(m, novaNaslovnica)), 'recheck');

  // Negativni: drugi rad ne dobiva besplatan popravak (trosi novo pravo).
  ocekuj('drugi rad istog naslova i istih poglavlja', odluka(m, slotFp, drugiIstogNaslova), 'new_slot');
  ocekuj('dva rada bez naslovnice koja pocinju s "Uvod"', odluka(m, uvodA, uvodB), 'new_slot');
  ocekuj('kandidat bez dovoljno sadrzaja uz slot sa sadrzajem', odluka(m, slotFp, repairFingerprint(m, { naslovnica: ['Sveuciliste u Zagrebu', NASLOV], poglavlja: POGLAVLJA.map((n) => ({ naslov: n, tijelo: [] })) })), 'new_slot');

  // Naslijedjeni slot bez otiska sadrzaja: razlikovni naslov I razlikovna poglavlja, pa vezanje sadrzaja.
  ocekuj('naslijedjen slot, isti rad', odluka(m, naslijedjen(slotFp), repairFingerprint(m, ispravljen(placeni, 12, 4))), 'recheck', (d: { bindContent?: boolean }) => d.bindContent === true);
  ocekuj('naslijedjen slot, "Uvod" bez naslovnice', odluka(m, naslijedjen(uvodA), uvodB), 'new_slot');
  const genericka = rad(5, NASLOV, ['Uvod', 'Literatura', 'Zakljucak']);
  ocekuj('naslijedjen slot, isti naslov i samo genericka poglavlja', odluka(m, naslijedjen(repairFingerprint(m, genericka)), repairFingerprint(m, rad(6, NASLOV, ['Uvod', 'Literatura', 'Zakljucak']))), 'new_slot');
  ocekuj('slot sa sadrzajem ne trazi vezanje', odluka(m, slotFp, repairFingerprint(m, placeni)), 'recheck', (d: { bindContent?: boolean }) => d.bindContent === false);

  // Strop ponovnih popravaka po slotu; nepoznat broj je fail-closed.
  ocekuj('9 ponovnih popravaka slota u 24h', odluka(m, slotFp, repairFingerprint(m, placeni), { count: 9 }), 'recheck');
  ocekuj('10 ponovnih popravaka slota u 24h (strop)', odluka(m, slotFp, repairFingerprint(m, placeni), { count: 10 }), 'rate_limited:recheck_slot');
  ocekuj('broj ponovnih popravaka nepoznat', odluka(m, slotFp, repairFingerprint(m, placeni), { counts: 'nema' }), 'rate_limited:recheck_slot');

  // Izvjestaj ostaje labav (dizajn za 3 EUR), ali genericki naslov ni tamo nije identitet.
  ocekuj('izvjestaj: isti razlikovni naslov', odluka(m, slotFp, drugiIstogNaslova, { match: 'report' }), 'recheck');
  ocekuj('izvjestaj: dva rada s naslovom "Uvod"', odluka(m, uvodA, uvodB, { match: 'report' }), 'new_slot');
  return problems;
}

/** Izvor bez komentara, da opis u komentaru ne bude ozicenje. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/**
 * Ozicenje u repair-docx (Deno handler se ovdje ne izvrsava s pravim docx-om): otisak nosi sadrzaj iz
 * istog document.xml, odluka ide strogim nacinom sa stropom po slotu, greska brojanja je 500, a
 * vezanje sadrzaja naslijedjenom slotu je uvjetovano praznim sadrzajem.
 */
export function repairDocxWiringProblems(raw: string): string[] {
  const src = stripComments(raw.replace(/\r\n?/g, '\n'));
  const problems: string[] = [];
  if (!/bodyParagraphs: extractParagraphTextsFromDocx\(documentXml\)/.test(src)) problems.push('repair-docx: otisak popravka nema otisak sadrzaja');
  if (!/\{ dailyCap, match: 'repair', recheckDailyCap: RECHECK_SLOT_DAILY_CAP \}/.test(src)) problems.push('repair-docx: odluka nije u strogom nacinu popravka sa stropom po slotu');
  if (!/^\s+recheckCountBySlot,$/m.test(src)) problems.push('repair-docx: odluka ne dobiva broj ponovnih popravaka po slotu');
  if (!/if \(rechecks\.error \|\| !Array\.isArray\(rechecks\.data\)\) \{\n\s+console\.error\('\[repair-docx\] recheck_count_failed', rechecks\.error\);\n\s+return json\(\{ error: 'internal' \}, 500\);/.test(src)) {
    problems.push('repair-docx: greska brojanja ponovnih popravaka nije fail-closed (500)');
  }
  if (!/\.eq\('id', slotId\)\.eq\('user_id', user\.id\)\.is\('fingerprint->content', null\)/.test(src)) problems.push('repair-docx: vezanje sadrzaja nije ograniceno na vlastiti slot bez sadrzaja');
  return problems;
}

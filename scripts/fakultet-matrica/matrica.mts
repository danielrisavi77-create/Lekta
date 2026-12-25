/**
 * Matrica jednog fakulteta: svaki studij x vrsta rada x oblik Worda, kroz ISTI lanac kao aplikacija
 * (rutiranje, slaganje profila, analiza, stavke popravka, serverska pravila parametara, applyFixers).
 *
 *   python scripts/fakultet-matrica/radovi.py .artifacts/fakultet-matrica/radovi
 *   npx vite-node scripts/fakultet-matrica/matrica.mts --unit fpzg
 *
 * `zadano` salje predodabrane zahvate, `sve` i one koji traze potvrdu. Pad: rusenje, neispravan paket,
 * regresija provjere, promjena autorskog teksta u zadanom popravku ili prolaz koji nije idempotentan.
 * Studij bez vlastitog profila je NALAZ u izvjestaju, ne pad. Radovi su izmisljeni i nisu izvor pravila;
 * izgled u Wordu ovime nije dokazan (scripts/word-verify).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { installXmlDomParser } from '../../src/docx/xml-dom-install';

installXmlDomParser(true); // prije uvoza analize
await import('../../src/analysis/golden-entry');
const S = await import('../../src/ui/work-selection');
const { composeAnalysisProfile } = await import('../../src/profiles/compose-profile');
const { VERIFIED_PROFILE_REGISTRY } = await import('../../src/profiles/profile-registry');
const { ensureRepairMapHeavy, repairEntriesFor } = await import('../../src/profiles/profile-runtime-maps');
const { ZAGREB_CATALOG } = await import('../../src/catalog/catalog-loader');
const { analyzeDocx } = await import('../../src/analysis/analyze-docx');
const { attachHeadingStructure } = await import('../../src/analysis/heading-structure');
const { buildAllRepairableItems, splitSeparateConsentItems } = await import('../../src/ui/repair-item-assembly');
const { buildDefaultRepairRequests, hasActionableParams, DEEP_CAPABLE } = await import('../../src/repair/default-selection');
const { applyFixers } = await import('../../src/repair/apply-fixers');
const { resolveRequestParams } = await import('../../src/repair/param-authority');
const { detectPassRegressions } = await import('../../src/analysis/repair-regression');
const { readZip } = await import('../../src/repair/zip-codec');
const { buildTocFieldXml } = await import('../../src/repair/xml-patch');
await ensureRepairMapHeavy();

const arg = (name: string, fallback: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const unitId = arg('--unit', 'fpzg');
const root = join(process.cwd(), '.artifacts', 'fakultet-matrica');
/** `--radovi <mapa>` vrti stvarne radove (`<oblik>__<vrsta>__hr.docx`); mapa i izlaz ostaju izvan gita. */
const radovi = arg('--radovi', join(root, 'radovi'));
const out = arg('--izlaz', join(root, unitId));
mkdirSync(out, { recursive: true });

/** `--oblici brojevi,hrvatski` suzava prolaz kad se vrti preko svih ustanova. */
const OBLICI = arg('--oblici', 'uskladen,direktno,stil,tezak,hrvatski,brojevi,podnozje').split(',');
/** Zavrsna vrsta rada prema razini studija; seminar postoji na svakom studiju. */
const vrste = (program: string): string[] => ['seminar', ...(/^Opći/.test(program) ? []
  : /prijediplomski|preddiplomski/i.test(program) && !/integrirani/i.test(program) ? ['final']
    : /doktorski/i.test(program) ? ['doctoral'] : /specijalistički/i.test(program) && !/stručni/i.test(program) ? ['specialist'] : ['graduate'])];
const vidljivi = (xml: string) => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join('');
/** Uputa novog polja sadrzaja jedini je dopusteni dodani tekst u zadanom popravku. */
const uputaToc = vidljivi(buildTocFieldXml());
const tekst = async (bytes: Uint8Array) => vidljivi(new TextDecoder().decode((await readZip(bytes)).find((e) => e.name === 'word/document.xml')!.data));

/**
 * Steta koju ocjena ne vidi: nestao ili udvostrucen autorov odlomak, Wordov kod u vidljivom tekstu, manje
 * biljeski, polja, slika ili poveznica. Usporeduju se samo slova, pa broj natpisa i razmak smiju biti drugi.
 * Rucni sadrzaj koji zamijeni Wordovo polje nije gubitak.
 */
const odlomci = (xml: string): string[] => (xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? []).filter((p) => !/w:pStyle w:val="(?:TOC|Sadraj)/.test(p)).map((p) => vidljivi(p));
/** Oblik DOI-ja (`doi:` ili puna adresa) smije se promijeniti; sam broj ne. */
const slova = (s: string): string => s.replace(/https?:\/\/(?:dx\.)?doi\.org\/|\bdoi\s*:?\s*(?=10\.)/gi, ' ').replace(/&(?:quot|apos|amp|lt|gt|#\d+);/g, ' ').replace(/[^\p{L}]+/gu, '').toLowerCase();
const KOD = /\\\* ?(?:ARABIC|MERGEFORMAT)|\bSTYLEREF \d|\bSEQ (?:Slika|Tablica|Grafikon)|\bPAGEREF _/;
const KRAJ_SADRZAJA = /[.…]{2,}\s*\d+\s*$|\t\s*[\divxl]+\s*$/;
async function gubici(prije: Uint8Array, poslije: Uint8Array): Promise<string[]> {
  const xml = async (bytes: Uint8Array) => new TextDecoder().decode((await readZip(bytes)).find((e) => e.name === 'word/document.xml')!.data);
  const [x, y] = [await xml(prije), await xml(poslije)];
  const [a, b] = [odlomci(x), odlomci(y)];
  const sve = slova(vidljivi(y));
  const out: string[] = [];
  const nestali = a.filter((p) => slova(p).length >= 20 && !KRAJ_SADRZAJA.test(p) && !sve.includes(slova(p)));
  if (nestali.length) out.push(`nestao tekst (${nestali.length}): ${nestali[0].slice(0, 60)}`);
  if (b.filter((p) => KOD.test(p)).length > a.filter((p) => KOD.test(p)).length) out.push('Wordov kod u vidljivom tekstu');
  const visak = (list: string[]) => list.map(slova).filter((p) => p.length >= 25).reduce((m, p) => m.set(p, (m.get(p) ?? 0) + 1), new Map<string, number>());
  const [m, n] = [visak(a), visak(b)];
  const dupli = [...n].filter(([p, k]) => k > 1 && k > (m.get(p) ?? 0));
  if (dupli.length) out.push(`udvostrucen tekst (${dupli.length}): ${dupli[0][0].slice(0, 60)}`);
  for (const oznaka of ['footnoteReference', 'endnoteReference', 'drawing', 'hyperlink', 'commentReference']) {
    const broj = (s: string) => s.match(new RegExp(`<w:${oznaka}[ >/]`, 'g'))?.length ?? 0;
    if (broj(y) < broj(x)) out.push(`manje oznaka ${oznaka}: ${broj(x)} -> ${broj(y)}`);
  }
  return out;
}

const istiSadrzaj = async (prvi: Uint8Array, drugi: Uint8Array): Promise<boolean> => {
  const [a, b] = [await readZip(prvi), await readZip(drugi)];
  return a.length === b.length && a.every((dio) => Buffer.compare(dio.data, b.find((e) => e.name === dio.name)?.data ?? new Uint8Array()) === 0);
};

/** Stilovi odlomaka koje rad poziva, a nema ih: Word takav naslov prikaze kao obican tekst. */
const nepostojeciStilovi = async (bytes: Uint8Array): Promise<string[]> => {
  const zip = await readZip(bytes);
  const dio = (ime: string) => new TextDecoder().decode(zip.find((e) => e.name === ime)?.data);
  const ima = new Set([...dio('word/styles.xml').matchAll(/w:styleId="([^"]+)"/g)].map((m) => m[1]));
  return [...new Set([...dio('word/document.xml').matchAll(/<w:pStyle\b[^>]*w:val="([^"]+)"/g)].map((m) => m[1]))].filter((id) => !ima.has(id));
};

const unit = (ZAGREB_CATALOG as any[]).flatMap((g) => g.units).find((u) => u.id === unitId);
if (!unit) throw new Error(`Nepoznata ustanova: ${unitId}`);
const registry = VERIFIED_PROFILE_REGISTRY as any[];
const rows: any[] = [];

for (const program of S.visibleProgramsForUnit(registry, unit)) for (const workType of vrste(program)) {
  const defs = S.eligibleDefinitionsFor(registry, unitId, program, workType) as any[];
  for (const variant of defs.length > 1 ? defs.map((d) => d.variant ?? '') : ['']) {
    const def = S.resolveDefinition(defs, variant) as any;
    const language = S.languageForDefinition(def) ?? 'hr';
    const citationStyle = S.citationForDefinition(def) ?? 'fpzg';
    const settings = { profileId: def?.id ?? null, workType, citationStyle, language, strictness: 'standard', methodology: 'auto', selectionIds: { unit: unitId, workType, program } };
    const profile: any = { ...composeAnalysisProfile({ definition: def, family: unit.family, unitId, workType, citationStyle }), definitionId: def?.id ?? null, unitId, selection: { workType, unit: unitId, program } };
    const analiza = async (bytes: Uint8Array): Promise<any> => attachHeadingStructure(
      await analyzeDocx(new File([bytes as Uint8Array<ArrayBuffer>], 'rad.docx'), structuredClone(profile), settings, () => {}, { skipFinalDelay: true }), profile.headingRules || {});
    for (const oblik of OBLICI) {
      const datoteka = join(radovi, `${oblik}__${language === 'en' ? 'graduate__en' : `${workType}__hr`}.docx`);
      if (!existsSync(datoteka)) continue;
      const bytes = new Uint8Array(readFileSync(datoteka));
      const prije = await analiza(bytes);
      for (const opseg of ['zadano', 'sve'] as const) {
        const row: any = { program, workType, variant, profil: def?.id ?? null, status: def?.status ?? null, oblik, opseg, kvarovi: [] as string[] };
        rows.push(row);
        try {
          const { items } = splitSeparateConsentItems(buildAllRepairableItems({ result: prije, profile, entries: def ? repairEntriesFor(def.id) : [], includeNonViolated: true }));
          const odabrano = opseg === 'zadano' ? buildDefaultRepairRequests(items)
            : items.filter((i) => (i.violated !== false || i.recommended) && hasActionableParams(i.params, i.fixerId))
              .map((i) => ({ fixerId: i.fixerId, ruleId: i.ruleId, params: DEEP_CAPABLE.has(i.fixerId as never) ? { ...i.params, deep: true } : i.params }));
          const zahtjevi = odabrano.map((q) => ({ ...q, params: resolveRequestParams(def?.id ?? null, q.ruleId, q.fixerId, q.params ?? {}, false).params })) as any[];
          const popravak = await applyFixers(bytes, zahtjevi);
          const poslije = await analiza(popravak.docxBytes);
          const drugi = await applyFixers(popravak.docxBytes, zahtjevi);
          const [a, b] = [await tekst(bytes), await tekst(popravak.docxBytes)];
          for (const gubitak of await gubici(bytes, popravak.docxBytes)) row.kvarovi.push(gubitak);
          const stilovaPrije = await nepostojeciStilovi(bytes);
          for (const id of await nepostojeciStilovi(popravak.docxBytes)) if (!stilovaPrije.includes(id)) row.kvarovi.push(`nepostojeci stil ${id}`);
          const stanje = poslije.details.sectionStructure.introNumbering;
          if (opseg === 'sve' && profile.checkPageNumberScheme === true && poslije.details.introParagraphIndex !== null && prije.details.sectionStructure.introNumbering !== 'blocked' && stanje !== 'done') row.kvarovi.push(`numeriranje od Uvoda: ${stanje}`);
          const sadrzaji = poslije.details.fieldIntegrity?.manualTocCandidates?.length ?? 0;
          if (poslije.details.hasTocField && sadrzaji) row.kvarovi.push('dva sadrzaja: rucni uz automatski');
          const [fontFusnota, fontovi] = [poslije.stats.dominantFootnoteFont, (profile.footnoteFont ?? profile.font) as string[] | undefined];
          if (opseg === 'sve' && fontFusnota && fontovi?.length && !fontovi.includes(fontFusnota)) row.kvarovi.push(`fusnote u fontu ${fontFusnota}`);
          if (opseg === 'sve' && poslije.checks.some((c: any) => c.title === 'Brojevi stranica' && c.status === 'fail')) row.kvarovi.push('nema brojeva stranica');
          if (popravak.integrityFailure) row.kvarovi.push('neispravan paket');
          for (const r of detectPassRegressions(prije.checks, poslije.checks)) row.kvarovi.push(`regresija: ${r.title}`);
          // Uklonjen prazan odlomak smije odnijeti samo razmake.
          if (opseg === 'zadano' && a.replace(/\s+/g, '') !== b.replace(uputaToc, '').replace(/\s+/g, '')) row.kvarovi.push('promijenjen autorski tekst');
          // Dva zahvata smiju proci isti odlomak u oba prolaza; mjeri se je li dokument nakon drugog isti.
          if (drugi.changelog.length && !(await istiSadrzaj(popravak.docxBytes, drugi.docxBytes))) row.kvarovi.push(`drugi prolaz mijenja: ${drugi.changelog.map((c) => c.fixerId).join(', ')}`);
          Object.assign(row, { ocjena: [prije.score, poslije.score], mjereno: prije.checks.reduce((s: number, c: any) => s + (c.max ?? 0), 0), zahvati: [...new Set(popravak.changelog.map((c) => c.fixerId))],
            prije: prije.checks.filter((c: any) => c.max > 0 && c.earned < c.max).map((c: any) => `${c.title}: ${c.detail ?? ''}`), stat: prije.stats,
            preskoceno: popravak.skippedReasons, ostaje: poslije.checks.filter((c: any) => c.max > 0 && c.earned < c.max).map((c: any) => `${c.title}: ${c.detail ?? ''}`) });
          row.datoteka = `${String(rows.length).padStart(4, '0')}.docx`;
          writeFileSync(join(out, row.datoteka), popravak.docxBytes);
        } catch (e) { row.kvarovi.push(`rusenje: ${e instanceof Error ? e.message : e}`); }
      }
    }
  }
}
writeFileSync(join(out, 'izvjestaj.json'), `${JSON.stringify(rows, null, 1)}\n`);
const bezProfila = [...new Set(rows.filter((r) => !r.profil).map((r) => `${r.program} (${r.workType})`))];
const kvarovi = rows.filter((r) => r.kvarovi.length);
console.log(`${unitId}: ${rows.length} popravaka, kvarova ${kvarovi.length}, kombinacija bez profila ${bezProfila.length}`);
for (const p of bezProfila) console.log(`  bez profila: ${p}`);
for (const r of kvarovi) console.log(`  KVAR ${r.program} / ${r.workType} / ${r.oblik} / ${r.opseg}: ${r.kvarovi.join('; ')}`);
if (!rows.length || kvarovi.length) process.exitCode = 1;

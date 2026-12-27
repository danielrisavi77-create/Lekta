/**
 * PROTOTIP: autorov cisti tekst + podaci naslovnice -> .docx po FPZG pravilima, bez modela i bez mreze.
 *
 *   npx vite-node scripts/tekst-u-word.mts -- <rad.txt> <meta.json> <izlaz.docx> [--provjera]
 *
 * Primjer ulaza: tests/fixtures/text-to-docx/. Oznake u tekstu i pravila prepoznavanja naslova:
 * src/text-to-docx/parse-text.ts. `--provjera` pusta gotov dokument kroz Lektinu analizu istim profilom.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { installXmlDomParser } from '../src/docx/xml-dom-install';
import type { FpzgMeta } from '../src/text-to-docx/fpzg-work';

installXmlDomParser(true); // prije uvoza analize
const { analyzeFixture } = await import('../src/analysis/golden-entry'); // ucitava i pravila profila
const { ensureRepairMapHeavy } = await import('../src/profiles/profile-runtime-maps');
const { ensureTemplatesHeavy } = await import('../src/title-pages/template-loader');
const { resolveFpzgWork } = await import('../src/text-to-docx/fpzg-work');
const { buildWorkDocx } = await import('../src/text-to-docx/build-work-docx');
const { checkPackageStructure, inspectDocxParts } = await import('../src/repair/package-integrity');
const { readZip } = await import('../src/repair/zip-codec');

const args = process.argv.slice(2).filter((a) => a !== '--');
const [textPath, metaPath, outPath] = args.filter((a) => !a.startsWith('--'));
if (!textPath || !metaPath || !outPath) {
  console.error('Uporaba: npx vite-node scripts/tekst-u-word.mts -- <rad.txt> <meta.json> <izlaz.docx> [--provjera]');
  process.exit(2);
}

try {
  await Promise.all([ensureRepairMapHeavy(), ensureTemplatesHeavy()]);
  const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as FpzgMeta;
  // `fatal`: datoteka koja nije UTF-8 (npr. windows-1250) inace bi tiho izgubila hrvatska slova.
  const text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(textPath));
  const work = resolveFpzgWork(meta);
  const result = buildWorkDocx({ text, ...work.input });

  const entries = await readZip(result.bytes);
  const broken = [...checkPackageStructure(entries).map((i) => i.detail), ...inspectDocxParts(entries).filter((p) => !p.ok).map((p) => `${p.part}: ${p.problem}`)];
  if (broken.length) throw new Error('Neispravan paket: ' + broken.join('; '));
  writeFileSync(outPath, result.bytes);

  const list = (label: string, items: string[]) => { if (items.length) console.log(`\n${label}\n` + items.map((x) => `  - ${x}`).join('\n')); };
  console.log(`${outPath} (profil ${work.definition.id})`);
  list('Prepoznati naslovi (provjeri):', result.headings.map((h) => `redak ${h.line}, razina ${h.level}, ${h.by}: ${h.text}`));
  list('Upozorenja:', result.warnings);
  list('Nedostaje na naslovnici:', result.missingTitleFields);
  list('Upisano, ali predložak ne prikazuje:', result.omittedTitleFields);
  list('Obvezni dijelovi kojih u tekstu nema (Lekta ih ne piše):', result.missingSections);
  list('Pretpostavke, nisu propis profila:', [...result.assumptions, ...(work.titleNote ? [work.titleNote] : [])]);

  if (args.includes('--provjera')) {
    const profile = {
      ...work.input.profile, selection: { workType: meta.vrsta }, definitionId: work.definition.id,
      statusKey: work.definition.status, verified: work.definition.status === 'verified', name: work.definition.profileLabel,
    };
    const analysis = await analyzeFixture(new File([result.bytes], basename(outPath)), {
      profileId: work.definition.id, profile, settings: { workType: meta.vrsta, citationStyle: work.citationStyle },
    });
    const checks = analysis.checks as Array<{ id?: string; title: string; status: string; earned: number; max: number; detail?: string }>;
    console.log(`\nLektina ocjena: ${analysis.score}`);
    for (const c of checks) console.log(`  ${c.status.padEnd(7)} ${c.earned}/${c.max} ${c.title}${c.status === 'pass' ? '' : `: ${c.detail ?? ''}`}`);
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}

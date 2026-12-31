/**
 * IZVEDENA FIXTURE: uskladjen FPZG zavrsni bez odlomaka "Ključne riječi: ..." i "Keywords: ...".
 *
 *   npx vite-node scripts/corpus-gen/derive-missing-keywords.mts
 *
 * Mreza nad fixerima (`repair-net`) treba rad kojem obvezni dio STVARNO nedostaje. Do 2026-12-31 je
 * `required-section-fixer` ondje bio "ziv" samo zato sto je umetao prazan naslov uz kljucne rijeci
 * koje rad vec ima u istom retku; kad je ta lazna ponuda uklonjena, ostao je bez ijedne mete.
 *
 * Proza korpusa nije u repou, pa se krece od commitane fixture. Zahvat ide nad izvorom (Flat ODF), a
 * sprema ga pravi LibreOffice, kao i u `generate.mts`: gotov paket se ne krpa.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { detectShapes, presentShapes } from '../../src/corpus/docx-shapes';
import { readZip } from '../../src/repair/zip-codec';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'tests', 'fixtures', 'docx-authored');
const IZVOR = 'fpzg--final--prijediplomski--uskladjen';
const IZLAZ = 'fpzg--final--prijediplomski--bez-kljucnih';
const soffice = process.env.LEKTA_SOFFICE || 'soffice';

const tmp = mkdtempSync(join(tmpdir(), 'lekta-bez-kljucnih-'));
const convert = (format: string, file: string) =>
  execFileSync(soffice, ['--headless', '--norestore', `-env:UserInstallation=${pathToFileURL(join(tmp, 'profil')).href}`,
    '--convert-to', format, '--outdir', tmp, file], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000 });

try {
  const fodtPath = join(tmp, `${IZLAZ}.fodt`);
  copyFileSync(join(DIR, `${IZVOR}.docx`), join(tmp, `${IZLAZ}.docx`));
  convert('fodt', join(tmp, `${IZLAZ}.docx`));

  const uklonjeno: string[] = [];
  const fodt = readFileSync(fodtPath, 'utf8').replace(/[ \t]*<text:p\b[^>]*[^/]>(?:(?!<\/text:p>)[\s\S])*<\/text:p>\n?/g, (p) => {
    const tekst = p.replace(/<[^>]+>/g, '').trim();
    if (!/^(?:Ključne riječi|Keywords):/.test(tekst)) return p;
    uklonjeno.push(tekst);
    return '';
  });
  // Brojac je dokaz da je zahvat djelovao; bez njega bi fixture tiho ostala uskladjena.
  if (uklonjeno.length !== 2) throw new Error(`ocekivana 2 odlomka kljucnih rijeci, uklonjeno ${uklonjeno.length}`);
  writeFileSync(fodtPath, fodt, 'utf8');
  convert('docx:MS Word 2007 XML', fodtPath);

  const docx = readFileSync(join(tmp, `${IZLAZ}.docx`));
  const sidecar = JSON.parse(readFileSync(join(DIR, `${IZVOR}.json`), 'utf8'));
  sidecar.prose.words -= uklonjeno.join(' ').split(/\s+/).length;
  sidecar.provenance = {
    tool: 'libreoffice',
    toolPath: soffice,
    os: `${process.platform} ${process.arch}`,
    command: 'npx vite-node scripts/corpus-gen/derive-missing-keywords.mts',
    derivedFrom: `${IZVOR}.docx`,
    generatedAt: new Date().toISOString(),
  };
  sidecar.mutations = { removedKeywordParagraphs: uklonjeno.length };
  sidecar.shapes = { claimed: presentShapes(detectShapes(await readZip(new Uint8Array(docx)))) };
  writeFileSync(join(DIR, `${IZLAZ}.docx`), docx);
  writeFileSync(join(DIR, `${IZLAZ}.json`), JSON.stringify(sidecar, null, 2) + '\n', 'utf8');
  console.log(`${IZLAZ}.docx: ${docx.length} B, uklonjeno odlomaka: ${uklonjeno.length}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

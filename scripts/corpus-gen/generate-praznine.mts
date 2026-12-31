/**
 * GENERATOR JEDNE FIXTURE: kratak izmisljen rad s 3, 4 i 5 praznih odlomaka IZMEDJU odlomaka tijela.
 *
 *   npx vite-node scripts/corpus-gen/generate-praznine.mts
 *
 * Zasto postoji: katalog mutacija (`emptyParagraphBurst`) prazne odlomke umece samo ispred naslova, a
 * takav niz je rucni prijelom stranice i `empty-paragraph-fixer` ga od 2026-12-31 cuva. Bez ovog
 * dokumenta nijedna fixtura ne bi dokazivala da fixer visak medju obicnim odlomcima i dalje sazima.
 *
 * Tekst je izmisljen i pisan ovdje, jer je rad namjerno prekratak za `prose-schema` (nema tablica,
 * slika ni petnaest izvora). Oblik i dalje dolazi iz pravila profila, a paket sprema PRAVI LibreOffice.
 * Kao i ostali generatori ove mape, ne pokrece se u CI-ju; bez alata izlazi kodom 2.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ProseBody } from '../../src/corpus/prose-schema';
import { emitSidecar, titleLinesFor } from './emit.mts';
import { findSoffice } from './libreoffice.mjs';
import { buildFodt, type ProfileRules } from './prose-scenario.mts';
import { composedRulesFor, enumerateRows } from './rows.mts';

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const OUT = join(ROOT, 'tests', 'fixtures', 'docx-authored');
const ROW_ID = 'fer--seminar--diplomski';
const NAME = `${ROW_ID}--praznine-u-tijelu`;
/** Koliko praznih odlomaka slijedi iza prvog odlomka pojedinog poglavlja. */
const GAPS = [3, 4, 5];

const chapter = (title: string, paragraphs: string[]) => ({ level: 1, title, paragraphs });

const BODY: ProseBody = {
  id: NAME,
  unitId: 'fer',
  workType: 'seminar',
  level: 'diplomski',
  program: 'Računarstvo',
  family: 'stem',
  topic: 'Izmišljeni senzorski čvor',
  authoring: {
    method:
      'SINTETSKI TESTNI ULAZ za Lektu, nije studentski rad. Tekst, imena i izvori su izmišljeni; prekratak je za shemu proze i služi samo mjerenju praznih odlomaka između odlomaka tijela.',
    tool: 'scripts/corpus-gen/generate-praznine.mts',
    date: '2026-12-31',
  },
  titlePage: { author: 'Izmišljena Osoba', mentor: 'Izmišljeni Mentor', title: 'Izmišljeni senzorski čvor', label: 'SEMINARSKI RAD' },
  abstract: { hr: 'Rad opisuje izmišljeni senzorski čvor i njegovu potrošnju.', en: 'The paper describes an invented sensor node and its power use.' },
  keywords: { hr: ['senzor', 'čvor', 'potrošnja'], en: ['sensor', 'node', 'power'] },
  chapters: [
    chapter('1. Uvod', [
      'Senzorski čvor u ovom primjeru ne postoji izvan testnog dokumenta. Opis služi samo tome da odlomak ima uobičajenu duljinu.',
      'Drugi odlomak nastavlja istu misao i ne počinje nijedan novi dio rada, pa praznina iznad njega nema nikakvu ulogu.',
    ]),
    chapter('2. Razrada', [
      'Čvor se budi u pravilnim razmacima, očita vrijednost i ponovno zaspi. Trajanje svake faze ovdje je pretpostavljeno.',
      'Pretpostavljena potrošnja dijeli se na mirovanje i rad, a zbroj obiju vrijednosti određuje trajanje baterije.',
    ]),
    chapter('3. Zaključak', [
      'Primjer pokazuje kako se kratak opis može podijeliti na tri dijela bez ijednog stvarnog mjerenja.',
      'Za stvarnu primjenu trebalo bi izmjeriti potrošnju na uređaju, što ovaj izmišljeni rad ne tvrdi da je učinio.',
    ]),
  ],
  tables: [],
  figures: [],
  footnotes: [],
  bibliography: [{ text: 'I. Izmišljeni, Uvod u nepostojeće čvorove. Zagreb: Izmišljena naklada, 2020.', doiKind: 'none' }],
};

/** Umetne prazne odlomke iza prvog odlomka svakog poglavlja; mjesto koje se ne nadje je greska. */
function insertGaps(fodt: string): string {
  return BODY.chapters.reduce((xml, ch, i) => {
    const first = `${ch.paragraphs[0]}</text:p>\n`;
    if (xml.split(first).length !== 2) throw new Error(`Odlomak nije jednoznacan: ${ch.title}`);
    return xml.replace(first, first + '   <text:p text:style-name="Text_20_body"/>\n'.repeat(GAPS[i]));
  }, fodt);
}

const soffice = findSoffice();
if (!soffice) {
  console.error('LibreOffice nije pronadjen; fixtura nije napravljena.');
  process.exit(2);
}
const row = enumerateRows().find((r) => r.id === ROW_ID);
if (!row) throw new Error(`Nepoznat redak: ${ROW_ID}`);

const rules = composedRulesFor(row) as ProfileRules;
const { lines, templateId } = await titleLinesFor(row, BODY);
const work = mkdtempSync(join(tmpdir(), 'lekta-praznine-'));
try {
  const fodtPath = join(work, `${NAME}.fodt`);
  writeFileSync(fodtPath, insertGaps(buildFodt(BODY, { titleLines: lines, rules })), 'utf8');
  const profile = pathToFileURL(join(work, 'lo-profil')).href;
  execFileSync(
    soffice,
    ['--headless', '--norestore', `-env:UserInstallation=${profile}`, '--convert-to', 'docx:MS Word 2007 XML', '--outdir', work, fodtPath],
    { stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000 },
  );
  copyFileSync(join(work, `${NAME}.docx`), join(OUT, `${NAME}.docx`));
} finally {
  rmSync(work, { recursive: true, force: true });
}

const result = await emitSidecar({
  docxPath: join(OUT, `${NAME}.docx`),
  row,
  body: BODY,
  templateId,
  tool: 'libreoffice',
  toolPath: soffice,
  command: 'npx vite-node scripts/corpus-gen/generate-praznine.mts',
  counters: {},
  requireToc: rules.requireToc !== false,
});
console.log(`${NAME}: oblika ${result.claimed.length}`);
for (const problem of result.problems) {
  console.error(problem);
  process.exitCode = 1;
}

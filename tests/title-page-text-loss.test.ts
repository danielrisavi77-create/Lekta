// @vitest-environment node
/** Zamjena naslovnice na dokumentu iz fixturea: naslov nije naslov po stilu, a autora u tekstu nema (`dc:creator` je "PC"). */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { analyzeFixture, resolveProfile } from '../src/analysis/golden-entry';
import { ZipReader } from '../src/docx/parser';
import { applyFixers } from '../src/repair/apply-fixers';
import { ensureTemplatesHeavy, findTitlePageTemplate } from '../src/title-pages/template-loader';
import { titlePageRepairableItem } from '../src/ui/repair-items';

const PROFILE = 'fpzg-politologija-diplomski';

async function frontLines(bytes: Uint8Array): Promise<string[]> {
  const xml = String(await new ZipReader(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer).text('word/document.xml'));
  return [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)]
    .map((p) => [...p[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)/g)].map((t) => t[1]).join('')).filter(Boolean).slice(0, 9);
}

it('word-veliki-neuredan: tekst naslovnice prije i poslije', async () => {
  await ensureTemplatesHeavy();
  const bytes = new Uint8Array(readFileSync('tests/fixtures/docx/word-veliki-neuredan.docx'));
  const result = await analyzeFixture(new File([bytes as BlobPart], 'rad.docx'), { profileId: PROFILE });
  const [item] = titlePageRepairableItem(result, resolveProfile(PROFILE), findTitlePageTemplate('fpzg', 'graduate'));
  const applied = await applyFixers(bytes, [{ fixerId: 'title-page-fixer', ruleId: item.ruleId, params: item.params }]);
  expect({ before: await frontLines(bytes), after: await frontLines(applied.docxBytes), skipped: applied.skippedReasons }).toMatchInlineSnapshot(`
    {
      "after": [
        "Sveučilište u Zagrebu",
        "Fakultet političkih znanosti",
        "diplomski rad",
        "PC",
        "Zagreb,, 2026.",
        "Sadrzaj",
        "(bez polja sadrzaja)",
        "Uvod",
        "Odlomak 1 poglavlja Uvod. Dijakriticki znakovi cscdz moraju prezivjeti popravak neizmijenjeni.",
      ],
      "before": [
        "SVEUCILISTE U ZAGREBU",
        "NASLOV IZMISLJENOG RADA ZA POKRIVENOST FIXERA",
        "Zagreb, 2026.",
        "Sadrzaj",
        "(bez polja sadrzaja)",
        "Uvod",
        "Odlomak 1 poglavlja Uvod. Dijakriticki znakovi cscdz moraju prezivjeti popravak neizmijenjeni.",
        "Odlomak 2 poglavlja Uvod. Dijakriticki znakovi cscdz moraju prezivjeti popravak neizmijenjeni.",
        "Odlomak 3 poglavlja Uvod. Dijakriticki znakovi cscdz moraju prezivjeti popravak neizmijenjeni.",
      ],
      "skipped": {},
    }
  `);
});

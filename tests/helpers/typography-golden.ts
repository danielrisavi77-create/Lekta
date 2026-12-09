/**
 * Izracun golden zapisa tipografske analize: za svaki scenarij prijedlozi i vidljivi tekst nakon
 * zadanog odabira, odabira svega i drugog prolaza. Isti izracun koriste test i regeneracija
 * (`node scripts/with-gate-lock.mjs golden -- npx vite-node tests/helpers/typography-golden.ts -- --write`).
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeTypographyStructure } from '../../src/analysis/typography-structure';
import { croatianTypographyFixer } from '../../src/repair/croatian-typography-fixer';
import { croatianTypographyRepairableItem } from '../../src/ui/repair-items';
import { TYPOGRAPHY_SCENARIOS, applyOnce, docXml, visibleBodyTexts, type TypographyContractDeps } from './typography-contract';

export const TYPOGRAPHY_GOLDEN_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'analysis', '__golden__', 'typography-scenarios.json');

export function typographyGolden(): Record<string, unknown> {
  const deps: TypographyContractDeps = { analyzeTypographyStructure, croatianTypographyFixer, croatianTypographyRepairableItem };
  const out: Record<string, unknown> = {};
  for (const scenario of TYPOGRAPHY_SCENARIOS) {
    const xml = docXml(scenario.paragraphs);
    const structure = analyzeTypographyStructure(xml, scenario.options);
    const sve = applyOnce(deps, xml, 'sve', scenario.options);
    out[scenario.name] = {
      ulaz: visibleBodyTexts(xml),
      prijedlozi: structure.occurrences.map((o) => `${o.category} ${o.confidence} ${JSON.stringify(o.rawText)} -> ${JSON.stringify(o.proposedText)}`),
      zadano: visibleBodyTexts(applyOnce(deps, xml, 'zadano', scenario.options).xml),
      sve: visibleBodyTexts(sve.xml),
      sveDrugiProlaz: visibleBodyTexts(applyOnce(deps, sve.xml, 'sve', scenario.options).xml),
    };
  }
  return out;
}

if (process.argv.includes('--write')) {
  writeFileSync(TYPOGRAPHY_GOLDEN_PATH, JSON.stringify(typographyGolden(), null, 2) + '\n');
}

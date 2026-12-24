// @vitest-environment node
/**
 * DAN-1658 i DAN-1660: gard koji sam nalazi Lektine ulaze bez registracije mreze ili pravopisa
 * (tests/helpers/entry-discovery.ts).
 */
import { describe, expect, it } from 'vitest';
import { discoverEntries, IZNIMKE, realSources } from './helpers/entry-discovery';

const DANASNJI = [
  'src/tools/citat-page.ts',
  'src/tools/izjava-page.ts',
  'src/tools/kartice-page.ts',
  'src/tools/literatura-page.ts',
  'src/tools/naslovnica-page.ts',
  'src/ui/repair-panel.ts',
  'src/ui/results/language-panels.ts',
];

describe('gard: otkriveni Lektini ulazi registriraju mrezu i pravopis', () => {
  const real = realSources();

  it('baseline: nalazi barem danasnje ulaze i nijedan nema problem', () => {
    const { ulazi, problemi } = discoverEntries(real);
    expect(problemi).toEqual([]);
    expect(ulazi).toEqual(expect.arrayContaining(DANASNJI));
    expect(Object.keys(IZNIMKE).filter((p) => !(p in real))).toEqual([]);
  });

  it('KONTROLA: izmisljeni novi ulaz bez registracije pada; tipski uvoz ne', () => {
    const izmisljeni = {
      'src/ui/novi-staticki.ts': "import { verifyReference } from '../citations/verify-existence';\n",
      'src/ui/novi-dinamicki.ts': "export const f = () => import('../citations/bibliography-enrichment');\n",
      'src/ui/novi-analitika.ts': "import { bindCopyButton } from '../tools/tool-ui';\n",
      'src/ui/novi-reexport.ts': "export { trackToolEvent } from '../tools/tool-analytics';\n",
      'src/ui/novi-kasno.ts': "import '../tools/tool-analytics';\nimport '../config/network-browser';\n",
      'src/ui/novi-pravopis.ts': "export const f = () => import('../audits/spellcheck-runner');\n",
      'src/ui/novi-tipovi.ts': [
        "import type { ExistenceResult } from '../citations/verify-existence';",
        "import { type HrCheckerFactory } from '../audits/spellcheck-runner';",
        "export type T = typeof import('../citations/verify-existence');",
        '',
      ].join('\n'),
    };
    expect(discoverEntries({ ...real, ...izmisljeni }).problemi).toEqual([
      'src/ui/novi-analitika.ts: ne uvozi network-browser',
      'src/ui/novi-dinamicki.ts: ne uvozi network-browser',
      'src/ui/novi-kasno.ts: network-browser dolazi nakon mreznog modula',
      'src/ui/novi-pravopis.ts: uvozi spellcheck-runner umjesto spellcheck-lekta',
      'src/ui/novi-reexport.ts: ne uvozi network-browser',
      'src/ui/novi-staticki.ts: ne uvozi network-browser',
    ]);
  });

  it('KONTROLA: postojecem ulazu uklonjena registracija i iznimci dodano mrezno ime obaraju gard', () => {
    const panel = 'src/ui/results/language-panels.ts';
    const jezgra = 'src/citations/corpus-verify.ts';
    const m = {
      ...real,
      [panel]: real[panel]!.replace("import '../../config/network-browser';\n", ''),
      [jezgra]: `${real[jezgra]!}\nimport { verifyReference } from './verify-existence';\n`,
    };
    expect(discoverEntries(m).problemi).toEqual([`${jezgra}: ne uvozi network-browser`, `${panel}: ne uvozi network-browser`]);
  });
});

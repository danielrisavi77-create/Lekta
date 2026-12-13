// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as actual from '../src/ui/results/repair-offer';
import { buildRepairOutlook } from '../src/ui/results/repair-outlook';
import type { RepairableItem } from '../src/ui/repair-panel';
import type { Check } from '../src/scoring/checks';

const source = readFileSync('src/ui/results/repair-offer.ts', 'utf8').replace(/\r\n?/g, '\n');

function problems(offer: typeof actual): string[] {
  const result = {};
  const consent: RepairableItem = {
    fixerId: 'heading-case-fixer', ruleId: 'heading-case-universal', label: 'Velika slova naslova',
    violated: true, requiresConfirmation: true, params: { levels: [1] },
  };
  const check: Check = {
    id: 'structure.sections.profile', category: 'structure', title: 'Dijelovi verificiranog profila',
    detail: '', status: 'warn', max: 7, earned: 1, scored: true, issue: null,
  };
  const out: string[] = [];
  const current = offer.currentRepairOffer(result, result, [], [consent]);
  // Odvojena lista mora ostati izvan predodabira i ako dodatna zastavica izostane.
  const unflagged = offer.currentRepairOffer(result, result, [], [{ ...consent, requiresConfirmation: false }]);
  if (current.preselected !== 0 || unflagged.preselected !== 0) out.push('privola');
  if (offer.currentRepairOffer({}, result, [], [consent]).items.length) out.push('drugi rad');
  const model = buildRepairOutlook([check], 14, current.preselected, offer.availableSections(current.items));
  if (model.kind !== 'available' || model.ceilingScore !== 14 || model.counts.manual !== 1) out.push('nepostojeća ponuda');
  return out;
}

async function mutate(from: string, to: string) {
  expect(source.split(from)).toHaveLength(2);
  const dir = mkdtempSync(join(tmpdir(), 'lekta-ponuda-'));
  try {
    const file = join(dir, 'repair-offer.ts');
    const changed = source.replace(from, to).replace("'../../repair/default-selection'", JSON.stringify(resolve('src/repair/default-selection.ts').replace(/\\/g, '/')));
    writeFileSync(file, changed);
    return problems(await import(pathToFileURL(file).href));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('granice prikaza ponude popravka', () => {
  it('izvor i neizmijenjena kopija prolaze', async () => {
    expect(problems(actual)).toEqual([]);
    expect(await mutate('return kinds.size;', 'return kinds.size;')).toEqual([]);
  });
  it.each([
    ['return kinds.size;', 'return undefined;', 'nepostojeća ponuda'],
    ['buildDefaultRepairRequests(main)', 'buildDefaultRepairRequests([...main, ...textItems])', 'privola'],
    ['!result || result !== panelResult', '!result', 'drugi rad'],
  ])('mutacija prepoznata za %s', async (from, to, detected) => {
    expect(await mutate(from, to)).toEqual([detected]);
  });
});

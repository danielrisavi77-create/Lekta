// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { stableCheckId } from '../src/scoring/check-id-registry';
import * as scoring from '../src/scoring/checks';
import { analysisControls, controlProblems } from './helpers/analysis-controls';

describe('Izravne kontrole analize na sastavljenom profilu', () => {
  it.each([
    ['fsb-opci-akademski-rad', 'seminar', 'reference.completeness', 4, 5],
    ['geof-opci-akademski-rad', 'seminar', 'reference.completeness', 4, 5],
    ['fpzg-novinarstvo-zavrsni-av', 'final', 'reference.alphabetical', 2, 4],
    ['gradri-zavrsni', 'final', 'structure.heading.format', 5, 6],
    ['pravo-integrirani-diplomski', 'graduate', 'footnote.format', 2, 6],
  ] as const)('%s prepoznaje lažni prolaz na %s · %s', async (profileId, workType, id, earned, max) => {
    const controls = analysisControls({ id: profileId, profileId, workType });
    const control = controls.find(c => c.id === id);
    if (!control) throw new Error('Nedostaje kontrola ' + id);
    expect(await controlProblems(control)).toEqual([]);

    // Mutacija presude unutar analize, prije izrade zapisa i zbrajanja bodova.
    // Dokument, profil, testni predikat i dovršeni rezultat ostaju netaknuti.
    const original = scoring.makeCheck;
    const mutation = vi.spyOn(scoring, 'makeCheck').mockImplementation((...args) => {
      const [category, title, status, , maximum, detail] = args;
      if (stableCheckId(title) === id && status === 'warn') {
        return original(category, title, 'pass', maximum, maximum, detail);
      }
      return original(...args);
    });
    try {
      expect(await controlProblems(control)).toEqual([
        `${id} (odstupanje): pass ${max}/${max} umjesto warn ${earned}/${max}`,
      ]);
    } finally {
      mutation.mockRestore();
    }
  });
});

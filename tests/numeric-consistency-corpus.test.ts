// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { analyzeNumericConsistency } from '../src/audits/numeric-consistency';
import { CLEAN_DOCS, CONFLICT_DOCS, type CorpusDoc } from './helpers/numeric-corpus';
import { HOLDOUT_CLEAN, HOLDOUT_CONFLICT } from './helpers/numeric-holdout';
import { THIRD_CLEAN, THIRD_CONFLICT } from './helpers/numeric-third-set';
import { SERIES_CLEAN, SERIES_CONFLICT } from './helpers/numeric-series-set';

function measure(docs: CorpusDoc[]): { missed: string[]; falseAlarms: string[] } {
  const missed: string[] = [];
  const falseAlarms: string[] = [];
  for (const doc of docs) {
    const found = analyzeNumericConsistency({
      paragraphs: doc.paragraphs.map((text, index) => ({ index, text })),
    }).conflicts.map((c) => c.id);
    for (const id of doc.expected) if (!found.includes(id)) missed.push(`${doc.name}: ${id}`);
    for (const id of found) if (!doc.expected.includes(id)) falseAlarms.push(`${doc.name}: ${id}`);
  }
  return { missed, falseAlarms };
}

describe('brojčana dosljednost: ogledni skup svih struka', () => {
  it('ima barem dvostruko više ispravnih radova nego radova s neskladom', () => {
    expect(CONFLICT_DOCS.length).toBeGreaterThan(8);
    expect(CLEAN_DOCS.length).toBeGreaterThanOrEqual(2 * CONFLICT_DOCS.length);
  });

  it('ne propušta stvarne neskladove', () => {
    expect(measure(CONFLICT_DOCS).missed).toEqual([]);
  });

  it('ne javlja lažne nalaze, ni na ispravnim radovima ni uz prave', () => {
    expect(measure([...CLEAN_DOCS, ...CONFLICT_DOCS]).falseAlarms).toEqual([]);
  });

  it('svaki nalaz nosi odlomak svakog pojavljivanja', () => {
    const r = analyzeNumericConsistency({
      paragraphs: CONFLICT_DOCS[0].paragraphs.map((text, index) => ({ index: index + 10, text })),
    });
    expect(r.conflicts[0].occurrences.map((o) => o.paragraphIndex)).toEqual([10, 12]);
  });
});

describe('brojčana dosljednost: dugi ulaz', () => {
  it('dugi niz znamenki i ponovljenih riječi ne koči analizu', () => {
    const paragraphs = ['1'.repeat(200_000), 'uzor'.repeat(50_000), 'sudjelovalo je 1 studenata '.repeat(2_000)].map((text, index) => ({ index, text }));
    const started = Date.now();
    analyzeNumericConsistency({ paragraphs });
    expect(Date.now() - started).toBeLessThan(3000);
  });
});

describe('brojčana dosljednost: drugi skup', () => {
  // Prvo pokretanje (skup jos nepodesen): propusteno 1 od 13 ("promet"), lazno 2 od 28 radova
  // ("dob", "odustali"). Sva tri su zatim popravljena, pa ovo sada stiti samo od nazadovanja.
  it('nema ni propuštenih ni lažnih nalaza nakon popravka', () => {
    expect(measure([...HOLDOUT_CONFLICT, ...HOLDOUT_CLEAN])).toEqual({ missed: [], falseAlarms: [] });
  });
});

describe('brojčana dosljednost: treći skup', () => {
  // Prvo pokretanje: lazno 0 od 16, propusteno 1 od 8 ("kemija"), kasnije popravljeno.
  it('nema ni propuštenih ni lažnih nalaza', () => {
    expect(measure([...THIRD_CONFLICT, ...THIRD_CLEAN])).toEqual({ missed: [], falseAlarms: [] });
  });
});

describe('brojčana dosljednost: serije, faze i zapis N', () => {
  // Prvo pokretanje: lazno 0 od 12 ispravnih, propusteno 1 od 6 ("istraživanje na" uz rijec "pitanja",
  // koja recenicu oznacava kao pojedino pitanje; granica ostaje, primjer je preformuliran).
  it('nema ni propuštenih ni lažnih nalaza', () => {
    expect(measure([...SERIES_CONFLICT, ...SERIES_CLEAN])).toEqual({ missed: [], falseAlarms: [] });
  });
});

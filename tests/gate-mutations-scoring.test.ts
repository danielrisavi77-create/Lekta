// @vitest-environment node
/**
 * Mutacije za "ocjena ne boduje neizmjereno" (2026-11-29). Svaka mijenja IZVOR ciste funkcije u
 * kopiji u privremenom direktoriju (repozitorij se ne dira), uvozi mutanta i trazi tocan popis
 * problema iz tests/helpers/scoring-unmeasured.ts.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { scoringUnmeasuredProblems, type ScoringGuards } from './helpers/scoring-unmeasured';
import { pageRangeProblems, textCardUnitProblems } from './helpers/text-card-units';
import { evaluateScopePages } from '../src/scoring/evaluate/structure';
import * as footnote from '../src/scoring/evaluate/footnote-format';
import * as citation from '../src/scoring/evaluate/citation-coverage';
import * as coverage from '../src/scoring/evaluate/dominant-coverage';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EVAL = path.join(ROOT, 'src/scoring/evaluate');
const real = (): ScoringGuards => ({ ...footnote, ...citation, ...coverage });

/** Kopija izvora s mutacijom; relativni importi pokazuju na stvarne datoteke repozitorija. */
async function mutant(file: string, from: string, to: string): Promise<Record<string, unknown>> {
  const src = readFileSync(path.join(EVAL, file), 'utf8').replace(/\r\n/g, '\n');
  expect(src.split(from), `sidro mutacije mora postojati tocno jednom: ${from}`).toHaveLength(2);
  const mutated = src.replace(from, () => to).replace(/from '(\.{1,2}\/[^']+)'/g, (_m, spec: string) => `from '${pathToFileURL(path.resolve(EVAL, spec)).href}'`);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lekta-scoring-mutation-'));
  try {
    const target = path.join(dir, file);
    writeFileSync(target, mutated, 'utf8');
    return await import(`${pathToFileURL(target).href}?mutation=${randomUUID()}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function problemsWith(file: string, from: string, to: string): Promise<string[]> {
  return scoringUnmeasuredProblems({ ...real(), ...(await mutant(file, from, to)) } as ScoringGuards);
}

describe('gate-mutations: kartice teksta', () => {
  it('ne ovise o broju stranica ni bodovima', () => {
    expect(textCardUnitProblems(evaluateScopePages)).toEqual([]);
  });
  it('otkriva povratak na broj stranica', async () => {
    const source = await mutant('structure.ts', 'TEXT_CARD_PROFILES.has(profile.definitionId)', 'false');
    expect(textCardUnitProblems(source.evaluateScopePages as typeof evaluateScopePages))
      .toEqual(['pogrešna jedinica', 'ovisi o stranicama']);
  });
  it('otkriva bodovanje neizmjerenih kartica', async () => {
    const source = await mutant('structure.ts', "'informational', 0, 0, detail", "'pass', 4, 4, detail");
    expect(textCardUnitProblems(source.evaluateScopePages as typeof evaluateScopePages))
      .toEqual(['neutemeljeni bodovi']);
  });
});

describe('gate-mutations: jednostrani opseg stranica', () => {
  it('napomena ne traži oba kraja raspona', async () => {
    expect(pageRangeProblems(evaluateScopePages)).toEqual([]);
    const source = await mutant('structure.ts', 'pages !== null && !target &&', 'pages !== null && !target && min && max &&');
    expect(pageRangeProblems(source.evaluateScopePages as typeof evaluateScopePages))
      .toEqual(['minimum', 'maksimum']);
  });
  it('otkriva bodovanje spremljenog broja stranica', async () => {
    const source = await mutant('structure.ts',
      "'informational', 0, 0,\n  detail, outside", "'pass', 4, 4,\n  detail, outside");
    expect(pageRangeProblems(source.evaluateScopePages as typeof evaluateScopePages))
      .toEqual(['minimum nosi bodove', 'maksimum nosi bodove']);
  });
});

describe('gate-mutations: ocjena ne boduje neizmjereno', () => {
  it('baseline je cist', () => {
    expect(scoringUnmeasuredProblems(real())).toEqual([]);
  });

  it('fusnote samo za pravne profile (zatecen kvar 1)', async () => {
    expect(await problemsWith('footnote-format.ts', 'if (!dims.length) return null;', 'if (!dims.length || !profile.legalFootnoteProfile) return null;'))
      .toEqual(['F1: rad bez fusnota nije nemjerljiv', 'F2: krive fusnote nepravnog profila ne obaraju provjeru']);
  });

  it('neocitana dimenzija fusnota kao prolaz', async () => {
    expect(await problemsWith('footnote-format.ts', "if (!mode.value) return 'unknown';", "if (!mode.value) return 'ok';"))
      .toEqual(['F3: neizmjerena dimenzija fusnota nosi bodove']);
  });

  it('citirano bez citatnica kao prolaz (zatecen kvar 2)', async () => {
    expect(await problemsWith('citation-coverage.ts', 'return citationCount > 0 ? null', 'return true ? null')).toEqual(['C1: citirano bez citatnica']);
  });

  it('literatura bez autor-godina zapisa kao prolaz', async () => {
    expect(await problemsWith('citation-coverage.ts', 'return structuredReferenceCount > 0 ? null', 'return true ? null')).toEqual(['C2: literatura bez autor-godina zapisa']);
  });

  it('potpunost bez zapisa kao prolaz', async () => {
    expect(await problemsWith('citation-coverage.ts', 'return referenceCount > 0 ? null', 'return true ? null')).toEqual(['C3: potpunost bez zapisa']);
  });

  it('datum pristupa bez URL-a kao prolaz', async () => {
    expect(await problemsWith('citation-coverage.ts', 'return urlReferenceCount > 0 ? null', 'return true ? null')).toEqual(['C4: datum pristupa bez URL-a']);
  });

  it('bez praga pokrivenosti (zatecen kvar 3)', async () => {
    expect(await problemsWith('dominant-coverage.ts', 'const MIN_DOMINANT_COVERAGE = 0.5;', 'const MIN_DOMINANT_COVERAGE = 0;')).toEqual(['D1: mala pokrivenost prolazi']);
  });

  it('uskladjena manjina kao prolaz', async () => {
    expect(await problemsWith('dominant-coverage.ts', "if (compliant && !(mode.share > MIN_DOMINANT_SHARE)) return 'no-majority';", '')).toEqual(['D2: uskladjena manjina prolazi']);
  });
});

import { evaluateMargins } from '../src/scoring/evaluate/margins';
it('FER keeps the binding side exception only on the left', async () => {
  const profile = { definitionId: 'fer-zavrsni', margins:{top:2.5,right:2.5,left:3,bottom:2.5} };
  const measure = (fn: typeof evaluateMargins, left: number, right: number, explicitLayout = false) =>
    fn([{margins:{top:3,bottom:3,left,right}}] as Parameters<typeof fn>[0], {...profile,explicitLayout}, 0.1);
  expect(measure(evaluateMargins, 3.5, 3).issues).toHaveLength(0);
  expect(measure(evaluateMargins, 2, 3).issues).toHaveLength(1);
  expect(measure(evaluateMargins, 3, 3.5).issues).toHaveLength(1);
  expect(measure(evaluateMargins, 3.5, 3, true).check.max).toBe(6);
  const broken = await mutant('margins.ts', "side !== 'left'", "side !== 'right'");
  expect(measure(broken.evaluateMargins as typeof evaluateMargins, 3.5, 3).issues).toHaveLength(1);
});

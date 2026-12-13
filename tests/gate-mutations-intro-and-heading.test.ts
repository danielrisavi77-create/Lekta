// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { auditHeadingRules } from '../src/audits/structure';
import { evaluatePageNumbers } from '../src/scoring/evaluate/structure';
import { inspectIntro, vuka } from './helpers/intro-and-heading';

const pages = new URL('../src/scoring/evaluate/structure.ts', import.meta.url);
const headings = new URL('../src/audits/structure.ts', import.meta.url);

/** Izmjena jedne odluke u kopiji modula. Ulazni dokumenti i testne presude ostaju isti. */
async function variant(file: URL, from: string, to: string) {
  const source = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  expect(source.split(from)).toHaveLength(2);
  const code = source.replace(from, to).replace(/from '(\.[^']+)'/g,
    (_, spec: string) => 'from ' + JSON.stringify(new URL(spec, file).href));
  const dir = mkdtempSync(join(tmpdir(), 'lekta-uvod-'));
  try {
    const copy = join(dir, 'structure.ts');
    writeFileSync(copy, code);
    return await import(pathToFileURL(copy).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function pageProblems(evaluate: typeof evaluatePageNumbers) {
  const problems: string[] = [];
  for (const [label, spec, status, earned, max] of [
    ['ispravno', { start: 1 }, 'pass', 4, 4],
    ['pet', { start: 5 }, 'warn', 2, 4],
    ['nepoznato', {}, 'unmeasurable', 0, 0],
    ['nepoznato uz PAGE', { frontPage: true }, 'unmeasurable', 0, 0],
    ['udaljena granica', { gap: true, start: 1 }, 'informational', 0, 0],
    ['samo prilozi', { pageInAppendixOnly: true, start: 1 }, 'warn', 2, 4],
  ] as const) {
    const { measurements, profile } = await inspectIntro(vuka, spec);
    const rows = evaluate(measurements, profile).filter(c => c.id === 'page.numbers.start');
    if (rows.length !== 1 || rows[0].status !== status || rows[0].earned !== earned || rows[0].max !== max) {
      problems.push(label);
    }
  }
  return problems;
}

function alignmentProblems(audit: typeof auditHeadingRules) {
  const problems: string[] = [];
  for (const align of ['left', 'center']) {
    const text = '1. UVOD';
    const input = [{ index: 1, headingLevel: 1, text, runs: [{ text, size: 12 }], pProps: { align } }];
    const check = (rules: object) => audit(input, rules).filter((c: { id: string }) => c.id === 'structure.heading.align');
    if (check({ numberRequired: true }).length) problems.push('bez zahtjeva ' + align);
    const result = check({ numberRequired: true, align: 'left' });
    if (result.length !== 1 || result[0].status !== (align === 'left' ? 'pass' : 'warn')) {
      problems.push('propisano lijevo ' + align);
    }
  }
  return problems;
}

describe('Granica Uvoda i izričito poravnanje naslova', () => {
  it('stvarne funkcije i neizmijenjene kopije odgovaraju očekivanjima', async () => {
    expect(await pageProblems(evaluatePageNumbers)).toEqual([]);
    expect(alignmentProblems(auditHeadingRules)).toEqual([]);
    expect(await pageProblems((await variant(pages, 'start === 1', 'start === 1')).evaluatePageNumbers)).toEqual([]);
    expect(alignmentProblems((await variant(headings, 'rules.align', 'rules.align')).auditHeadingRules)).toEqual([]);
  });

  it.each([
    ['start === 1', '(start === 1 || !m.sections[boundary].hasAnyPageField)', ['pet']],
    ['!Number.isFinite(start)', 'false', ['nepoznato', 'nepoznato uz PAGE']],
    ['s.paragraphIndex === intro - 1', 's.paragraphIndex != null && s.paragraphIndex < intro', ['udaljena granica']],
    ['main.hasAnyPageField && start === 1', 'start === 1', ['samo prilozi']],
  ] as const)('otkriva promjenu uvjeta %s', async (from, to, expected) => {
    const changed = await variant(pages, from, to);
    expect(await pageProblems(changed.evaluatePageNumbers)).toEqual(expected);
  });

  it.each([
    ['true', ['bez zahtjeva left', 'bez zahtjeva center']],
    ['false', ['propisano lijevo left', 'propisano lijevo center']],
  ] as const)('otkriva bezuvjetno bodovanje ili gašenje poravnanja (%s)', async (to, expected) => {
    const changed = await variant(headings, "rules.align === 'left'", to);
    expect(alignmentProblems(changed.auditHeadingRules)).toEqual(expected);
  });
});

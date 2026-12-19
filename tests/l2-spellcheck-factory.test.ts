// @vitest-environment node
/**
 * L2 (DAN-1628): tvornica hrvatske pravopisne provjere u spellcheck-runner.ts. Postavljena tvornica zamjenjuje
 * Lektin Hunspell pogon (bez WASM-a i rjecnika), provjernik se ucitava jednom, greska dopusta ponovni pokusaj,
 * a nova tvornica odbacuje stari provjernik. Gard: runner nema staticki `?url` uvoz rjecnika ni izravan fetch.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const RUNNER = 'src/audits/spellcheck-runner.ts';

/** Problemi izvora runnera: zadani pogon mora ostati u zasebnom, dinamicki ucitanom modulu. */
function spellcheckRunnerProblems(src: string): string[] {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const out: string[] = [];
  if (/^\s*import\s[^;]*\?url['"]/m.test(code)) out.push('runner staticki uvozi ?url asset');
  if (/^\s*import\s[^;]*from\s+['"]\.\/spellcheck-default-loader['"]/m.test(code)) out.push('runner staticki uvozi zadani pogon');
  if (/(?<![\w.])fetch\s*\(/.test(code)) out.push('runner izravno zove fetch');
  if (!/await import\('\.\/spellcheck-default-loader'\)/.test(code)) out.push('zadani pogon se ne ucitava dinamicki');
  if (!/if \(_factory\) return _factory\(\);/.test(code)) out.push('postavljena tvornica nema prednost');
  return out;
}

const fake = (bad: string[]) => ({ correct: (w: string) => !bad.includes(w.toLowerCase()), suggest: () => ['ispravno'] });

beforeEach(() => { vi.resetModules(); });

describe('tvornica provjernika', () => {
  it('postavljena tvornica daje provjernik; ucitava se jednom i za paralelne pozive', async () => {
    const runner = await import('../src/audits/spellcheck-runner');
    const factory = vi.fn(async () => fake(['krivo']));
    runner.setHrCheckerFactory(factory);
    const [a, b] = await Promise.all([runner.loadHrChecker(), runner.loadHrChecker()]);
    expect(a).toBe(b);
    expect(factory).toHaveBeenCalledTimes(1);
    const res = await runner.runHrSpellcheck([{ index: 1, text: 'Ovo je krivo napisano.' }]);
    expect(res.findings.map((f) => f.word.toLowerCase())).toContain('krivo');
  });

  it('greska tvornice dopusta ponovni pokusaj', async () => {
    const runner = await import('../src/audits/spellcheck-runner');
    let calls = 0;
    runner.setHrCheckerFactory(async () => { calls += 1; if (calls === 1) throw new Error('nema rjecnika'); return fake([]); });
    await expect(runner.loadHrChecker()).rejects.toThrow('nema rjecnika');
    await expect(runner.loadHrChecker()).resolves.toBeTruthy();
    expect(calls).toBe(2);
  });

  it('nova tvornica odbacuje vec ucitan provjernik', async () => {
    const runner = await import('../src/audits/spellcheck-runner');
    runner.setHrCheckerFactory(async () => fake(['prvo']));
    const first = await runner.loadHrChecker();
    runner.setHrCheckerFactory(async () => fake(['drugo']));
    const second = await runner.loadHrChecker();
    expect(second).not.toBe(first);
    expect(second.correct('prvo')).toBe(true);
    expect(second.correct('drugo')).toBe(false);
  });
});

describe('gard izvora runnera', () => {
  const real = readFileSync(resolve(process.cwd(), RUNNER), 'utf8').replace(/\r\n?/g, '\n');
  it('baseline: stvarni runner nema nijedan problem', () => {
    expect(spellcheckRunnerProblems(real)).toEqual([]);
  });
  it('MUTACIJA: staticki ?url uvoz rjecnika natrag u runner obara gard', () => {
    const m = `import affUrl from './hr-dict/hr_HR.aff?url';\n${real}`;
    expect(spellcheckRunnerProblems(m)).toEqual(['runner staticki uvozi ?url asset']);
  });
  it('MUTACIJA: tvornica bez prednosti (uvijek zadani pogon) obara gard', () => {
    const m = real.replace('  if (_factory) return _factory();\n', '');
    expect(m).not.toBe(real);
    expect(spellcheckRunnerProblems(m)).toEqual(['postavljena tvornica nema prednost']);
  });
  it('MUTACIJA: staticki uvoz zadanog pogona obara gard', () => {
    const m = `import { buildDefaultHrChecker } from './spellcheck-default-loader';\n${real}`;
    expect(spellcheckRunnerProblems(m)).toEqual(['runner staticki uvozi zadani pogon']);
  });
});

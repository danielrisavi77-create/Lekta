// @vitest-environment node
/**
 * L2 (DAN-1628): tvornica hrvatske pravopisne provjere u spellcheck-runner.ts. Postavljena tvornica zamjenjuje
 * Lektin Hunspell pogon (bez WASM-a i rjecnika), provjernik se ucitava jednom, greska dopusta ponovni pokusaj,
 * a nova tvornica odbacuje stari provjernik. DAN-1658: runner sam nema zadani pogon (registrira ga
 * spellcheck-lekta.ts), 'disabled' ga gasi i nakon registracije, a nedostupnost je odbijeno obecanje.
 * Gard: graf uvoza runnera ne dosegne rjecnik, zadani pogon ni hunspell-asm.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const RUNNER = 'src/audits/spellcheck-runner.ts';
const LEKTA = 'src/audits/spellcheck-lekta.ts';
const TESKO = /spellcheck-default-loader|hr-dict|hunspell-asm/;

/** Svi specifikatori (staticki, dinamicki i re-export; bez `import type`) dosegnuti iz ulaza. */
function dosegnuto(entry: string, source: (path: string) => string = (p) => readFileSync(p, 'utf8')): string[] {
  const seen = new Set<string>();
  const queue = [resolve(process.cwd(), entry)];
  const specs: string[] = [];
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const code = source(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/import\s+type\s[^;]*;/g, '');
    for (const m of code.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      const spec = m[1]!;
      specs.push(spec);
      if (!spec.startsWith('.')) continue;
      const next = [`${resolve(dirname(file), spec)}.ts`, resolve(dirname(file), spec)].find((c) => c.endsWith('.ts') && existsSync(c));
      if (next) queue.push(next);
    }
  }
  return specs;
}
const teski = (specs: string[]) => specs.filter((s) => TESKO.test(s));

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

describe('bez pravopisa (DAN-1658)', () => {
  const ODLOMCI = [{ index: 1, text: 'Ovo je krivo napisano.' }];

  it('sam runner nema zadani pogon: odbija, nikad ne vraca prazan popis nalaza', async () => {
    const runner = await import('../src/audits/spellcheck-runner');
    await expect(runner.runHrSpellcheck(ODLOMCI)).rejects.toThrow('Pravopisna provjera nije dostupna.');
  });

  it("'disabled' gasi i registriranu zadanu tvornicu; null je vraca", async () => {
    const runner = await import('../src/audits/spellcheck-runner');
    const zadana = vi.fn(async () => fake(['krivo']));
    runner.registerDefaultHrChecker(zadana);
    await runner.loadHrChecker();
    runner.setHrCheckerFactory('disabled');
    await expect(runner.runHrSpellcheck(ODLOMCI)).rejects.toThrow('Pravopisna provjera nije dostupna.');
    expect(zadana).toHaveBeenCalledTimes(1);
    runner.setHrCheckerFactory(null);
    expect((await runner.runHrSpellcheck(ODLOMCI)).findings.map((f) => f.word)).toContain('krivo');
    expect(zadana).toHaveBeenCalledTimes(2);
  });

  it('Lektin ulaz registrira zadani pogon', async () => {
    const build = vi.fn(async () => fake(['krivo']));
    vi.doMock('../src/audits/spellcheck-default-loader', () => ({ buildDefaultHrChecker: build }));
    const lekta = await import('../src/audits/spellcheck-lekta');
    expect((await lekta.runHrSpellcheck(ODLOMCI)).findings.map((f) => f.word)).toContain('krivo');
    expect(build).toHaveBeenCalledTimes(1);
    vi.doUnmock('../src/audits/spellcheck-default-loader');
  });
});

describe('gard: graf uvoza runnera', () => {
  it('runner ne dosegne rjecnik, zadani pogon ni hunspell-asm', () => {
    expect(teski(dosegnuto(RUNNER))).toEqual([]);
  });
  it('kontrola: graf Lektinog ulaza ih dosegne', () => {
    expect(teski(dosegnuto(LEKTA))).toEqual(expect.arrayContaining(['./spellcheck-default-loader', './hr-dict/hr_HR.aff?url', './hr-dict/hr_HR.dic?url', 'hunspell-asm']));
  });
  it('MUTACIJA: dinamicki uvoz zadanog pogona natrag u runner obara gard', () => {
    const runner = resolve(process.cwd(), RUNNER);
    const specs = dosegnuto(RUNNER, (p) => readFileSync(p, 'utf8') + (p === runner ? "\nvoid import('./spellcheck-default-loader');\n" : ''));
    expect(relative(process.cwd(), runner)).toBe(RUNNER);
    expect(teski(specs)).toContain('./spellcheck-default-loader');
  });
});

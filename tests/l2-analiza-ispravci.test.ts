// @vitest-environment node
/**
 * L2 (DAN-1628): ispravci iz Codex pregleda koji su dosad zivjeli samo u Ducturinoj zakrpi nad Lektom
 * (packages/lekta/PRILAGODBE.patch, ductura/codex-nalazi.test.ts u Institution_front_web_chrome).
 * Testovi su preneseni doslovno; oba padaju bez ispravka u src/analysis (provjereno).
 * Ducturin treci analysis ispravak (addOnce u consistency-structure.ts) NIJE prenesen: njegov test prolazi
 * i bez ispravka, a duplikat po (raspon, vrijednost, kljuc) nijedan uzorak danasnjeg koda ne proizvodi.
 */
import { describe, expect, it, vi } from 'vitest';

describe('cancelActiveSourceCrossCheck: prekid namiruje obecanje', () => {
  it('obecanje tekuce provjere se odbija, ne ostaje u cekanju', async () => {
    const terminate = vi.fn();
    class FakeWorker { onerror: unknown; onmessage: unknown; postMessage() {} terminate = terminate; }
    vi.stubGlobal('Worker', FakeWorker);
    try {
      const mod = await import('../src/analysis/source-cross-check-client');
      const pending = mod.analyzeSourceCrossCheckOffThread([{ index: 0, text: 'a' }], []);
      const outcome = pending.then(() => 'resolved', (e: Error) => e.message);
      expect(mod.cancelActiveSourceCrossCheck()).toBe(true);
      await expect(outcome).resolves.toBe('Provjera s izvorima je prekinuta.');
      expect(terminate).toHaveBeenCalled();
      expect(mod.cancelActiveSourceCrossCheck()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('normalizeSubmissionValue: naslov cuva slova x, 6 i 0', () => {
  it('"Model 2020" i "Model 22" nisu isti naslov', async () => {
    const { normalizeSubmissionValue, analyzeCrossFileSubmission } = await import('../src/analysis/cross-file-submission-consistency');
    expect(normalizeSubmissionValue('title', 'Model 2020')).toBe('model 2020');
    expect(normalizeSubmissionValue('title', 'Analiza x60 `Lex`')).toBe('analiza x60 lex');
    const result = analyzeCrossFileSubmission({
      files: [
        { name: 'rad.docx', type: 'docx', values: [{ field: 'title', value: 'Model 2020', source: 'docx' }] },
        { name: 'obrazac', type: 'form', values: [{ field: 'title', value: 'Model 22', source: 'form' }] },
      ],
      rules: { requiredFields: ['title'], titleComparison: 'exact' },
    });
    const issue = result.issues.find((i) => i.field === 'title');
    expect(issue?.status).not.toBe('consistent');
  });
});

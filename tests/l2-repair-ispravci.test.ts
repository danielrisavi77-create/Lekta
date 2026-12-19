// @vitest-environment node
/**
 * L2 (DAN-1628) C: dva Codex ispravka u src/repair iz Ducturine zakrpe nad Lektom
 * (Institution_front_web_chrome packages/lekta, ductura/codex-nalazi.test.ts). Oba testa padaju bez ispravka.
 */
import { describe, expect, it } from 'vitest';
import { RepairWorkflowController, type RepairWorkflowAdapter } from '../src/repair/workflow-controller';

describe('RepairWorkflowController: izuzetak provjere vodi u failed', () => {
  it('verify koji baci ostavlja radni tok oporavljivim', async () => {
    const adapter: RepairWorkflowAdapter<{ ids: string[] }, { ok: true }> = {
      buildRequest: (selection) => ({ ids: [...selection] }),
      run: async () => ({ ok: true }),
      verify: async () => { throw new Error('ponovna analiza nije uspjela'); },
    };
    const controller = new RepairWorkflowController(adapter, 's');
    controller.plan(['spacing']);
    const state = await controller.start();
    expect(state.phase).toBe('failed');
    expect(state.lastError).toBe('ponovna analiza nije uspjela');
    expect(controller.backToPlan()).toBe(true);
    expect(controller.getState().phase).toBe('ready');
  });
});

describe('submissionMetadataFixer: zamjena ne tumaci znakove dolara', () => {
  it('"$&" i "$1" u novom naslovu zapisuju se doslovno', async () => {
    const { submissionMetadataFixer } = await import('../src/repair/submission-metadata-fixer');
    const { submissionMetadataFingerprint } = await import('../src/analysis/cross-file-submission-consistency');
    const core = '<cp:coreProperties><dc:title>Stari</dc:title></cp:coreProperties>';
    const parts = { packageXmlParts: { 'docProps/core.xml': core } } as never;
    const replacementText = 'Cijena $& i $1 u $$ eurima';
    const out = submissionMetadataFixer(parts, {
      version: 1,
      fields: [{ field: 'title', part: 'docProps/core.xml', before: 'Stari', replacementText, fingerprint: submissionMetadataFingerprint('title', 'Stari'), confirmed: true }],
    });
    expect(out.applied).toBe(true);
    expect((out.parts as { packageXmlParts: Record<string, string> }).packageXmlParts['docProps/core.xml'])
      .toBe('<cp:coreProperties><dc:title>Cijena $&amp; i $1 u $$ eurima</dc:title></cp:coreProperties>');
  });

  it('idempotencija: druga primjena istog zahtjeva je no-op (src/repair/CLAUDE.md)', async () => {
    const { submissionMetadataFixer } = await import('../src/repair/submission-metadata-fixer');
    const { submissionMetadataFingerprint } = await import('../src/analysis/cross-file-submission-consistency');
    const core = '<cp:coreProperties><dc:title>Stari</dc:title></cp:coreProperties>';
    const params = {
      version: 1 as const,
      fields: [{ field: 'title' as const, part: 'docProps/core.xml', before: 'Stari', replacementText: 'Cijena $& i $1', fingerprint: submissionMetadataFingerprint('title', 'Stari'), confirmed: true }],
    };
    const first = submissionMetadataFixer({ packageXmlParts: { 'docProps/core.xml': core } } as never, params as never);
    expect(first.applied).toBe(true);
    const second = submissionMetadataFixer(first.parts as never, params as never);
    expect(second.applied).toBe(false);
    expect((second.parts as { packageXmlParts: Record<string, string> }).packageXmlParts['docProps/core.xml'])
      .toBe((first.parts as { packageXmlParts: Record<string, string> }).packageXmlParts['docProps/core.xml']);
  });
});

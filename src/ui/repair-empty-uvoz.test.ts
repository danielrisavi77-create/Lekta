import { describe, expect, it } from 'vitest';
import { imaPonuduPopravka, razlogBezPopravka, renderRepairEmpty } from './repair-empty';
import { buildAllRepairableItems } from './repair-item-assembly';

const result = (producer: 'latex' | 'word') => ({ details: { profileDefinitionId: 'x', importSource: { version: 1 as const, kind: 'pdf' as const, producer, pages: 3, unmeasurable: [], warnings: [] } } });

describe('faza popravka za rad iz PDF-a', () => {
  it('LaTeX dobiva redke preambule prema profilu, i to nije ponuda popravka', () => {
    const mount = document.createElement('div');
    renderRepairEmpty(mount, razlogBezPopravka(result('latex')), () => {}, { margins: { top: 2.5, left: 3 }, spacing: 1.5 });
    expect(mount.querySelector('pre')?.textContent).toContain('\\usepackage[top=2.5cm,left=3cm]{geometry}');
    expect(imaPonuduPopravka(mount)).toBe(false);
  });

  it('PDF iz Worda upucuje na izvorni dokument, bez preambule', () => {
    const mount = document.createElement('div');
    renderRepairEmpty(mount, razlogBezPopravka(result('word')), () => {}, { spacing: 1.5 });
    expect(mount.textContent).toContain('.docx');
    expect(mount.querySelector('pre')).toBeNull();
  });

  it('popravak se za PDF nikad ne nudi, ni kad ima prekrsaja', () => {
    const checks = [{ title: 'Dominantni font', status: 'fail', earned: 0, max: 8 }];
    const input = { result: { checks, issues: [], details: {} }, profile: { font: ['Arial'] }, entries: [], includeNonViolated: true } as unknown as Parameters<typeof buildAllRepairableItems>[0];
    expect(buildAllRepairableItems(input).length).toBeGreaterThan(0);
    expect(buildAllRepairableItems({ ...input, result: { checks, issues: [], ...result('word') } } as typeof input)).toEqual([]);
  });
});

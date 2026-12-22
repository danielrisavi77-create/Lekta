import { describe, expect, it } from 'vitest';
import { procedureStatus, submissionGateHtml, type GateAssessment } from '../src/ui/submission-gate-view';

const gate = (items: unknown[], incomplete: unknown[]): string => submissionGateHtml({
  overall: incomplete.length ? 'conditional' : 'ready', blueprint: { phase: items.length ? 'before' : 'document' },
  document: { status: 'ready', errors: 0 }, files: { status: 'ready', blockers: [], warnings: [] },
  procedure: { status: procedureStatus(items, incomplete), incomplete },
} as GateAssessment);

describe('tehnicka spremnost za predaju', () => {
  it('samo dokument: postupak nije provjeren, a ekran ne tvrdi da je ista potvrdjeno', () => {
    const html = gate([], []);
    expect(html).toContain('<span>Postupak</span><b>NIJE PROVJERENO</b>');
    expect(html).toContain('Tehnička spremnost dokumenta: SPREMNO');
    expect(html).not.toMatch(/ručno potvrđeno|ručne obveze|paket datoteka prolazi/);
  });

  it('postupak s obvezama: spreman tek kad su sve potvrdjene', () => {
    expect(gate(['a', 'b'], ['b'])).toContain('<b>TREBA POTVRDITI</b><small>1 nepotvrđenih obveza');
    expect(gate(['a', 'b'], [])).toContain('<b>SPREMNO</b><small>sve ručno potvrđeno');
  });
});

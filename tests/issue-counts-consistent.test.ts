/** Vrh, Detalji, Povijest i izvoz broje iste nalaze; ogranicenja analize stoje zasebno. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildStandaloneReport } from '../src/ui/standalone-report';
import { buildFindingViewModels } from '../src/ui/finding-view-model';
import { buildVisualResultModel } from '../src/ui/results/visual-result-model';
import { splitIssues } from '../src/ui/readiness-scope';

const issues = [
  { severity: 'info', category: 'structure', title: 'Profil nije potvrđen', detail: 'Uzmi rezervu.', where: 'Profil provjere' },
  { severity: 'error', category: 'formatting', title: 'Font odstupa', detail: 'Arial', where: 'Tijelo' },
  { severity: 'warning', category: 'structure', title: 'Nema sadržaja', detail: 'Dodaj ga', where: 'Početak' },
  { severity: 'info', category: 'structure', title: 'Ručna završna provjera', detail: 'Pregledaj sam.', where: '' },
];
const r = {
  issues, checks: [], file: { name: 'rad.docx' }, generatedAt: '2026-12-22T10:00:00Z', score: 80, profile: 'P', profileStatus: 'generic',
  stats: { words: 1, references: 0, citations: 0 }, details: {}, categories: {},
};

describe('isti broj nalaza svugdje', () => {
  it('rez dijeli nalaze o radu od ogranicenja i nista ne gubi', () => {
    const s = splitIssues(issues, buildFindingViewModels(r as never));
    expect(s.document.map((x) => x.title)).toEqual(['Font odstupa', 'Nema sadržaja']);
    expect(s.document.length + s.limitations.length).toBe(issues.length);
    expect(buildVisualResultModel(r as never).findings.document).toHaveLength(s.document.length);
    expect(splitIssues(undefined, [])).toEqual({ document: [], ignored: [], limitations: [] });
  });

  it('zanemaren nalaz ne broji se kao otvoren, a nije ni ogranicenje analize', () => {
    const prvi = buildFindingViewModels(r as never).find((f) => f.title === 'Font odstupa')!;
    const s = splitIssues(issues, buildFindingViewModels(r as never, new Map([[prvi.id, { status: 'ignored', ignoredReason: 'x' }]])));
    expect(s.document.map((x) => x.title)).toEqual(['Nema sadržaja']);
    expect(s.ignored.map((x) => x.title)).toEqual(['Font odstupa']);
    expect(s.limitations).toHaveLength(2);
  });

  it('HTML izvjestaj broji nalaze o radu, a ogranicenja ispisuje pod vlastitim naslovom', () => {
    const html = buildStandaloneReport(r);
    expect(html).toContain('<span>Problemi</span><b>2</b>');
    const [nalazi, ogranicenja] = html.split('<h2>Ograničenja analize</h2>') as [string, string];
    expect(nalazi).toContain('Font odstupa');
    expect(nalazi).not.toContain('Ručna završna provjera');
    expect(ogranicenja).toContain('Ručna završna provjera');
    expect(ogranicenja).toContain('Profil nije potvrđen');
  });

  it('app.ts nigdje ne prikazuje ni ne sprema sirovi zbroj', () => {
    const app = readFileSync('src/ui/app.ts', 'utf8');
    expect(/countUp\(\$\('#metricIssues'\),r\.issues\.length\)|\(\$\{r\.issues\.length\}\)|issueCount:result\.issues\?\.length\|\|0,errors/.test(app)).toBe(false);
  });
});

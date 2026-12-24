/**
 * L7 u proizvodu: analiza, panel rezultata, oznaceni pregled i granice izvoza. Radovi su izmisljeni.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { analyzeNumericConsistency } from '../src/audits/numeric-consistency';
import { describeNumericConflict } from '../src/audits/numeric-consistency-labels';
import { readFileSync } from 'node:fs';
import { collectPreviewFlags } from '../src/preview/preview-anchors';
import { sanitizeAnalysisResult } from '../src/report/report';
import { createLanguagePanels } from '../src/ui/results/language-panels';
import { escapeHtml } from '../src/utils/helpers';

const BAD: ParaSpec[] = [
  { text: '1. Uvod', styleId: 'Heading1' },
  { text: 'Rad opisuje suradničko učenje.' },
  { text: 'U istraživanju je sudjelovalo 120 ispitanika iz tajne škole Lipa.' },
  { text: '2. Rasprava', styleId: 'Heading1' },
  { text: 'Na uzorku od 95 ispitanika stav je pozitivan.' },
  { text: 'Literatura', styleId: 'Heading1' },
  { text: 'Horvat, I. (2020). Sudjelovalo je 300 ispitanika. Zagreb.' },
];

async function analyze(paragraphs: ParaSpec[]): Promise<any> {
  return analyzeFixture(buildDocxFile({ paragraphs }, 'brojke.docx'), { profileId: 'fer-diplomski' });
}

function panel(result: any, opts: { unlocked?: boolean; gated?: boolean } = {}): HTMLElement | null {
  document.body.innerHTML = '<div id="numericConsistencySummary" class="hidden"></div>';
  createLanguagePanels({
    $: (s: string) => document.querySelector(s),
    trackEvent: () => undefined,
    recipeUnlocked: () => opts.unlocked ?? true,
    paywallGateActive: () => opts.gated ?? false,
    paywallLockHtml: (what: string) => `<div class="lock">${escapeHtml(what)}</div>`,
    wireLockCtas: () => undefined,
    currentResult: () => result,
    contactEmail: () => undefined,
  }).renderFormattingPanels(result);
  return document.querySelector<HTMLElement>('#numericConsistencySummary');
}

describe('brojke koje se ne slažu u proizvodu', () => {
  let bad: any;
  beforeEach(async () => {
    bad ??= await analyze(BAD);
  });

  it('nalaz pokazuje na odlomke pregleda koji stvarno sadrže broj, a literatura se ne čita', () => {
    const [conflict] = bad.details.numericConsistency.conflicts;
    expect(conflict.values).toEqual(['120', '95']);
    for (const o of conflict.occurrences) {
      const shown = bad.preview.paragraphs.find((p: any) => p.index === o.paragraphIndex);
      expect(shown.text).toContain(o.value);
    }
    const flags = collectPreviewFlags(bad.details).filter((f) => f.source === 'numeric');
    expect(flags).toHaveLength(2);
    for (const f of flags) {
      expect(bad.preview.paragraphs.find((p: any) => p.index === f.paragraphIndex).text).toContain(f.excerpt);
    }
  });

  it('nalaz ne ulazi u bodovane provjere ni u popis problema', () => {
    const titles = [...bad.checks, ...bad.issues].map((c: any) => `${c.title} ${c.detail}`).join('\n');
    expect(titles).not.toMatch(/Veličina uzorka|brojčan/i);
  });

  it('panel navodi obje vrijednosti i oba mjesta i traži provjeru', () => {
    const [a, b] = bad.details.numericConsistency.conflicts[0].occurrences;
    const text = panel(bad)!.textContent!;
    expect(text).toContain(`120 (odlomak ${a.paragraphIndex}) i 95 (odlomak ${b.paragraphIndex})`);
    expect(text).toContain('Provjerite');
  });

  it('bez otključanih nalaza ne pokazuje vrijednosti, a uz naplatu pokazuje zaključavanje', () => {
    expect(panel(bad, { unlocked: false })!.textContent).not.toContain('120 (odlomak');
    expect(panel(bad, { gated: true })!.querySelector('.lock')).not.toBeNull();
  });

  it('stranica ima mjesto za blok u kartici strukture', () => {
    expect(readFileSync('rad/index.html', 'utf8')).toMatch(/id="tab-structure"[^]{0,300}id="numericConsistencySummary"/);
  });

  it('ispravan rad nema bloka', async () => {
    const good = await analyze([{ text: 'U istraživanju je sudjelovalo 120 ispitanika.' }, { text: 'Uzorak čini 120 ispitanika.' }]);
    expect(panel(good)!.classList.contains('hidden')).toBe(true);
    expect(panel(good)!.innerHTML).toBe('');
  });

  it('stara usporedba po tehničkom pojmu ne prikazuje se studentu', () => {
    const r = analyzeNumericConsistency({
      paragraphs: ['Stup A visok je 3 m uz čelik.', 'Stup B visok je 4 m uz gredu.'].map((text, index) => ({ text, index: index + 1 })),
    });
    expect(r.conflicts.length).toBeGreaterThan(0);
    expect(r.conflicts.map(describeNumericConflict).filter(Boolean)).toEqual([]);
  });

  it('mrežna kopija i zaključani izvoz ne nose rečenice rada', () => {
    expect(JSON.stringify(sanitizeAnalysisResult(bad))).not.toContain('Lipa');
    expect(JSON.stringify(sanitizeAnalysisResult(bad))).not.toContain('numericConsistency');
    expect(JSON.stringify(bad.details.numericConsistency)).toContain('Lipa');
    // stripRecipeForExport zivi u zatvorenju app.ts pa se mjeri nad izvorom: cijeli blok otpada.
    const strip = readFileSync('src/ui/app.ts', 'utf8').split('\n').find((l) => l.startsWith('function stripRecipeForExport'));
    expect(strip).toContain('delete d.numericConsistency;');
  });

  it('trošak na 1500 odlomaka ostaje mali', () => {
    const lines = [
      'U istraživanju je sudjelovalo 120 ispitanika iz triju škola, a podaci su obrađeni 2023. godine.',
      'Od 120 ispitanika njih 95 (79 %) podržava mjeru, dok stup i greda nisu predmet rada.',
      'Rezultati upućuju na pozitivan stav prema suradničkom učenju i potrebu daljnjih istraživanja.',
    ];
    const paragraphs = Array.from({ length: 1500 }, (_, i) => ({ index: i + 1, text: `${lines[i % 3]} ${lines[(i + 1) % 3]}` }));
    const started = performance.now();
    analyzeNumericConsistency({ paragraphs });
    const ms = performance.now() - started;
    console.log(`numericConsistency, 1500 odlomaka: ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(3000);
  });
});

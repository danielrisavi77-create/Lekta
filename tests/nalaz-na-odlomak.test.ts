// @vitest-environment happy-dom
/**
 * DAN-1653: klik na nalaz vodi na odlomak iz `issue.paragraphs`, a ne na broj izvucen regexom iz
 * opisa. Kontrola za skok postoji samo kad je taj odlomak u pregledu. Radovi su izmisljeni.
 */
import { describe, it, expect, vi } from 'vitest';
import { buildFindingViewModels, findingCardHtml, type FindingResultInput } from '../src/ui/finding-view-model';
import { collectAllPreviewFlags, collectIssueAnchors } from '../src/preview/preview-anchors';
import { buildTriage } from '../src/analysis/triage';
import { pokaziMjesto } from '../src/ui/modal-utils';
import { atParagraphs, issue, type Check, type Issue } from '../src/scoring/checks';

const nalaz = (odlomci: number[], detail = 'Opis bez broja.', category = 'formatting'): Issue =>
  atParagraphs(issue('warning', category, 'Izmišljeni nalaz', detail), odlomci);
const pregled = (...indeksi: number[]) => ({ paragraphs: indeksi.map((index) => ({ index, text: `Odlomak broj ${index}` })) });
const model = (i: Issue, extra: Partial<FindingResultInput> = {}, check?: Partial<Check>) =>
  buildFindingViewModels({ issues: [i], checks: check ? [{ ...check, issue: i } as Check] : [], preview: pregled(1, 2, 3, 4, 5), ...extra })[0];

describe('paragraphs je izvor odlomaka', () => {
  it('i kategorija oblikovanja dobiva mjesto, a regex nad opisom se tada ne cita', () => {
    expect(collectIssueAnchors([nalaz([4, 2], 'odlomak 9: nesto')]).map((f) => f.paragraphIndex)).toEqual([2, 4]);
  });

  it('isjecak iz opisa ostaje samo uz isti odlomak, i svaki odlomak je jednom', () => {
    const flags = collectIssueAnchors([nalaz([2, 4], 'odlomak 2: prvi; odlomak 2: opet; odlomak 3: tudji', 'structure')]);
    expect(flags.map((f) => [f.paragraphIndex, f.excerpt])).toEqual([[2, 'prvi'], [4, '']]);
  });

  it('bez polja ostaje dosadasnje ponasanje', () => {
    expect(collectIssueAnchors([issue('warning', 'structure', 'N', 'odlomak 3: x')]).map((f) => f.paragraphIndex)).toEqual([3]);
    expect(collectIssueAnchors([issue('warning', 'formatting', 'N', 'odlomak 3: x')])).toEqual([]);
  });

  it('kartica: prvi odlomak i broj ostalih, gumb za skok', () => {
    const vm = model(nalaz([3, 4, 5]));
    expect(vm.scope).toEqual({ kind: 'anchor', paragraphIndex: 3, others: 2 });
    expect(findingCardHtml(vm, false)).toMatch(/data-finding-jump>odlomak 3 \(i još 2\) /);
    expect(model(nalaz([3])).scope).toEqual({ kind: 'anchor', paragraphIndex: 3 });
  });

  it('odlomak kojeg pregled nema ne dobiva gumb; dobiva ga prvi koji postoji', () => {
    expect(model(nalaz([8, 9])).scope).toEqual({ kind: 'anchor', paragraphIndex: 8, outside: true });
    const html = findingCardHtml(model(nalaz([8])), false);
    expect(html).not.toContain('data-finding-jump');
    expect(html).toContain('odlomak 8, izvan prikaza dokumenta');
    expect(model(nalaz([3, 8]), { preview: pregled(3) }).scope).toEqual({ kind: 'anchor', paragraphIndex: 3 });
    const regexom = issue('warning', 'structure', 'N', 'odlomak 9: x');
    expect(model(regexom).scope).toEqual({ kind: 'anchor', paragraphIndex: 9, outside: true });
  });

  it('nalaz u biljesci ostaje na biljesci, a polozaj oznake ide na odlomak teksta', () => {
    const extra = { preview: { ...pregled(1, 2), footnotes: [{ id: 2 }] } };
    const uBiljesci = nalaz([1], 'bilj. 2: op. cit. bez prethodnog navoda', 'citations');
    expect(model(uBiljesci, extra).scope).toEqual({ kind: 'anchor', paragraphIndex: 0, footnoteId: 2 });
    const oznaka = nalaz([1], 'bilj. 2 je ukošena');
    expect(model(oznaka, extra, { id: 'footnote.marker', title: 'x', category: 'formatting' }).scope)
      .toEqual({ kind: 'anchor', paragraphIndex: 1 });
  });
});

describe('isti odlomak i nalaz jednom', () => {
  const missing = nalaz([2], 'Nema jedinice.', 'citations');
  const check = { id: 'citation.author-year.missing-reference', title: 'C', category: 'citations', status: 'fail', scored: true, max: 1, earned: 0, detail: '', issue: missing } as Check;
  const details = { missingReferences: [{ p: 2, raw: '(Novak, 2018)' }] };

  it('u pregledu i u triageu ostaje strukturirana oznaka s isjeckom', () => {
    const flags = collectAllPreviewFlags({ details, issues: [missing], checks: [check] });
    expect(flags.map((f) => [f.paragraphIndex, f.excerpt])).toEqual([[2, '(Novak, 2018)']]);
    const triage = buildTriage({ checks: [check], issues: [missing], details });
    expect(triage.findings[0].locations.map((l) => [l.paragraphIndex, l.excerpt])).toEqual([[2, '(Novak, 2018)']]);
  });
});

describe('skok u pregledu', () => {
  it('odlomak dobiva fokus i oznaku; nepostojeci ne dobiva nista', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="d"><p data-p-index="2">Tekst</p></div>';
    const doc = document.getElementById('d')!;
    expect(pokaziMjesto(doc, '[data-p-index="7"]')).toBe(false);
    expect(pokaziMjesto(doc, '[data-p-index="2"]')).toBe(true);
    const t = doc.querySelector('p')!;
    expect(t.classList.contains('lekta-flag--active')).toBe(true);
    vi.advanceTimersByTime(100);
    expect(document.activeElement).toBe(t);
    vi.useRealTimers();
  });
});

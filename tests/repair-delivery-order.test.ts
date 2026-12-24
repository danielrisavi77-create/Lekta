// @vitest-environment node
/**
 * UGOVOR ISPORUKE: ponovna analiza se izvodi PRIJE nego sto sucelje preporuci preuzimanje.
 *
 * Do 2026-08-16 vrijedilo je obrnuto ("ponovna analiza nikad ne smije sprijeciti isporuku"):
 * lokalni panel je popravljeni dokument preuzimao AUTOMATSKI odmah po popravku, a ponovna analiza
 * je stizala poslije, kao dopuna. Vrata integriteta (package-integrity) hvataju POKVAREN paket, ali
 * ne i SEMANTICKU regresiju - popravak koji je tehnicki ispravan, a srusi provjeru koja je prije
 * prolazila. Takav dokument je zavrsavao u Preuzimanjima prije nego bi upozorenje uopce stiglo.
 *
 * Ovi testovi cuvaju novi ugovor na razini izvornog koda panela, jer je stvarni tok vezan uz DOM
 * i mrezu (puni end-to-end pokriva UX suite). Namjerno se provjerava REDOSLIJED i odsutnost
 * automatskog preuzimanja, ne izgled.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { detectPassRegressions, dropStaleFieldRegressions } from '../src/analysis/repair-regression';
import type { Check } from '../src/scoring/checks';
import { SERVER_DELIVERY_PENDING_HTML } from '../src/ui/server-repair-delivery';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PANEL = readFileSync(join(root, 'src/ui/repair-panel.ts'), 'utf8');
const APP = readFileSync(join(root, 'src/ui/app.ts'), 'utf8');

function chk(id: string, title: string, status: string): Check {
  return { id, category: 'formatting', title, status, earned: status === 'pass' ? 6 : 0, max: 6, detail: '', issue: null, scored: true };
}

describe('lokalni panel: re-check prije isporuke', () => {
  it('popravak vise ne pokrece automatsko preuzimanje odmah po applyFixers', () => {
    // Regresija koju ovo cuva: `triggerDownload(result.docxBytes, ...)` neposredno nakon
    // renderSummary, dakle prije ijedne ponovne provjere.
    expect(PANEL).not.toMatch(/renderSummary\([^)]*\);\s*\n\s*triggerDownload\(/);
  });

  it('ponovna analiza se ceka, pa tek onda ide isporuka', () => {
    // Namjerno NE pina broj argumenata: ugovor je "await, pa tek onda isporuka", a ne potpis.
    // Dok je stajalo doslovno `..., ctx)`, dodavanje cetvrtog argumenta (odabrane stavke, za
    // izracun ishoda) rusilo je gate iako se redoslijed nije ni takao - isti obrazac zbog kojeg
    // je vec jednom skinut gate koji je pinao KOJI je nalaz prvi.
    const recheckAt = PANEL.search(/await renderRecheck\(summary, repairedBytes, ctx[,)]/);
    const deliveryAt = PANEL.search(/renderDelivery\(summary, repairedBytes, verdict, ctx[,)]/);
    expect(recheckAt, 'renderRecheck mora postojati u toku popravka').toBeGreaterThan(-1);
    expect(deliveryAt, 'renderDelivery mora postojati u toku popravka').toBeGreaterThan(-1);
    expect(deliveryAt).toBeGreaterThan(recheckAt);
  });

  it('verdikt ponovne analize odlucuje sto je GLAVNA ponuda', () => {
    expect(PANEL).toContain("primary.textContent = 'Preuzmi izvorni dokument'");
    expect(PANEL).toContain("secondary.textContent = 'Ipak preuzmi popravljeni'");
    expect(PANEL).toContain("primary.textContent = 'Preuzmi popravljeni dokument'");
  });

  it('pad ponovne analize NE zarobljava dokument (isporuka uz napomenu)', () => {
    expect(PANEL).toContain('unavailable: true');
    expect(PANEL).toMatch(/Provjeru popravljenog dokumenta nije bilo moguće izvesti/);
  });
});

describe('serverski put: isporuka tek nakon provjere regresija', () => {
  // Izvrsni dokaz izgleda isporuke je tests/server-repair-delivery.test.ts; ovdje se cuva samo
  // REDOSLIJED u toku panela, jer je vezan uz DOM, mrezu i ponovnu analizu.
  it('gumb za preuzimanje popravljenog nastaje tek NAKON detectPassRegressions', () => {
    const regressionAt = APP.search(/detectPassRegressions\(r\.checks,res\.checks\)/);
    const deliveryAt = APP.search(/renderServerRepairDelivery\(summary,verdict,/);
    expect(regressionAt, 'provjera regresija mora postojati u serverskom toku').toBeGreaterThan(-1);
    expect(deliveryAt, 'isporuka mora postojati u serverskom toku').toBeGreaterThan(-1);
    expect(deliveryAt).toBeGreaterThan(regressionAt);
  });

  it('prvi sazetak ne nosi gumb za preuzimanje, nego mjesto koje isporuka kasnije popuni', () => {
    expect(APP).toMatch(/Popravljeno na serveru[^\n]*\$\{RP\.SERVER_DELIVERY_PENDING_HTML\}/);
    expect(SERVER_DELIVERY_PENDING_HTML).toContain('data-repair-delivery');
    expect(SERVER_DELIVERY_PENDING_HTML).not.toContain('data-repair-download');
  });

  it('pad ponovne analize ne tvrdi da je dokument preuzet', () => {
    expect(APP).not.toContain('Popravljeni dokument je preuzet.');
    expect(APP).toContain("class=\"btn btn-primary\" data-repair-original");
  });

  it('Z36 krug 4: regresije prolaze kroz isto izdvajanje predloska kao lokalni panel', () => {
    // Isti izracun (splitTemplateFillRegressions) i na serverskom putu, inace bi se panel i app razisli:
    // jedan bi za predlozak istog popravka preporucio izvornik, a drugi ne.
    // Spajanje s masterom (T72 isporuka nakon provjere): bez obje analize regresije su null (NE ZNAM), ne prazan popis.
    expect(APP).toContain('const fillSplit=(r.checks&&res.checks)?RP.splitTemplateFillRegressions(RP.dropStaleFieldRegressions(RP.detectPassRegressions(r.checks,res.checks),res),res.checks):null;');
    expect(APP).toContain('const regressions=fillSplit?fillSplit.regressions:null;');
    expect(APP).toContain('+outcomeHtml+fillHtml+regressionHtml+');
    expect(PANEL).toContain('const split = splitTemplateFillRegressions(');
  });
});

describe('detectPassRegressions: uparuje po stabilnom ID-u, ne po naslovu', () => {
  it('preimenovan naslov uz isti ID NIJE regresija', () => {
    const before = [chk('format.font.dominant', 'Dominantni font', 'pass')];
    const after = [chk('format.font.dominant', 'Font osnovnog teksta', 'pass')];
    expect(detectPassRegressions(before, after)).toEqual([]);
  });

  it('stvaran pad iz pass u fail je regresija', () => {
    const before = [chk('format.font.dominant', 'Dominantni font', 'pass')];
    const after = [chk('format.font.dominant', 'Dominantni font', 'fail')];
    expect(detectPassRegressions(before, after)).toHaveLength(1);
  });

  it('nestala provjera se racuna kao regresija', () => {
    const before = [chk('format.font.dominant', 'Dominantni font', 'pass')];
    expect(detectPassRegressions(before, [])).toHaveLength(1);
  });
});

/**
 * USTAJALO POLJE NIJE STETA.
 *
 * Kad popravak DODA naslov, `toc.coverage` usporedi nove naslove sa STARIM pohranjenim tekstom
 * sadrzaja i prijavi pad, iako je sadrzaj zivo Word polje koje se regenerira pri otvaranju.
 * Izmjereno 2026-08-23 na stvarnom radu (`corpus-0084`): 3/3 -> 1/3, naslova 42 -> 45, stavki
 * sadrzaja 41 -> 41, uz 49 polja oznacenih `w:dirty`. Bez ovoga sucelje demotira ISPRAVNO
 * popravljen dokument i korisniku preporuci losiji original.
 */
describe('dropStaleFieldRegressions', () => {
  const reg = (id: string) => ({ id, title: id, lostPoints: 2 });
  const withTocField = (dirty: boolean) => ({
    details: { fieldIntegrity: { fields: [{ kind: 'toc', dirty, status: dirty ? 'stale' : 'ok' }] } },
  });

  it('izbacuje toc.coverage kad je TOC polje zivo I oznaceno za osvjezavanje', () => {
    const out = dropStaleFieldRegressions([reg('toc.coverage')], withTocField(true));
    expect(out).toEqual([]);
  });

  it('NEGATIVNA KONTROLA: bez oznake za osvjezavanje pad OSTAJE (Word ne osvjezava sam)', () => {
    const out = dropStaleFieldRegressions([reg('toc.coverage')], withTocField(false));
    expect(out).toHaveLength(1);
  });

  it('NEGATIVNA KONTROLA: prava regresija prolazi nedirnuta i kad je polje ustajalo', () => {
    const out = dropStaleFieldRegressions([reg('format.font.dominant'), reg('toc.coverage')], withTocField(true));
    expect(out.map((r) => r.id)).toEqual(['format.font.dominant']);
  });

  it('NEGATIVNA KONTROLA: dokument bez TOC polja zadrzava sve regresije', () => {
    const out = dropStaleFieldRegressions([reg('toc.coverage')], { details: { fieldIntegrity: { fields: [] } } });
    expect(out).toHaveLength(1);
  });

  it('snimka bodova smije predati gotovu zastavicu (lokalni panel nema details)', () => {
    expect(dropStaleFieldRegressions([reg('toc.coverage')], { tocFieldWillRefresh: true })).toEqual([]);
    expect(dropStaleFieldRegressions([reg('toc.coverage')], { tocFieldWillRefresh: false })).toHaveLength(1);
  });
});

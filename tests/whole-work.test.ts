// @vitest-environment node
/**
 * L10: put provjera cjeline rada od .docx-a do zapisa koji student vidi. Mjera nad skupom je u
 * whole-work-corpus.test.ts; ovdje su mjesto nalaza, bodovi, iskljucivanje i trajanje. Radovi su izmisljeni.
 */
import { describe, expect, it } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { checkAnnouncements, checkElements, coreDocFromParagraphs, runCore } from '../src/core/index.ts';
import { buildVisualResultModel } from '../src/ui/results/visual-result-model';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';
import { superlinear } from './helpers/growth';
import { odlomci, rad, tijelo } from './fixtures/cjelina/rad';

const STYLES = '<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
  + '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>';
const RAD = [
  'Tablica s podacima o autoru',
  ...rad('Rad ima šest poglavlja. U šestom poglavlju iznosi se rasprava.', ['1. Uvod', '2. Pregled propisa', '3. Istraživanje', '4. Zaključak']).slice(0, -1),
  tijelo, tijelo, 'Tablica 1. Dob ispitanika', '| 18 do 25', tijelo, tijelo, tijelo,
];
const spec = (retci: readonly string[]): ParaSpec[] => retci.map((r): ParaSpec =>
  r.startsWith('# ') ? { text: r.slice(2), styleId: 'Heading1' }
    : r.startsWith('| ') ? { text: '', raw: `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>${r.slice(2)}</w:t></w:r></w:p></w:tc></w:tr></w:tbl>` } : { text: r });
const analiza = async (retci: readonly string[], settings = {}): Promise<any> =>
  analyzeFixture(buildDocxFile({ stylesXml: STYLES, paragraphs: spec(retci) } as never, 'izmisljen.docx'), { settings });
const nalaz = (r: any) => r.issues.filter((i: any) => i.title.includes('najave poglavlja'));
const bezSpomena = (r: any) => r.details.submissionLint.findings.filter((f: any) => f.kind === 'element-bez-reference-u-tekstu');

describe('najave i spomen kroz analyzeDocx', () => {
  it('nalaz je u popisu nalaza, s odlomkom najave, i ne mijenja ocjenu', async () => {
    const on = await analiza(RAD);
    const off = await analiza(RAD, { announcementCheck: false, unreferencedCheck: false });
    const check = on.checks.find((c: any) => c.id === 'structure.announcements');
    expect(check).toMatchObject({ title: 'Najave u uvodu', status: 'informational', earned: 0, max: 0, scored: false });
    expect(nalaz(on)).toHaveLength(1);
    expect(nalaz(on)[0].paragraphs).toEqual([3]);
    expect(on.preview.paragraphs.find((x: any) => x.index === 3).text).toContain('U šestom poglavlju');
    expect(nalaz(on)[0].detail).toBe('Uvod navodi da rad ima 6 poglavlja, a u radu ih je prepoznato 4, računajući i uvod. '
      + 'Uvod najavljuje 6. poglavlje, a u radu je prepoznato 4 poglavlja, računajući i uvod. Provjerite najavu (odlomak 3) ili naslove poglavlja.');
    expect(bezSpomena(on)).toHaveLength(1);
    expect(on.preview.paragraphs.find((x: any) => x.index === bezSpomena(on)[0].paragraphIndex).text).toBe('Tablica 1. Dob ispitanika');
    expect(on.details.submissionLint.summary.byKind['element-bez-reference-u-tekstu']).toBe(1);

    // Isti model iz kojeg sucelje crta nalaze: zapis je nalaz o radu, ne ogranicenje alata.
    const vidljivo = buildVisualResultModel(on).findings.document.filter((f) => f.title.includes('najave poglavlja'));
    expect(vidljivo.map((f) => [f.kind, f.severity, f.scope])).toEqual([['document', 'info', { kind: 'anchor', paragraphIndex: 3 }]]);

    expect(nalaz(off)).toEqual([]);
    expect(bezSpomena(off)).toEqual([]);
    expect([on.score, on.categories]).toEqual([off.score, off.categories]);
    expect(on.checks.filter((c: any) => c.id !== 'structure.announcements')).toEqual(off.checks);
  });

  it('ispravan rad ne dobiva zapis provjere', async () => {
    const r = await analiza(['Naslov rada', ...rad('Rad ima četiri poglavlja. Dob je u tablici 1.', ['1. Uvod', '2. Propisi', '3. Praksa', '4. Zaključak']), 'Tablica 1. Dob', '| 18']);
    expect(r.checks.some((c: any) => c.id === 'structure.announcements')).toBe(false);
    expect(bezSpomena(r)).toEqual([]);
  });

  it('spomen samo u fusnoti je spomen', async () => {
    const paragraphs = [...spec([...RAD.slice(1)]), { text: '', raw: '<w:p><w:r><w:t>Tekst</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>' }];
    const r: any = await analyzeFixture(buildDocxFile({ stylesXml: STYLES, paragraphs, footnotes: ['Vidi tablicu 1.'] } as never, 'izmisljen.docx'));
    expect(bezSpomena(r)).toEqual([]);
  });
});

describe('jezgra', () => {
  it('iskljucivanje u runCore', () => {
    const doc = coreDocFromParagraphs(odlomci(RAD));
    const ids = (rules: object) => runCore(doc, { wordMin: null, wordMax: null, requiredSections: [], ...rules }).findings.map((f) => f.id);
    expect(ids({})).toEqual(expect.arrayContaining(['announced-missing', 'announced-count', 'caption-unreferenced']));
    const off = ids({ announcements: false, unreferencedElements: false });
    expect(off.filter((id) => id.startsWith('announced') || id === 'caption-unreferenced')).toEqual([]);
  });

  it('trajanje raste linearno i na zlonamjernom tekstu', () => {
    const oblici = ['.', ' ', 'tablica ', 'slika 1-', '1.', 'poglavlje ', 'prvi i ', 'drugom i trećem poglavlju ', '(', 'I', 'u nastavk', 'u petom poglavlju ', 'rad ima pet poglavlja ', 'ima pet poglavlja opisuje ', 'tablica 1 i '];
    for (const o of oblici) {
      const mjeri = (n: number) => {
        const doc = coreDocFromParagraphs(odlomci([...rad(o.repeat(n), ['1. Uvod', '2. A', '3. Zaključak']), 'Tablica 1. A' + o.repeat(n), o.repeat(n)]));
        const t = performance.now();
        checkAnnouncements(doc);
        checkElements(doc);
        return performance.now() - t;
      };
      expect(superlinear(mjeri, 20_000), o).toBeNull();
    }
  }, 120_000);

  it('negativna kontrola: kvadratni rast mjera prijavljuje', () => {
    const kvadratni = (n: number) => {
      const t = performance.now();
      let zbroj = 0;
      for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) zbroj += (i ^ j) & 1;
      expect(zbroj).toBeGreaterThan(0);
      return performance.now() - t;
    };
    expect(superlinear(kvadratni, 8_000)).not.toBeNull();
  });
});

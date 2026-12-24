// @vitest-environment node
/**
 * L10: put provjera cjeline rada od .docx-a do zapisa koji student vidi. Mjera nad skupom je u
 * whole-work-corpus.test.ts; ovdje su mjesto nalaza, bodovi, iskljucivanje i trajanje. Radovi su izmisljeni.
 */
import { describe, expect, it } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { checkAnnouncements, coreDocFromParagraphs, runCore } from '../src/core/index.ts';
import { buildVisualResultModel } from '../src/ui/results/visual-result-model';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';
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

describe('najave kroz analyzeDocx', () => {
  it('nalaz je u popisu nalaza, s odlomkom najave, i ne mijenja ocjenu', async () => {
    const on = await analiza(RAD);
    const off = await analiza(RAD, { announcementCheck: false });
    const check = on.checks.find((c: any) => c.id === 'structure.announcements');
    expect(check).toMatchObject({ title: 'Najave u uvodu', status: 'informational', earned: 0, max: 0, scored: false });
    expect(nalaz(on)).toHaveLength(1);
    expect(nalaz(on)[0].paragraphs).toEqual([3]);
    expect(on.preview.paragraphs.find((x: any) => x.index === 3).text).toContain('U šestom poglavlju');
    expect(nalaz(on)[0].detail).toBe('Uvod navodi da rad ima 6 poglavlja, a u radu ih je prepoznato 4, računajući i uvod. '
      + 'Uvod najavljuje 6. poglavlje, a u radu je prepoznato 4 poglavlja, računajući i uvod. Provjerite najavu (odlomak 3) ili naslove poglavlja.');

    // Isti model iz kojeg sucelje crta nalaze: zapis je nalaz o radu, ne ogranicenje alata.
    const vidljivo = buildVisualResultModel(on).findings.document.filter((f) => f.title.includes('najave poglavlja'));
    expect(vidljivo.map((f) => [f.kind, f.severity, f.scope])).toEqual([['document', 'info', { kind: 'anchor', paragraphIndex: 3 }]]);

    expect(nalaz(off)).toEqual([]);
    expect([on.score, on.categories]).toEqual([off.score, off.categories]);
    expect(on.checks.filter((c: any) => c.id !== 'structure.announcements')).toEqual(off.checks);
  });

  it('ispravan rad ne dobiva zapis provjere', async () => {
    const r = await analiza(['Naslov rada', ...rad('Rad ima četiri poglavlja. Dob je u tablici 1.', ['1. Uvod', '2. Propisi', '3. Praksa', '4. Zaključak']), 'Tablica 1. Dob', '| 18']);
    expect(r.checks.some((c: any) => c.id === 'structure.announcements')).toBe(false);
  });
});

describe('jezgra', () => {
  it('iskljucivanje u runCore', () => {
    const doc = coreDocFromParagraphs(odlomci(RAD));
    const ids = (rules: object) => runCore(doc, { wordMin: null, wordMax: null, requiredSections: [], ...rules }).findings.map((f) => f.id);
    expect(ids({})).toEqual(expect.arrayContaining(['announced-missing', 'announced-count']));
    const off = ids({ announcements: false });
    expect(off.filter((id) => id.startsWith('announced'))).toEqual([]);
  });

  it('trajanje raste linearno i na zlonamjernom tekstu', () => {
    const oblici = ['.', ' ', 'tablica ', 'slika 1-', '1.', 'poglavlje ', 'prvi i ', 'drugom i trećem poglavlju ', '(', 'I', 'u nastavk', 'u petom poglavlju ', 'rad ima pet poglavlja ', 'ima pet poglavlja opisuje ', 'tablica 1 i '];
    for (const o of oblici) {
      const mjeri = (n: number) => {
        const doc = coreDocFromParagraphs(odlomci([...rad(o.repeat(n), ['1. Uvod', '2. A', '3. Zaključak']), 'Tablica 1. A' + o.repeat(n), o.repeat(n)]));
        const t = performance.now();
        checkAnnouncements(doc);
        return performance.now() - t;
      };
      mjeri(5_000);
      // Kvadratni put bi na 200.000 ponavljanja trajao minutama.
      expect(mjeri(200_000), o).toBeLessThan(5_000);
    }
  }, 120_000);
});

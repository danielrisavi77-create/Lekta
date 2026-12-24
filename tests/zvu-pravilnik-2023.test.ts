// @vitest-environment node
/**
 * ZVU (danas Fakultet zdravstvenih studija): Pravilnik od 29. 3. 2023., čl. 4. Izmišljeni radovi,
 * ne studentski. Bodovano: font (jedan od tri), veličina 12, prored 1,5, margine 2,5 cm.
 * "U pravilu" (opseg) i odjeljak "Preporuke" (poravnanje, brojevi stranica) ne smiju nositi bodove.
 */
import { describe, expect, it } from 'vitest';
import { analyzeFixture } from '../src/analysis/golden-entry';
import { buildDocxFile, type ParaSpec } from './helpers/docx-builder';

type Oblik = { font?: string; sizePt?: number; spacingLine?: number; margina?: number; jc?: string };
const check = (r: any, title: string) => r.checks.find((c: any) => c.title === title);

async function analiza(profileId: string, o: Oblik = {}) {
  const stil = { font: o.font ?? 'Arial', sizePt: o.sizePt ?? 12 };
  const tijelo: ParaSpec = { text: 'Ovo je izmišljena rečenica o skrbi za bolesnika u izmišljenoj ustanovi. '.repeat(6), ...stil, jc: o.jc ?? 'both', spacingLine: o.spacingLine ?? 360 };
  const naslov = (text: string): ParaSpec => ({ text, ...stil, styleId: 'Heading1' });
  const m = o.margina ?? 2.5;
  return analyzeFixture(buildDocxFile({
    paragraphs: [naslov('1. Uvod'), ...Array(12).fill(tijelo), naslov('2. Zaključak'), ...Array(4).fill(tijelo)],
    marginsCm: { top: m, right: m, bottom: m, left: m },
  }, 'izmisljeno.docx'), { profileId }) as Promise<any>;
}

describe.each(['zvu-zavrsni', 'zvu-specijalisticki'])('Pravilnik ZVU 2023: %s', (id) => {
  it.each(['Arial', 'Times New Roman', 'Calibri'])('sukladan rad u fontu %s dobiva sve bodove oblikovanja', async (font) => {
    const r = await analiza(id, { font });
    for (const t of ['Dominantni font', 'Veličina osnovnog teksta', 'Prored osnovnog teksta', 'Margine dokumenta']) {
      const c = check(r, t);
      expect(c.max, t).toBeGreaterThan(0);
      expect(c.earned, t).toBe(c.max);
    }
  });

  it.each<[string, Oblik]>([
    ['Dominantni font', { font: 'Verdana' }],
    ['Veličina osnovnog teksta', { sizePt: 11 }],
    ['Prored osnovnog teksta', { spacingLine: 240 }],
    ['Margine dokumenta', { margina: 2 }],
  ])('%s: odstupanje gubi bodove', async (naslov, oblik) => {
    const c = check(await analiza(id, oblik), naslov);
    expect(c.earned).toBeLessThan(c.max);
  });

  it('opseg, poravnanje i brojevi stranica su savjet bez bodova', async () => {
    const r = await analiza(id, { jc: 'left' });
    expect(check(r, 'Poravnanje osnovnog teksta').max).toBe(0);
    expect(check(r, 'Opseg u stranicama').max).toBe(0);
    expect(check(r, 'Brojevi stranica')?.max ?? 0).toBe(0);
  });
});

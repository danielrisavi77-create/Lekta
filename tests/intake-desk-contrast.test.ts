// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * KONTRAST PROZIRNIH KONTEJNERA NA ULAZU (PR #410, review).
 * `.intake-deadline` i `.intake-pribor` nemaju papir, pa tekst sjedi na STOLU (`--desk`). U zadanoj
 * tamnoj temi `--paper-ink` (#26221B) na `--desk` (#191512) daje oko 1,15:1. Vrijednosti se citaju iz
 * design-system.css i intake.css, ne prepisuju.
 */
const ROOT = resolve(__dirname, '..');
const DS = readFileSync(resolve(ROOT, 'src/shared/design-system.css'), 'utf8').replace(/\r/g, '');
const CSS = readFileSync(resolve(ROOT, 'src/routes/intake/intake.css'), 'utf8').replace(/\r/g, '');
const AA = 4.5;
type Rgb = [number, number, number];

function tok(name: string): string {
  const m = DS.match(new RegExp(`--${name}\\s*:\\s*([^;]+);`));
  expect(m, `--${name}`).toBeTruthy();
  return m![1].trim();
}
function parse(v: string, base: Rgb): Rgb {
  const h = v.match(/^#([0-9a-f]{6})$/i);
  if (h) return [0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16)) as Rgb;
  const r = v.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/);
  expect(r, v).toBeTruthy();
  const a = Number(r![4]);
  return [1, 2, 3].map((i, k) => Math.round(a * Number(r![i]) + (1 - a) * base[k])) as Rgb;
}
const ch = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]: Rgb) => 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
const ratio = (a: Rgb, b: Rgb) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

const desk = parse(tok('desk'), [0, 0, 0]);

describe('ulaz: tekst na prozirnim kontejnerima', () => {
  it('desk tokeni prolaze AA na stolu', () => {
    expect(ratio(parse(tok('desk-ink'), desk), desk)).toBeGreaterThanOrEqual(AA);
    expect(ratio(parse(tok('desk-muted'), desk), desk)).toBeGreaterThanOrEqual(AA);
  });
  it('NEGATIVNA KONTROLA: paper-ink na stolu pada ispod AA (to je bio kvar)', () => {
    expect(ratio(parse(tok('paper-ink'), desk), desk)).toBeLessThan(AA);
  });
  it('izlozeni elementi koriste desk tokene, ne paper', () => {
    const sel = ['.intake-deadline .intake-rok-sazetak', '.intake-pribor .intake-fakultet', '.intake-pribor .intake-promijeni', '.intake-deadline .intake-rok-ukloni', '.intake-pribor .intake-napomena'];
    for (const s of sel) {
      const blok = CSS.split('}').find((b) => b.split('{')[0].split(',').map((x) => x.trim()).includes(s));
      expect(blok, s).toBeTruthy();
      expect(blok, s).toMatch(/color:var\(--desk-(ink|muted)\)/);
      expect(blok, s).not.toMatch(/(^|[^-])color:var\(--paper/);
    }
    expect(CSS).toMatch(/\.intake-deadline,\.intake-pribor\{color:var\(--desk-ink\)\}/);
  });
});

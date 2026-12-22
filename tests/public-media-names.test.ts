/**
 * MEDIJI U public/assets IMAJU IME KOJE SE MIJENJA SA SADRZAJEM.
 *
 * `/assets/*` se posluzuje uz `immutable` i godinu dana (public/_headers). Vite svojim datotekama daje
 * hash, a rucno dodani mediji ga nemaju: zamijenjena slika pod istim imenom kod povratnika ostane
 * stara godinu dana. Nova datoteka zato nosi prvih osam znakova sha256 u imenu; zateceni video je
 * prikovan na sadrzaj, pa ga izmjena obara i trazi novo ime.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const DIR = resolve(ROOT, 'public', 'assets');

/** Zatecena imena bez sazetka. Popis se smije samo smanjivati. */
const PRIKOVANO: Record<string, string> = {
  'demo-1080.mp4': '8cf12224', 'demo-1080.webm': 'eb1bbf76',
  'demo-1440.mp4': 'aafa2e6c', 'demo-1440.webm': '068f69a9',
  'demo-720.mp4': 'cf1b3b03', 'demo-720.webm': '494ad909',
  'promo-1080.mp4': 'f23c4886', 'promo-1080.webm': '4b052272',
  'promo-720.mp4': 'fa8c4bb3', 'promo-720.webm': '2e8108b6',
};

const sazetak = (b: Buffer): string => createHash('sha256').update(b).digest('hex').slice(0, 8);

function problem(ime: string, sadrzaj: Buffer): string | null {
  const h = sazetak(sadrzaj);
  if (PRIKOVANO[ime]) return PRIKOVANO[ime] === h ? null : `${ime}: sadrzaj je promijenjen, treba novo ime sa sazetkom ${h}`;
  return ime.includes(`-${h}.`) ? null : `${ime}: ime ne nosi sazetak ${h}`;
}

describe('imena medija uz immutable cache', () => {
  it('svaka datoteka ima ime vezano uz sadrzaj', () => {
    const imena = readdirSync(DIR);
    expect(imena.length).toBeGreaterThan(0);
    expect(imena.map((i) => problem(i, readFileSync(resolve(DIR, i)))).filter(Boolean)).toEqual([]);
  });

  it('NEGATIVNA KONTROLA: stalno ime i zamijenjen sadrzaj padaju', () => {
    expect(problem('demo-poster.jpg', Buffer.from('a'))).toContain('ne nosi sazetak');
    expect(problem('demo-720.mp4', Buffer.from('a'))).toContain('sadrzaj je promijenjen');
  });

  it('stranice upucuju na postojece postere, u WebP-u ispod 45 kB', () => {
    for (const p of ['index.html', 'saznaj-vise/index.html', 'scripts/generate-faculty-pages.mjs']) {
      const poster = readFileSync(resolve(ROOT, p), 'utf8').match(/\/assets\/((?:demo|promo)-poster[^"'`]*)/)?.[1];
      expect(poster, p).toMatch(/\.webp$/);
      expect(statSync(resolve(DIR, poster ?? '')).size, p).toBeLessThan(45_000);
    }
  });
});

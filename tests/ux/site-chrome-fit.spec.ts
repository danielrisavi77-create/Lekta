import { expect, test } from '@playwright/test';

/**
 * TRAKA STANE NA SVAKOJ USKOJ SIRINI (revizija D-02, Codex na PR-u 395).
 *
 * Kvar je bio u intervalu, ne na tocki: prag uskog oblika bio je 340 px, a puna marketinska traka
 * treba 372 px, pa se rijec "Lekta" na 341 do 355 px preklapala s pecatom, a provjere na 320 i
 * 390 px to nisu vidjele. Zato se mjeri SVAKA sirina od 320 do 480 px (ondje zive svi pragovi
 * trake: 353, 367 i 374 px), a iznad toga do 819 px svakih 7 px i sam 819.
 *
 * Mjera je stvarna geometrija: desni rub sadrzaja logotipa (znak i rijec, ne okvir stupca, koji se
 * stisne dok sadrzaj prelazi preko) prema lijevom rubu prve vidljive kontrole desne skupine. Razmak
 * mora biti barem razmak stupaca trake (`column-gap`, 16 px), dakle logo se nigdje ne stisce.
 * Uz to: nema vodoravnog skrola i desna skupina ne izlazi iz zaslona.
 */
const RUTE = [
  ['ulaz', '/'],
  ['alati', '/alati.html'],
  ['citat', '/citat.html'],
  ['saznaj-vise', '/saznaj-vise/'],
  ['moji-radovi', '/moji-radovi/'],
  ['usporedba', '/landing_usporedba.html'],
  ['rad', '/rad/'],
] as const;

const SIRINE = [
  ...Array.from({ length: 161 }, (_, i) => 320 + i),
  ...Array.from({ length: 48 }, (_, i) => 487 + i * 7),
  819,
];

for (const [ime, put] of RUTE) {
  test(`${ime}: logo i desna skupina se ne preklapaju ni na jednoj sirini od 320 do 819 px`, async ({ page }) => {
    await page.setViewportSize({ width: 480, height: 800 });
    await page.goto(put);
    await expect(page.locator('header.site-chrome')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    const problemi: string[] = [];
    let izmjereno = 0;
    for (const w of SIRINE) {
      await page.setViewportSize({ width: w, height: 800 });
      const m = await page.evaluate(() => {
        const logo = document.querySelector('.site-chrome__logo');
        const bar = document.querySelector('.site-chrome__bar');
        if (!logo || !bar) return null;
        const vidljivi = (els: Element[]) => els.filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 2 && r.height > 2;
        });
        const sadrzaj = vidljivi([logo, ...logo.querySelectorAll('*')]);
        const desno = vidljivi([...document.querySelectorAll('.site-chrome__right > *')]);
        if (!sadrzaj.length || !desno.length) return null;
        const logoDesno = Math.max(...sadrzaj.map((e) => e.getBoundingClientRect().right));
        const prvaKontrola = Math.min(...desno.map((e) => e.getBoundingClientRect().left));
        const desniRub = Math.max(...desno.map((e) => e.getBoundingClientRect().right));
        const gap = Number.parseFloat(getComputedStyle(bar).columnGap) || 0;
        return { razmak: prvaKontrola - logoDesno, gap, desniRub, scrollW: document.documentElement.scrollWidth };
      });
      if (!m) { problemi.push(`${w} px: traka nema logo ili desnu skupinu`); continue; }
      izmjereno++;
      if (m.razmak < m.gap - 0.5) problemi.push(`${w} px: razmak logo-kontrole ${m.razmak.toFixed(1)} px, treba ${m.gap} px`);
      if (m.desniRub > w + 0.5) problemi.push(`${w} px: desna skupina izlazi iz zaslona (${m.desniRub.toFixed(1)})`);
      if (m.scrollW > w) problemi.push(`${w} px: vodoravni skrol (${m.scrollW})`);
    }
    // SENTINEL: bez ijedne izmjerene sirine prazan popis problema ne bi znacio nista.
    expect(izmjereno, 'sentinel: nijedna sirina nije izmjerena').toBe(SIRINE.length);
    expect(problemi).toEqual([]);
  });
}

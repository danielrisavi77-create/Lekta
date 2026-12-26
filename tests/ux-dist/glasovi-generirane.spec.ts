import { expect, test } from '@playwright/test';
import { nalazi, odbijAnalitiku } from '../ux/glasovi-mjera';

/**
 * GENERIRANE javne stranice govore istim glasovima kao ostatak proizvoda. Pragovi su u `glasovi-mjera`.
 * Mjeri se nad `dist/` jer te stranice ne postoje na dev posluzitelju, i samo ondje se vidi je li
 * `/stranice-fontovi.css` stvarno zapisan i povezan. Po jedna stranica za svaki generator i predlozak.
 */
const STRANICE = [
  '/fpzg/diplomski-rad/', '/fakulteti/', '/pokrivenost.html', '/privatnost.html', '/uvjeti-koristenja.html',
  '/alati/brojac-kartica.html', '/alati/citati/', '/alati/citati/agr.html',
  '/alati/naslovnica/', '/alati/naslovnica/agr-diplomski.html', '/usporedba/scribbr/', '/404.html',
];

for (const put of STRANICE) {
  test(`generirana stranica ${put}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const odgovor = await page.goto(put);
    expect(odgovor?.ok(), `${put} se ne posluzuje`).toBe(true);
    await odbijAnalitiku(page);
    // List naslovnice je crtez predanog dokumenta u fontu koji propisuje fakultet, kao i Georgia u `nalazi`.
    const jeDokument = (n: string): boolean => n.includes(': div.tp-line.');
    expect((await nalazi(page, put)).filter((n) => !jeDokument(n))).toEqual([]);
    // Ime u stilu nije dokaz: `document.fonts.check` je istinit i kad font uopce nije deklariran.
    const ucitani = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')));
    expect(ucitani).toEqual(expect.arrayContaining(['Geist', 'Instrument Serif']));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'vodoravni pomak').toBe(true);
  });
}

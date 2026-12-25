import { expect, test } from '@playwright/test';
import { nalazi, odbijAnalitiku } from './glasovi-mjera';

/**
 * ČITLJIVOST GLASOVA na mobitelu (odluka 24. 12. 2026, dopuna F19 "z7:a").
 *
 *   Instrument Serif  samo naslovi i velike brojke, 20 px i više
 *   Geist             sav ostali tekst sučelja
 *   Geist Mono        samo strojno (kod, naziv datoteke, poravnati brojevi)
 *   Georgia           tekst studentova rada (izuzet iz pragova, to je tuđi dokument)
 *
 * Ovdje su javne stranice; tok rada je u `glasovi-citljivost-rad.spec.ts`.
 * Mjeri se IZRAČUNATI stil svakog vidljivog teksta, ne CSS izvor: kaskada je ono što čitatelj vidi.
 */
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('naslovnica: glasovi i najmanja veličina', async ({ page }) => {
  await page.goto('/');
  await odbijAnalitiku(page);
  expect(await nalazi(page, 'naslovnica')).toEqual([]);
  expect(await page.evaluate(() => document.fonts.check('400 15px "Geist"'))).toBe(true);
});

/** Ostale javne stranice: isti pragovi. */
for (const put of ['/saznaj-vise/', '/alati.html', '/citat.html', '/kartice.html', '/literatura.html', '/izjava.html', '/naslovnica.html', '/moji-radovi/']) {
  test(`javna stranica ${put}`, async ({ page }) => {
    await page.goto(put);
    await odbijAnalitiku(page);
    expect(await nalazi(page, put)).toEqual([]);
  });
}

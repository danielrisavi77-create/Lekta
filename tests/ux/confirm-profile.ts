import { expect, type Page } from '@playwright/test';
import { klikniBezSkrolUtrke } from './stabilan-skrol';

/** Jedina primarna radnja potvrduje prikazani profil i pokrece analizu. */
export async function potvrdiProfil(page: Page, timeout = 30_000, tipkovnica = false): Promise<void> {
  const potvrda = page.locator('#analyzeBtn');
  await expect(potvrda).toBeVisible({ timeout });
  await expect(potvrda).toBeEnabled({ timeout });
  // Neki sintetički dokumenti nemaju studij na naslovnici. Testni korisnik izričito bira
  // svoj studij i potvrđuje eventualan nesklad dviju verzija prije analize.
  const studij = page.locator('#programSelect');
  if (!(await studij.inputValue()) || (await potvrda.textContent())?.includes('Razriješi odabir')) {
    await klikniBezSkrolUtrke(page, potvrda);
    await expect(studij).toBeVisible();
    // Bez prepoznatog fakulteta obrazac ne nudi nijedan kao zadan: testni korisnik bira FPZG.
    const fakultet = page.locator('#unitSelect');
    if (!(await fakultet.inputValue())) {
      await page.locator('#institutionSelect').selectOption('unizg');
      await fakultet.selectOption('fpzg');
    }
    if (!(await studij.inputValue())) {
      const odabir = await studij.locator('option[value]:not([value=""])').evaluateAll((options) => {
        const values = options.map((el) => (el as HTMLOptionElement).value);
        return values.find((v) => v === 'Diplomski studij Politologija') ?? values.find((v) => v.includes('Računarstvo'));
      });
      if (!odabir) throw new Error('Zadaj studij za ovaj sintetički dokument.');
      await studij.selectOption(odabir);
    }
    await page.locator('#profileSheetDone').click();
    await expect(page.locator('#profileSheet')).toBeHidden();
  }
  // Stabilan, stvarni pointer klik: instant scroll + dva kadra bez pomaka.
  // Ceka korisnicki dostupnu metu i NE koristi force ili DOM dispatchEvent.
  if (tipkovnica) await potvrda.press('Enter');
  else await klikniBezSkrolUtrke(page, potvrda);
  await expect(page.locator('#profileSheet')).toBeHidden();
}

import { expect, test, type Page } from '@playwright/test';
import { buildDocx } from '../helpers/docx-builder';
import { cekajApp } from './app-ready';
import { klikniBezSkrolUtrke } from './stabilan-skrol';

/** Sintetički rad; `naslovnica` je jedini izvor po kojem se fakultet može prepoznati. */
function rad(name: string, naslovnica: string[] = []) {
  const tekst = [...naslovnica, ...Array.from({ length: 42 }, (_, i) => `Uzorak za provjeru prikaza dokumenta. Odlomak ${i + 1}.`)];
  return {
    name,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(buildDocx({ paragraphs: tekst.map((text) => ({ text, font: 'Arial', sizePt: 11 })) })),
  };
}

async function ucitaj(page: Page, datoteka: ReturnType<typeof rad>) {
  await page.locator('#fileInput').setInputFiles(datoteka);
  await expect(page.locator('#selectedName')).toHaveText(datoteka.name);
  await expect(page.locator('#analyzeBtn')).toBeEnabled({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Broji stvarna pokretanja analize u radnom procesu, dakle i spekulativna.
  await page.addInitScript(() => {
    const w = window as Window & { pokretanja?: number };
    w.pokretanja = 0;
    const posalji = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (...args: unknown[]) {
      if ((args[0] as { settings?: unknown } | null)?.settings) w.pokretanja = (w.pokretanja ?? 0) + 1;
      return Reflect.apply(posalji, this, args);
    };
  });
});

const pokretanja = (page: Page) => page.evaluate(() => (window as Window & { pokretanja?: number }).pokretanja);

test('neprepoznat fakultet se ne imenuje i analiza čeka odabir', async ({ page }, info) => {
  await page.goto('/rad/');
  await cekajApp(page);
  await page.locator('#analyticsDecline').click({ timeout: 3_000 }).catch(() => {});
  await ucitaj(page, rad('Rad.docx'));

  const kartica = page.locator('#analyzeProfile');
  const gumb = page.locator('#analyzeBtn');
  await expect(kartica).toContainText('Fakultet nije prepoznat');
  await expect(kartica).not.toContainText(/političkih|Harvard|Diplomski rad|tehničke provjere/i);
  await expect(kartica.locator('.profile-status')).toHaveCount(0);
  await expect(gumb).toHaveText('Odaberi fakultet →');
  await page.screenshot({ path: info.outputPath('neprepoznat-fakultet.png') });

  await klikniBezSkrolUtrke(page, gumb);
  const list = page.locator('#profileSheet');
  const fakultet = page.locator('#unitSelect');
  await expect(list).toBeVisible();
  await expect(fakultet).toBeFocused();
  await expect(page.locator('#profileNote')).toContainText('Fakultet još nije odabran');
  await page.screenshot({ path: info.outputPath('list-profila.png') });
  await page.locator('#profileSheetDone').click();
  await expect(list).toBeVisible();
  await expect(fakultet).toBeFocused();

  // Sveučilište bez fakulteta nije dovoljno, a prvi fakultet s popisa se ne podmeće.
  await page.locator('#institutionSelect').selectOption('unist');
  await expect(fakultet).toHaveValue('');
  await page.locator('#profileSheetDone').click();
  await expect(list).toBeVisible();
  // Dulje od odgode spekulativnog pokretanja (450 ms nakon promjene obrasca).
  await page.waitForTimeout(900);
  expect(await pokretanja(page)).toBe(0);

  // Tražilica nudi sve fakultete, i izvan odabranog sveučilišta.
  await fakultet.press('Enter');
  await page.locator('.lek-combo-input').fill('elektrotehnike i racunarstva');
  await page.locator('.lek-combo-input').press('Enter');
  await expect(fakultet).toHaveValue('fer');
  await expect(gumb).toHaveText('Odaberi studij →');
  await page.locator('#programSelect').selectOption({ index: 1 });
  await page.locator('#profileSheetDone').click();
  await expect(list).toBeHidden();
  await expect(kartica.locator('.ap-ustanova')).toHaveText('Fakultet elektrotehnike i računarstva');
  await klikniBezSkrolUtrke(page, gumb);
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 35_000 });
  expect(await pokretanja(page)).toBeGreaterThan(0);
});

async function otvori(page: Page, adresa = '/rad/') {
  await page.goto(adresa);
  await cekajApp(page);
  await page.locator('#analyticsDecline').click({ timeout: 3_000 }).catch(() => {});
}

const FER = ['Sveučilište u Zagrebu', 'Fakultet elektrotehnike i računarstva'];
const NIJE_U_DOKUMENTU = 'Fakultet nije pronađen u dokumentu. Ponuđen je prethodni odabir: ';

test('fakultet iz prethodnog dokumenta je samo prijedlog za novi', async ({ page }) => {
  await otvori(page);
  const kartica = page.locator('#analyzeProfile');
  const gumb = page.locator('#analyzeBtn');
  await ucitaj(page, rad('Prvi.docx'));
  await expect(kartica.locator('.ap-ustanova')).toHaveText('Fakultet nije prepoznat');
  // Prepoznat fakultet bez studija ostaje na postojećem koraku.
  await ucitaj(page, rad('Drugi.docx', FER));
  await expect(kartica.locator('.ap-ustanova')).toHaveText('Fakultet elektrotehnike i računarstva');
  await expect(kartica).not.toContainText('nije pronađen u dokumentu. Ponuđen');
  await expect(gumb).toHaveText('Odaberi studij →');
  await ucitaj(page, rad('Treci.docx'));
  await expect(kartica).toContainText(`${NIJE_U_DOKUMENTU}Fakultet elektrotehnike i računarstva.`);
  await expect(gumb).toHaveText('Odaberi studij →');
});

test('zapamćen profil čeka jedan klik, a nova verzija nakon potvrde ne', async ({ page }, info) => {
  // Stari zadani FPZG je mogao ostati u postavkama i bez ijedne odluke korisnika.
  await page.addInitScript(() => localStorage.setItem('lekta.preferences.v2', JSON.stringify({
    institution: 'unizg', unit: 'fpzg', program: 'Diplomski studij Politologija', workType: 'graduate',
  })));
  await otvori(page);
  await ucitaj(page, rad('Zapamceno.docx', ['Diplomski rad']));
  const kartica = page.locator('#analyzeProfile');
  const gumb = page.locator('#analyzeBtn');
  await expect(kartica).toContainText(`${NIJE_U_DOKUMENTU}Fakultet političkih znanosti.`);
  await expect(kartica).not.toContainText('Vrsta rada nije pronađena');
  await expect(gumb).toHaveText('Potvrdi profil i provjeri →');
  await page.waitForTimeout(900);
  expect(await pokretanja(page)).toBe(0);
  // Promjena vrste rada pokreće odgođenu analizu, ali nije potvrda fakulteta.
  await page.locator('#workType').evaluate((el: HTMLSelectElement) => {
    el.value = 'seminar'; el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(900);
  expect(await pokretanja(page)).toBe(0);
  await expect(gumb).toHaveText('Potvrdi profil i provjeri →');
  await kartica.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('zapamcen-profil.png') });

  await klikniBezSkrolUtrke(page, gumb);
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 35_000 });
  const nakonPotvrde = await pokretanja(page);
  expect(nakonPotvrde).toBe(1);

  await page.locator('#fileInput').setInputFiles(rad('Zapamceno-v2.docx'));
  await expect(page.locator('#selectedName')).toHaveText('Zapamceno-v2.docx');
  await expect(kartica).not.toContainText('nije pronađen');
  await expect.poll(() => pokretanja(page)).toBeGreaterThan(nakonPotvrde ?? 0);
});

test('fakultet bez sveučilišta traži potvrdu pretpostavljenog sveučilišta', async ({ page }, info) => {
  await otvori(page);
  await ucitaj(page, rad('Pretpostavka.docx', ['FILOZOFSKI FAKULTET', 'Diplomski studij Filozofija', 'Diplomski rad']));
  const recenica = 'Sveučilište nije navedeno u dokumentu. Pretpostavljeno je: Sveučilište u Zagrebu.';
  const kartica = page.locator('#analyzeProfile');
  await expect(page.locator('#toastWrap')).toContainText(recenica);
  await expect(kartica).toContainText(recenica);
  await expect(page.locator('#detectBadge')).toContainText(recenica);
  await expect(page.locator('#analyzeBtn')).toHaveText('Potvrdi profil i provjeri →');
  await page.waitForTimeout(900);
  expect(await pokretanja(page)).toBe(0);
  await kartica.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('pretpostavljeno-sveuciliste.png') });
  await klikniBezSkrolUtrke(page, page.locator('#analyzeBtn'));
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 35_000 });
});

test('zadana vrsta rada i stil piše kao pretpostavka, a pročitana vrsta ne', async ({ page }, info) => {
  const naslovnica = ['SVEUČILIŠTE U SPLITU', 'FILOZOFSKI FAKULTET'];
  await otvori(page);
  await ucitaj(page, rad('Bez-vrste.docx', naslovnica));
  await page.locator('#programSelect').evaluate((el: HTMLSelectElement) => {
    el.value = [...el.options].find((o) => o.value)!.value; el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const kartica = page.locator('#analyzeProfile');
  await expect(kartica).toContainText('Vrsta rada nije pronađena u dokumentu. Pretpostavljeno je: ');
  await expect(kartica).toContainText('Pravila profila ne određuju stil citiranja. Pretpostavljeno je: Harvard');
  await expect(kartica.locator('.ap-vrsta')).toContainText('· pretpostavka');
  await expect(page.locator('#analyzeBtn')).toHaveText('Potvrdi profil i provjeri →');
  await kartica.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('pretpostavljena-vrsta-i-stil.png') });

  await ucitaj(page, rad('S-vrstom.docx', [...naslovnica, 'Završni rad']));
  await expect(page.locator('#workType')).toHaveValue('final');
  await expect(kartica).not.toContainText('Vrsta rada nije pronađena');
});

test('poveznica fakulteta vrijedi kao odabir, a zapamćen fakultet kao prijedlog', async ({ page }) => {
  await otvori(page, '/rad/?unit=fer');
  await ucitaj(page, rad('Poveznica.docx'));
  const kartica = page.locator('#analyzeProfile');
  await expect(kartica.locator('.ap-ustanova')).toHaveText('Fakultet elektrotehnike i računarstva');
  await expect(kartica).not.toContainText('prethodni odabir');
  await expect(page.locator('#analyzeBtn')).toHaveText('Odaberi studij →');

  await page.evaluate(() => localStorage.setItem('lekta.preferences.v2', JSON.stringify({ unit: 'efzg' })));
  await otvori(page, '/rad/?work=zavrsni');
  await ucitaj(page, rad('Zapamceno.docx'));
  await expect(page.locator('#unitSelect')).toHaveValue('efzg');
  await expect(kartica).toContainText(NIJE_U_DOKUMENTU);
  await expect(page.locator('#analyzeBtn')).toHaveText('Odaberi studij →');
});

test('gumb "Gotovo" stoji na dnu lista i ne pomice se kad se pojavi kartica profila', async ({ page }) => {
  await page.goto('/rad/');
  await cekajApp(page);
  await ucitaj(page, rad('Rad.docx'));
  await klikniBezSkrolUtrke(page, page.locator('#analyzeBtn'));
  const gumb = page.locator('#profileSheetDone');
  await expect(gumb).toBeVisible();
  // Obavijest o analitici ne smije prekriti radnju lista.
  await expect(page.locator('#consentBanner')).toBeHidden();
  const prije = (await gumb.boundingBox())!;
  await page.locator('#institutionSelect').selectOption('unizg');
  await page.locator('#unitSelect').selectOption('fpzg');
  await page.locator('#programSelect').selectOption('Diplomski studij Politologija');
  await expect(page.locator('#profileNote')).toContainText('Fakultet političkih znanosti');
  const poslije = (await gumb.boundingBox())!;
  expect(Math.abs(poslije.y - prije.y)).toBeLessThanOrEqual(1);
  await gumb.click();
  await expect(page.locator('#profileSheet')).toBeHidden();
  await expect(page.locator('#consentBanner')).toBeVisible();
});

import { expect, test } from '@playwright/test';
import { klikniBezSkrolUtrke } from './stabilan-skrol';

/** Kartica se nacrta iznad gumba bas kad mis stigne, kao na `/rad/` nakon citanja profila. */
test('klik koji promasi pomaknuti gumb ponavlja se na njegovu novom mjestu', async ({ page }) => {
  await page.setContent(`<div id="iznad" style="height:0"></div><button id="gumb" style="height:44px">Provjeri</button>
    <script>
      window.klikovi = [];
      document.addEventListener('mousemove', () => { document.getElementById('iznad').style.height = '200px'; }, { once: true });
      document.addEventListener('click', (e) => window.klikovi.push(e.target.id));
    </script>`);
  await klikniBezSkrolUtrke(page, page.locator('#gumb'));
  // Prvi klik mora promasiti: inace test ne bi mjerio ponavljanje.
  expect(await page.evaluate(() => (window as unknown as { klikovi: string[] }).klikovi)).toEqual(['iznad', 'gumb']);
});

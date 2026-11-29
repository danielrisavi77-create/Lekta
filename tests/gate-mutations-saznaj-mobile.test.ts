// @vitest-environment node
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { measureSaznajMobile } from './helpers/saznaj-mobile';

/**
 * Mutacije gardova UX vala 1 (Codex P1 na #396). Mutant mijenja IZVOR (kopiju CSS-a u privremenom
 * direktoriju), ne ulaz ni predikat. Prvi mutant je upravo onaj koji je stari gard propustao:
 * cijeli mobilni blok zakomentiran, tekst pravila i dalje postoji.
 */
const SRC = resolve(__dirname, '..', 'src', 'shared');
const dirs: string[] = [];
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

async function mutiraj(zamjena: (css: string) => string): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'saznaj-mobile-'));
  dirs.push(dir);
  for (const f of ['design-system.css', 'page-chrome.css', 'page-app.css']) cpSync(join(SRC, f), join(dir, f));
  const p = join(dir, 'page-app.css');
  const prije = readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
  const poslije = zamjena(prije);
  expect(poslije, 'mutant mora promijeniti izvor').not.toBe(prije);
  writeFileSync(p, poslije);
  return measureSaznajMobile(dir);
}

const MOBILE_START = '@media(max-width:600px){\n  .ks-priv-glabel';

describe('mutacije: izvrseni gard stila UX vala 1', () => {
  it('zakomentiran cijeli mobilni blok obara mete, stupac alata i pecat', async () => {
    const p = await mutiraj((css) => {
      const i = css.indexOf(MOBILE_START);
      const j = css.indexOf('\n}\n', i) + 3;
      return css.slice(0, i) + '/*' + css.slice(i, j) + '*/' + css.slice(j);
    });
    expect(p).toEqual(['saznaj-vise@390 .ks-priv-btn height: ispod 44 px','saznaj-vise@390 .ks-ink-btn height: ispod 44 px','saznaj-vise@390 #faq .faq summary height: ispod 44 px','saznaj-vise@390 .ks-alati flexDirection: row','saznaj-vise@390 .ks-priv-glabel top: 22px']);
  }, 120000);

  it('pomaknut prag mobilnog bloka (600 -> 300) obara mjerenje na 390', async () => {
    const p = await mutiraj((css) => css.replace(MOBILE_START, '@media(max-width:300px){\n  .ks-priv-glabel'));
    expect(p).toEqual(['saznaj-vise@390 .ks-priv-btn height: ispod 44 px','saznaj-vise@390 .ks-ink-btn height: ispod 44 px','saznaj-vise@390 #faq .faq summary height: ispod 44 px','saznaj-vise@390 .ks-alati flexDirection: row','saznaj-vise@390 .ks-priv-glabel top: 22px']);
  }, 120000);

  it('prag mobilnog bloka proširen (600 -> 900) obara mjerenje tocno iznad granice (601)', async () => {
    const p = await mutiraj((css) => css.replace(MOBILE_START, '@media(max-width:900px){\n  .ks-priv-glabel'));
    expect(p).toEqual(['saznaj-vise@601 .ks-alati flexDirection: column','saznaj-vise@601 .ks-priv-glabel top: 96px']);
  }, 120000);

  it('meta prebacivaca 43 px umjesto 44 obara mjerenje', async () => {
    const p = await mutiraj((css) => css.replace('  .ks-priv-btn{min-height:44px}', '  .ks-priv-btn{min-height:43px}'));
    expect(p).toEqual(['saznaj-vise@390 .ks-priv-btn height: ispod 44 px']);
  }, 120000);

  it('privola: uklonjena meta 44 px (pravilo @media 720) obara mjerenje na 720', async () => {
    const p = await mutiraj((css) => css.replace('box-shadow:none}.consent-actions .btn{min-height:44px}}', 'box-shadow:none}}'));
    expect(p).toEqual(['rad@720 .consent-banner .consent-actions .btn height: ispod 44 px']);
  }, 120000);

  it('gumb privole opet ispunjen (A-12) obara jednaku tezinu', async () => {
    const p = await mutiraj((css) => css.replace('.consent-banner .consent-actions .btn{background:transparent;', '.consent-banner .consent-actions .btn{background:#26221B;'));
    expect(p).toEqual(['rad@1280 .consent-banner .consent-actions .btn backgroundColor: rgb(38, 34, 27)']);
  }, 120000);
});

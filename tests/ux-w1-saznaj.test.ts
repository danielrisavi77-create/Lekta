// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * UX val 1 (revizija 2026-11): /saznaj-vise/, /moji-radovi/ i banner privole na /rad/.
 * Gard mjeri izvorni CSS i copy, jer ih axe/Playwright na CI-ju ne pokrivaju svi zajedno.
 */
const ROOT = resolve(__dirname, '..');
const rd = (p: string) => readFileSync(resolve(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const CSS = rd('src/shared/page-app.css');
const RAD = rd('rad/index.html');

/** Tijelo prvog pravila cijeli selektor kojeg je tocno `sel` (izvan @media). */
function rule(sel: string): string {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp('(?:^|\\n|\\})' + esc + '\\{([^}]*)\\}').exec(CSS);
  expect(m, 'pravilo ' + sel).not.toBeNull();
  return m![1];
}
const mobileBlock = (): string => {
  const i = CSS.indexOf('@media(max-width:600px){\n  .ks-priv-glabel');
  expect(i, 'mobilni blok UX W1').toBeGreaterThan(-1);
  return CSS.slice(i, CSS.indexOf('\n}\n', i));
};

describe('A-12: banner privole', () => {
  it('copy bez razvojnog zargona, s jasnom tvrdnjom o uredaju', () => {
    const banner = /<div class="consent-banner[\s\S]*?<\/div><\/div>/.exec(RAD)![0];
    expect(banner).not.toMatch(/endpoint/i);
    expect(banner).toContain('Možeš dopustiti anonimnu statistiku korištenja. Rad ostaje na uređaju.');
  });
  it('oba gumba imaju istu tezinu: isti obrub i pozadinu, nijedan ispunjen', () => {
    const m = /\.consent-banner \.consent-actions \.btn\{(background[^}]*)\}/.exec(CSS);
    expect(m, 'pravilo za oba gumba').not.toBeNull();
    expect(m![1]).toContain('background:transparent');
    expect(m![1]).toContain('border:1.5px solid var(--paper-ink)');
  });
});

describe('A-17: zaglavlje /moji-radovi/', () => {
  it('slaze se okomito, opis je najvise 60ch i najmanje 17px', () => {
    const head = /#moji-radovi \.ks-sec-head\{([^}]*)\}/.exec(CSS)![1];
    expect(head).toContain('flex-direction:column');
    expect(head).toContain('align-items:flex-start');
    const sub = /#moji-radovi \.ks-sec-sub\{([^}]*)\}/.exec(CSS)![1];
    expect(sub).toContain('max-width:60ch');
    expect(sub).toMatch(/font-size:(1[6-9]|2\d)px/);
  });
});

describe('B-06: kontrast mjernih oznaka', () => {
  it('.site-stats-note nema opacity', () => {
    expect(rule('.site-stats-note')).not.toContain('opacity');
  });
  it('.ks-video-dots span je svjetlija od .6 i >= 11px', () => {
    const b = rule('.ks-video-dots span');
    const alpha = Number(/rgba\(237,231,220,([.\d]+)\)/.exec(b)![1]);
    expect(alpha).toBeGreaterThanOrEqual(0.6);
    expect(Number(/(\d+(?:\.\d+)?)px/.exec(b)![1])).toBeGreaterThanOrEqual(11);
  });
  it('.ks-koment-code ne koristi golu --red i >= 11px', () => {
    const b = rule('.ks-koment-code');
    expect(b).not.toMatch(/color:var\(--red\)/);
    expect(Number(/(\d+(?:\.\d+)?)px/.exec(b)![1])).toBeGreaterThanOrEqual(11);
  });
});

describe('B-07 i B-08: mobitel', () => {
  it('pecat granice sjeda ispod redaka oznaka, ne preko njih', () => {
    expect(mobileBlock()).toMatch(/\.ks-priv-glabel\{top:(9\d|1\d\d)px\}/);
  });
  it('mete >= 44 px za prebacivace, korake i komentare; alati u jednom stupcu', () => {
    const b = mobileBlock();
    for (const s of ['.ks-priv-btn', '.ks-step', '.ks-di']) expect(b, s).toContain(s + '{min-height:44px}');
    expect(b).toContain('.ks-alati{flex-direction:column;overflow-x:visible}');
    expect(b).toContain('.ks-alati a{width:auto}');
    expect(b).toContain('.ks-ink-btn{min-height:44px');
    expect(b).toContain('#faq .faq summary{min-height:44px}');
    expect(CSS).toContain('@media(max-width:720px){.consent-banner .consent-actions .btn{min-height:44px}}');
  });
});


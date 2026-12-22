// @vitest-environment node
/**
 * T53: brojac posjeta. Mjeri se izvrsen kod: skripta koju bi posjetitelj dobio vrti se u vm-u, a
 * ugradnja se radi nad sintetickim dist/ direktorijem.
 */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyWebAnalytics, readVisitDist } from '../scripts/web-analytics.mjs';
import * as counter from '../scripts/lib/visit-counter.mjs';
import { cspHeaderProblems, substituteCspTokens } from '../scripts/lib/csp-headers.mjs';
import { runVisitScript, VISIT_TEST_ID as ID, visitPrivacyProblems } from './helpers/visit-counter';

const HEADERS = substituteCspTokens(readFileSync(resolve('public/_headers'), 'utf8'), { supabase: 'https://abc.supabase.co' });
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function dist(legal = 'Posjete broji Umami.') {
  const d = mkdtempSync(join(tmpdir(), 'lekta-posjeti-'));
  dirs.push(d);
  mkdirSync(join(d, 'rad'));
  const page = (body: string) => `<!doctype html><html><head><title>x</title></head><body>${body}</body></html>`;
  for (const f of ['index.html', 'rad/index.html', 'admin.html', '404.html']) writeFileSync(join(d, f), page(''));
  for (const f of ['privatnost.html', 'kolacici.html']) writeFileSync(join(d, f), page(legal));
  writeFileSync(join(d, '_headers'), HEADERS);
  return d;
}
const snapshot = (d: string) => (readdirSync(d, { recursive: true }) as string[]).filter((f) => f !== 'rad').sort()
  .map((f) => [f, readFileSync(join(d, f), 'utf8')]);

describe('T53: bez ID-a', () => {
  it('ne mijenja nijednu datoteku', () => {
    const d = dist();
    const before = snapshot(d);
    expect(applyWebAnalytics({ dist: d, id: counter.resolveVisitId('  '), siteOrigin: 'https://lekta.hr' }).enabled).toBe(false);
    expect(snapshot(d)).toEqual(before);
    expect(counter.visitCounterProblems({ id: '', ...readVisitDist(d) })).toEqual([]);
  });

  it('svaki zaostali trag brojaca je problem', () => {
    const d = dist();
    applyWebAnalytics({ dist: d, id: ID, siteOrigin: 'https://lekta.hr' });
    expect(counter.visitCounterProblems({ id: '', ...readVisitDist(d) })).toHaveLength(3);
  });

  it('neispravan ID rusi build umjesto da tiho iskljuci brojac', () => {
    expect(() => counter.resolveVisitId('nije-uuid')).toThrow(/UUID/);
  });
});

describe('T53: uz ID', () => {
  it('ugradi se u sve osim admina i 404, dopusti samo connect-src, a drugi prolaz je no-op', () => {
    const d = dist();
    expect(applyWebAnalytics({ dist: d, id: ID, siteOrigin: 'https://lekta.hr' })).toEqual({ enabled: true, pages: 4 });
    const out = readVisitDist(d);
    expect(out.pages.filter(([, h]) => h.includes(counter.VISIT_TAG)).map(([n]) => n))
      .toEqual(['index.html', 'kolacici.html', 'privatnost.html', 'rad/index.html']);
    expect(counter.visitCounterProblems({ id: ID, ...out })).toEqual([]);
    expect(cspHeaderProblems(out.headers)).toEqual([]);
    const csp = out.headers.split('\n').find((l) => l.trim().startsWith('Content-Security-Policy:'))!;
    expect(csp.split(';').filter((p) => p.includes('umami')).map((p) => p.trim().split(' ')[0])).toEqual(['connect-src']);
    const before = snapshot(d);
    applyWebAnalytics({ dist: d, id: ID, siteOrigin: 'https://lekta.hr' });
    expect(snapshot(d)).toEqual(before);
  });

  it('dok pravni tekst ne imenuje Umami, ukljucivanje pada i dist/ ostaje netaknut', () => {
    const d = dist('Analitika samo uz privolu.');
    const before = snapshot(d);
    expect(() => applyWebAnalytics({ dist: d, id: ID, siteOrigin: 'https://lekta.hr' })).toThrow(/pravni tekst/);
    expect(snapshot(d)).toEqual(before);
  });
});

describe('T53: sto stvarno ode u mrezu', () => {
  const script = counter.visitScript(ID, 'https://lekta.hr');

  it('zahtjev nema tajne dijelove adrese, naslov ni kolacice', () => {
    expect(visitPrivacyProblems(script)).toEqual([]);
  });

  it('jedan zahtjev, tocan sadrzaj', () => {
    const calls = runVisitScript(script, { search: '?utm_source=letak&utm_medium=a%40b.hr&ref=TAJNA', referrer: 'https://www.google.com/search?q=moj+rad' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://gateway.umami.is/api/send');
    expect(calls[0].body).toEqual({
      type: 'event',
      payload: { website: ID, hostname: 'lekta.hr', url: '/rad/?utm_source=letak', referrer: 'https://www.google.com/', salt: new Date().toISOString().slice(0, 10) },
    });
  });

  it.each([
    ['preview domena', { hostname: 'deploy-preview-1--lektahr.netlify.app' }],
    ['Do Not Track', { doNotTrack: '1' }],
    ['Global Privacy Control', { globalPrivacyControl: true }],
    ['automatizirani preglednik', { webdriver: true }],
  ])('%s: bez zahtjeva', (_ime, over) => {
    expect(runVisitScript(script, over)).toEqual([]);
  });

  it('pad mreze ne baca gresku na stranicu', () => {
    expect(() => runVisitScript(script, { fetchThrows: true })).not.toThrow();
  });
});

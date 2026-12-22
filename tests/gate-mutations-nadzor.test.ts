// @vitest-environment node
/** Mutacije za T53 (privatnost brojaca) i T54 (poplava dojava). Mijenja se izvor u privremenoj kopiji. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { alarmFloodProblems } from './helpers/ops-alarm';
import { VISIT_TEST_ID, visitPrivacyProblems } from './helpers/visit-counter';

const dir = mkdtempSync(join(tmpdir(), 'lekta-mutacije-nadzor-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
async function mutant(file: string, from: string, to: string) {
  const src = readFileSync(resolve(file), 'utf8').replace(/\r\n/g, '\n');
  expect(src.split(from), `sidro mora postojati tocno jednom: ${from}`).toHaveLength(2);
  const out = join(dir, `m${n++}.mjs`);
  writeFileSync(out, src.replace(from, () => to));
  return import(/* @vite-ignore */ pathToFileURL(out).href);
}

describe('mutacije: brojac posjeta', () => {
  const F = 'scripts/lib/visit-counter.mjs';
  it.each([
    ['cijeli upit', "url: loc.pathname.slice(0, 200) + (kept.length ? '?' + kept.join('&') : '')", 'url: loc.pathname + loc.search', ['salje TAJNA1', 'salje TAJNA2', 'salje osoba']],
    ['hash adrese', 'url: loc.pathname.slice(0, 200)', 'url: loc.hash + loc.pathname.slice(0, 200)', ['salje TAJNA3']],
    ['puni referrer', "from = url.origin + '/'", 'from = url.href', ['salje TAJNA4', 'salje TAJNA5']],
    ['utm bez uskog oblika', ' && /^[A-Za-z0-9._-]{1,60}$/.test(value)', '', ['salje osoba']],
    ['kolacici u zahtjevu', "credentials: 'omit'", "credentials: 'include'", ['salje kolacice']],
    ['adresa u zaglavlju', "referrerPolicy: 'no-referrer'", "referrerPolicy: 'unsafe-url'", ['salje punu adresu kao referrer']],
    ['trajni ID u pohrani', 'const nav = win.navigator;', 'const nav = win.navigator; win.localStorage;', ['brojac cita localStorage']],
  ])('%s', async (_ime, from, to, want) => {
    const m = await mutant(F, from, to);
    expect(visitPrivacyProblems(m.visitScript(VISIT_TEST_ID, 'https://lekta.hr'))).toEqual(want);
  });
});

describe('mutacije: poplava dojava', () => {
  const F = 'scripts/ops-alarm-core.mjs';
  it.each([
    ['poruka u svakom krugu', ' || (entry.sent && nowMs - Date.parse(entry.sent) < wait)', '', ['jedan kvar: ,kvar,podsjetnik,podsjetnik,podsjetnik,podsjetnik,oporavak,', 'titranje: kvar,oporavak,kvar,oporavak,kvar,podsjetnik']],
    ['oporavak zaboravi razmak', 'sent: prev.sent, told: false', 'sent: null, told: false', ['titranje: kvar,oporavak,kvar,oporavak,kvar,']],
    ['nepoznato kao oporavak', "if (s.state === 'hold') continue;", "if (s.state === 'hold') s.state = 'ok';", ['nepoznato nije oporavak: kvar,oporavak,']],
  ])('%s', async (_ime, from, to, want) => {
    expect(alarmFloodProblems(await mutant(F, from, to))).toEqual(want);
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { VERIFIED_PROFILE_REGISTRY } from '../src/profiles/profile-registry';
import type { Check } from '../src/scoring/checks';
import { buildComposedProfile } from './helpers/conformance';
import { inspectIntro, vuka } from './helpers/intro-and-heading';

const selections = VERIFIED_PROFILE_REGISTRY.flatMap(({ id, workTypes }) =>
  workTypes.map(workType => ({ profileId: id, workType, profile: buildComposedProfile({ id, profileId: id, workType }) })));

function one(checks: Check[], id: string) {
  const matches = checks.filter(c => c.id === id);
  expect(matches, id).toHaveLength(1);
  return matches[0];
}

describe('Početak numeriranja od Uvoda', () => {
  for (const c of selections.filter(c => c.profile.requirePageNumbers && c.profile.checkPageNumberStartAtIntro)) {
    it(c.profileId + ' · bez broja na prednjoj sekciji ipak razlikuje 1 i 5', async () => {
      for (const start of [1, 5]) {
        const { checks, measurements: m } = await inspectIntro(c, { start });
        expect(m.sections.map(s => s.hasAnyPageField)).toEqual([false, true]);
        expect(m.sections[1].pageNumbering?.start).toBe(start);
        expect(one(checks, 'page.numbers.start')).toMatchObject({
          status: start === 1 ? 'pass' : 'warn', earned: start === 1 ? 4 : 2, max: 4,
        });
      }
    });
  }

  it.each([true, false])('VUKA · neupisan početak nema bodova uz PAGE na prednjoj sekciji %s', async frontPage => {
    const { checks, measurements: m } = await inspectIntro(vuka, { frontPage });
    expect(m.sections.map(s => s.hasAnyPageField)).toEqual([frontPage, true]);
    expect(one(checks, 'page.numbers.start')).toMatchObject({ status: 'unmeasurable', earned: 0, max: 0 });
  });

  it('VUKA · broj na prednjoj sekciji ne mijenja uvjet za glavnu', async () => {
    for (const start of [1, 5]) {
      const { checks, measurements: m } = await inspectIntro(vuka, { frontPage: true, start });
      expect(m.sections.map(s => s.hasAnyPageField)).toEqual([true, true]);
      expect(one(checks, 'page.numbers.start')).toMatchObject({
        status: start === 1 ? 'pass' : 'warn', earned: start === 1 ? 4 : 2, max: 4,
      });
    }
  });

  it('PAGE u prilozima ne potvrđuje numeriranje Uvoda', async () => {
    const { checks, measurements: m } = await inspectIntro(vuka, { pageInAppendixOnly: true, start: 1 });
    expect(m.sections.map(s => s.hasAnyPageField)).toEqual([false, false, true]);
    expect(one(checks, 'page.numbers.start')).toMatchObject({ status: 'warn', earned: 2, max: 4 });
  });

  it.each([{ singleSection: true }, { heading: '1. PREDMET' }, { gap: true }])(
    'bez pouzdane granice Uvoda nema potvrde ni kazne %j', async variant => {
      const { checks } = await inspectIntro(vuka, { ...variant, start: 1 });
      const result = one(checks, 'page.numbers.start');
      expect(result).toMatchObject({ status: 'informational', earned: 0, max: 0 });
      expect(result.detail).not.toContain('Prepoznata je sekcija');
    },
  );

  it('sam upis početnog broja bez polja PAGE ne potvrđuje numeriranje', async () => {
    const { checks } = await inspectIntro(vuka, { start: 1, page: false });
    expect(one(checks, 'page.numbers.present')).toMatchObject({ status: 'fail', earned: 0, max: 4 });
    expect(checks.some(c => c.id === 'page.numbers.start')).toBe(false);
  });
});

describe('Poravnanje naslova pripada samo profilu koji ga propisuje', () => {
  for (const c of selections.filter(c => c.profile.headingRules)) {
    it(c.profileId + ' · ' + c.workType, async () => {
      for (const alignment of ['left', 'center'] as const) {
        const { checks } = await inspectIntro(c, { alignment });
        const id = 'structure.heading.align';
        if (c.profile.headingRules.align === 'left') {
          expect(one(checks, id)).toMatchObject({
            status: alignment === 'left' ? 'pass' : 'warn', earned: alignment === 'left' ? 3 : 1, max: 3,
          });
        } else {
          expect(checks.filter(check => check.id === id)).toEqual([]);
        }
      }
    });
  }

  it.each(['final', 'graduate'])('FESB %s · ostaju verzal i numeriranje', async workType => {
    const profileId = workType === 'final' ? 'fesb-zavrsni' : 'fesb-diplomski';
    const analyze = (heading: string) => inspectIntro({ profileId, workType }, { heading, alignment: 'center' });
    const ok = await analyze('1. UVOD');
    expect(one(ok.checks, 'structure.heading.format')).toMatchObject({ status: 'pass', earned: 6, max: 6 });
    expect(one(ok.checks, 'structure.heading.numbering')).toMatchObject({ status: 'pass', earned: 4, max: 4 });
    const mixed = await analyze('1. Uvod');
    expect(one(mixed.checks, 'structure.heading.format')).toMatchObject({ status: 'warn', earned: 5, max: 6 });
    const plain = await analyze('UVOD');
    expect(one(plain.checks, 'structure.heading.numbering')).toMatchObject({ status: 'warn', earned: 3, max: 4 });
  });
});

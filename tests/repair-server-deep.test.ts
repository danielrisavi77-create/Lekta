/**
 * SERVERSKI POPRAVAK MORA DATI ISTO STO I KLIJENTSKI (nalaz 1 empirijske revizije, 2026-11-29).
 *
 * `resolveParams` je klijentove parametre zamjenjivao pecenima i time brisao `deep`. Rezultat:
 * u 342 od 449 sintetskih slucajeva serverski popravak je ostavio krivi font (290), velicinu (334),
 * prored (327) ili poravnanje (179), dok je klijentski put ostavio 0.
 *
 * Ovdje se vrti cijeli serverski tok (resolveParams + applyFixers + ponovna analiza) i provjerava da
 * vrijednosti i dalje dolaze SAMO iz profila: klijent smije poslati samo strogu istinu `deep === true`.
 * Mutacija (vracanje brisanja) je u tests/gate-mutations-repair-deep.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { DEEP_SCOPE_FIXERS, PARAM_AUTHORITY, resolveParams } from '../src/repair/param-authority';
import { DEEP_CAPABLE } from '../src/repair/default-selection';
import { serverDeepProblems } from './helpers/server-repair-deep';

const PROFILE = 'pravo-integrirani-diplomski';
const rules = PARAM_AUTHORITY[PROFILE];
const ruleFor = (fixerId: string, key?: string): [string, { f: string; p: Record<string, unknown> }] => {
  const hit = Object.entries(rules).find(([id, e]) => e.f === fixerId && (!key || key in e.p));
  if (!hit) throw new Error(`${PROFILE} nema pecen zapis za ${fixerId}`);
  return hit;
};

describe('serverski put popravka postuje deep', () => {
  // Izmjereno lokalno: oko 1,5 s za tri profila; 120 s ostavlja mjesto sporom CI stroju.
  it('font, velicina, prored i poravnanje su popravljeni nakon resolveParams + applyFixers', async () => {
    expect(await serverDeepProblems(resolveParams)).toEqual([]);
  }, 120_000);
});

describe('resolveParams: deep je opseg, ne vrijednost', () => {
  const [fontRule, fontEntry] = ruleFor('font-fixer', 'fontName');

  it('deep: true na fixeru koji ga razumije prolazi, vrijednosti ostaju profilne', () => {
    const out = resolveParams(PROFILE, fontRule, 'font-fixer', { fontName: 'Comic Sans MS', fontSizePt: 42, deep: true });
    expect(out.source).toBe('profile');
    expect(out.params).toEqual({ ...fontEntry.p, deep: true });
  });

  it('bez deep nema deep (zadani popravak bez preklopnika ostaje kakav je bio)', () => {
    expect(resolveParams(PROFILE, fontRule, 'font-fixer', { fontName: 'Comic Sans MS' }).params).toEqual(fontEntry.p);
  });

  it('samo stroga istina: string, broj i objekt se ne priznaju', () => {
    for (const deep of ['true', 1, {}, [true], 'da'] as unknown[]) {
      expect(resolveParams(PROFILE, fontRule, 'font-fixer', { deep }).params).toEqual(fontEntry.p);
    }
  });

  it('fixer koji ne razumije deep ga ne dobiva (margine, naslovi)', () => {
    const [marginRule, marginEntry] = ruleFor('margins-fixer');
    expect(resolveParams(PROFILE, marginRule, 'margins-fixer', { deep: true }).params).toEqual(marginEntry.p);
    const [headRule, headEntry] = ruleFor('heading-format-fixer');
    expect(resolveParams(PROFILE, headRule, 'heading-format-fixer', { deep: true }).params).toEqual(headEntry.p);
  });

  it('peceni deep klijent ne moze ukloniti', () => {
    const [noteRule, noteEntry] = ruleFor('footnote-typography-fixer', 'deep');
    expect(noteEntry.p.deep).toBe(true);
    expect(resolveParams(PROFILE, noteRule, 'footnote-typography-fixer', { deep: false }).params).toEqual(noteEntry.p);
  });

  it('DEEP_SCOPE_FIXERS je tocno DEEP_CAPABLE (Deno kopija ne smije odlutati)', () => {
    expect([...DEEP_SCOPE_FIXERS].sort()).toEqual([...DEEP_CAPABLE].sort());
  });
});

// @vitest-environment node
/**
 * Mutacije audita naplate M2: create-checkout odbija anonimnu sesiju i racun bez e-maila.
 *
 * Mutira se PRODUKCIJSKI izvor supabase/functions/create-checkout/handler.ts (zamjena teksta u
 * memoriji), prevodi esbuildom i izvrsava; gard (tests/helpers/checkout-anon-guard.ts) vrti isti
 * scenarij nad mutantom. Zamjena koja ne pogodi izvor obara test, pa gard ne moze tiho oslijepiti.
 */
import { describe, it, expect } from 'vitest';
import esbuild from 'esbuild';
import { resolve } from 'node:path';
import { readTextLf } from './helpers/naplata-env';
import { checkoutAnonProblems } from './helpers/checkout-anon-guard';
import { createCheckoutHandler } from '../supabase/functions/create-checkout/handler';
import type * as HandlerModul from '../supabase/functions/create-checkout/handler';

const IZVOR = resolve(process.cwd(), 'supabase', 'functions', 'create-checkout', 'handler.ts');
const UVJET = "if (user.is_anonymous === true || typeof user.email !== 'string' || user.email.trim() === '') {";

async function mutiraniHandler(od: string, u: string): Promise<typeof HandlerModul.createCheckoutHandler> {
  const izvor = readTextLf(IZVOR);
  const mutiran = izvor.replace(od, u);
  expect(mutiran, `zamjena nije pogodila izvor: ${od}`).not.toBe(izvor);
  const uvozi: Record<string, unknown> = {
    '../../../src/report/checkout.ts': await import('../src/report/checkout'),
    '../../../src/catalog/products-catalog.ts': await import('../src/catalog/products-catalog'),
    '../../../src/report/upgrade.ts': await import('../src/report/upgrade'),
    '../_shared/cors.ts': await import('../supabase/functions/_shared/cors'),
    '../../../src/legal/consent-text.ts': await import('../src/legal/consent-text'),
  };
  const { code } = esbuild.transformSync(mutiran, { loader: 'ts', format: 'cjs' });
  const modul: { exports: Record<string, unknown> } = { exports: {} };
  const zahtjev = (ime: string): unknown => {
    if (!(ime in uvozi)) throw new Error(`neocekivan uvoz u mutiranom izvoru: ${ime}`);
    return uvozi[ime];
  };
  new Function('module', 'exports', 'require', code)(modul, modul.exports, zahtjev);
  return (modul.exports as typeof HandlerModul).createCheckoutHandler;
}

describe('mutacije: create-checkout bez anonimnog placanja (audit naplate M2)', () => {
  it('baseline: pravi handler cist', async () => {
    expect(await checkoutAnonProblems(createCheckoutHandler)).toEqual([]);
  });

  it('baseline: nemutirana kopija izvora kroz esbuild je cista (put mutacije radi)', async () => {
    expect(await checkoutAnonProblems(await mutiraniHandler(UVJET, UVJET.replace('if (', 'if ( ')))).toEqual([]);
  });

  it('mutant bez ikakve provjere racuna pusta anonimnu sesiju do Stripea', async () => {
    const p = await checkoutAnonProblems(await mutiraniHandler(UVJET, 'if (false) {'));
    expect(p).toEqual([
      'anonimna sesija: status 200, ocekivano 403',
      'anonimna sesija: error undefined, ocekivano email_required',
      'anonimna sesija: Stripe PaymentIntent stvoren bez racuna s e-mailom',
      'anonimna sesija: pristanak upisan bez racuna s e-mailom',
      'bez polja is_anonymous i bez e-maila: status 200, ocekivano 403',
      'bez polja is_anonymous i bez e-maila: error undefined, ocekivano email_required',
      'bez polja is_anonymous i bez e-maila: Stripe PaymentIntent stvoren bez racuna s e-mailom',
      'bez polja is_anonymous i bez e-maila: pristanak upisan bez racuna s e-mailom',
    ]);
  });

  it('mutant samo s is_anonymous === true (nije fail-closed) pusta korisnika bez polja i bez e-maila', async () => {
    const p = await checkoutAnonProblems(await mutiraniHandler(UVJET, 'if (user.is_anonymous === true) {'));
    expect(p).toEqual([
      'bez polja is_anonymous i bez e-maila: status 200, ocekivano 403',
      'bez polja is_anonymous i bez e-maila: error undefined, ocekivano email_required',
      'bez polja is_anonymous i bez e-maila: Stripe PaymentIntent stvoren bez racuna s e-mailom',
      'bez polja is_anonymous i bez e-maila: pristanak upisan bez racuna s e-mailom',
    ]);
  });
});

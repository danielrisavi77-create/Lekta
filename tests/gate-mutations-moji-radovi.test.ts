// @vitest-environment node
/**
 * Mutacije gardova rute `/moji-radovi/` (`tests/helpers/my-work-guards.ts`). Svaka mutacija mijenja
 * IZVOR (stranicu ili model prikaza) u memoriji i trazi tocan popis problema; baseline je stvarna
 * datoteka i mora biti cist.
 *
 * Kvarovi koje mutacije imitiraju su stvarni (revizija 2026-11-29): poveznica prijave na `/`, gdje
 * prijave nema (A-01); trajno skriveni `#authEntry` koji nitko ne veze; rok "24 sata" upisan rukom
 * i obecanje "ne salju se nikamo" bez iznimke za automatski popravak (A-18).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCAL_DOCUMENT_TTL_MS } from '../src/session/local-document-session';
import { myWorkProblems, type MyWorkSources } from './helpers/my-work-guards';

const ROOT = resolve(__dirname, '..');
const lf = (t: string) => t.replace(/\r\n?/g, '\n');
const STVARNO: MyWorkSources = {
  page: lf(readFileSync(resolve(ROOT, 'moji-radovi', 'index.html'), 'utf8')),
  viewModel: lf(readFileSync(resolve(ROOT, 'src', 'routes', 'my-work', 'view-model.ts'), 'utf8')),
};

function mutiraj(kljuc: keyof MyWorkSources, from: string, to: string): MyWorkSources {
  const izvor = STVARNO[kljuc];
  const out = izvor.replace(from, to);
  if (out === izvor) throw new Error(`mutacija nije nasla izvor: ${from}`);
  return { ...STVARNO, [kljuc]: out };
}

const problemi = (s: MyWorkSources) => myWorkProblems(s, LOCAL_DOCUMENT_TTL_MS);

describe('mutacije: gardovi rute /moji-radovi/', () => {
  it('baseline: stvarna stranica i model prikaza su cisti', () => {
    expect(problemi(STVARNO)).toEqual([]);
  });

  it('mutant: prijava opet vodi na ulaz bez prijave (A-01)', () => {
    const m = mutiraj('viewModel', "export const SIGN_IN_HREF = '/rad/';", "export const SIGN_IN_HREF = '/';");
    expect(problemi(m)).toEqual([
      'view-model: prijava (signed-out) vodi na /, ne na /rad/',
      'view-model: prijava (expired) vodi na /, ne na /rad/',
    ]);
  });

  it('mutant: istekla prijava obecaje gumb Prijava, a analizator pokazuje Odjava', () => {
    const m = mutiraj('viewModel', "'Prijava je istekla. Otvori Provjeru rada i prijavi se ponovno; ako gornja traka pokazuje Odjava, klikni je, pa Prijava. Dokument ne treba učitati.'",
      "'Prijava je istekla. Prijava je na stranici Provjera rada, gumb Prijava u gornjoj traci.'");
    expect(problemi(m)).toEqual(['view-model: istekla prijava obecaje gumb Prijava']);
  });

  it('mutant: mrtvi #authEntry vracen u traku (A-01)', () => {
    const m = mutiraj('page', '        <button class="lampa-btn" id="displayBtn"',
      '        <button class="btn btn-ghost btn-sm hidden" id="authEntry" data-auth-entry type="button">Prijava</button>\n        <button class="lampa-btn" id="displayBtn"');
    expect(problemi(m)).toEqual(['stranica: [data-auth-entry] bez ozicenja (ruta ne uvozi analizator)']);
  });

  it('mutant: rok zakucan u modelu prikaza (A-18)', () => {
    const m = mutiraj('viewModel', 'const sati = ttlMs / SAT_MS;', 'const sati = 24;');
    expect(problemi(m)).toEqual(['view-model: rok pohrane nije izveden iz LOCAL_DOCUMENT_TTL_MS']);
  });

  it('mutant: staticni HTML vracen na rucno upisano obecanje (A-18)', () => {
    const m = mutiraj('page', 'na ovom uređaju, najdulje 24 sata. Ne šalju se nikamo, osim kad izričito pokreneš uslugu koja to traži, poput automatskog popravka.',
      'na ovom uređaju. Ne šalju se nikamo i nestaju sami nakon 24 sata.');
    expect(problemi(m)).toEqual(['stranica: staticni opis pohrane razlikuje se od izvedenog iz LOCAL_DOCUMENT_TTL_MS']);
  });

  it('mutant: iznimka slanja izbacena iz modela prikaza (A-18)', () => {
    const m = mutiraj('viewModel', "'Ne šalju se nikamo, osim kad izričito pokreneš uslugu koja to traži, poput automatskog popravka.'", "'Ne šalju se nikamo.'");
    expect(problemi(m)).toEqual([
      'view-model: "ne šalju se nikamo" bez iznimke za automatski popravak',
      'stranica: staticni opis pohrane razlikuje se od izvedenog iz LOCAL_DOCUMENT_TTL_MS',
    ]);
  });
});

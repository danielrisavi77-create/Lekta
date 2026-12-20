// L5 (DAN-1631): licenca hrvatskog rjecnika.
// Gard 1: vendorirani rjecnik je bajt po bajt jednak dictionary-hr 2.0.0 (nepromijenjena
// kopija je pretpostavka LGPL-2.1 zakljucka u docs/legal/hr-dict-licenca.md).
// Gard 2: javna obavijest navodi autora, licencu, puni LGPL-2.1 tekst i lanac pogona.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const korijen = resolve(__dirname, '..');
const procitaj = (p: string): Buffer => readFileSync(resolve(korijen, p));

function vendoriraniJednaki(vendor: Buffer, referenca: Buffer): boolean {
  return vendor.equals(referenca);
}

const OBVEZNI_NAVODI = [
  'Denis Lacković',
  'LGPL-2.1',
  'GNU LESSER GENERAL PUBLIC LICENSE',
  'Version 2.1, February 1999',
  'https://github.com/krunose/hunspell-hr',
  'Hunspell',
  'hunspell-asm',
  'Copyright (c) 2017 OJ Kwon',
] as const;

function nedostajuciNavodi(obavijest: string): string[] {
  const tekst = obavijest.replace(/\r/g, '');
  return OBVEZNI_NAVODI.filter((n) => !tekst.includes(n));
}

describe('L5 licenca hr rjecnika', () => {
  const parovi = [
    ['src/audits/hr-dict/hr_HR.aff', 'node_modules/dictionary-hr/index.aff'],
    ['src/audits/hr-dict/hr_HR.dic', 'node_modules/dictionary-hr/index.dic'],
  ] as const;

  it.each(parovi)('%s je nepromijenjen u odnosu na %s', (vendor, referenca) => {
    expect(vendoriraniJednaki(procitaj(vendor), procitaj(referenca))).toBe(true);
  });

  it('izvorna obavijest autora je sacuvana', () => {
    const tekst = procitaj('src/audits/hr-dict/DICTIONARY-LICENSE.txt').toString('utf8');
    expect(tekst).toBe(procitaj('node_modules/dictionary-hr/license').toString('utf8'));
  });

  it('javna obavijest sadrzi sve obvezne navode', () => {
    const obavijest = procitaj('public/licence-trecih-strana.txt').toString('utf8');
    expect(nedostajuciNavodi(obavijest)).toEqual([]);
  });

  it('mutacija: promijenjen bajt rjecnika ruši gard', () => {
    const dic = procitaj('src/audits/hr-dict/hr_HR.dic');
    const mutant = Buffer.from(dic);
    mutant[mutant.length - 2] ^= 0x01;
    expect(vendoriraniJednaki(mutant, procitaj('node_modules/dictionary-hr/index.dic'))).toBe(false);
  });

  it('mutacija: obavijest bez LGPL teksta ili autora ruši gard', () => {
    const obavijest = procitaj('public/licence-trecih-strana.txt').toString('utf8');
    const bezLgpl = obavijest.split('GNU LESSER GENERAL PUBLIC LICENSE').join('');
    expect(nedostajuciNavodi(bezLgpl)).toContain('GNU LESSER GENERAL PUBLIC LICENSE');
    const bezAutora = obavijest.replace('Denis Lacković', 'Nepoznat autor');
    expect(nedostajuciNavodi(bezAutora)).toEqual(['Denis Lacković']);
  });
});

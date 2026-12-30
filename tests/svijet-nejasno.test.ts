import { describe, expect, it } from 'vitest';
import { imenujeOsobu, izdvoji, jeProvjera, nejasni, odlomci, prijedlozi } from '../scripts/svijet-crawler/nejasno.mjs';

const RAD = 'Završni rad piše se fontom Times New Roman veličine 12 uz prored 1,5.';

describe('nejasni nalazi za pregled', () => {
  it('izdvaja pocetak i odlomak o izgledu, a ne cijeli dokument', () => {
    const punilo = Array.from({ length: 60 }, (_, i) => `Članak ${i + 1} uređuje rad povjerenstva i postupak prijave teme na studiju.`);
    const van = izdvoji(['Pravilnik o završnom radu.', ...punilo, RAD, ...punilo].join('\n'), 'fakultet.hr');
    expect(van[0]).toContain('Pravilnik o završnom radu');
    expect(van.some((o) => o.includes('Times New Roman'))).toBe(true);
    expect(van.length).toBeLessThanOrEqual(5);
  });

  it('odlomak s imenom osobe ne izlazi', () => {
    const van = izdvoji(`Upute za pisanje.\nStudentica Ana Izmišljena, font Arial 12.\n${RAD}`, 'fakultet.hr').join(' ');
    expect(van).not.toContain('Izmišljena');
    expect(van).toContain('Times New Roman');
  });

  it('slovenski "ali" i glagol "ima" nisu osobe, ime i prezime jest', () => {
    const cisto = 'Delo ima obseg najmanj 30 strani ali 60.000 znakov, pisava je Arial.';
    expect(odlomci(cisto, 'fakulteta.si')).toEqual([cisto]);
    for (const t of ['Mentorica je Ana Izmišljena.', 'ANA IZMIŠLJENA, 2020', 'doc. dr. Xyz Qwert', 'Piši na referada@fakultet.hr']) expect(imenujeOsobu(t), t).toBe(true);
  });

  it('dugi dokument ostaje u granici, a provjera posjetitelja nije dokument', () => {
    const dug = Array.from({ length: 900 }, (_, i) => `Pravilo ${i}: obseg dela je ${i} strani. Članek o postopku in roku prijave.`).join('\n');
    expect(izdvoji(dug, 'fakulteta.si').join('').length).toBeLessThanOrEqual(8000);
    expect(jeProvjera('Please wait while your request is being verified...')).toBe(true);
    expect(jeProvjera(RAD)).toBe(false);
  });

  it('isti sadrzaj pregledava se jednom, jasni nalazi nikad', () => {
    const z = (url: string, presuda: string, sha: string) => ({ url, presuda, sha });
    expect(nejasni([z('https://a.hr/1', 'mozda', 'x'), z('https://a.hr/2', 'mozda', 'x'), z('https://a.hr/3', 'upute', 'y')])).toHaveLength(1);
  });

  it('odgovor je samo prijedlog, a neispravan se odbija', () => {
    const pregled = [{ broj: 1, ustanova: 'a', url: 'https://a.hr/1' }, { broj: 2, ustanova: 'b', url: 'https://b.hr/2' }];
    expect(prijedlozi(pregled, '1 da\n')).toEqual([
      { ustanova: 'a', url: 'https://a.hr/1', prijedlog: 'da', potvrdjeno: false },
      { ustanova: 'b', url: 'https://b.hr/2', prijedlog: 'nejasno', potvrdjeno: false },
    ]);
    expect(() => prijedlozi(pregled, '9 da')).toThrow('neispravan odgovor');
    expect(() => prijedlozi(pregled, '1 mozda')).toThrow('neispravan odgovor');
  });
});

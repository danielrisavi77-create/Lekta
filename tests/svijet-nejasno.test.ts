import { describe, expect, it } from 'vitest';
import { izdvoji, nejasni, prijedlozi } from '../scripts/svijet-crawler/nejasno.mjs';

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

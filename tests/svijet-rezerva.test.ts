import { describe, expect, it } from 'vitest';
// @ts-expect-error alat je obican .mjs bez tipova
import { blokovi, izBloka, jeZasticen, najbolji, ocijeni, surt, ulaz } from '../scripts/svijet-crawler/rezerva.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { sastaviPojmove, uzorakRijeci } from '../discovery/svijet/pojmovi.mjs';

const pravila = { pojmovi: sastaviPojmove(['hr', 'en']), ne: uzorakRijeci(['casopis', 'novosti']), nasi: true };
const PDF = 'application/pdf';

describe('rezerva iz Common Crawla', () => {
  it('slaze SURT kljuc bez www', () => {
    expect(surt('www.agr.unizg.hr')).toBe('hr,unizg,agr');
    expect(surt('WWW2.Unizg.HR')).toBe('hr,unizg');
  });

  it('binarnim trazenjem nadje samo blokove hosta, i onaj koji pocinje prije njega', async () => {
    const kljucevi = Array.from({ length: 4000 }, (_, i) => `hr,a${String(i).padStart(5, '0')})/`);
    kljucevi.splice(2000, 1, 'hr,unizg)/a', 'hr,unizg)/b', 'hr,unizg,agr)/c');
    kljucevi.sort();
    const idx = Buffer.from(kljucevi.map((k, i) => `${k} 2026\tcdx-00000.gz\t${i * 10}\t10\t${i}\n`).join(''));
    let procitano = 0;
    const citaj = async (od: number, duljina: number) => { procitano += duljina; return idx.subarray(od, od + duljina); };
    const trazi = (od: string, doKljuca: string, najvise = 30) => blokovi(citaj, idx.length, od, doKljuca, { prozor: 512, proba: 128, najvise });
    const i = kljucevi.indexOf('hr,unizg)/a');
    const nadjeni = await trazi('hr,unizg)', 'hr,unizg-');
    expect(nadjeni.blokovi.map((b: { pomak: number }) => b.pomak / 10)).toEqual([i - 1, i, i + 1, i + 2]);
    expect(nadjeni.odrezano).toBe(false);
    expect(procitano).toBeLessThan(idx.length / 5);
    // Host kojeg nema: samo blok u kojem bi mogao biti; prvi kljuc datoteke nema prethodnika.
    expect((await trazi('hr,b)', 'hr,b-')).blokovi).toHaveLength(1);
    expect((await trazi('hr,a00000)', 'hr,a00000-')).blokovi.map((b: { pomak: number }) => b.pomak)).toEqual([0]);
    expect(await trazi('hr,unizg)', 'hr,unizg-', 2)).toMatchObject({ odrezano: true, blokovi: [{ pomak: (i - 1) * 10 }, { pomak: i * 10 }] });
  });

  it('bira uputu, a ne radove osoba, casopise i nepovezano', () => {
    const url = (put: string) => `https://www.agr.unizg.hr/${put}`;
    expect(ocijeni(url('docs/upute-za-izradu-diplomskog-rada.pdf'), PDF, pravila)).toBeGreaterThanOrEqual(14);
    expect(ocijeni(url('upute-za-pisanje-diplomskog-rada/35338'), 'text/html', pravila)).toBeGreaterThanOrEqual(14);
    for (const put of [
      'docs/diplomski-rad-kovacevic-zrnko.pdf',
      'docs/Zrnko-Vrbanec-obrazac-doktorskog-rada.pdf',
      'docs/cjenik.pdf',
      'casopis/upute-autorima-casopis-za-doktorske-radove.pdf',
    ]) expect(ocijeni(url(put), PDF, pravila), put).toBe(0);
    expect(ocijeni('https://repozitorij.agr.unizg.hr/upute-za-izradu-diplomskog-rada.pdf', PDF, pravila)).toBe(0);
  });

  it('uzima samo zivi odgovor s trazenog hosta i poddomena', () => {
    const redak = (kljuc: string, host: string, status = '200') => `${kljuc} 20261101000000 ${JSON.stringify({ url: `https://${host}/upute-za-diplomski-rad.pdf`, status, 'mime-detected': PDF })}`;
    const nadjeni = izBloka([redak('hr,unizg)/x', 'unizg.hr'), redak('hr,unizg,agr)/x', 'agr.unizg.hr'), redak('hr,unizg)/y', 'unizg.hr', '404'), redak('hr,unizgx)/x', 'unizgx.hr')].join('\n'), 'unizg.hr', pravila);
    expect(nadjeni.map((x: { url: string }) => new URL(x.url).hostname)).toEqual(['unizg.hr', 'agr.unizg.hr']);
  });

  it('istu adresu vodi jednom, preskace procitano i reze na najvise', () => {
    const z = (url: string, ocjena: number, vrijeme = '1') => ({ url, ocjena, vrijeme });
    const popis = [z('http://www.a.hr/x.pdf', 12), z('https://a.hr/x.pdf', 12, '2'), z('https://a.hr/y.pdf', 15), z('https://a.hr/z.pdf', 20)];
    expect(najbolji(popis, new Set(['a.hr/z.pdf']))).toEqual([popis[2], popis[1]]);
    expect(najbolji(popis, new Set(), 1)).toEqual([popis[3]]);
  });

  it('trazi samo za ustanove bez uputa i oznaci zasticene za rucno', () => {
    const w = (id: string, stanje: string, upute = 0, web = '') => ({ id, drzava: 'HR', stanje, upute, web });
    const sjeme = ['a', 'b', 'c', 'd'].map((id) => ({ id, drzava: 'HR', jezik: 'hr', url: `https://www.${id}.hr/` }));
    const red = ulaz([w('a', 'u redu', 0, 'https://novi.a.hr/'), w('b', 'u redu', 2), w('c', 'zastita od robota'), w('d', 'isteklo vrijeme')], sjeme);
    expect(red).toEqual([
      { id: 'a', jezik: 'hr', hostovi: ['a.hr'], rucno: false },
      { id: 'c', jezik: 'hr', hostovi: ['c.hr'], rucno: true },
      { id: 'd', jezik: 'hr', hostovi: ['d.hr'], rucno: false },
    ]);
    expect(jeZasticen({ stanje: 'u redu', propusteno: [['x', 'zastita od robota']] })).toBe(true);
    expect(jeZasticen({ stanje: 'u redu', propusteno: [['x', 'HTTP 404']] })).toBe(false);
  });
});

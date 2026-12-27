import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error skripta bez tipova
import { createDopustenje } from '../discovery/svijet/preglednik.mjs';

const stranica = 'https://www.fakultet.hr/';
const robots = (status: number, text = '') => vi.fn(async () => ({ status, text }));
const zahtjev = (url: string, vrsta = 'xhr', metoda = 'GET') => ({ url, vrsta, metoda, stranica });

describe('sto preglednik smije ucitati', () => {
  it('postuje robots.txt i za podatke koje stranica sama trazi, a pita ga jednom po hostu', async () => {
    const citaj = robots(200, 'User-agent: *\nDisallow: /api/');
    const smije = createDopustenje(citaj);
    expect(await smije(zahtjev('https://www.fakultet.hr/podaci'))).toBe(true);
    expect(await smije(zahtjev('https://www.fakultet.hr/api/upute'))).toBe(false);
    expect(citaj).toHaveBeenCalledTimes(1);
  });

  it('bez robots.txt (404) cita, a kod kvara posluzitelja ne cita', async () => {
    for (const [status, ocekivano] of [[404, true], [429, false], [503, false]] as const) {
      expect(await createDopustenje(robots(status))(zahtjev('https://www.fakultet.hr/a'))).toBe(ocekivano);
    }
    expect(await createDopustenje(async () => { throw new Error('mreza'); })(zahtjev('https://www.fakultet.hr/a'))).toBe(false);
  });

  it('ne salje obrasce, tudja mjerenja ni provjere posjetitelja i ne ide u privatnu mrezu', async () => {
    const smije = createDopustenje(robots(404));
    expect(await smije(zahtjev('https://fakultet.hr/podaci', 'fetch', 'POST'))).toBe(true);
    expect(await smije(zahtjev('https://www.fakultet.hr/prijava', 'document', 'POST'))).toBe(false);
    expect(await smije(zahtjev('https://mjerenje.example.com/x', 'fetch', 'POST'))).toBe(false);
    expect(await smije(zahtjev('https://www.fakultet.hr/cdn-cgi/challenge-platform/x', 'script'))).toBe(false);
    expect(await smije(zahtjev('http://127.0.0.1/x'))).toBe(false);
    expect(await smije(zahtjev('https://www.fakultet.hr/slika.png', 'image'))).toBe(false);
    expect(await smije(zahtjev('https://cdn.example.com/vue.js', 'script'))).toBe(true);
  });
});

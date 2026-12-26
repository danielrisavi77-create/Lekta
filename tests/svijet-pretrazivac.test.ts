import { describe, expect, it } from 'vitest';
// @ts-expect-error alat je obican .mjs bez tipova
import { bezPonavljanja, imaPravila, oblikovanje, pretraziSastavnicu } from '../discovery/svijet/pretrazi.mjs';
// @ts-expect-error alat je obican .mjs bez tipova
import { jePravilo, sastaviPojmove, svedi, vrijednost } from '../discovery/svijet/pojmovi.mjs';

const pojmovi = sastaviPojmove(['bs', 'sr', 'sl', 'en']);
const html = (naslov: string, tijelo: string) => ({ contentType: 'text/html', bytes: new TextEncoder().encode(`<title>${naslov}</title>${tijelo}`) });

/** Izmisljena ustanova: adresa -> sadrzaj; sve ostalo ne postoji. */
function ustanova(stranice: Record<string, { contentType: string; bytes: Uint8Array }>) {
  const trazeno: string[] = [];
  return {
    trazeno,
    fetcher: { get: async (url: string) => { trazeno.push(url); return stranice[url] ? { kind: 'dohvaceno', url, ...stranice[url] } : { kind: 'nestalo', reason: 'HTTP 404' }; } },
    reader: {
      read: async ({ input }: { input: { url: string; bytes: Uint8Array } }) => {
        const t = new TextDecoder().decode(input.bytes);
        const links = [...t.matchAll(/<a href="([^"]+)">([^<]*)</g)].map((m) => ({ href: m[1], text: m[2] }));
        return { value: { title: /<title>([^<]*)/.exec(t)?.[1] ?? '', links, text: t.replace(/<[^>]+>/g, ' ') } };
      },
    },
  };
}
const PRAVILA = html('', 'Font Times New Roman 12 pt, prored 1,5, margine 2,5 cm.');
const jedinica = { id: 'xx-proba', naziv: 'Proba', web: 'https://proba.example/' };

describe('pretrazivac pravila za bilo koju zemlju', () => {
  it('cirilicu i latinicu svodi na isti oblik', () => {
    expect(svedi('Правилник о завршним радовима')).toBe(svedi('Pravilnik o završnim radovima'));
  });

  it('prepoznaje pravila na vise jezika, a sam rad, obranu i izvjestaj ne', () => {
    for (const t of ['Упутство за израду мастер рада', 'Navodila za izdelavo magistrskega dela', 'Thesis formatting guidelines', 'Pravilnik o izradi i odbrani završnog rada']) expect(jePravilo(t, '', pojmovi), t).toBe(true);
    for (const t of ['Odbrana magistarskog rada kandidata', 'Izvještaj o radu fakulteta', 'Raspored ispita']) expect(jePravilo(t, '', pojmovi), t).toBe(false);
    expect(vrijednost('Odbrana magistarskog rada', '', pojmovi)).toBeLessThan(vrijednost('Pravilnik o odbrani magistarskog rada', '', pojmovi));
  });

  it('dolazi do dokumenta koji je samo ugradjen u stranicu, prije objava o obranama', async () => {
    const u = ustanova({
      'https://proba.example/': html('Fakultet', `${Array.from({ length: 40 }, (_, i) => `<a href="/odbrana-${i}">Odbrana magistarskog rada</a>`).join('')}<a href="/dokumenti">Dokumenti</a>`),
      'https://proba.example/dokumenti': html('Dokumenti', '<a href="/uputstvo-za-pisanje-zavrsnog-rada">Uputstvo za pisanje završnog rada</a>'),
      'https://proba.example/uputstvo-za-pisanje-zavrsnog-rada': html('Uputstvo za pisanje završnog rada', '<iframe src="/files/zavrsni-uputstvo.pdf"></iframe>'),
      'https://proba.example/files/zavrsni-uputstvo.pdf': PRAVILA,
    });
    const n = await pretraziSastavnicu(jedinica, ['bs'], u);
    expect(n.dokumenti.map((d: { url: string }) => d.url)).toEqual(['https://proba.example/files/zavrsni-uputstvo.pdf']);
    expect(imaPravila(n.dokumenti[0].oblik)).toBe(true);
    expect(u.trazeno.some((x) => x.includes('odbrana'))).toBe(false);
  });

  it('nedostupnu ustanovu prijavljuje kao nedostupnu, a ne kao ustanovu bez pravila', async () => {
    const n = await pretraziSastavnicu(jedinica, ['bs'], ustanova({}));
    expect(n).toMatchObject({ stranica: 0, zapreka: 'HTTP 404', dokumenti: [] });
  });

  it('dokument na tudjoj domeni ne uzima kao pravilo ustanove', async () => {
    const n = await pretraziSastavnicu(jedinica, ['bs'], ustanova({ 'https://proba.example/': html('F', '<a href="https://drugi.test/uputstvo-zavrsni-rad.pdf">Uputstvo za završni rad</a>'), 'https://drugi.test/uputstvo-zavrsni-rad.pdf': PRAVILA }));
    expect(n.dokumenti).toEqual([]);
  });

  it('istu datoteku na dvije adrese broji jednom', () => {
    expect(bezPonavljanja([{ url: 'a', sha256: '1' }, { url: 'b', sha256: '1' }, { url: 'c', sha256: null }, { url: 'd', sha256: null }]).map((d: { url: string }) => d.url)).toEqual(['a', 'c', 'd']);
  });

  it('spomen opsega ili citiranja nije pravilo oblikovanja', () => {
    expect(imaPravila(oblikovanje('Naslov (Times New Roman, 14)'))).toBe(true);
    expect(imaPravila(oblikovanje('Rad ima 40 stranica, a citira se prema APA stilu.'))).toBe(false);
  });
});

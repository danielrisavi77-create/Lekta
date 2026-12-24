/**
 * "MOJI POPRAVCI" BEZ PRISTUPNOG TOKENA: poruka prema uzroku, a povlacenje privole nikad ne izgleda uspjesno.
 *
 * Neuspjeh stoji na kartici, ne u toastu: toast ima zelenu oznaku uspjeha i nestaje.
 * Do 2026-12-24 popis, povlacenje privole, brisanje i preuzimanje otvarali su prijavu na svaki neuspjeh.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { popravciUzAuth, type PokusajPopisa, type StanjePopisa } from './helpers/zastarjeli-rad';

vi.mock('../src/shared/ui-boot', () => ({}));

const json = (status: number, tijelo: unknown = {}) => () => new Response(JSON.stringify(tijelo), { status });
const bezMreze = () => { throw new TypeError('Failed to fetch'); };
const ISTEKLA = { accessToken: 'stari', refreshToken: 'r', expiresAt: 1, email: 'student@example.test', userId: 'u', isAnonymous: false };
const SIROVO = /fetch|network|error|sign-?in|disabled|[45]\d\d/i;

const POKUSAJI = {
  popisBezMreze: { radnja: 'otvori', auth: bezMreze },
  popis429: { radnja: 'otvori', auth: json(429) },
  popisNepoznato: { radnja: 'otvori', auth: json(422, { msg: 'Unexpected' }) },
  popisIskljuceno: { radnja: 'otvori', auth: json(422, { error_code: 'anonymous_provider_disabled' }) },
  povuciBezMreze: { radnja: 'povuci', auth: bezMreze, sesija: ISTEKLA },
  povuci429: { radnja: 'povuci', auth: json(429), sesija: ISTEKLA },
  povuciIstekla: { radnja: 'povuci', auth: json(400), sesija: ISTEKLA },
  povuciFunkcijaPala: { radnja: 'povuci', auth: bezMreze },
  povuciBezPotvrde: { radnja: 'povuci', auth: bezMreze, funkcija: json(200, {}) },
  povuciUspjeh: { radnja: 'povuci', auth: bezMreze, funkcija: json(200, { ok: true }) },
  obrisiBezMreze: { radnja: 'obrisi', auth: bezMreze, sesija: ISTEKLA },
  obrisiUspjeh: { radnja: 'obrisi', auth: bezMreze, funkcija: json(200, { ok: true }) },
  preuzmiBezMreze: { radnja: 'preuzmi', auth: bezMreze, sesija: ISTEKLA },
} satisfies Record<string, PokusajPopisa>;

describe('Moji popravci: uzrok neuspjeha', () => {
  const s = {} as Record<keyof typeof POKUSAJI, StanjePopisa>;
  beforeAll(async () => {
    const imena = Object.keys(POKUSAJI) as Array<keyof typeof POKUSAJI>;
    (await popravciUzAuth(imena.map((i) => POKUSAJI[i]))).forEach((st, i) => { s[imena[i]] = st; });
  }, 180_000);

  it.each([
    ['popisBezMreze', /Poslužitelj trenutačno nije dostupan/],
    ['popis429', /Previše pokušaja.*Pričekaj/],
    ['popisNepoznato', /Pokušaj ponovno za koji trenutak/],
  ] as const)('%s: razlog u popisu, bez prijave', (ime, poruka) => {
    expect(s[ime].prijavaOtvorena).toBe(false);
    expect(s[ime].popis).toMatch(poruka);
    expect(s[ime].popis).not.toMatch(SIROVO);
    expect(s[ime].popis, 'prazan popis bi bio lazna tvrdnja').not.toMatch(/Još nemaš/);
  });

  it.each([
    ['povuciBezMreze', /^Privola nije povučena\. Poslužitelj trenutačno nije dostupan/],
    ['povuci429', /^Privola nije povučena\. Previše pokušaja/],
    ['obrisiBezMreze', /^Popravak nije obrisan\. Poslužitelj trenutačno nije dostupan/],
    ['preuzmiBezMreze', /^Preuzimanje nije uspjelo\. Poslužitelj trenutačno nije dostupan/],
  ] as const)('%s: razlog u poruci, bez prijave i bez poziva radnje', (ime, poruka) => {
    expect(s[ime]).toMatchObject({ prijavaOtvorena: false, toast: '', funkcije: [], gumbRadi: true });
    expect(s[ime].poruka).toMatch(poruka);
    expect(s[ime].poruka).not.toMatch(SIROVO);
  });

  it('istekla prijava uz povlacenje: prijava se otvori, a poruka kaze da privola nije povucena', () => {
    expect(s.povuciIstekla).toMatchObject({ prijavaOtvorena: true, toast: '', funkcije: [] });
    expect(s.povuciIstekla.poruka).toMatch(/^Privola nije povučena\. Prijavi se/);
  });

  it.each(['povuciFunkcijaPala', 'povuciBezPotvrde'] as const)('%s: bez potvrde posluzitelja nema tvrdnje o uspjehu', (ime) => {
    expect(s[ime].funkcije).toEqual(['/functions/v1/withdraw-corpus-contribution']);
    expect(s[ime]).toMatchObject({ prijavaOtvorena: false, toast: '', gumbRadi: true });
    expect(s[ime].poruka).toMatch(/Nemamo potvrdu da je privola povučena/);
  });

  it('kontrola: potvrdjeno iskljucena anonimna prijava otvara prijavu kao prije', () => {
    expect(s.popisIskljuceno.prijavaOtvorena).toBe(true);
  });

  it('kontrola: uspjesno povlacenje i brisanje rade kao prije', () => {
    expect(s.povuciUspjeh.toast).toBe('Privola je povučena, kopija je obrisana.');
    expect(s.obrisiUspjeh.toast).toBe('Popravak je obrisan.');
    expect(s.povuciUspjeh.prijavaOtvorena || s.obrisiUspjeh.prijavaOtvorena).toBe(false);
  });
});

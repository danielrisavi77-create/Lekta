/**
 * SLANJE NA POPRAVAK BEZ PRISTUPNOG TOKENA: poruka mora odgovarati stvarnom uzroku.
 *
 * Do 2026-12-24 svaki je neuspjeh tihe anonimne prijave otvarao prijavu e-mailom ("potrebna je kratka
 * prijava"), i kad posluzitelj nije radio. Prijava se otvara samo kad je uzrok potvrdjen; nepoznato nije
 * ni "potrebna prijava" ni uspjeh. Mjeri se prava stranica uz lazni Auth.
 */
import { describe, expect, it, vi } from 'vitest';
import { slanjeUzAuth } from './helpers/zastarjeli-rad';

vi.mock('../src/shared/ui-boot', () => ({}));

const json = (status: number, tijelo: unknown = {}) => () => new Response(JSON.stringify(tijelo), { status });
const bezMreze = () => { throw new TypeError('Failed to fetch'); };
const ANONIMNA = json(200, { access_token: 'anon', refresh_token: 'r', expires_in: 3600, user: { id: 'u', email: '', is_anonymous: true } });
const ISTEKLA = { accessToken: 'stari', refreshToken: 'r', expiresAt: 1, email: 'student@example.test', userId: 'u', isAnonymous: false };
const SIROVO = /fetch|network|error|sign-?in|disabled|database|[45]\d\d/i;

const BEZ_PRIJAVE: ReadonlyArray<readonly [uzrok: string, odgovor: () => Response, poruka: RegExp, sesija?: typeof ISTEKLA]> = [
  ['mreza ne radi', bezMreze, /Popravak trenutačno nije dostupan/],
  ['posluzitelj vraca 503', json(503, { msg: 'Database error' }), /Popravak trenutačno nije dostupan/],
  ['previse pokusaja (429)', json(429, { msg: 'Request rate limit reached' }), /Previše pokušaja.*Pričekaj/],
  ['captcha odbijena', json(400, { error_code: 'captcha_failed', msg: 'captcha protection' }), /nisi robot/],
  ['422 bez poznatog razloga', json(422, { msg: 'Unexpected' }), /trenutačno nije moguće pokrenuti/],
  ['neispravan odgovor 200', json(200, {}), /trenutačno nije moguće pokrenuti/],
  ['obnova postojece prijave bez mreze', bezMreze, /Popravak trenutačno nije dostupan/, ISTEKLA],
  ['obnova postojece prijave (429)', json(429), /Previše pokušaja.*Pričekaj/, ISTEKLA],
];

describe('slanje na popravak kad token nije dobiven', () => {
  it.each(BEZ_PRIJAVE)('%s: istinita poruka, bez prijave, odabir i privola ostaju', async (_uzrok, odgovor, poruka, sesija) => {
    const s = await slanjeUzAuth({ odgovor, sesija });
    expect(s.prijavaOtvorena).toBe(false);
    expect(s.poruka).toMatch(poruka);
    expect(s.poruka).toMatch(/okument nije poslan/);
    expect(s.poruka).not.toMatch(SIROVO);
    expect(s).toMatchObject({ poslano: 0, sacuvano: true, mozePonovno: true });
    expect(s.authPutanje).toHaveLength(1);
  }, 60_000);

  it('ponovni pokusaj nakon oporavka mreze salje dokument', async () => {
    const s = await slanjeUzAuth({ odgovor: bezMreze, ponovi: ANONIMNA });
    expect(s).toMatchObject({ poslano: 0, poslanoNakonPonavljanja: 1 });
  }, 60_000);

  it.each([
    ['anonimna prijava je iskljucena', json(422, { error_code: 'anonymous_provider_disabled', msg: 'Anonymous sign-ins are disabled' }), undefined],
    ['postojeca prijava je istekla', json(400, { error_code: 'refresh_token_not_found' }), ISTEKLA],
  ] as const)('kontrola: %s, pa se prijava otvara kao prije', async (_ime, odgovor, sesija) => {
    const s = await slanjeUzAuth({ odgovor, sesija });
    expect(s).toMatchObject({ prijavaOtvorena: true, poruka: '', poslano: 0, sacuvano: true });
  }, 60_000);

  it('kontrola: uspjesna anonimna prijava salje dokument bez prijave e-mailom', async () => {
    const s = await slanjeUzAuth({ odgovor: ANONIMNA });
    expect(s).toMatchObject({ prijavaOtvorena: false, poslano: 1, sacuvano: true });
  }, 60_000);
});

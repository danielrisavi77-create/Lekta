/**
 * SLANJE NA POPRAVAK BEZ PRISTUPNOG TOKENA: poruka mora odgovarati stvarnom uzroku.
 *
 * Do 2026-12-24 svaki je neuspjeh tihe anonimne prijave otvarao prijavu e-mailom ("potrebna je kratka
 * prijava"), i kad posluzitelj nije radio. Prijava se otvara samo kad je uzrok potvrdjen; nepoznato nije
 * ni "potrebna prijava" ni uspjeh. Mjeri se prava stranica uz lazni Auth.
 */
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { awaitAbortable } from '../src/shared/await-abortable';
import { accessCause } from '../src/ui/repair-history-view';
import { slanjeUzAuth, type PokusajSlanja, type StanjeSlanja } from './helpers/zastarjeli-rad';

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

const KONTROLE: ReadonlyArray<readonly [ime: string, pokusaj: PokusajSlanja]> = [
  ['ponovno', { odgovor: bezMreze, ponovi: ANONIMNA }],
  ['anonimna prijava je iskljucena', { odgovor: json(422, { error_code: 'anonymous_provider_disabled', msg: 'Anonymous sign-ins are disabled' }) }],
  ['postojeca prijava je istekla', { odgovor: json(400, { error_code: 'refresh_token_not_found' }), sesija: ISTEKLA }],
  ['uspjeh', { odgovor: ANONIMNA }],
];

describe('slanje na popravak kad token nije dobiven', () => {
  const stanja = new Map<string, StanjeSlanja>();
  beforeAll(async () => {
    const svi: Array<readonly [string, PokusajSlanja]> = [...BEZ_PRIJAVE.map(([ime, odgovor, , sesija]) => [ime, { odgovor, sesija }] as const), ...KONTROLE];
    (await slanjeUzAuth(svi.map(([, p]) => p))).forEach((s, i) => stanja.set(svi[i][0], s));
  }, 120_000);

  it.each(BEZ_PRIJAVE)('%s: istinita poruka, bez prijave, odabir i privola ostaju', (uzrok, _odgovor, poruka) => {
    const s = stanja.get(uzrok)!;
    expect(s.prijavaOtvorena).toBe(false);
    expect(s.poruka).toMatch(poruka);
    expect(s.poruka).toMatch(/okument nije poslan/);
    expect(s.poruka).not.toMatch(SIROVO);
    expect(s).toMatchObject({ poslano: 0, sacuvano: true, mozePonovno: true });
    expect(s.authPutanje).toHaveLength(1);
  });

  it('ponovni pokusaj nakon oporavka mreze salje dokument', () => {
    expect(stanja.get('ponovno')).toMatchObject({ poslano: 0, poslanoNakonPonavljanja: 1 });
  });

  it.each(['anonimna prijava je iskljucena', 'postojeca prijava je istekla'])('kontrola: %s, pa se prijava otvara kao prije', (ime) => {
    expect(stanja.get(ime)).toMatchObject({ prijavaOtvorena: true, poruka: '', poslano: 0, sacuvano: true });
  });

  it('kontrola: uspjesna anonimna prijava salje dokument bez prijave e-mailom', () => {
    expect(stanja.get('uspjeh')).toMatchObject({ prijavaOtvorena: false, poslano: 1, sacuvano: true, authPutanje: ['/auth/v1/signup'] });
  });

  it('mutacija: svaki neuspjeh opet otvara prijavu', async () => {
    const [s] = await slanjeUzAuth([{ odgovor: bezMreze }], ["if(failure==='sign_in_required'){openAuth(", 'if(failure){openAuth(']);
    expect(s).toMatchObject({ prijavaOtvorena: true, poruka: '' });
  }, 120_000);
});

/** Povlacenje privole je pravo korisnika: tvrdnja o uspjehu bez potvrde posluzitelja ne smije proci. */
describe('povlacenje privole za korpus', () => {
  const IZVOR = readFileSync('src/ui/repair-history-actions.ts', 'utf8').replace(/\r/g, '');
  type Radnje = typeof import('../src/ui/repair-history-actions');
  type Pristup = Awaited<ReturnType<Parameters<Radnje['handleRepairHistoryClick']>[1]['access']>>;

  async function povuci(pristup: Pristup, odgovor: () => Promise<{ ok: boolean }>, [staro, novo] = ['', '']) {
    if (staro) expect(IZVOR.split(staro)).toHaveLength(2);
    const modul = { exports: {} as Radnje };
    const uvozi: Record<string, unknown> = { '../shared/await-abortable': { awaitAbortable }, './repair-history-view': { accessCause } };
    new Function('module', 'exports', 'require', 'confirm', transformSync(IZVOR.replace(staro, () => novo), { loader: 'ts', format: 'cjs' }).code)(modul, modul.exports, (p: string) => uvozi[p], () => true);
    const gumb = document.createElement('button');
    gumb.dataset.corpusWithdraw = 'c1';
    const kartica = document.createElement('div');
    kartica.append(gumb);
    const toast = vi.fn(), reload = vi.fn(), openAuth = vi.fn(), withdrawConsent = vi.fn(odgovor);
    await modul.exports.handleRepairHistoryClick({ target: gumb } as unknown as Event, {
      access: async () => pristup, openAuth, reload, toast, withdrawConsent, signDownload: async () => '', deleteJob: async () => ({ ok: false }),
    });
    const propusti = [];
    if (toast.mock.calls.length || reload.mock.calls.length) propusti.push('lazni uspjeh');
    if (!kartica.querySelector('[role="alert"]')) propusti.push('bez poruke');
    if (openAuth.mock.calls.length) propusti.push('prijava');
    if (gumb.disabled) propusti.push('gumb zakljucan');
    return propusti;
  }

  const TOKEN: Pristup = { token: 'jwt', failure: null };
  const NEDOSTUPNO: Pristup = { token: null, failure: 'unavailable' };
  const odbijeno = async () => ({ ok: false });
  const puklo = async () => { throw new Error('chunk'); };

  it('cisti baseline: neuspjeh ima poruku, bez tvrdnje o uspjehu, a gumb ostaje upotrebljiv', async () => {
    expect(await povuci(TOKEN, odbijeno)).toEqual([]);
    expect(await povuci(TOKEN, puklo)).toEqual([]);
    expect(await povuci(NEDOSTUPNO, odbijeno)).toEqual([]);
    expect(await povuci(TOKEN, async () => ({ ok: true })), 'kontrola: stvarni uspjeh se javlja').toContain('lazni uspjeh');
  });

  it('mutacije: uspjeh bez potvrde i prijava na svaki neuspjeh', async () => {
    expect(await povuci(TOKEN, odbijeno, ['.ok === true;', '.ok !== undefined;'])).toContain('lazni uspjeh');
    expect(await povuci(NEDOSTUPNO, odbijeno, ["if (failure === 'sign_in_required') ", ''])).toContain('prijava');
  });
});

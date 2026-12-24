// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import {
  parseTokenResponse, isExpired, requestEmailOtp, verifyEmailOtp,
  refreshSession, getValidAccessToken, signInAnonymously, signInWithPassword, setPassword,
  linkEmailToAnonymous, confirmEmailLink,
  type Session, type SessionStore,
} from '../src/auth/session';
import { awaitAbortable } from '../src/shared/await-abortable';

const CFG = { supabaseUrl: 'https://proj.supabase.co', anonKey: 'anon-key' };

function res(status: number, body: unknown = {}): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}
function fetchOnce(r: Response, capture?: (url: string, init: RequestInit) => void): typeof fetch {
  return (async (url: string, init: RequestInit) => { capture?.(url, init); return r; }) as unknown as typeof fetch;
}
function memStore(initial: Session | null = null): SessionStore {
  let s = initial;
  return { load: () => s, save: (v) => { s = v; } };
}
const tokenBody = {
  access_token: 'jwt-abc', refresh_token: 'refresh-xyz', expires_in: 3600,
  user: { id: 'user-1', email: 'a@b.hr' },
};

describe('parseTokenResponse', () => {
  it('mapira GoTrue odgovor u sesiju s apsolutnim istekom', () => {
    const s = parseTokenResponse(tokenBody, 1_000_000);
    expect(s).toMatchObject({ accessToken: 'jwt-abc', refreshToken: 'refresh-xyz', email: 'a@b.hr', userId: 'user-1' });
    expect(s!.expiresAt).toBe(1_000_000 + 3600 * 1000);
  });
  it('bez access_token vraća null', () => {
    expect(parseTokenResponse({ refresh_token: 'x' }, 0)).toBeNull();
  });
});

describe('isExpired', () => {
  const s: Session = { accessToken: 't', refreshToken: 'r', expiresAt: 100_000, email: '', userId: '' };
  it('null je uvijek istekao', () => expect(isExpired(null, 0)).toBe(true));
  it('poštuje sigurnosni odmak (60s)', () => {
    expect(isExpired(s, 39_000)).toBe(false); // > 60s do isteka
    expect(isExpired(s, 41_000)).toBe(true);  // unutar 60s odmaka (100000-60000=40000)
  });
});

describe('requestEmailOtp', () => {
  it('odbija neispravan e-mail bez mrežnog poziva', async () => {
    const r = await requestEmailOtp(CFG, 'nije-email', fetchOnce(res(200)));
    expect(r.ok).toBe(false);
  });
  it('šalje na /auth/v1/otp s create_user', async () => {
    let url = '', body: any = {};
    const r = await requestEmailOtp(CFG, ' a@b.hr ', fetchOnce(res(200), (u, i) => { url = u; body = JSON.parse(i.body as string); }));
    expect(r.ok).toBe(true);
    expect(url).toBe('https://proj.supabase.co/auth/v1/otp');
    expect(body).toEqual({ email: 'a@b.hr', create_user: true });
  });
  it('bez redirectTo ne salje redirect_to kljuc (postojeci pozivatelji nepromijenjeni)', async () => {
    let body: any = {};
    await requestEmailOtp(CFG, 'a@b.hr', fetchOnce(res(200), (_u, i) => { body = JSON.parse(i.body as string); }));
    expect(body).not.toHaveProperty('redirect_to');
  });
  it('s redirectTo dodaje redirect_to u tijelo (magic-link vraca se tamo)', async () => {
    let body: any = {};
    await requestEmailOtp(CFG, 'a@b.hr', fetchOnce(res(200), (_u, i) => { body = JSON.parse(i.body as string); }), 'http://localhost:5199/admin.html');
    expect(body).toEqual({ email: 'a@b.hr', create_user: true, redirect_to: 'http://localhost:5199/admin.html' });
  });
  it.each([
    ['novi origin', 'https://lekta.hr/rad/'],
    ['stari origin za oporavak lokalnog stanja', 'https://lektahr.netlify.app/rad/'],
  ])('s redirectTo na %s salje redirect_to u QUERY parametru (T49, Codex nalaz 4)', async (_name, redirectTo) => {
    let url = '';
    await requestEmailOtp(CFG, 'a@b.hr', fetchOnce(res(200), (u) => { url = u; }), redirectTo);
    expect(new URL(url).searchParams.get('redirect_to')).toBe(redirectTo);
  });
  it('bez redirectTo URL ostaje bez query parametra', async () => {
    let url = '';
    await requestEmailOtp(CFG, 'a@b.hr', fetchOnce(res(200), (u) => { url = u; }));
    expect(url).toBe('https://proj.supabase.co/auth/v1/otp');
  });
  it('429 daje jasnu poruku', async () => {
    const r = await requestEmailOtp(CFG, 'a@b.hr', fetchOnce(res(429)));
    expect(r).toEqual({ ok: false, message: 'previše pokušaja, pričekaj minutu' });
  });
  it('nekonfiguriran auth ne zove mrežu', async () => {
    const r = await requestEmailOtp({ supabaseUrl: '', anonKey: '' }, 'a@b.hr', fetchOnce(res(200)));
    expect(r.ok).toBe(false);
  });
});

describe('verifyEmailOtp', () => {
  it('vraća sesiju na uspjeh', async () => {
    const r = await verifyEmailOtp(CFG, 'a@b.hr', '123456', fetchOnce(res(200, tokenBody)), 500);
    expect(r.ok && r.session.accessToken).toBe('jwt-abc');
  });
  it('krivi kod -> jasna poruka', async () => {
    const r = await verifyEmailOtp(CFG, 'a@b.hr', '000000', fetchOnce(res(401)));
    expect(r).toEqual({ ok: false, message: 'kod nije točan ili je istekao' });
  });
});

describe('signInWithPassword', () => {
  it('salje na /auth/v1/token?grant_type=password s email+password', async () => {
    let url = '', body: any = {};
    const r = await signInWithPassword(CFG, ' a@b.hr ', 'tajna123', fetchOnce(res(200, tokenBody), (u, i) => { url = u; body = JSON.parse(i.body as string); }));
    expect(url).toBe('https://proj.supabase.co/auth/v1/token?grant_type=password');
    expect(body).toEqual({ email: 'a@b.hr', password: 'tajna123' });
    expect(r.ok && r.session.accessToken).toBe('jwt-abc');
  });
  it('400/401 daje jedinstvenu poruku (ne otkriva je li e-mail ili lozinka kriva)', async () => {
    expect(await signInWithPassword(CFG, 'a@b.hr', 'x', fetchOnce(res(400)))).toEqual({ ok: false, message: 'e-mail ili lozinka nisu točni' });
    expect(await signInWithPassword(CFG, 'a@b.hr', 'x', fetchOnce(res(401)))).toEqual({ ok: false, message: 'e-mail ili lozinka nisu točni' });
  });
  it('bez lozinke ili e-maila ne zove mrezu', async () => {
    let called = false;
    const spy = (async () => { called = true; return res(200); }) as unknown as typeof fetch;
    await signInWithPassword(CFG, 'a@b.hr', '', spy);
    await signInWithPassword(CFG, '', 'x', spy);
    expect(called).toBe(false);
  });
  it('nekonfiguriran auth ne zove mrezu', async () => {
    const r = await signInWithPassword({ supabaseUrl: '', anonKey: '' }, 'a@b.hr', 'x', fetchOnce(res(200)));
    expect(r.ok).toBe(false);
  });
});

describe('setPassword', () => {
  it('salje PUT /auth/v1/user s Authorization: Bearer <accessToken> (ne anon kljuc)', async () => {
    let url = '', init: any = null;
    const r = await setPassword(CFG, 'user-access-token', 'nova-lozinka-1', fetchOnce(res(200, { id: 'u1' }), (u, i) => { url = u; init = i; }));
    expect(url).toBe('https://proj.supabase.co/auth/v1/user');
    expect(init.method).toBe('PUT');
    expect(init.headers.Authorization).toBe('Bearer user-access-token');
    expect(JSON.parse(init.body)).toEqual({ password: 'nova-lozinka-1' });
    expect(r.ok).toBe(true);
  });
  it('kraca lozinka od 8 znakova ne zove mrezu', async () => {
    let called = false;
    const spy = (async () => { called = true; return res(200); }) as unknown as typeof fetch;
    const r = await setPassword(CFG, 'token', 'kratka', spy);
    expect(r.ok).toBe(false);
    expect(called).toBe(false);
  });
  it('bez access tokena ne zove mrezu', async () => {
    let called = false;
    const spy = (async () => { called = true; return res(200); }) as unknown as typeof fetch;
    const r = await setPassword(CFG, '', 'dovoljno-duga-lozinka', spy);
    expect(r.ok).toBe(false);
    expect(called).toBe(false);
  });
  it('401 znaci istekla sesija, ne kriva lozinka', async () => {
    const r = await setPassword(CFG, 'stale-token', 'dovoljno-duga-lozinka', fetchOnce(res(401)));
    expect(r).toEqual({ ok: false, message: 'sesija je istekla, prijavi se ponovno' });
  });
});

describe('getValidAccessToken', () => {
  it('vraća token dok je valjan (bez mreže)', async () => {
    const store = memStore({ accessToken: 'live', refreshToken: 'r', expiresAt: 100_000, email: '', userId: '' });
    const token = await getValidAccessToken(CFG, store, fetchOnce(res(500)), 10_000);
    expect(token).toBe('live');
  });
  it('obnavlja istekli token i sprema novu sesiju', async () => {
    const store = memStore({ accessToken: 'old', refreshToken: 'refresh-xyz', expiresAt: 5_000, email: '', userId: '' });
    const token = await getValidAccessToken(CFG, store, fetchOnce(res(200, tokenBody)), 10_000);
    expect(token).toBe('jwt-abc');
    expect(store.load()!.accessToken).toBe('jwt-abc');
  });
  it('timeout UI čekanja ne prekida refresh token koji Supabase može rotirati', async () => {
    const controller = new AbortController();
    let seenSignal: AbortSignal | null = null;
    let fetchCount = 0;
    const store = memStore({ accessToken: 'old', refreshToken: 'refresh-xyz', expiresAt: 5_000, email: '', userId: '' });
    const finishFetches: ((response: Response) => void)[] = [];
    const pendingFetch = ((_url: string | URL | Request, init: RequestInit) => {
      fetchCount += 1;
      seenSignal = init.signal ?? null;
      return new Promise<Response>((resolve) => { finishFetches.push(resolve); });
    }) as typeof fetch;
    const refresh = getValidAccessToken(CFG, store, pendingFetch, 10_000);
    const uiWait = awaitAbortable(refresh, controller.signal);
    controller.abort();

    await expect(uiWait).rejects.toMatchObject({ name: 'AbortError' });
    const recoveredWait = getValidAccessToken(CFG, store, pendingFetch, 10_000);
    expect(fetchCount, 'oporavak se pridružuje postojećem refreshu').toBe(1);
    expect(seenSignal).toBeNull();
    for (const finish of finishFetches) finish(res(200, tokenBody));
    await expect(Promise.all([refresh, recoveredWait])).resolves.toEqual(['jwt-abc', 'jwt-abc']);
    expect(store.load()).toMatchObject({ accessToken: 'jwt-abc', refreshToken: tokenBody.refresh_token });
  });
  it('istekao bez refresh tokena -> null i čisti sesiju', async () => {
    const store = memStore({ accessToken: 'old', refreshToken: '', expiresAt: 5_000, email: '', userId: '' });
    const token = await getValidAccessToken(CFG, store, fetchOnce(res(200, tokenBody)), 10_000);
    expect(token).toBeNull();
    expect(store.load()).toBeNull();
  });
  it('fatalna obnova (400) -> null i čisti sesiju', async () => {
    const store = memStore({ accessToken: 'old', refreshToken: 'r', expiresAt: 5_000, email: '', userId: '' });
    const token = await getValidAccessToken(CFG, store, fetchOnce(res(400)), 10_000);
    expect(token).toBeNull();
    expect(store.load()).toBeNull();
  });
  it('tranzijentna obnova (500) -> null ali sesija OSTAJE (offline/5xx ne izbacuje)', async () => {
    const s: Session = { accessToken: 'old', refreshToken: 'r', expiresAt: 5_000, email: '', userId: '' };
    const store = memStore({ ...s });
    const token = await getValidAccessToken(CFG, store, fetchOnce(res(500)), 10_000);
    expect(token).toBeNull();
    expect(store.load()).toMatchObject({ refreshToken: 'r' }); // nije obrisano
  });
  it('mrežna greška (fetch reject) -> null ali sesija OSTAJE', async () => {
    const store = memStore({ accessToken: 'old', refreshToken: 'r', expiresAt: 5_000, email: '', userId: '' });
    const failing = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    const token = await getValidAccessToken(CFG, store, failing, 10_000);
    expect(token).toBeNull();
    expect(store.load()).not.toBeNull();
  });
  it.each([
    ['mreza', null, 'unavailable'],
    ['500', 500, 'unavailable'],
    ['429', 429, 'rate_limited'],
    ['418', 418, 'unknown'],
    ['400', 400, 'sign_in_required'],
  ] as const)('javlja uzrok neuspjele obnove: %s', async (_ime, status, reason) => {
    const store = memStore({ accessToken: 'old', refreshToken: 'r', expiresAt: 5_000, email: '', userId: '' });
    const uzroci: string[] = [];
    const impl = (async () => { if (status === null) throw new TypeError('Failed to fetch'); return res(status); }) as unknown as typeof fetch;
    expect(await getValidAccessToken(CFG, store, impl, 10_000, (r) => uzroci.push(r))).toBeNull();
    expect(uzroci).toEqual([reason]);
  });
  it('bez spremljene sesije nema uzroka: to nije neuspjeh', async () => {
    const onFailure = vi.fn();
    expect(await getValidAccessToken(CFG, memStore(null), fetchOnce(res(500)), 10_000, onFailure)).toBeNull();
    expect(onFailure).not.toHaveBeenCalled();
  });
  it('utrka rotacije: paralelni poziv već spremio novu sesiju -> ne gazi je s null', async () => {
    const fresh: Session = { accessToken: 'new-other', refreshToken: 'rotated', expiresAt: 1_000_000, email: '', userId: '' };
    let calls = 0, savedNull = false;
    const store: SessionStore = {
      load: () => (++calls === 1
        ? { accessToken: 'old', refreshToken: 'old-r', expiresAt: 5_000, email: '', userId: '' }
        : fresh),
      save: (v) => { if (v === null) savedNull = true; },
    };
    // Naš poziv dobije fatalni 400 (token je već rotiran), ali store već ima valjanu sesiju.
    const token = await getValidAccessToken(CFG, store, fetchOnce(res(400)), 10_000);
    expect(token).toBe('new-other');
    expect(savedNull).toBe(false);
  });
});

describe('signInAnonymously', () => {
  const anonBody = {
    access_token: 'jwt-anon', refresh_token: 'refresh-anon', expires_in: 3600,
    user: { id: 'user-anon', email: '', is_anonymous: true },
  };

  it('gadja /auth/v1/signup s praznim tijelom i vraca anonimnu sesiju', async () => {
    let url = '', init: any = null;
    const out = await signInAnonymously(CFG, fetchOnce(res(200, anonBody), (u, i) => { url = u; init = i; }), 5_000);
    expect(url).toBe('https://proj.supabase.co/auth/v1/signup');
    expect(init.body).toBe('{}');
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.session.userId).toBe('user-anon');
      expect(out.session.isAnonymous).toBe(true);
      expect(out.session.email).toBe('');
    }
  });

  it('ne prekida poslani signup i nakon isteka UI cekanja', async () => {
    const controller = new AbortController();
    let seenSignal: AbortSignal | undefined;
    let submitted = false;
    const out = await signInAnonymously(CFG, fetchOnce(res(200, anonBody), (_url, init) => {
      seenSignal = init.signal as AbortSignal | undefined;
    }), 5_000, async () => undefined, controller.signal, () => {
      submitted = true;
      controller.abort();
    });

    expect(out.ok).toBe(true);
    expect(submitted).toBe(true);
    expect(seenSignal).toBeUndefined();
  });

  it('ne salje signup ako je UI odustao dok se ceka captcha', async () => {
    const controller = new AbortController();
    let called = false;
    const captcha = async () => {
      controller.abort();
      return undefined;
    };
    const out = await signInAnonymously(CFG, (async () => { called = true; return res(200, anonBody); }) as unknown as typeof fetch, 5_000, captcha, controller.signal);

    expect(out.ok).toBe(false);
    expect(called).toBe(false);
  });

  it('ne trazi captcha ni ne salje signup ako je store vec zauzet', async () => {
    let captchaCalled = false;
    let signupCalled = false;
    const out = await signInAnonymously(
      CFG,
      (async () => { signupCalled = true; return res(200, anonBody); }) as unknown as typeof fetch,
      5_000,
      async () => { captchaCalled = true; return undefined; },
      undefined,
      undefined,
      () => false,
    );

    expect(out.ok).toBe(false);
    expect(captchaCalled).toBe(false);
    expect(signupCalled).toBe(false);
  });

  it('ponovno provjerava je li store zauzet nakon captcha i prije slanja', async () => {
    let releaseCaptcha!: () => void;
    let canSubmit = true;
    let signupCalled = false;
    let submitted = false;
    const pending = signInAnonymously(
      CFG,
      (async () => { signupCalled = true; return res(200, anonBody); }) as unknown as typeof fetch,
      5_000,
      () => new Promise<string | undefined>((resolve) => { releaseCaptcha = () => resolve(undefined); }),
      undefined,
      () => { submitted = true; },
      () => canSubmit,
    );
    await Promise.resolve();
    canSubmit = false;
    releaseCaptcha();

    expect(await pending).toEqual({ ok: false, message: 'mrežna greška' });
    expect(signupCalled).toBe(false);
    expect(submitted).toBe(false);
  });

  it('422 s potvrdom da su anonimne prijave iskljucene trazi prijavu e-mailom', async () => {
    const poKodu = await signInAnonymously(CFG, fetchOnce(res(422, { error_code: 'anonymous_provider_disabled' })));
    expect(poKodu).toEqual({ ok: false, message: 'anonimna prijava nije uključena', reason: 'sign_in_required' });
    // Stariji GoTrue nema `error_code`, samo opis.
    const poOpisu = await signInAnonymously(CFG, fetchOnce(res(422, { msg: 'Anonymous sign-ins are disabled' })));
    expect(poOpisu).toMatchObject({ reason: 'sign_in_required' });
  });

  it.each([
    ['422 bez poznatog razloga', 422, {}, 'unknown'],
    ['422 iskljucena registracija', 422, { error_code: 'signup_disabled' }, 'unknown'],
    ['401', 401, {}, 'unknown'],
    ['429', 429, {}, 'rate_limited'],
    ['500', 500, {}, 'unavailable'],
    ['400 captcha', 400, { error_code: 'captcha_failed' }, 'captcha'],
  ] as const)('%s nije potvrda da je prijava potrebna', async (_ime, status, tijelo, reason) => {
    expect(await signInAnonymously(CFG, fetchOnce(res(status, tijelo)))).toMatchObject({ ok: false, reason });
  });

  it('bez konfiguracije ne zove mrezu', async () => {
    let called = false;
    const out = await signInAnonymously({ supabaseUrl: '', anonKey: '' }, (async () => { called = true; return res(200); }) as unknown as typeof fetch);
    expect(out.ok).toBe(false);
    expect(called).toBe(false);
  });

  it('e-mail sesija NIJE oznacena kao anonimna', () => {
    expect(parseTokenResponse(tokenBody, 0)!.isAnonymous).toBe(false);
  });
});

/**
 * Audit P0-07. `signInAnonymously` je u komentaru obecavao nadogradnju na e-mail "bez gubitka
 * popravaka (isti user_id)", a jedini tok koji je sucelje nudilo bio je `requestEmailOtp` s
 * `create_user: true`, sto za nepoznat e-mail radi NOV racun s NOVIM uuid-om. Svih 18 repair
 * poslova u produkciji pripada anonimnim racunima, pa je to pogadjalo svakoga tko se prijavi.
 *
 * Ovi testovi zato prvo drze MEHANIZAM (koji endpoint, koji tip, ciji token), jer se upravo na
 * tome kvar dogodio, a tek onda sretan slucaj.
 */
describe('linkEmailToAnonymous (P0-07)', () => {
  it('gadja PUT /auth/v1/user s TOKENOM ANONIMNE SESIJE, ne /otp', async () => {
    let seenUrl = '', seenInit: RequestInit | null = null;
    const out = await linkEmailToAnonymous(
      CFG, 'anon-jwt', 'a@b.hr',
      fetchOnce(res(200, {}), (u, i) => { seenUrl = u; seenInit = i; }),
    );
    expect(out).toEqual({ ok: true, pendingConfirmation: true });
    expect(seenUrl).toBe('https://proj.supabase.co/auth/v1/user');
    expect(seenInit!.method).toBe('PUT');
    // Kljucno: identitet dolazi iz ANONIMNE sesije, pa GoTrue mijenja POSTOJECEG korisnika.
    expect((seenInit!.headers as Record<string, string>).Authorization).toBe('Bearer anon-jwt');
    const body = JSON.parse(String(seenInit!.body));
    expect(body.email).toBe('a@b.hr');
    // Ne smije nositi create_user: to je ono sto pravi nov racun.
    expect(body.create_user).toBeUndefined();
  });

  it('s redirectTo potvrda e-maila vraca na isti origin kroz query redirect_to (T49)', async () => {
    let seenUrl = '';
    await linkEmailToAnonymous(CFG, 'anon-jwt', 'a@b.hr', fetchOnce(res(200, {}), (u) => { seenUrl = u; }), 'https://lekta.hr/moji-radovi/');
    expect(new URL(seenUrl).searchParams.get('redirect_to')).toBe('https://lekta.hr/moji-radovi/');
  });

  it('bez tokena ne pokusava nista (nema identiteta koji bi se povezao)', async () => {
    let called = false;
    const out = await linkEmailToAnonymous(
      CFG, '', 'a@b.hr',
      (async () => { called = true; return res(200); }) as unknown as typeof fetch,
    );
    expect(out).toEqual({ ok: false, reason: 'unauthorized', message: 'nedostaje prijava' });
    expect(called).toBe(false);
  });

  it('odbija neispravan e-mail prije mreze', async () => {
    let called = false;
    const out = await linkEmailToAnonymous(
      CFG, 'anon-jwt', 'nije-email',
      (async () => { called = true; return res(200); }) as unknown as typeof fetch,
    );
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('invalid_email');
    expect(called).toBe(false);
  });

  it('zauzet e-mail je VLASTIT ishod, ne generic greska', async () => {
    const out = await linkEmailToAnonymous(
      CFG, 'anon-jwt', 'a@b.hr',
      fetchOnce(res(422, { error_code: 'email_exists', msg: 'Email address already registered' })),
    );
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('email_taken');
  });

  it('racun koji vise nije anoniman se razlikuje od zauzetog e-maila', async () => {
    const out = await linkEmailToAnonymous(
      CFG, 'jwt', 'a@b.hr',
      fetchOnce(res(422, { error_code: 'manual_linking_disabled', msg: 'anonymous user required' })),
    );
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('not_anonymous');
  });

  it('istekla sesija se javlja kao unauthorized, ne kao mrezna greska', async () => {
    const out = await linkEmailToAnonymous(CFG, 'stari-jwt', 'a@b.hr', fetchOnce(res(401)));
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('unauthorized');
  });
});

describe('confirmEmailLink (P0-07)', () => {
  it('koristi tip email_change, ne email (email bi vratio DRUGI racun)', async () => {
    let seenInit: RequestInit | null = null;
    const out = await confirmEmailLink(
      CFG, 'a@b.hr', '123456', 'user-1',
      fetchOnce(res(200, tokenBody), (_u, i) => { seenInit = i; }), 1_000_000,
    );
    expect(out.ok).toBe(true);
    expect(JSON.parse(String(seenInit!.body)).type).toBe('email_change');
  });

  it('zadrzava ISTI user_id i donosi e-mail na racun', async () => {
    const out = await confirmEmailLink(
      CFG, 'a@b.hr', '123456', 'user-1', fetchOnce(res(200, tokenBody)), 1_000_000,
    );
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.session.userId).toBe('user-1');
      expect(out.session.email).toBe('a@b.hr');
    }
  });

  it('ODBIJA sesiju s drugim uuid-om, umjesto da je tiho spremi', async () => {
    // Ovo je tocno kvar P0-07: korisnik bi mislio da su popravci sacuvani, a bio bi na
    // napustenom racunu. Radije odbijamo nego da lazemo.
    const drugi = { ...tokenBody, user: { id: 'user-DRUGI', email: 'a@b.hr' } };
    const out = await confirmEmailLink(
      CFG, 'a@b.hr', '123456', 'user-1', fetchOnce(res(200, drugi)), 1_000_000,
    );
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.message).toMatch(/isti račun/);
  });

  it('prazan kod ne ide na mrezu', async () => {
    let called = false;
    const out = await confirmEmailLink(
      CFG, 'a@b.hr', '  ', 'user-1',
      (async () => { called = true; return res(200); }) as unknown as typeof fetch,
    );
    expect(out.ok).toBe(false);
    expect(called).toBe(false);
  });

  it('netocan kod se javlja razumljivo', async () => {
    const out = await confirmEmailLink(CFG, 'a@b.hr', '000000', 'user-1', fetchOnce(res(401)));
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.message).toMatch(/nije točan/);
  });
});

/** Poruke ovog modula idu izravno u obrazac prijave, pa ne smiju nositi tekst preglednika ni brojcani status. */
describe('poruke neuspjeha su hrvatske i bez tehnickih detalja', () => {
  const POZIVI: ReadonlyArray<readonly [string, (f: typeof fetch) => Promise<{ ok: boolean; message?: string }>]> = [
    ['requestEmailOtp', (f) => requestEmailOtp(CFG, 'a@b.hr', f)],
    ['verifyEmailOtp', (f) => verifyEmailOtp(CFG, 'a@b.hr', '123456', f)],
    ['signInAnonymously', (f) => signInAnonymously(CFG, f)],
    ['signInWithPassword', (f) => signInWithPassword(CFG, 'a@b.hr', 'lozinka123', f)],
    ['setPassword', (f) => setPassword(CFG, 'jwt', 'lozinka123', f)],
    ['linkEmailToAnonymous', (f) => linkEmailToAnonymous(CFG, 'jwt', 'a@b.hr', f)],
    ['confirmEmailLink', (f) => confirmEmailLink(CFG, 'a@b.hr', '123456', 'user-1', f)],
    ['refreshSession', (f) => refreshSession(CFG, 'r', f)],
  ];
  it.each(POZIVI)('%s', async (_ime, zovi) => {
    const pad = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    const tijelo = { msg: 'Internal database error', error_code: 'unexpected_failure' };
    expect((await zovi(pad)).message).toMatch(/poslužitelj trenutačno nije dostupan/i);
    expect((await zovi(fetchOnce(res(500, tijelo)))).message).toMatch(/poslužitelj trenutačno nije dostupan/i);
    expect((await zovi(fetchOnce(res(429, tijelo)))).message).toBe('previše pokušaja, pričekaj minutu');
    const ostalo = await zovi(fetchOnce(res(418, tijelo)));
    expect(ostalo.ok).toBe(false);
    expect(ostalo.message).toMatch(/nije uspje?l[aio]/);
    expect(ostalo.message).not.toMatch(/\d|database|unexpected/i);
  });
});

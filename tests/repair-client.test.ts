import { encodeRepairFrame } from '../src/report/repair-framing';
import { describe, it, expect } from 'vitest';

import {
  decodeBase64,
  buildRepairMeta,
  uploadRepair,
  repairStorageNoteHtml,
  REPAIR_MAX_REFERENCES,
  type RepairMeta,
} from '../src/report/repair-client';
import { recoveryFor } from '../src/repair/recovery-policy';
import { TERMS_VERSION } from '../src/legal/legal-content';

const config = { endpoint: 'https://edge/repair-docx' };

function res(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function b64(bytes: number[]): string {
  return btoa(String.fromCharCode(...bytes));
}

function meta(over: Partial<RepairMeta> = {}): RepairMeta {
  return {
    workType: 'diplomski',
    signals: { words: 12000, titleMarker: 'graduate' },
    requests: [{ fixerId: 'font-fixer', ruleId: 'font', params: { fontName: 'Times New Roman' } }],
    fileName: 'moj-rad.docx',
    consentVersion: TERMS_VERSION,
    ...over,
  };
}

describe('decodeBase64', () => {
  it('round-trip poznatih bajtova', () => {
    const bytes = [0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x7f];
    expect(Array.from(decodeBase64(b64(bytes)))).toEqual(bytes);
  });
  it('prazan string -> prazan niz', () => {
    expect(decodeBase64('').length).toBe(0);
  });
});

describe('buildRepairMeta (sanitizacija)', () => {
  const requests = [{ fixerId: 'font-fixer', ruleId: 'font', params: {} }];

  it('mapira nepoznatu vrstu rada u zavrsni (fallback)', () => {
    expect(buildRepairMeta({ workType: 'nesto', requests }).workType).toBe('zavrsni');
  });
  it('zadrzava valjanu naplatnu vrstu', () => {
    expect(buildRepairMeta({ workType: 'doktorski', requests }).workType).toBe('doktorski');
  });

  /**
   * OCEKIVANJE OBRNUTO 2026-08-17 (audit DOCX-01/02). Ranija verzija ovog testa TVRDILA je da
   * meta nosi `parsedStructure`, dakle naslov, autora i naslove poglavlja. Naslovi poglavlja su
   * doslovan tekst rada, a server ih je koristio samo kao presence-check: otisak se racuna iz
   * bajtova uploadanog zipa (RE-18). Polje je zato uklonjeno i ovaj test sada cuva da se NE
   * vrati, jer bi povratak bio tihi regres u privatnosti koji nista ne bi srusilo.
   */
  it('ne salje naslov, autora ni naslove poglavlja', () => {
    const m = buildRepairMeta({ workType: 'diplomski', requests, words: 9000, titleMarker: 'graduate' });
    expect('parsedStructure' in m).toBe(false);
    expect(m.signals).toEqual({ words: 9000, titleMarker: 'graduate' });
    const flat = JSON.stringify(m);
    expect(flat).not.toMatch(/paragraph|excerpt|fullText|headings|title"|author/i);
  });
  it('izostavlja opcijska polja kad ih nema', () => {
    const m = buildRepairMeta({ workType: 'zavrsni', requests });
    expect('profileStatus' in m).toBe(false);
    expect('confirmedMismatch' in m).toBe(false);
    expect(m.signals.words).toBe(null);
  });
  it('ukljucuje confirmedMismatch samo kad je true', () => {
    expect(buildRepairMeta({ workType: 'zavrsni', requests, confirmedMismatch: true }).confirmedMismatch).toBe(true);
    expect('confirmedMismatch' in buildRepairMeta({ workType: 'zavrsni', requests, confirmedMismatch: false })).toBe(false);
  });
  it('WS-6.3: uvijek zigose consentVersion tekucim TERMS_VERSION (server ga trajno biljezi)', () => {
    const m = buildRepairMeta({ workType: 'zavrsni', requests });
    expect(m.consentVersion).toBe(TERMS_VERSION);
  });

  describe('K4: reference za provjeru u korpusu', () => {
    const base = { workType: 'zavrsni', requests } as const;

    it('salje samo naslov i godinu (nista suvisno)', () => {
      const m = buildRepairMeta({ ...base, references: [{ title: '  Sekundarna hipertenzija  ', year: 2014 }] });
      expect(m.references).toEqual([{ title: 'Sekundarna hipertenzija', year: 2014 }]);
    });

    it('izbacuje reference bez naslova (kljuc korpusa je naslov)', () => {
      const m = buildRepairMeta({ ...base, references: [{ title: '   ', year: 2014 }, { title: 'Ima naslov', year: null }] });
      expect(m.references).toEqual([{ title: 'Ima naslov', year: null }]);
    });

    it('nevaljana godina postaje null, ne NaN (NaN bi u JSON-u pao na null tiho)', () => {
      const m = buildRepairMeta({ ...base, references: [{ title: 'Rad', year: Number.NaN }] });
      expect(m.references![0].year).toBe(null);
    });

    it('kapira popis, ne salje neogranicenu literaturu', () => {
      const many = Array.from({ length: REPAIR_MAX_REFERENCES + 25 }, (_, i) => ({ title: `Rad ${i}`, year: 2020 }));
      expect(buildRepairMeta({ ...base, references: many }).references).toHaveLength(REPAIR_MAX_REFERENCES);
    });

    it('bez referenci polje uopce ne postoji (nema provjere)', () => {
      expect('references' in buildRepairMeta(base)).toBe(false);
      expect('references' in buildRepairMeta({ ...base, references: [] })).toBe(false);
      expect('references' in buildRepairMeta({ ...base, references: [{ title: '', year: null }] })).toBe(false);
    });
  });
});

describe('uploadRepair: sourceCheck je DODATAK, nikad uvjet', () => {
  const ok = (extra: Record<string, unknown>) =>
    uploadRepair(config, 'jwt', new Uint8Array([1]), meta(), async () =>
      res(200, { docxBase64: b64([0x50, 0x4b]), ...extra }));

  it('procita valjan sourceCheck', async () => {
    const out = await ok({ sourceCheck: { found: [{ index: 2, verdict: 'weak', score: 0.71, matchedTitle: 'Naslov', where: 'FFZG', url: 'https://x/1' }], checked: 5, total: 9, truncated: true } });
    expect(out.kind).toBe('ok');
    if (out.kind !== 'ok') return;
    expect(out.sourceCheck).toEqual({
      found: [{ index: 2, verdict: 'weak', score: 0.71, matchedTitle: 'Naslov', where: 'FFZG', url: 'https://x/1' }],
      checked: 5, total: 9, truncated: true,
    });
  });

  it('stari server bez K3 (nema polja) -> null, popravak SVEJEDNO stize', async () => {
    const out = await ok({ fileName: 'a.docx' });
    expect(out.kind).toBe('ok');
    if (out.kind === 'ok') expect(out.sourceCheck).toBe(null);
  });

  it('smece umjesto objekta -> null, bez rusenja', async () => {
    for (const junk of [null, 'da', 42, {}, { found: 'ne-niz', checked: 1, total: 1 }, { found: [], checked: 1, total: 0 }]) {
      const out = await ok({ sourceCheck: junk });
      expect(out.kind).toBe('ok');
      if (out.kind === 'ok') expect(out.sourceCheck).toBe(null);
    }
  });

  it('odbacuje verdikt koji korpus NE SMIJE donijeti (not-found)', async () => {
    const out = await ok({ sourceCheck: { found: [{ index: 0, verdict: 'not-found', score: 0.1, matchedTitle: 'X', where: 'Y', url: null }], checked: 1, total: 1 } });
    if (out.kind === 'ok') expect(out.sourceCheck!.found).toEqual([]);
  });

  it('checked veci od total se skresa (brojac ne smije lagati na vise)', async () => {
    const out = await ok({ sourceCheck: { found: [], checked: 99, total: 4 } });
    if (out.kind === 'ok') expect(out.sourceCheck).toEqual({ found: [], checked: 4, total: 4, truncated: false });
  });

  it('checked < total je djelomicno i kad server ne posalje zastavicu', async () => {
    const out = await ok({ sourceCheck: { found: [], checked: 2, total: 7 } });
    if (out.kind === 'ok') expect(out.sourceCheck!.truncated).toBe(true);
  });
});

describe('uploadRepair', () => {
  it('bez endpointa -> error', async () => {
    const out = await uploadRepair({ endpoint: '' }, 'jwt', new Uint8Array([1]), meta());
    expect(out.kind).toBe('error');
  });

  it('200 -> dekodiran docx + changelog + fileName + jobId', async () => {
    const out = await uploadRepair(config, 'jwt', new Uint8Array([0x50, 0x4b]), meta(), async () =>
      res(200, { docxBase64: b64([0x50, 0x4b, 0x03, 0x04]), fileName: 'x-popravljeno.docx', changelog: [{ ruleId: 'font', beforeLabel: 'Arial', afterLabel: 'TNR' }], skipped: ['margine'], slotId: 's1', jobId: 'j1' }),
    );
    expect(out.kind).toBe('ok');
    if (out.kind === 'ok') {
      expect(Array.from(out.docxBytes)).toEqual([0x50, 0x4b, 0x03, 0x04]);
      expect(out.fileName).toBe('x-popravljeno.docx');
      expect(out.changelog).toHaveLength(1);
      expect(out.skipped).toEqual(['margine']);
      expect(out.jobId).toBe('j1');
      expect(out.localRepair).toBe(null);
    }
  });

  it('prenosi samo strukturirane potvrde za potpisani local repair ugovor', () => {
    const confirmations = [{
      requestIndex: 0,
      confirmationText: 'Potvrđujem promjenu naslova.',
      confirmedAt: '2026-08-24T19:00:00.000Z',
    }];
    const m = buildRepairMeta({
      workType: 'zavrsni',
      parsedStructure: { title: 'Naslov', author: 'Autor', headings: [] },
      requests: [{ fixerId: 'heading-case-fixer', ruleId: 'heading-case', params: { levels: [1] } }],
      confirmations,
    });
    expect(m.confirmations).toEqual(confirmations);
  });

  it('200 prenosi samo strogo valjan jednokratni WordReplica launch', async () => {
    const jobId = '33333333-3333-4333-8333-333333333333';
    const localRepair = {
      version: 1,
      jobId,
      claimToken: 'A'.repeat(43),
      expiresAt: '2026-08-25T19:00:00.000Z',
    };
    const out = await uploadRepair(config, 'jwt', new Uint8Array([0x50, 0x4b]), meta(), async () =>
      res(200, { docxBase64: b64([0x50, 0x4b, 0x03, 0x04]), jobId, localRepair }),
    );

    expect(out.kind).toBe('ok');
    if (out.kind === 'ok') expect(out.localRepair).toEqual(localRepair);
  });

  it('200 odbacuje nevaljan WordReplica launch bez kvarenja serverskog rezultata', async () => {
    const out = await uploadRepair(config, 'jwt', new Uint8Array([0x50, 0x4b]), meta(), async () =>
      res(200, {
        docxBase64: b64([0x50, 0x4b, 0x03, 0x04]),
        jobId: '33333333-3333-4333-8333-333333333333',
        localRepair: { version: 1, jobId: 'drugi-posao', claimToken: 'kratak', expiresAt: 'sutra' },
      }),
    );

    expect(out.kind).toBe('ok');
    if (out.kind === 'ok') expect(out.localRepair).toBe(null);
  });

  it('200 bez docxBase64 -> error', async () => {
    const out = await uploadRepair(config, 'jwt', new Uint8Array([1]), meta(), async () => res(200, { changelog: [] }));
    expect(out.kind).toBe('error');
  });

  it('salje Authorization header i FormData s file + meta', async () => {
    let seen: RequestInit | undefined;
    await uploadRepair(config, 'jwt-token', new Uint8Array([0x50, 0x4b]), meta(), async (_url, init) => {
      seen = init;
      return res(200, { docxBase64: b64([1]) });
    });
    // Prvo dokazi da je zahtjev POSLAN: bez ovoga `seen?.headers` kratko spoji na undefined i
    // test pukne TypeErrorom umjesto da padne na tvrdnji (oxlint P1-20).
    expect(seen).toBeTruthy();
    expect((seen!.headers as Record<string, string>).Authorization).toBe('Bearer jwt-token');
    // FormData ne smije imati rucno postavljen content-type (boundary postavlja runtime).
    expect((seen!.headers as Record<string, string>)['content-type']).toBeUndefined();
    const body = seen?.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    const sentMeta = JSON.parse(String(body.get('meta')));
    expect(sentMeta.workType).toBe('diplomski');
    expect(sentMeta.signals).toEqual({ words: 12000, titleMarker: 'graduate' });
    expect(body.get('file')).toBeInstanceOf(Blob);
  });

  it.each([
    [409, { error: 'stale_profile_rule' }],
    [422, { error: 'no_live_fixers', reason: 'stale_profile_rule' }],
  ] as const)('povučeno pravilo (%i) traži novu analizu, bez poziva na kupnju', async (status, data) => {
    const out = await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(status, data));
    expect(out).toMatchObject({ kind: 'stale_profile_rule', message: expect.stringMatching(/osvježi.*analizu/i) });
  });

  it.each([null, {}, { error: 'other', workType: 'diplomski' }, { error: 'tier_mismatch' }])(
    'nepoznat ili nepotpun odgovor 409 ne nudi kupnju (%j)', async (body) => {
      const out = await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(409, body));
      expect(out.kind).toBe('error');
    },
  );

  it('409 -> tier_mismatch s predlozenim tierom (suggestedWorkType)', async () => {
    const out = await uploadRepair(config, 'j', new Uint8Array([1]), meta({ workType: 'seminarski' }), async () => res(409, { error: 'tier_mismatch', suggestedWorkType: 'diplomski' }));
    expect(out).toEqual({ kind: 'tier_mismatch', suggestedWorkType: 'diplomski' });
  });

  it('409 bez suggestedWorkType -> pada na workType iz odgovora', async () => {
    const out = await uploadRepair(config, 'j', new Uint8Array([1]), meta({ workType: 'seminarski' }), async () => res(409, { error: 'tier_mismatch', workType: 'zavrsni' }));
    expect(out).toEqual({ kind: 'tier_mismatch', suggestedWorkType: 'zavrsni' });
  });

  it('402 -> paywall s vrstom rada', async () => {
    const out = await uploadRepair(config, 'j', new Uint8Array([1]), meta({ workType: 'diplomski' }), async () => res(402, { workType: 'diplomski' }));
    expect(out).toEqual({ kind: 'paywall', workType: 'diplomski' });
  });

  it('mapira 429/401/413/415', async () => {
    expect((await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(429, {}))).kind).toBe('rate_limited');
    expect((await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(401, {}))).kind).toBe('unauthorized');
    expect((await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(413, {}))).kind).toBe('too_large');
    expect((await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(415, {}))).kind).toBe('invalid_docx');
  });

  // RE-33: 429 nosi razlog da poruka ne tvrdi "besplatnih" i kad je posrijedi placeni strop ili
  // dijeljeni IP-cap (korisnik osobno nije nista potrosio).
  it('429 nosi reason kad ga server posalje (free_user/free_ip/free_total/paid_daily/attempts_daily)', async () => {
    for (const reason of ['free_user', 'free_ip', 'free_total', 'paid_daily', 'attempts_daily'] as const) {
      const out = await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(429, { reason }));
      expect(out).toEqual({ kind: 'rate_limited', reason });
    }
  });

  it('503 unavailable je privremena poruka s ponovnim pokusajem, ne "neocekivani odgovor"', async () => {
    const out = await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(503, { error: 'unavailable' }));
    expect(out).toMatchObject({ kind: 'error', status: 503, code: 'unavailable' });
    const recovery = recoveryFor(out, 'after-send');
    expect(recovery).toMatchObject({ action: 'retry', retryAllowed: true });
    expect(recovery.message).toContain('privremeno nije dostupan');
  });

  it('429 bez reason (stari server) -> reason undefined, ne baca', async () => {
    const out = await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(429, {}));
    expect(out).toEqual({ kind: 'rate_limited', reason: undefined });
  });

  it('429 s nepoznatim reason stringom se odbacuje (whitelist)', async () => {
    const out = await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(429, { reason: 'nesto-drugo' }));
    expect(out).toEqual({ kind: 'rate_limited', reason: undefined });
  });

  it('422 no_live_fixers vs ostalo', async () => {
    expect((await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(422, { error: 'no_live_fixers' }))).kind).toBe('no_live_fixers');
    expect((await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(422, { error: 'invalid_docx' }))).kind).toBe('invalid_docx');
  });

  it('WS-6.3: 400 consent_required -> error s uputom za osvjezavanje', async () => {
    const out = await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(400, { error: 'consent_required', termsVersion: '2026-07-19' }));
    expect(out.kind).toBe('error');
    expect((out as { message: string }).message).toMatch(/privol|Uvjeti/i);
  });

  it('mrezna greska -> error', async () => {
    const out = await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => { throw new Error('offline'); });
    expect(out).toMatchObject({ kind: 'error', message: 'offline' });
  });

  // Prekid (istekao rok) mora imati vlastitu poruku: kao "mrezna greska" bi izgledao kao kvar
  // posluzitelja, a korisnik treba znati da moze samo ponoviti.
  it('AbortError -> vlastita poruka o prekidu, ne genericka mrezna greska', async () => {
    const out = await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => {
      const e = new Error('The operation was aborted');
      e.name = 'AbortError';
      throw e;
    });
    expect(out.kind).toBe('error');
    expect((out as { message: string }).message).toMatch(/predugo|prekinut/i);
  });

  it('signal se prosljedjuje fetchu samo kad je zadan', async () => {
    let seen: unknown = 'nije pozvano';
    const spy = async (_u: unknown, init: any) => { seen = 'signal' in (init ?? {}); return res(200, { docxBase64: '', changelog: [] }); };
    await uploadRepair(config, 'j', new Uint8Array([1]), meta(), spy as unknown as typeof fetch);
    expect(seen).toBe(false);
    const ac = new AbortController();
    await uploadRepair(config, 'j', new Uint8Array([1]), meta(), spy as unknown as typeof fetch, { signal: ac.signal });
    expect(seen).toBe(true);
  });
});

/**
 * KLIJENT MORA ZNATI OBA OBLIKA ODGOVORA (audit DOCX-05).
 *
 * Deploy nije atomaran: nova stranica se moze naci pred starim serverom (koji ne zna binarni
 * oblik) i stara stranica pred novim (koja ne salje zaglavlje pa dobiva JSON). Ako klijent zna
 * samo jedan oblik, popravak pukne u prijelaznom razdoblju, a to je tocno trenutak kad korisnik
 * ne moze razumjeti zasto.
 *
 * Test drzi i jace svojstvo: oba oblika daju ISTI ishod, do polja. Bez toga bi se razlike uvlacile
 * tiho (npr. `unknownFixers` koji server salje, a jedna grana ga ne cita).
 */
describe('uploadRepair prihvaca binarni I JSON oblik', () => {
  const docx = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0x80]);
  const serverMeta = {
    fileName: 'rad-popravljeno.docx',
    changelog: [{ before: 'Times', after: 'Times New Roman' }],
    skipped: ['neka-stavka'],
    skippedReasons: { 'neka-stavka': 'unsupported-structure' },
    unknownFixers: ['nepoznat-fixer'],
    slotId: 'slot-1',
    jobId: 'job-1',
    storagePending: true,
    sourceCheck: null,
  };

  const config = { endpoint: 'https://primjer.supabase.co/functions/v1/repair-docx' };
  const meta = { workType: 'diplomski', signals: { words: 1, titleMarker: null }, requests: [], consentVersion: 'v' } as never;

  it('binarni oblik: cita okvir i vraca ok', async () => {
    let sentHeader: string | undefined;
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      sentHeader = (init?.headers as Record<string, string>)?.['X-Lekta-Response'];
      return new Response(encodeRepairFrame(serverMeta, docx) as unknown as BodyInit, {
        status: 200,
        headers: { 'content-type': 'application/x-lekta-repair' },
      });
    }) as unknown as typeof fetch;

    const out = await uploadRepair(config, 'token', docx, meta, fetchImpl);
    expect(sentHeader, 'klijent mora zatraziti binarni oblik').toBe('binary');
    expect(out.kind).toBe('ok');
    if (out.kind !== 'ok') return;
    expect(Array.from(out.docxBytes)).toEqual(Array.from(docx));
    expect(out.fileName).toBe('rad-popravljeno.docx');
    expect(out.unknownFixers).toEqual(['nepoznat-fixer']);
    expect(out.skippedReasons).toEqual({ 'neka-stavka': 'unsupported-structure' });
    expect(out.storagePending).toBe(true);
  });

  it('JSON oblik (stariji server) i dalje radi', async () => {
    const b64 = Buffer.from(docx).toString('base64');
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ docxBase64: b64, ...serverMeta }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;

    const out = await uploadRepair(config, 'token', docx, meta, fetchImpl);
    expect(out.kind).toBe('ok');
    if (out.kind !== 'ok') return;
    expect(Array.from(out.docxBytes)).toEqual(Array.from(docx));
    expect(out.unknownFixers).toEqual(['nepoznat-fixer']);
    expect(out.skippedReasons).toEqual({ 'neka-stavka': 'unsupported-structure' });
  });

  it('oba oblika daju ISTI ishod (razlika je samo u prijenosu)', async () => {
    const b64 = Buffer.from(docx).toString('base64');
    const binarni = await uploadRepair(config, 't', docx, meta, (async () =>
      new Response(encodeRepairFrame(serverMeta, docx) as unknown as BodyInit, {
        status: 200, headers: { 'content-type': 'application/x-lekta-repair' },
      })) as unknown as typeof fetch);
    const jsonski = await uploadRepair(config, 't', docx, meta, (async () =>
      new Response(JSON.stringify({ docxBase64: b64, ...serverMeta }), {
        status: 200, headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch);
    expect(binarni).toEqual(jsonski);
  });

  it('krnji binarni odgovor daje jasnu gresku, ne ostecen dokument', async () => {
    const frame = encodeRepairFrame(serverMeta, docx);
    new DataView(frame.buffer).setUint32(0, frame.length + 999, true);
    const fetchImpl = (async () =>
      new Response(frame as unknown as BodyInit, {
        status: 200, headers: { 'content-type': 'application/x-lekta-repair' },
      })) as unknown as typeof fetch;
    const out = await uploadRepair(config, 't', docx, meta, fetchImpl);
    expect(out.kind).toBe('error');
  });
});

describe('granice zahtjeva prije slanja i razumljive poruke za prevelik recept', () => {
  const typography = (count: number) => ({
    version: 1,
    categories: [{ category: 'multiple-spaces', consent: true }],
    operations: Array.from({ length: count }, (_, i) => ({ id: `t-${i}`, category: 'multiple-spaces', paragraphIndex: i + 1, textNodeIndex: 0, nodeKind: 'text', start: 0, end: 2, before: '  ', replacementText: ' ', anchorFingerprint: `f${i}`, confirmed: true })),
  });

  it('prevelik recept se odbija PRIJE slanja, s porukom koja kaze sto odznaciti', async () => {
    let called = 0;
    const out = await uploadRepair(config, 'j', new Uint8Array([1]), meta({ requests: [{ fixerId: 'croatian-typography-fixer', ruleId: 'tipografija', params: typography(2001) }] }), async () => { called += 1; return res(200, {}); });
    expect(called).toBe(0);
    expect(out).toMatchObject({ kind: 'request_too_large', ruleId: 'tipografija' });
    expect(out.kind === 'request_too_large' && out.message).toMatch(/previše tipografskih zahvata.*Dokument nije poslan/);
  });

  it('NEGATIVNA KONTROLA: tipografski recept duljeg rada (oko 300 KB) se salje', async () => {
    let called = 0;
    const params = typography(1500);
    expect(JSON.stringify(params).length).toBeGreaterThan(256 * 1024);
    await uploadRepair(config, 'j', new Uint8Array([1]), meta({ requests: [{ fixerId: 'croatian-typography-fixer', ruleId: 'tipografija', params }] }), async () => { called += 1; return res(500, {}); });
    expect(called).toBe(1);
  });

  it('serverski 400 s razlogom granice daje istu poruku, ne "neispravan zahtjev"', async () => {
    const m = meta({ requests: [{ fixerId: 'link-doi-fixer', ruleId: 'poveznice', params: {} }] });
    const out = await uploadRepair(config, 'j', new Uint8Array([1]), m, async () => res(400, { error: 'bad_request', reason: 'params-too-large', fixerId: 'link-doi-fixer' }));
    expect(out).toMatchObject({ kind: 'request_too_large', ruleId: 'poveznice' });
  });

  it('413 s razlogom recepta nije "dokument je prevelik"; 413 bez razloga jest', async () => {
    expect((await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(413, { error: 'payload_too_large', reason: 'meta_too_large' }))).kind).toBe('request_too_large');
    expect((await uploadRepair(config, 'j', new Uint8Array([1]), meta(), async () => res(413, { error: 'payload_too_large' }))).kind).toBe('too_large');
  });
});

describe('repairStorageNoteHtml (audit naplate M4)', () => {
  const BESPLATNO = 'ponovni popravak istog rada je besplatan';
  async function ishod(body: Record<string, unknown>) {
    const out = await uploadRepair(config, 'jwt', new Uint8Array([0x50, 0x4b]), meta(), async () =>
      res(200, { docxBase64: b64([0x50, 0x4b, 0x03, 0x04]), changelog: [], skipped: [], ...body }),
    );
    if (out.kind !== 'ok') throw new Error(`ocekivan ok, dobiven ${out.kind}`);
    return out;
  }

  it('placeni slot bez pohrane (jobId null, slotId postoji): preuzmi sada i besplatan ponovni popravak', async () => {
    const html = repairStorageNoteHtml(await ishod({ slotId: 's1', jobId: null, storagePending: false }));
    expect(html).toContain('Popravak nije spremljen u Moji popravci');
    expect(html).toContain(`Preuzmi sada; ${BESPLATNO}`);
  });

  it('negativne kontrole: bez slota, spremljeno i pohrana u tijeku ne obecavaju besplatan ponovni popravak', async () => {
    const bezSlota = repairStorageNoteHtml(await ishod({ jobId: null }));
    expect(bezSlota).toContain('ovdje je više neće biti');
    expect(bezSlota).not.toContain(BESPLATNO);
    expect(repairStorageNoteHtml(await ishod({ slotId: 's1', jobId: 'j1' }))).toContain('Datoteka je spremljena');
    expect(repairStorageNoteHtml(await ishod({ slotId: 's1', jobId: 'j1', storagePending: true }))).toContain('Kopija se sprema');
    expect(repairStorageNoteHtml(await ishod({ slotId: 's1', jobId: 'j1' }))).not.toContain(BESPLATNO);
  });
});

describe('T69: repair-client validira skippedActions i removedPackageParts iz odgovora', () => {
  async function ishod(body: Record<string, unknown>) {
    const out = await uploadRepair(config, 'jwt', new Uint8Array([0x50, 0x4b]), meta(), async () =>
      res(200, { docxBase64: b64([0x50, 0x4b, 0x03, 0x04]), changelog: [], skipped: [], ...body }),
    );
    if (out.kind !== 'ok') throw new Error(`ocekivan ok, dobiven ${out.kind}`);
    return out;
  }

  it('neispravni unosi se odbacuju po stavci, ispravni ostaju, ishod se ne rusi', async () => {
    const out = await ishod({
      skippedActions: { a: ['dobro', 7, '', 'x'.repeat(201)], b: 'nije niz', c: [null] },
      removedPackageParts: ['word/comments.xml', 3, ''],
    });
    expect(out.skippedActions).toEqual({ a: ['dobro'] });
    expect(out.removedPackageParts).toEqual(['word/comments.xml']);
  });

  it('NEGATIVNA KONTROLA: stari server bez polja, smece umjesto objekta i prazno ne daju polje', async () => {
    for (const body of [{}, { skippedActions: ['niz'], removedPackageParts: 'word/comments.xml' }, { skippedActions: { a: [] }, removedPackageParts: [] }]) {
      const out = await ishod(body);
      expect('skippedActions' in out).toBe(false);
      expect('removedPackageParts' in out).toBe(false);
    }
  });
});

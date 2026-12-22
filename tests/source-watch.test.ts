// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import {
  carryConfirmed, compareSource, coverage, decide, isShareable, linkKind, mergePages, mergeProposals, newDocuments, pageKey,
  proposalProblems, registryProblems, relevantDocuments, renderReport, reportAfterDecision, reportProblems, ruleImpact, safeLink, safeText,
} from '../scripts/source-watch/core.mjs';
import { findDates, mentionedYears, proposeDeadlines, sha256, targetYears } from '../scripts/source-watch/extract.mjs';
import { classifyHttpStatus, createFetcher, isPublicHttpUrl, parseRobots, USER_AGENT } from '../scripts/source-watch/fetcher.mjs';
import { buildBody, hasNews, publish, resultProblems } from '../scripts/source-watch/objavi.mjs';
import { runWatch } from '../scripts/source-watch/pregled.mjs';
import { readDocument, zipMember } from '../scripts/source-watch/read.mjs';
import { findUpcomingDeadline, isDeadlineTrusted } from '../src/submission/deadline-registry';
import type { AcademicDeadlineEntry } from '../src/submission/types';

const ROOT = join(import.meta.dirname, '..');
const TODAY = '2026-12-22';
const enc = (s: string) => new TextEncoder().encode(s);
const html = (body: string, title = 'Rokovi') => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
const readPage = (body: string) => readDocument({ url: 'https://f.example.hr/rokovi', contentType: 'text/html; charset=utf-8', bytes: enc(html(body)) });
const propose = async (body: string, docYears: number[] = []) => proposeDeadlines(await readPage(body), { todayIso: TODAY, docYears });

/** Najmanji valjan PDF: jedan redak teksta po stranici, bez vanjske datoteke. */
function pdf(pages: string[]): Uint8Array {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}]>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  pages.forEach((text, i) => {
    const stream = `BT /F1 10 Tf 20 700 Td (${text}) Tj ET`;
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 2000 800]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`, `<</Length ${stream.length}>>stream\n${stream}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return p; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return enc(out);
}

type Reply = { status?: number; body?: string | Uint8Array; headers?: Record<string, string> } | Error;
function fakeWeb(routes: Record<string, Reply>, options: Record<string, unknown> = {}) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetcher = createFetcher({
    sleep: async () => {}, ...options,
    fetchImpl: async (url: string, init: { headers: Record<string, string> }) => {
      calls.push({ url, headers: init.headers });
      const reply = routes[url] ?? (url.endsWith('/robots.txt') ? { status: 404 } : { status: 404 });
      if (reply instanceof Error) throw reply;
      const status = reply.status ?? 200;
      return new Response(status === 304 || status === 204 ? null : ((reply.body ?? '') as BodyInit), { status, headers: { 'content-type': 'text/html', ...reply.headers } });
    },
  });
  return { ...fetcher, calls };
}
const netError = () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });

describe('stanje izvora', () => {
  const bytes = enc('novi sadrzaj');
  const base = { snapshotHash: sha256('stari sadrzaj'), knownSha: undefined, format: 'pdf', snapshotFormat: 'pdf', freshText: 'novi', snapshotText: 'stari' };

  it('mreza, 403 i 5xx su nedostupno; samo 404 i 410 su nestalo; promijenjeno trazi stvaran sadrzaj', () => {
    for (const code of [403, 429, 500, 503]) expect(compareSource({ ...base, result: classifyHttpStatus(code) }).status).toBe('nedostupno');
    for (const code of [404, 410]) expect(compareSource({ ...base, result: classifyHttpStatus(code) }).status).toBe('nestalo');
    // Negativna kontrola: isti ulaz sa stvarnim novim sadrzajem jest promijenjen.
    expect(compareSource({ ...base, result: { kind: 'dohvaceno', bytes } }).status).toBe('promijenjeno');
  });

  it('stranica za prijavu ili arhiva umjesto dokumenta nije promjena dokumenta', () => {
    const result = { kind: 'dohvaceno', bytes };
    expect(compareSource({ ...base, result, format: 'html' }).status).toBe('nedostupno');
    expect(compareSource({ ...base, result, format: 'other' }).status).toBe('nedostupno');
  });

  it('isti vidljivi tekst mrezne stranice je isto, a isti tekst nove datoteke je promjena s napomenom', () => {
    const result = { kind: 'dohvaceno', bytes };
    const same = { ...base, result, freshText: 'Isti  tekst', snapshotText: 'isti tekst' };
    expect(compareSource({ ...same, format: 'html', snapshotFormat: 'html' }).status).toBe('isto');
    expect(compareSource(same)).toMatchObject({ status: 'promijenjeno', note: expect.stringContaining('tekst je jednak') });
  });

  it('javlja stoji li citat, a bez teksta dijela stranica ne tvrdi da ga nema', () => {
    const filler = 'Ostali tekst pravilnika. '.repeat(12);
    const rules = [{ profileId: 'p', ruleId: 'r', quote: 'Velicina slova je 12.' }];
    const old = `${filler} Veličina slova je 12.`;
    const state = (fresh: string, partial = false) => ruleImpact(rules, fresh, old, partial)[0].quoteState;
    expect(state(old)).toBe('citat i dalje stoji');
    expect(state(`${filler} Veličina slova je 11.`)).toBe('citat nije pronađen');
    expect(state(`${filler} Veličina slova je 11.`, true)).toBe('nije strojno provjerljivo');
  });
});

describe('dohvat', () => {
  it('nakon pada mreze vraca nedostupno, a domacina vise ne opterecuje', async () => {
    const web = fakeWeb({ 'https://a.example.hr/robots.txt': { status: 404 }, 'https://a.example.hr/1': netError(), 'https://a.example.hr/2': netError(), 'https://a.example.hr/3': netError() });
    for (const n of [1, 2, 3]) expect((await web.get(`https://a.example.hr/${n}`)).kind).toBe('nedostupno');
    const before = web.calls.length;
    expect(await web.get('https://a.example.hr/4')).toMatchObject({ kind: 'nedostupno', reason: 'domaćin nedostupan' });
    expect(web.calls.length).toBe(before);
  });

  it('uvjetni dohvat salje ETag i Last-Modified, a User-Agent nema osobnih podataka', async () => {
    const web = fakeWeb({ 'https://a.example.hr/x': { status: 304 } });
    expect((await web.get('https://a.example.hr/x', { etag: '"1"', lastModified: 'Mon, 01 Jun 2026 00:00:00 GMT' })).kind).toBe('isto');
    expect(web.calls.at(-1)?.headers).toMatchObject({ 'if-none-match': '"1"', 'if-modified-since': 'Mon, 01 Jun 2026 00:00:00 GMT', 'user-agent': USER_AGENT });
    expect(USER_AGENT).not.toMatch(/@|https?:/);
  });

  it('postuje robots.txt i ne ide u privatnu mrezu ni preko preusmjerenja', async () => {
    const web = fakeWeb({
      'https://a.example.hr/robots.txt': { body: 'User-agent: *\nDisallow: /tajno\nAllow: /tajno/javno', headers: { 'content-type': 'text/plain' } },
      'https://a.example.hr/tajno/javno': { body: 'ok' },
      'https://a.example.hr/seli': { status: 302, headers: { location: 'http://169.254.169.254/latest' } },
    });
    expect(await web.get('https://a.example.hr/tajno/x')).toMatchObject({ kind: 'nedostupno', reason: 'robots.txt ne dopušta' });
    expect((await web.get('https://a.example.hr/tajno/javno')).kind).toBe('dohvaceno');
    expect((await web.get('https://a.example.hr/seli')).kind).toBe('nedostupno');
    expect(web.calls.some((c) => c.url.includes('169.254') || c.url.endsWith('/tajno/x'))).toBe(false);
    for (const url of ['http://localhost/', 'http://10.0.0.1/', 'file:///etc/passwd', 'https://u:p@a.example.hr/', 'http://[::1]/']) expect(isPublicHttpUrl(url)).toBe(false);
  });

  it('robots 5xx znaci zabranu, a uzorak s * i $ vrijedi', async () => {
    const web = fakeWeb({ 'https://b.example.hr/robots.txt': { status: 503 }, 'https://b.example.hr/x': { body: 'ok' } });
    expect((await web.get('https://b.example.hr/x')).kind).toBe('nedostupno');
    const rules = parseRobots('User-agent: *\nDisallow: /*.pdf$');
    expect([rules.allows('/a.pdf'), rules.allows('/a.pdf?x')]).toEqual([false, true]);
  });

  it('istom domacinu ide jedan po jedan zahtjev, s razmakom', async () => {
    let active = 0;
    let peak = 0;
    const waits: number[] = [];
    const { get } = createFetcher({
      sleep: async (ms: number) => { waits.push(ms); },
      fetchImpl: async () => { active += 1; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 5)); active -= 1; return new Response('x', { headers: { 'content-type': 'text/plain' } }); },
    });
    await Promise.all(['1', '2', '3'].map((p) => get(`https://a.example.hr/${p}`)));
    expect(peak).toBe(1);
    expect(waits.filter((ms) => ms > 500).length).toBe(3);
  });
});

describe('prijedlozi rokova', () => {
  it('cita odlomak i stupac tablice uz doslovan citat i lokator, bez potvrde', async () => {
    const text = await propose('<p>Rok za predaju diplomskog rada je 28. siječnja 2027.</p>');
    expect(text.proposals).toMatchObject([{ workType: 'diplomski', deadlineDate: '2027-01-28', academicYear: '2026/2027', quote: 'Rok za predaju diplomskog rada je 28. siječnja 2027.', locator: expect.stringMatching(/^odlomak \d+$/) }]);
    const table = await propose('<table><tr><th>Rok</th><th>Datum predaje završnog rada</th></tr><tr><td>zimski</td><td>28. 1. 2027.</td></tr></table>');
    expect(table.proposals).toMatchObject([{ workType: 'zavrsni', quote: 'Datum predaje završnog rada | 28. 1. 2027.', locator: 'tablica 1, redak 2, stupac 2' }]);
  });

  it.each([
    ['raspon', 'Predaja diplomskog rada: 15. - 19. 2. 2027.'],
    ['bez godine', 'Predaja diplomskog rada najkasnije do 15. veljače.'],
    ['dva datuma', 'Predaja diplomskog rada 15. 2. 2027. ili 19. 2. 2027.'],
    ['drugi korak', 'Prijava obrane i predaja diplomskog rada do 15. 2. 2027.'],
    ['dvije vrste rada', 'Predaja završnog rada i diplomskog rada do 15. 2. 2027.'],
    ['tudji datum u istom retku', 'Predaja diplomskog rada Početak nastave 1. 3. 2027.'],
    ['osobni podaci', 'Predaja diplomskog rada do 15. 2. 2027., mentor prof. dr. sc. N. N.'],
  ])('%s ide na rucni pregled, ne u prijedlog', async (_name, sentence) => {
    const { proposals, reasons } = await propose(`<p>${sentence}</p>`);
    expect(proposals).toEqual([]);
    expect(reasons.length).toBeGreaterThan(0);
  });

  it('termin obrane nije rok predaje; spojene celije i pogresna godina idu na rucni pregled', async () => {
    expect((await propose('<p>Obrana diplomskog rada održat će se 15. 2. 2027.</p>')).proposals).toEqual([]);
    const merged = await propose('<table><tr><th>Rok</th><th>Predaja diplomskog rada</th></tr><tr><td colspan="2">15. 2. 2027.</td></tr></table>');
    expect(merged).toMatchObject({ proposals: [], reasons: ['tablica sa spojenim ćelijama'] });
    const line = '<p>Rok za predaju diplomskog rada je 28. siječnja 2027.</p>';
    expect((await propose(line, [2025])).proposals).toEqual([]);
    expect((await propose(line, [2026])).proposals).toHaveLength(1);
  });

  it('prosli rok se ne predlaze', async () => {
    expect(await propose('<p>Rok za predaju diplomskog rada je 28. siječnja 2026.</p>')).toMatchObject({ proposals: [], past: 1 });
  });

  it('PDF: tekst daje prijedlog sa stranicom, a PDF bez teksta je skeniran', async () => {
    const read = (bytes: Uint8Array) => readDocument({ url: 'https://f.example.hr/a.pdf', bytes });
    const doc = await read(pdf(['Opis postupka. '.repeat(20), `Rok za predaju diplomskog rada je 28. 1. 2027. ${'Ostali tekst odluke. '.repeat(15)}`]));
    expect(doc).toMatchObject({ format: 'pdf', scanned: false, partial: false });
    expect(proposeDeadlines(doc, { todayIso: TODAY }).proposals).toMatchObject([{ deadlineDate: '2027-01-28', locator: 'stranica 2' }]);
    expect(await read(pdf(['', '']))).toMatchObject({ scanned: true });
    expect(await read(pdf(['Opis postupka. '.repeat(20), '']))).toMatchObject({ scanned: false, partial: true });
  });

  it('datumi i akademske godine', () => {
    expect(findDates('30. 2. 2027.')).toEqual({ dates: [], loose: true });
    expect(mentionedYears('Odluka 2026-27, 2024./2025., 2023-25')).toEqual([2026, 2024]);
    expect([targetYears('2026-12-22'), targetYears('2027-06-01')]).toEqual([[2026], [2026, 2027]]);
  });
});

describe('prijedlog ne ulazi u aplikaciju bez potvrde', () => {
  const found = { facultyId: 'fsb', workType: 'diplomski', academicYear: '2026/2027', deadlineDate: '2027-01-28', quote: 'Predaja diplomskog rada | 28. 1. 2027.', locator: 'tablica 1', sourceUrl: 'https://f.example.hr/r', sourceSha256: sha256('x'), fetchedAt: TODAY, notes: [] };
  const file = (rejectedIds: string[] = [], registry: unknown[] = []) => ({ schemaVersion: 1, checkedAt: TODAY, proposals: mergeProposals([found, found], { registry, rejectedIds }), manual: [], rejectedIds });
  const id = file().proposals[0].id;
  const lookup = (entries: unknown[], programId: string | null = null) => findUpcomingDeadline({ facultyId: 'fsb', workType: 'diplomski', programId }, entries as AcademicDeadlineEntry[], new Date(TODAY));

  it('prijedlog je jedan, nepotvrdjen i motor ga ne prikazuje; negativna kontrola su potvrda i autoVerified', () => {
    const proposals = file().proposals;
    expect(proposals).toHaveLength(1);
    expect(isDeadlineTrusted(proposals[0])).toBe(false);
    expect(lookup(proposals)).toBeNull();
    expect(proposalProblems(file())).toEqual([]);
    for (const bad of [{ confirmed: true }, { verification: { autoVerified: true } }, { quote: '' }, { sourceUrl: 'javascript:1' }]) {
      expect(proposalProblems({ ...file(), proposals: [{ ...proposals[0], ...bad }] })).not.toEqual([]);
    }
  });

  it('src ne uvozi prijedloge, a predane datoteke su valjane', () => {
    const files = (readdirSync(join(ROOT, 'src'), { recursive: true }) as string[]).filter((f) => /\.[jt]sx?$/.test(f));
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => readFileSync(join(ROOT, 'src', f), 'utf8').includes('source-watch'))).toEqual([]);
    expect(proposalProblems(JSON.parse(readFileSync(join(ROOT, 'data/source-watch/deadline-proposals.json'), 'utf8')))).toEqual([]);
    expect(reportProblems(readFileSync(join(ROOT, 'data/source-watch/report.md'), 'utf8'))).toEqual([]);
  });

  it('potvrda upisuje rok za cijeli fakultet, a nepoznata oznaka ne mijenja nista', () => {
    const done = decide({ file: file(), registry: [], confirmIds: [id] });
    expect(done.file.proposals).toEqual([]);
    expect(lookup(done.registry)?.deadlineDate).toBe('2027-01-28');
    expect(lookup(done.registry, 'Bilo koji program')?.deadlineDate).toBe('2027-01-28');
    expect(lookup([{ ...done.registry[0], programId: 'Drugi' }], 'Bilo koji program')).toBeNull();
    expect(decide({ file: file(), registry: [], confirmIds: ['fsb'] }).registry).toHaveLength(1);
    expect(() => decide({ file: file(), registry: [], confirmIds: [id, 'fsb-krivo'] })).toThrow('nepoznat prijedlog');
    expect(() => decide({ file: file(), registry: [], confirmIds: [id], rejectIds: [id] })).toThrow();
  });

  it('odbijen i vec upisan rok se vise ne predlaze', () => {
    expect(decide({ file: file(), registry: [], rejectIds: [id] })).toMatchObject({ registry: [], file: { proposals: [], rejectedIds: [id] } });
    expect(file([id]).proposals).toEqual([]);
    expect(file([], [found]).proposals).toEqual([]);
  });

  it('s grane se prenose samo potvrdjeni rokovi; objava odbija izmjenu postojecih', () => {
    const old = { facultyId: 'x', confirmed: false, deadlineDate: '2027-01-01' };
    const [entry] = decide({ file: file(), registry: [], confirmIds: [id] }).registry;
    const next = carryConfirmed([old], [entry, { ...entry, deadlineDate: '2027-02-01', confirmed: false }, entry]);
    expect(next).toEqual([old, entry]);
    expect(registryProblems([old], next)).toEqual([]);
    expect(registryProblems([old], [{ ...old, confirmed: true }])).not.toEqual([]);
    expect(registryProblems([], [{ ...entry, confirmed: false }])).not.toEqual([]);
    expect(registryProblems([], [{ ...entry, verification: { autoVerified: true } }])).not.toEqual([]);
  });
});

describe('poveznice i javni ispis', () => {
  it('vrsta poveznice: rokovi, kalendar, upute ili nista', () => {
    const kind = (text: string) => linkKind(text, 'https://f.example.hr/x.pdf');
    expect(['Odluka o rokovima obrane diplomskih radova', 'Akademski kalendar', 'Upute za izradu završnog rada'].map(kind)).toEqual(['rokovi', 'kalendar', 'upute']);
    for (const other of ['Kalendar aktivnosti za prosinac', 'Popis tema diplomskih radova', 'Rokovi za Erasmus prijave', 'Jelovnik']) expect(kind(other), other).toBeNull();
  });

  it('naslov i adresa koji mogu imenovati osobu ne ulaze u popis; opci dokument ulazi', () => {
    const links = [
      { href: '/odluka-o-obrani-zavrsnog-rada_izmisljena-osobic.pdf', text: 'Odluka' },
      { href: '/Zavrsni_radovi/Ivana_Izmisljena_2026-27.pdf', text: 'Završni radovi 2026/27' },
      { href: '/odluka-o-rokovima-obrane-diplomskih-radova-2026-27.pdf', text: 'Odluka o rokovima' },
      { href: 'https://drugi.example.com/odluka-o-rokovima-obrane-diplomskih-radova.pdf', text: 'Odluka' },
    ];
    expect(relevantDocuments(links, 'https://f.example.hr/', ['f.example.hr'])).toEqual([{ url: 'https://f.example.hr/odluka-o-rokovima-obrane-diplomskih-radova-2026-27.pdf', kind: 'rokovi', years: [2026] }]);
    expect(isShareable('', 'https://f.example.hr/dogadanja/obrana-diplomskog-rada-izmisljena-osobic/')).toBe(false);
  });

  it('novi su dokument trazene godine i nova poveznica, stari poznati nije', () => {
    const doc = (url: string, years: number[]) => ({ url, kind: 'rokovi', years });
    const docs = [doc('a', [2026]), doc('b', []), doc('c', []), doc('d', [2024])];
    expect(newDocuments(docs, ['b'], [2026]).map((d: { url: string }) => d.url)).toEqual(['a', 'c']);
    expect(newDocuments(docs, null, [2026]).map((d: { url: string }) => d.url)).toEqual(['a']);
  });

  it('tekst s weba u izvjestaju ne moze spominjati, zatvarati issue ni ubaciti HTML', () => {
    const nasty = '@netko Closes #1 `</a>` <img src=x> | [x](http://zlo.example)\u202e\n## Naslov';
    const report = (value: string) => `Tekst ${value} i ${safeLink('https://f.example.hr/a`b>c')}`;
    expect(safeText(nasty).slice(1, -1)).not.toMatch(/[`\n|\u202e]/);
    expect(reportProblems(report(safeText(nasty)))).toEqual([]);
    expect(reportProblems(report(nasty)).length).toBeGreaterThan(3);
    expect(safeLink('javascript:alert(1)')).toMatch(/^`/);
  });

  it('ista stranica pod vise adresa ima jedan kljuc, a oznaka vlasnika pobjedjuje kandidata', () => {
    expect(pageKey('http://www.f.example.hr/a/?page=3&@=')).toBe(pageKey('https://f.example.hr/a'));
    const page = (status: string) => ({ f: { homepage: null, pages: [{ url: 'u', kind: 'rokovi', status }] } });
    expect(mergePages(page('kandidat'), page('odbaceno')).f.pages[0].status).toBe('odbaceno');
    expect(mergePages(page('potvrdjeno'), page('kandidat')).f.pages[0].status).toBe('potvrdjeno');
    expect(coverage(page('odbaceno'), new Set())).toMatchObject({ rokovi: [], nista: ['f'] });
  });

  it('ZIP: nalazi clana i kad je ime u starom kodnom listu, a dvosmisleno odbija', () => {
    const zip = (names: Buffer[]) => {
      const data = deflateRawSync(Buffer.from('sadrzaj'));
      const locals: Buffer[] = [];
      const central: Buffer[] = [];
      let at = 0;
      for (const name of names) {
        const l = Buffer.alloc(30); l.write('PK\x03\x04', 'latin1'); l.writeUInt16LE(name.length, 26);
        const c = Buffer.alloc(46); c.write('PK\x01\x02', 'latin1'); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(at, 42);
        locals.push(l, name, data); central.push(c, name); at += 30 + name.length + data.length;
      }
      const end = Buffer.alloc(22); end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(names.length, 10); end.writeUInt32LE(at, 16);
      return new Uint8Array(Buffer.concat([...locals, ...central, end]));
    };
    const old = Buffer.from('Upute zavr\xe7nog.doc', 'latin1');
    expect(Buffer.from(zipMember(zip([old]), 'Upute zavrsnog.doc') ?? []).toString()).toBe('sadrzaj');
    expect(zipMember(zip([old, old]), 'Upute zavrsnog.doc')).toBeNull();
    expect(zipMember(zip([old]), 'Drugo.doc')).toBeNull();
  });
});

describe('cijeli krug bez mreze', () => {
  const HOME = 'https://f.example.hr/';
  const PAGE = 'https://f.example.hr/rokovi-obrane-diplomskih-radova';
  const DOWN = 'https://g.example.hr/pravilnik.pdf';
  const pages = { ftest: { homepage: HOME, pages: [] } };
  const routes: Record<string, Reply> = {
    [HOME]: { body: html(`<a href="${PAGE}">Rokovi obrane diplomskih radova</a>`, 'Fakultet') },
    [PAGE]: { body: html('<p>Rok za predaju diplomskog rada je 28. siječnja 2027.</p><a href="/kalendar-2026-2027.pdf">Akademski kalendar 2026./2027.</a>', 'Rokovi obrane'), headers: { etag: '"1"' } },
    'https://f.example.hr/kalendar-2026-2027.pdf': { body: pdf(['']) as Uint8Array, headers: { 'content-type': 'application/pdf' } },
    [DOWN]: netError(),
  };
  const sources = [{ id: 's1', url: DOWN, snapshotPath: 'data/sources/ftest/nema.pdf', snapshotHash: sha256('x') }];
  const empty = { sources: {}, pages: {}, documents: {} };
  const run = (get: unknown, over: Record<string, unknown> = {}) => runWatch({ get, today: TODAY, pages, state: empty, previous: { proposals: [], manual: [], rejectedIds: [] }, registry: [], sources, rules: new Map([['s1', [{ profileId: 'p', ruleId: 'r', quote: 'q' }]]]), ...over });

  it('nalazi stranicu, predlaze rok, skenirani kalendar salje na rucni pregled, a pad mreze ne zove promjenom', async () => {
    const result = await run(fakeWeb(routes).get);
    expect(result.pages.ftest.pages).toMatchObject([{ url: PAGE, kind: 'rokovi', status: 'kandidat', foundOn: HOME }]);
    expect(result.file.proposals).toMatchObject([{ facultyId: 'ftest', deadlineDate: '2027-01-28', confirmed: false, sourceUrl: PAGE }]);
    expect(result.file.manual).toMatchObject([{ reasons: ['skenirani dokument bez teksta'] }]);
    expect(result.summary.sources).toEqual({ isto: 0, promijenjeno: 0, nestalo: 0, nedostupno: 1 });
    expect(result.sources[0]).toMatchObject({ status: 'nedostupno', rules: [] });
    const report = renderReport({ ...result, proposals: result.file.proposals, manual: result.file.manual, faculties: result.pages, names: { ftest: 'Probni fakultet' } });
    expect(reportProblems(report)).toEqual([]);
    expect(report).toContain('Prijedlozi rokova: 1.');
    const after = reportAfterDecision(report, [], () => 'x');
    expect(after).toContain('Prijedlozi rokova: 0.');
    expect(after).not.toContain('28. siječnja 2027.');
    expect(after).toContain('## 7. Pokrivenost');
  });

  it('drugi krug: 304 i pad mreze cuvaju prijedlog, a uklonjena stranica ga brise', async () => {
    const first = await run(fakeWeb(routes).get);
    const again = (reply: Reply) => run(fakeWeb({ ...routes, [PAGE]: reply }).get, { pages: first.pages, state: first.state, previous: first.file });
    const same = await again({ status: 304 });
    expect(same.file).toEqual(first.file);
    expect(hasNews({ ...same, pages: { faculties: same.pages } }, { ...first, pages: { faculties: first.pages } })).toBe(false);
    expect((await again(netError())).file.proposals).toEqual(first.file.proposals);
    expect((await again({ status: 404 })).file.proposals).toEqual([]);
  });

  it('uklonjen izvor navodi pravila i profile', async () => {
    const result = await run(fakeWeb({ ...routes, [DOWN]: { status: 404 } }).get);
    expect(result.sources[0]).toMatchObject({ status: 'nestalo', rules: [{ profileId: 'p', ruleId: 'r' }] });
  });
});

describe('objava', () => {
  const repo = 'vlasnik/repo';
  const api = (replies: Record<string, { status: number; data?: unknown }>) => {
    const calls: string[] = [];
    return { calls, api: async (method: string, path: string) => { const key = `${method} ${path.split('?')[0].replace(`/repos/${repo}`, '')}`; calls.push(key); return { data: null, ...(replies[key] ?? { status: 500 }) }; } };
  };

  it('azurira postojeci PR; bez njega otvara nacrt; na zabranu prelazi na jedan issue', async () => {
    const open = api({ 'GET /pulls': { status: 200, data: [{ number: 7 }] }, 'PATCH /pulls/7': { status: 200 } });
    expect(await publish({ api: open.api, repo, body: 'b' })).toEqual({ kind: 'pr', number: 7 });
    expect(open.calls).not.toContain('POST /pulls');
    const denied = { 'GET /pulls': { status: 200, data: [] }, 'POST /pulls': { status: 403 }, 'PATCH /issues/3': { status: 200, data: { number: 3 } }, 'POST /issues': { status: 201, data: { number: 4 } } };
    const reuse = api({ ...denied, 'GET /issues': { status: 200, data: [{ number: 3, title: 'Godišnji pregled službenih izvora' }] } });
    expect(await publish({ api: reuse.api, repo, body: 'b' })).toEqual({ kind: 'issue', number: 3 });
    expect(await publish({ api: api({ ...denied, 'GET /issues': { status: 200, data: [] } }).api, repo, body: 'b' })).toEqual({ kind: 'issue', number: 4 });
    await expect(publish({ api: api({ 'GET /pulls': { status: 200, data: [] }, 'POST /pulls': { status: 500 } }).api, repo, body: 'b' })).rejects.toThrow('HTTP 500');
    expect([...open.calls, ...reuse.calls].some((c) => c.includes('merge'))).toBe(false);
  });

  it('opis nosi obvezne retke i stane u granicu; neispravan rezultat se odbija', () => {
    const file = { schemaVersion: 1, proposals: [], manual: [], rejectedIds: [] };
    const report = `# x\n\n## 2. Promijenjeni\n\n${'- redak\n'.repeat(20_000)}\n## 3. Ostali\n`;
    const body = buildBody({ file, report, names: {}, lines: ['Neto redaka: +1/-0', 'Nove ovisnosti: nema'], repo, confirmed: 0 });
    expect(body.length).toBeLessThan(65_536);
    expect(body).toContain('\nNeto redaka: +1/-0\nNove ovisnosti: nema\n');
    expect(resultProblems({ file, registry: [], masterRegistry: [], report: '# x' })).toEqual([]);
    expect(resultProblems({ file: null, registry: [{ confirmed: false }], masterRegistry: [], report: '@netko' })).toHaveLength(3);
  });

  it('workflow: citanje weba nema pravo pisanja, pisanje nema npm, ulazi idu samo kroz env', () => {
    const raw = readFileSync(join(ROOT, '.github/workflows/source-watch.yml'), 'utf8');
    const doc = parse(raw) as { permissions: object; jobs: Record<string, { if?: string; permissions: Record<string, string>; steps: { run?: string; uses?: string }[] }> };
    const { pregled, objava } = doc.jobs;
    expect(doc.permissions).toEqual({});
    expect(pregled.permissions).toEqual({ contents: 'read' });
    expect(pregled.if).toContain('github.repository_owner');
    const runs = (job: typeof pregled) => job.steps.map((s) => s.run ?? '').join('\n');
    expect(runs(objava)).not.toMatch(/npm|curl|pregled\.mjs/);
    expect(`${runs(pregled)}${runs(objava)}`).not.toMatch(/\$\{\{|merge\b(?!-base)/);
    for (const step of [...pregled.steps, ...objava.steps]) if (step.uses) expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
    // Posao s pravom pisanja nema npm pakete, pa njegov lanac uvoza smije biti samo node: i vlastite datoteke.
    const seen = new Set<string>();
    const walk = (path: string) => {
      if (seen.has(path)) return;
      seen.add(path);
      for (const [, spec] of readFileSync(path, 'utf8').matchAll(/^import .*from '([^']+)';/gm)) {
        expect(spec, path).toMatch(/^(?:node:|\.)/);
        if (spec.startsWith('.')) walk(join(path, '..', spec));
      }
    };
    walk(join(ROOT, 'scripts/source-watch/objavi.mjs'));
    expect(seen.size).toBeGreaterThan(4);
  });
});

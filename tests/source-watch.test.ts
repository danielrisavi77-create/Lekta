// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync, deflateSync } from 'node:zlib';
import { parse } from 'yaml';
import { afterAll, describe, expect, it } from 'vitest';
import {
  carryConfirmed, compareSource, coverage, decide, groupId, isShareable, linkKind, mergeProposals, mergeResults, newDocuments, pageKey,
  proposalProblems, registryProblems, relevantDocuments, renderReport, reportAfterDecision, reportProblems, ruleImpact, safeLink, safeText,
} from '../scripts/source-watch/core.mjs';
import { findDates, mentionedYears, proposeDeadlines, sha256, targetYears } from '../scripts/source-watch/extract.mjs';
import { classifyHttpStatus, createFetcher, isPrivateAddress, isPublicHttpUrl, parseRobots, retryAfterMs, USER_AGENT } from '../scripts/source-watch/fetcher.mjs';
import { gitIn, readBranch, BOT_EMAIL } from '../scripts/source-watch/grana.mjs';
import { readHtml } from '../scripts/source-watch/html.mjs';
import { buildBody, hasNews, publish, pushResult, resultProblems, weeklyResult } from '../scripts/source-watch/objavi.mjs';
import { FILES, writeResult } from '../scripts/source-watch/files.mjs';
import { createOcr } from '../scripts/source-watch/ocr.mjs';
import { findGuides, guideKind, guidePageScore, guideScore, judgeGuides, readMedia, readSitemap } from '../scripts/source-watch/otkrij.mjs';
import { runWatch } from '../scripts/source-watch/pregled.mjs';
import { readDocument, zipMember } from '../scripts/source-watch/read.mjs';
import { createReader } from '../scripts/source-watch/reader.mjs';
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

  it('ugasen http:// ne proglasava nedostupnim i https:// istog domacina', async () => {
    const { get } = fakeWeb({ 'http://a.example.hr/robots.txt': netError(), 'http://a.example.hr/': netError(), 'https://a.example.hr/': { body: 'radi' } });
    expect((await get('http://a.example.hr/')).kind).toBe('nedostupno');
    expect((await get('https://a.example.hr/')).kind).toBe('dohvaceno');
  });
  it('ime koje pokazuje na privatnu adresu se ne dohvaca; javno ime prolazi', async () => {
    const calls: string[] = [];
    const get = (address: string) => createFetcher({ sleep: async () => {}, resolveHost: async () => [{ address }], fetchImpl: async (url: string) => { calls.push(url); return new Response('x', { headers: { 'content-type': 'text/plain' } }); } }).get('https://a.example.hr/x');
    expect(await get('10.1.2.3')).toMatchObject({ kind: 'nedostupno', reason: 'domaćin pokazuje na privatnu adresu' });
    expect(calls).toEqual([]);
    expect((await get('161.53.1.1')).kind).toBe('dohvaceno');
    for (const ip of ['127.0.0.1', '169.254.169.254', '::1', '::ffff:10.0.0.1', 'fd00::1', '100.64.0.1']) expect(isPrivateAddress(ip), ip).toBe(true);
    for (const url of ['http://a.example.hr./', 'http://a.example.hr:22/']) expect(isPublicHttpUrl(url), url).toBe(false);
  });

  it('429 i 5xx se ponavljaju nakon trazene pauze, a preduga pauza zatvara domacina', async () => {
    const run = async (retryAfter: string) => {
      const waits: number[] = [];
      let n = 0;
      const { get } = createFetcher({ sleep: async (ms: number) => { waits.push(ms); }, fetchImpl: async (url: string) => (url.endsWith('robots.txt') ? new Response('', { status: 404 }) : (n += 1) === 1 ? new Response('', { status: 429, headers: { 'retry-after': retryAfter } }) : new Response('x')) });
      return { first: (await get('https://a.example.hr/1')).kind, second: await get('https://a.example.hr/2'), waits, n };
    };
    const short = await run('7');
    expect(short.first).toBe('dohvaceno');
    expect(short.waits).toContain(7000);
    expect(await run('3600')).toMatchObject({ first: 'nedostupno', second: { reason: 'domaćin nedostupan' }, n: 1 });
    expect(retryAfterMs('Tue, 22 Dec 2026 00:00:10 GMT', Date.parse('2026-12-22T00:00:00Z'))).toBe(10_000);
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
    ['dva dana koja nisu uzastopna', 'Predaja diplomskog rada: 15. i 18. 2. 2027.'],
    ['tri dana', 'Predaja diplomskog rada: 15., 16. i 17. 2. 2027.'],
    ['bez godine', 'Predaja diplomskog rada najkasnije do 15. veljače.'],
    ['dva datuma', 'Predaja diplomskog rada 15. 2. 2027. ili 19. 2. 2027.'],
    ['drugi korak', 'Prijava obrane i predaja diplomskog rada do 15. 2. 2027.'],
    ['dvije vrste rada', 'Predaja završnog rada i diplomskog rada do 15. 2. 2027.'],
    ['tudji datum u istom retku', 'Predaja diplomskog rada Početak nastave 1. 3. 2027.'],
    ['nacrt', 'Rok za predaju prijedloga diplomskog rada je 15. 1. 2027.'],
    ['prva verzija', 'Rok za predaju prve verzije diplomskog rada je 15. 1. 2027.'],
    ['sazetak', 'Predaja sažetka diplomskog rada do 15. 1. 2027.'],
    ['naslov', 'Predaja naslova diplomskog rada do 15. 1. 2027.'],
    ['nepoznat dio rada', 'Predaja uvodnog poglavlja diplomskog rada do 15. 1. 2027.'],
    ['otkazan rok', 'Otkazuje se rok za predaju diplomskog rada 15. 1. 2027.'],
    ['ime iza datuma', 'Rok za predaju diplomskog rada je 15. 1. 2027. (Zdenko Izmišljenić)'],
    ['rok jedne osobe', 'Rok za predaju diplomskog rada je 15. 1. 2027. za studenticu Dunju Izmišljenić'],
    ['osobni podaci', 'Predaja diplomskog rada do 15. 2. 2027., mentor prof. dr. sc. N. N.'],
  ])('%s ide na rucni pregled, ne u prijedlog', async (_name, sentence) => {
    const { proposals, reasons } = await propose(`<p>${sentence}</p>`);
    expect(proposals).toEqual([]);
    expect(reasons.length).toBeGreaterThan(0);
  });

  it('dva uzastopna dana predaje: vrijedi zadnji, uz napomenu i citat obaju dana', async () => {
    const { proposals } = await propose('<table><tr><th>Rok</th><th>Datum predaje završnog rada</th></tr><tr><td>1.</td><td>17. i 18. 2. 2027.</td></tr></table><p>Predaja diplomskog rada: 17. - 18. veljače 2027.</p>');
    expect(proposals).toMatchObject([
      { workType: 'diplomski', deadlineDate: '2027-02-18', quote: 'Predaja diplomskog rada: 17. - 18. veljače 2027.' },
      { workType: 'zavrsni', deadlineDate: '2027-02-18', quote: 'Datum predaje završnog rada | 17. i 18. 2. 2027.', notes: ['predaja traje dva dana, upisan je zadnji'] },
    ]);
  });

  it('redak samo s datumima predaje daje rok po datumu, a vrstu rada uzima iz najblizeg naslova', () => {
    const read = (text: string) => proposeDeadlines({ format: 'pdf', text, blocks: [{ text, locator: 'stranica 1' }], tables: [] }, { todayIso: TODAY });
    const row = 'Predaja radova: 13.11. 2026. u 12:00 12.5.2027. u 12:00 3.9.2027. u 12:00';
    const both = read(`a) završni radovi\nPrijava do: 9.4.2027.\n${row}\nb) diplomski radovi\n${row}`);
    expect(both.proposals.map((p: { workType: string; deadlineDate: string }) => `${p.workType} ${p.deadlineDate}`)).toEqual(['zavrsni 2027-05-12', 'zavrsni 2027-09-03', 'diplomski 2027-05-12', 'diplomski 2027-09-03']);
    expect(both.past).toBe(2);
    expect(both.proposals[0].notes).toEqual([expect.stringContaining('vrsta rada nije uz datum'), 'uvjet u izvoru: u 12:00']);
    // Negativne kontrole: dvojben naslov, i redak s icim osim datuma.
    expect(read(`završni i diplomski radovi\n${row}`)).toMatchObject({ proposals: [], reasons: ['nije jasno na koju se vrstu rada rok odnosi'] });
    expect(read('a) završni radovi\nPredaja radova: 12.5.2027. Osobac 3.9.2027.')).toMatchObject({ proposals: [], reasons: ['redak s datumima predaje nije jednoznačan'] });
  });

  it('tekst ocitan sa slike nosi napomenu, a sumnjivo ocitan dan ne postaje prijedlog', () => {
    const read = (body: string, ocr = true) => { const text = `Rokovi za diplomske radove. Mentoru se dostavlja završna radna verzija.\n${body}`; return proposeDeadlines({ format: 'pdf', ocr, text, blocks: [{ text, locator: 'stranica 1' }], tables: [] }, { todayIso: TODAY }); };
    const lock = 'Na dan 29. siječnja 2027. godine u 13:00 sati zaključava se popis radova koji se brane u veljači\n2027. godine.';
    expect(read(lock).proposals).toMatchObject([{ workType: 'diplomski', deadlineDate: '2027-01-29', notes: ['datum je očitan sa slike, usporedi ga s dokumentom', expect.stringContaining('vrsta rada'), 'uvjet u izvoru: u 13:00 sati'] }]);
    expect(read('Predaja diplomskog rada do 1/7. rujna 2027.')).toMatchObject({ proposals: [], reasons: ['datum na slici nije jasno očitan'], mentioned: true });
    // Bez vrste rada u dokumentu nema ni prijedloga.
    expect(proposeDeadlines({ format: 'pdf', text: lock, blocks: [{ text: lock, locator: 'stranica 1' }], tables: [] }, { todayIso: TODAY }).proposals).toEqual([]);
  });

  it('ime iz celije ni iz ostatka odlomka ne ulazi u citat ni u razlog', async () => {
    const cell = await propose('<table><tr><th>Rok</th><th>Predaja diplomskog rada</th></tr><tr><td>1.</td><td>15. 1. 2027. Zdenko Izmišljenić</td></tr></table>');
    expect(cell.proposals).toEqual([]);
    expect(JSON.stringify(cell)).not.toMatch(/Zdenko|Izmi/);
    const long = await propose('<p>Referada javlja da je rok za predaju diplomskog rada 15. 1. 2027. uz napomenu.</p>');
    expect(long.proposals.map((p: { quote: string }) => p.quote)).toEqual(['rok za predaju diplomskog rada 15. 1. 2027.']);
  });

  it('uvjet uz rok ide u napomenu, i kad stoji u zasebnoj recenici', async () => {
    const own = await propose('<p>Rok za predaju diplomskog rada je 15. 1. 2027. do 13 h.</p>');
    expect(own.proposals[0].notes).toEqual(['uvjet u izvoru: do 13 h']);
    const apart = await propose('<p>Rok za predaju diplomskog rada je 15. 1. 2027.</p><p>Diplomski rad se predaje isključivo na dan naveden u planu, do 13 h.</p><p>Završni rad se predaje do 9 h.</p>');
    expect(apart.proposals[0].notes).toEqual(['uvjet u izvoru: isključivo na dan, do 13 h']);
  });

  it('predugacka napomena se krati uz najavu, a ne rusi krug', async () => {
    const hours = Array.from({ length: 60 }, (_, i) => `<p>Diplomski rad se predaje do ${i % 24}:${String(i).padStart(2, '0')}.</p>`).join('');
    const { proposals } = await propose(`<p>Rok za predaju diplomskog rada je 15. 1. 2027. do 13 h.</p>${hours}`);
    const note = proposals[0].notes[0];
    expect(note.length).toBeLessThanOrEqual(300);
    expect(note).toMatch(/^uvjet u izvoru: do 13 h, .*:\d\d; ima i drugih uvjeta, pogledaj izvor$/);
    const merged = mergeProposals([{ ...proposals[0], facultyId: 'fsb', sourceUrl: 'https://f.example.hr/', sourceSha256: sha256('x'), fetchedAt: TODAY }], { registry: [], rejectedIds: [] });
    expect(proposalProblems({ schemaVersion: 1, proposals: merged, manual: [], rejectedIds: [] })).toEqual([]);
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
    expect(() => decide({ file: file(), registry: [], confirmIds: [id, 'fsb-krivo'] })).toThrow('nepoznat prijedlog');
    expect(() => decide({ file: file(), registry: [], confirmIds: [id], rejectIds: [id] })).toThrow();
  });

  it('skupna oznaka vrijedi samo za prijedloge iz izvjestaja koji je vlasnik vidio', () => {
    const seen = groupId('fsb', file().proposals);
    expect(decide({ file: file(), registry: [], confirmIds: [seen] }).registry).toHaveLength(1);
    const more = { ...file(), proposals: mergeProposals([found, { ...found, deadlineDate: '2027-05-13' }], { registry: [], rejectedIds: [] }) };
    expect(() => decide({ file: more, registry: [], confirmIds: [seen] })).toThrow('prijedlozi su se promijenili');
    expect(() => decide({ file: more, registry: [], confirmIds: ['fsb'] })).toThrow('nije dovoljna');
  });

  it('skupna oznaka ispisana nakon potvrde vrijedi u sljedecem poslu', () => {
    const three = mergeProposals(['2027-01-28', '2027-05-13', '2027-07-15'].map((deadlineDate) => ({ ...found, deadlineDate })), { registry: [], rejectedIds: [] });
    const first = decide({ file: { ...file(), proposals: three }, registry: [], confirmIds: [three[0].id] });
    const shown = groupId('fsb', first.file.proposals);
    // Sljedeci posao isto stanje cita kroz spajanje s registrom.
    const next = { ...first.file, proposals: mergeProposals(first.file.proposals, { registry: first.registry, rejectedIds: [], previous: first.file.proposals }) };
    expect(groupId('fsb', next.proposals)).toBe(shown);
    expect(decide({ file: next, registry: first.registry, confirmIds: [shown] }).registry).toHaveLength(3);
    // Vlasnik odmah vidi istu napomenu koju bi pokazao sljedeci krug, a promjena iz izvora i dalje mijenja oznaku.
    expect(first.file.proposals).toEqual(next.proposals);
    expect(groupId('fsb', next.proposals.map((p: { notes: string[] }) => ({ ...p, notes: ['uvjet u izvoru: do 9 h'] })))).not.toBe(shown);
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
    expect(relevantDocuments(links, 'https://f.example.hr/', ['f.example.hr'])).toEqual([{ url: 'https://f.example.hr/odluka-o-rokovima-obrane-diplomskih-radova-2026-27.pdf', kind: 'rokovi', years: [2026], named: [] }]);
    expect(isShareable('', 'https://f.example.hr/dogadanja/obrana-diplomskog-rada-izmisljena-osobic/')).toBe(false);
  });

  it('jedno prezime u nazivu datoteke ne izlazi kao poveznica; sluzbeni nazivi izlaze', () => {
    const urls = (href: string) => relevantDocuments([{ href, text: 'Diplomski rad' }], 'https://fesb.example.hr/', ['fesb.example.hr']).length;
    for (const name of ['rada-izmisljenic.pdf', 'RokPredajeZdenkoIzmisljenic.pdf', 'diplomski-rad-Matic.pdf', 'diplomski_rad_OSOBAC2.pdf', 'get?filename=diplomski-rad-osobac.pdf']) expect(urls(`/${name}`), name).toBe(0);
    for (const name of ['FESB_kalendar_nastave_2026_2027.pdf', 'Protokol-o-diplomskom-radu.pdf', 'file/165f36e347af1eea5b4d174013575dcb.pdf']) expect(urls(`/${name}`), name).toBe(1);
  });

  it('jedna godina u nazivu je kandidat, a rokovi se pri prvom vidjenju javljaju', () => {
    const docs = (href: string) => relevantDocuments([{ href, text: 'Rokovi za završni rad' }], 'https://f.example.hr/2026/10/', ['f.example.hr']);
    const why = (href: string, known: string[] | null = []) => newDocuments(docs(href), known, [2026]).map((d: { why: string }) => d.why);
    expect(why('/2026/10/ZR_2027_-_uputa_o_rokovima.pdf')).toEqual([expect.stringContaining('u nazivu ima godinu')]);
    expect(why('/2026/10/ZR_2024_-_uputa_o_rokovima.pdf')).toEqual([]);
    // Kratki oblik godine: stari se ne javlja kao nov, a nova godina se prepoznaje.
    expect(why('/a/Odluka_o_rokovima_obrane_21_22.pdf', null)).toEqual([]);
    expect(why('/a/Odluka_o_rokovima_za_26-27.pdf', null)).toEqual(['nosi novu akademsku godinu']);
    expect(relevantDocuments([{ href: '/a/Izjava-studenta-zavrsni-rad.docx', text: 'Izjava studenta' }], 'https://f.example.hr/', ['f.example.hr'])).toHaveLength(1);
    expect(why('/2026/10/uputa_o_rokovima.pdf', null)).toEqual(['prvi put viđen dokument o rokovima']);
    expect(why('/2026/10/uputa_o_rokovima.pdf', ['https://f.example.hr/2026/10/uputa_o_rokovima.pdf'])).toEqual([]);
  });

  it('novi su dokument trazene godine i nova poveznica, stari poznati nije', () => {
    const doc = (url: string, years: number[]) => ({ url, kind: 'kalendar', years });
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

  it('ista stranica pod vise adresa ima jedan kljuc, a odbacena se ne broji u pokrivenost', () => {
    expect(pageKey('http://www.f.example.hr/a/?page=3&@=')).toBe(pageKey('https://f.example.hr/a'));
    const page = (status: string) => ({ f: { homepage: null, pages: [{ url: 'u', kind: 'rokovi', status }] } });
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

describe('teski dokumenti', () => {
  it('PDF koji se raspakira u gigabajte prekida se, a sljedeci dokument se i dalje cita', async () => {
    const stream = deflateSync(Buffer.alloc(600 * 1024 * 1024));
    const head = Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]/Contents 4 0 R>>endobj\n4 0 obj<</Filter/FlateDecode/Length ${stream.length}>>stream\n`);
    const bytes = new Uint8Array(Buffer.concat([head, stream, Buffer.from('\nendstream endobj\ntrailer<</Root 1 0 R>>\n%%EOF')]));
    const reader = createReader({ timeoutMs: 3000, maxGrowthMb: 300 });
    try {
      expect(await reader.read({ input: { url: 'https://f.example.hr/a.pdf', bytes } })).toEqual({ value: null, reason: expect.stringContaining('vremenu ili memoriji') });
      const next = await reader.read({ input: { url: 'https://f.example.hr/', contentType: 'text/html', bytes: enc(html('<p>Tekst</p>')) } });
      expect(next.value.text).toBe('Tekst');
    } finally { await reader.close(); }
  }, 30_000);

  it('HTML citac raste linearno na nezatvorenim i nesparenim oznakama', () => {
    const time = (text: string) => { const t = performance.now(); readHtml(text); return performance.now() - t; };
    // Kvadratni rast na ovim duljinama traje vise sekundi (izmjereno prije popravka).
    for (const text of ['<p>x'.repeat(200_000), `${'<b>'.repeat(200_000)}${'</i>'.repeat(200_000)}`, '<a =">'.repeat(100_000), '<table><tr><td>x</table>'.repeat(50_000)]) expect(time(text), text.slice(0, 12)).toBeLessThan(2500);
  }, 60_000);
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

  it('nespojeni prijedlog prezivi pad stranice i zadrzava oznaku, a prihvaceno stanje ostaje masterovo', async () => {
    const first = await run(fakeWeb(routes).get);
    const known = { pages: first.pages, state: first.state, accepted: empty, previous: first.file };
    const down = await run(fakeWeb({ ...routes, [HOME]: netError(), [PAGE]: netError() }).get, known);
    expect(down.file.proposals).toEqual(first.file.proposals);
    expect(down.documents).toEqual(first.documents);
    // Stranica vise nije na popisu, a pocetna je pala: izvor nije procitan, pa prijedlog ceka dalje.
    const lost = await run(fakeWeb({ ...routes, [HOME]: netError() }).get, { ...known, pages });
    expect(lost.file.proposals).toEqual(first.file.proposals);
  });

  it('dokument o rokovima koji je i u registru izvora cita se; sken ide na rucni pregled', async () => {
    const scan = 'https://f.example.hr/odluka-o-rokovima-obrane-zavrsnih-radova-2026-27.pdf';
    const result = await run(fakeWeb({ ...routes, [PAGE]: { body: html(`<a href="${scan}">Odluka</a>`, 'Rokovi obrane') }, [scan]: { body: pdf(['']) as Uint8Array } }).get, { sources: [{ ...sources[0], url: scan }] });
    expect(result.documents.map((d: { url: string }) => d.url)).toEqual([scan]);
    expect(result.file.manual).toContainEqual({ facultyId: 'ftest', url: scan, reasons: ['skenirani dokument bez teksta'] });
  });

  it('sken se cita sa slike; kalendar bez predaje rada vise ne ceka, a nejasan datum ceka', async () => {
    const seen: number[] = [];
    const scan = (text: string, cut = false) => async (bytes: Uint8Array) => { seen.push(bytes.length); return { pages: [`${text} ${'Ostali tekst odluke. '.repeat(15)}`], cut }; };
    const calendar = await run(fakeWeb(routes).get, { ocr: scan('Nastava počinje 1. listopada 2026.') });
    expect(seen).toHaveLength(1);
    expect(calendar.file.manual).toEqual([]);
    const found = await run(fakeWeb(routes).get, { ocr: scan('Rok za predaju završnog rada je 12. veljače 2027.') });
    expect(found.file.proposals.map((p: { workType: string; notes: string[] }) => [p.workType, p.notes[0]])).toContainEqual(['zavrsni', expect.stringContaining('sa slike')]);
    const reasons = async (ocr: unknown) => (await run(fakeWeb(routes).get, { ocr })).file.manual.map((m: { reasons: string[] }) => m.reasons);
    expect(await reasons(scan('Predaja završnog rada mentoru prema dogovoru.'))).toEqual([['skenirani dokument bez jednoznačno očitanog datuma predaje rada']]);
    expect(await reasons(scan('Nastava počinje.', true))).toEqual([['skenirani dokument je predug, pročitan je samo početak']]);
    expect(await reasons(async () => ({ pages: ['mrlja'], cut: false }))).toEqual([['skenirani dokument bez teksta']]);
    expect(await reasons(async () => null)).toEqual([['skenirani dokument bez teksta']]);
  });

  it('ono sto ceka rucni pregled cita se ponovno cijelo, a ostalo uvjetno', async () => {
    const calendar = 'https://f.example.hr/kalendar-2026-2027.pdf';
    const tagged = { ...routes, [calendar]: { ...routes[calendar], headers: { 'content-type': 'application/pdf', etag: '"2"' } } };
    const first = await run(fakeWeb(tagged).get);
    const web = fakeWeb(tagged);
    await run(web.get, { pages: first.pages, state: first.state, previous: first.file });
    const sent = (url: string) => web.calls.find((c) => c.url === url)?.headers['if-none-match'];
    expect([sent(calendar), sent(PAGE)]).toEqual([undefined, '"1"']);
  });

  it('citanje slike: jedna mapa po dokumentu, bez okoline posla, i null kad alata nema', async () => {
    const calls: { file: string; env: object; cwd: string }[] = [];
    const exec = async (file: string, args: string[], options: { cwd: string; env: object }) => {
      calls.push({ file, env: options.env, cwd: options.cwd });
      if (file === 'pdftoppm') for (const n of [1, 2, 3]) writeFileSync(join(options.cwd, `p-${n}.pgm`), '');
      return { stdout: `tekst ${args[0]}` };
    };
    expect(await createOcr({ exec, maxPages: 2 } as never)(enc('x'))).toEqual({ pages: ['tekst p-1.pgm', 'tekst p-2.pgm'], cut: true });
    expect(calls.map((c) => c.file)).toEqual(['pdftoppm', 'tesseract', 'tesseract']);
    expect(Object.keys(calls[0].env).sort()).toEqual(['OMP_THREAD_LIMIT', 'PATH']);
    expect(() => readdirSync(calls[0].cwd)).toThrow();
    expect(await createOcr({ exec: async () => { throw new Error('ENOENT'); } } as never)(enc('x'))).toBeNull();
  });

  it('dokument koji se ne moze obraditi ide na rucni pregled, a krug se nastavlja', async () => {
    const reader = createReader();
    const heavy = { ...reader, read: (job: { input: { url: string } }) => (job.input.url.endsWith('.pdf') ? Promise.resolve({ value: null, reason: 'prespor' }) : reader.read(job)) };
    const result = await run(fakeWeb({ ...routes, [DOWN]: { body: pdf(['x']) as Uint8Array } }).get, { reader: heavy });
    expect(result.summary.sources).toMatchObject({ promijenjeno: 0, nedostupno: 1 });
    expect(result.file.manual.map((m: { reasons: string[] }) => m.reasons)).toEqual([['prespor'], ['prespor']]);
    expect(result.file.proposals).toHaveLength(1);
  });

  it('dokument s mogucim imenom u nazivu ide na rucni pregled bez poveznice, i kad je stranica ista', async () => {
    const bad = 'https://f.example.hr/rokovi-diplomskog-rada-osobac.pdf';
    const get = fakeWeb({ ...routes, [PAGE]: { body: html(`<a href="${bad}">Rokovi za diplomski rad</a>`, 'Rokovi obrane') } }).get;
    const first = await run(get);
    const line = { facultyId: 'ftest', url: null, reasons: [expect.stringContaining('možda sadrži ime osobe: 1;')] };
    expect(first.file.manual).toContainEqual(line);
    const report = renderReport({ ...first, proposals: [], manual: first.file.manual, faculties: first.pages, names: { ftest: 'Izmišljeni fakultet' } });
    expect(report).toMatch(/- Izmišljeni fakultet: izostavljeno poveznica .*stranicu fakulteta\.$/m);
    expect(JSON.stringify([first, report])).not.toContain('osobac');
    const again = await run(fakeWeb({ ...routes, [PAGE]: { status: 304 } }).get, { pages: first.pages, state: first.state, previous: first.file });
    expect(again.file.manual).toContainEqual(line);
  });

  it('uklonjen izvor navodi pravila i profile', async () => {
    const result = await run(fakeWeb({ ...routes, [DOWN]: { status: 404 } }).get);
    expect(result.sources[0]).toMatchObject({ status: 'nestalo', rules: [{ profileId: 'p', ruleId: 'r' }] });
  });
});

describe('upute i predlosci kojih nema u registru', () => {
  const HOME = 'https://f.example.hr/';
  const at = (path: string) => `https://f.example.hr/${path}`;
  const RULES = 'Upute za izradu diplomskog rada. Font je Times New Roman, prored 1,5, a margine su 2,5 cm. Rad ima naslovnu stranicu, sazetak, uvod, zakljucak i popis literature.';
  const page = (body: string, title = 'Studij'): Reply => ({ body: html(body, title) });
  const file = (text: string): Reply => ({ body: pdf([text]), headers: { 'content-type': 'application/pdf' } });
  const media = (rows: unknown): Reply => ({ body: JSON.stringify(rows), headers: { 'content-type': 'application/json' } });
  const watch = (web: ReturnType<typeof fakeWeb>, over: Record<string, unknown> = {}) => runWatch({
    get: web.get, sitemaps: web.sitemaps, guides: true, today: TODAY, pages: { ftest: { homepage: HOME, pages: [] } }, state: { sources: {}, pages: {}, documents: {}, guides: {} },
    previous: { proposals: [], manual: [], rejectedIds: [] }, registry: [], sources: [], rules: new Map(), ...over,
  });
  const find = async (routes: Record<string, Reply>) => {
    const web = fakeWeb(routes);
    const reader = createReader();
    const found = await findGuides({ homepage: HOME, hosts: ['f.example.hr'], get: web.get, read: reader.read, sitemaps: web.sitemaps });
    await reader.close();
    return { ...found, urls: found.candidates.map((c: { url: string }) => c.url).filter((url: string) => /\.\w{3,4}$/.test(url)), calls: web.calls };
  };

  it('naziv bira uputu, pravilnik i predlozak o radu; popis tema, natjecaj i opci dokument ne', () => {
    for (const name of ['Upute-za-izradu-diplomskog-rada.pdf', 'predlozak_zavrsni_rad.docx', 'Pravilnik-o-zavrsnom-radu.pdf']) expect(guideScore('', at(name)), name).toBeGreaterThan(0);
    for (const name of ['popis-tema-diplomskih-radova.pdf', 'natjecaj-upute-za-prijavu-rada.pdf', 'upute-za-studente.pdf', 'pravilnik-o-radu.pdf']) expect(guideScore('', at(name)), name).toBe(0);
    // Isti opci naziv vrijedi kad poveznica stoji na stranici o radovima.
    expect(guideScore('Upute', at('dokument.pdf'), true)).toBeGreaterThan(0);
    expect(guideScore('', at('zavrsni-rad.pdf'), true)).toBeGreaterThan(0);
    expect(guideScore('', at('obrane-diplomskih-radova'), true)).toBe(0);
    expect(guidePageScore('Završni i diplomski radovi', at('radovi'))).toBeGreaterThan(guidePageScore('Studiji', at('studiji')));
    expect(guidePageScore('Diplomski rad', at('novosti/diplomski-rad'))).toBe(0);
  });

  it('o vrsti odlucuje tekst: oblikovanje rada jest uputa, a pravilnik bez oblikovanja nije', () => {
    expect(guideKind(RULES)).toBe('upute');
    expect(guideKind('Pravilnik o diplomskom radu. Student prijavljuje temu, a mentor je odobrava. Uvod, literatura i zakljucak.')).toBeNull();
    // Isti znakovi oblikovanja u dokumentu koji ne govori o radu.
    expect(guideKind(RULES.replace('diplomskog rada', 'letka'))).toBeNull();
    const form = 'Diplomski rad. Sazetak. Uvod. Zakljucak.';
    expect(guideKind(form, { name: 'Predložak rada', word: true })).toBe('predložak');
    expect(guideKind(form, { name: 'Predložak rada' })).toBeNull();
  });

  it('mapa stranica i popis datoteka: neispravan ulaz daje prazan popis, a ne pad', () => {
    expect(readSitemap(enc('<sitemapindex><sitemap><loc>https://a.hr/x?a=1&amp;b=2</loc></sitemap></sitemapindex>'))).toEqual({ index: true, urls: ['https://a.hr/x?a=1&b=2'] });
    expect(readSitemap(new Uint8Array([0x1f, 0x8b, 1, 2]))).toEqual({ index: false, urls: [] });
    expect(readMedia(enc('[{"source_url":"https://a.hr/x.pdf","title":{"rendered":"<b>Upute</b>"}},{"source_url":7},null]'))).toEqual([{ url: 'https://a.hr/x.pdf', text: ' Upute ' }]);
    for (const bad of ['{', '{"a":1}', 'null']) expect(readMedia(enc(bad))).toEqual([]);
  });

  it('nalazi dokument preko popisa datoteka, mape iz robots.txt i poveznica; tudja domena i ime osobe ne ulaze', async () => {
    const result = await find({
      'https://f.example.hr/robots.txt': { body: 'User-agent: *\nDisallow: /zatvoreno\nSitemap: https://f.example.hr/mapa.xml', headers: { 'content-type': 'text/plain' } },
      [`${HOME}wp-json/wp/v2/media?search=uput&per_page=100&_fields=source_url,title`]: media([{ source_url: at('upute-za-izradu-zavrsnog-rada.pdf'), title: { rendered: 'Upute' } }]),
      'https://f.example.hr/mapa.xml': { body: `<urlset><url><loc>${at('predlozak-diplomskog-rada.docx')}</loc></url><url><loc>https://drugi.example.com/upute-za-izradu-diplomskog-rada.pdf</loc></url></urlset>` },
      [HOME]: page('<a href="/diplomski-rad">Diplomski rad</a>'),
      [at('diplomski-rad')]: page('<a href="/a/smjernice-za-pisanje-rada.pdf">Smjernice</a><a href="/upute-za-diplomski-rad-izmisljena-osobic.pdf">Upute</a>'),
    });
    expect(result.urls.toSorted()).toEqual([at('a/smjernice-za-pisanje-rada.pdf'), at('predlozak-diplomskog-rada.docx'), at('upute-za-izradu-zavrsnog-rada.pdf')]);
    expect(result.withheld.size).toBe(1);
    expect(result.calls.every((c) => c.url.startsWith(HOME))).toBe(true);
  });

  it('stranice koje se razlikuju samo parametrom bez vrijednosti obilaze se obje, a obilazak ima granicu', async () => {
    const many = Array.from({ length: 60 }, (_, i) => `<a href="/studij/${i}">Studij</a>`).join('');
    const result = await find({
      [HOME]: page(`<a href="/index.php?f&amp;zavrsni_rad=">Završni rad</a><a href="/index.php?f&amp;diplomski_rad=">Diplomski rad</a>${many}`),
      [at('index.php?f&zavrsni_rad=')]: page('<a href="/upute-zavrsni-rad.pdf">Upute</a>'),
      [at('index.php?f&diplomski_rad=')]: page('<a href="/upute-diplomski-rad.pdf">Upute</a>'),
    });
    expect(result.urls.toSorted()).toEqual([at('upute-diplomski-rad.pdf'), at('upute-zavrsni-rad.pdf')]);
    expect(result.calls.length).toBeLessThan(25);
  });

  const LINKS = { [HOME]: page('<a href="/upute-za-diplomski-rad.pdf">Upute</a>') };
  const GUIDE = at('upute-za-diplomski-rad.pdf');

  it('javlja uputu izvan registra; onu iz registra, prihvacenu i dokument bez oblikovanja ne', async () => {
    const routes = { ...LINKS, [GUIDE]: file(RULES) };
    const first = await watch(fakeWeb(routes));
    expect(first.guides).toEqual([{ facultyId: 'ftest', url: GUIDE, kind: 'upute' }]);
    const report = renderReport({ ...first, proposals: [], manual: [], faculties: first.pages, names: {} });
    expect(report).toContain('## 8. Upute i predlošci koji nisu u registru izvora (1)');
    expect(reportProblems(report)).toEqual([]);
    expect(report).not.toContain('Izostavljeno jer');
    const named = await watch(fakeWeb({ [HOME]: page('<a href="/upute-za-diplomski-rad-izmisljena-osobic.pdf">Upute</a>') }));
    const partial = renderReport({ ...named, proposals: [], manual: [], faculties: named.pages, names: { ftest: 'Probni fakultet' } });
    expect(partial).toContain('Probni fakultet 1.');
    expect(partial + JSON.stringify(named.state)).not.toContain('osobic');

    const source = { id: 's1', url: GUIDE, snapshotPath: 'data/sources/ftest/nema.pdf', snapshotHash: sha256('x') };
    expect((await watch(fakeWeb(routes), { sources: [source] })).guides).toEqual([]);
    // Isti dokument u registru pod drugom adresom.
    const same = { ...source, url: at('stara.pdf'), snapshotHash: sha256(pdf([RULES])) };
    expect((await watch(fakeWeb({ ...routes, [same.url]: file(RULES) }), { sources: [same] })).guides).toEqual([]);
    // Isti dokument od kojeg registar cuva samo tekst: usporedjuje se otisak originala, ne teksta.
    const text = { ...same, snapshotPath: 'data/sources/ftest/nema.txt', snapshotHash: sha256('tekst'), original: { type: 'pdf', hash: same.snapshotHash } };
    expect((await watch(fakeWeb({ ...routes, [text.url]: file(RULES) }), { sources: [text] })).guides).toEqual([]);
    expect((await watch(fakeWeb({ ...LINKS, [GUIDE]: file('Prijava teme diplomskog rada.') }))).guides).toEqual([]);

    // Nespojen nalaz ostaje u izvjestaju bez novog citanja; spojen se vise ne javlja.
    const web = fakeWeb(routes);
    expect((await watch(web, { state: first.state, accepted: { sources: {}, pages: {}, documents: {}, guides: {} } })).guides).toHaveLength(1);
    expect(web.calls.some((c) => c.url === GUIDE)).toBe(false);
    expect((await watch(fakeWeb(routes), { state: first.state })).guides).toEqual([]);
  });

  it('za nestali izvor prepoznaje isti dokument na novoj adresi i novu verziju u kojoj citati stoje', async () => {
    const source = { id: 's1', url: at('stara.pdf'), snapshotPath: 'data/sources/ftest/nema.pdf', snapshotHash: sha256(pdf([RULES])) };
    const rules = new Map([['s1', [{ profileId: 'p', ruleId: 'r1', quote: 'prored 1,5' }, { profileId: 'p', ruleId: 'r2', quote: 'margine su 3 cm' }]]]);
    const moved = await watch(fakeWeb({ ...LINKS, [GUIDE]: file(RULES) }), { sources: [source], rules });
    expect(moved.guides).toMatchObject([{ url: GUIDE, replaces: 's1', quotes: null }]);
    // Negativna kontrola: izvor koji samo nije dostupan nije nestao, pa mu se zamjena ne predlaze.
    const down = await watch(fakeWeb({ ...LINKS, [GUIDE]: file(RULES), [source.url]: netError() }), { sources: [source], rules });
    expect(down.guides).toEqual([]);

    const fresh = `Novo izdanje. ${RULES}`.repeat(3);
    const gone = [{ id: 's1', snapshotHash: source.snapshotHash, snapshot: RULES.replace('2,5 cm', '3 cm').repeat(3), rules: rules.get('s1') }];
    const reader = createReader();
    const judge = (over = {}) => judgeGuides({ candidates: [{ url: GUIDE, text: 'Upute', score: 10 }], known: {}, accepted: {}, registered: new Set(), hashes: new Set(), gone, get: fakeWeb({ [GUIDE]: file(fresh) }).get, read: reader.read, ...over });
    expect((await judge()).guides).toEqual([{ url: GUIDE, kind: 'upute', replaces: 's1', quotes: '1 od 2' }]);
    // Dva skena bez teksta nisu isti dokument (ALU: doktorski i zavrsni pravilnik).
    const blank = { ...gone[0], snapshot: '\n\f\n', rules: [] };
    const scan = { value: { format: 'pdf', text: '\f\n' } };
    expect((await judge({ gone: [blank], read: async () => scan })).guides).toEqual([]);
    // Preko granice citanja kandidat ceka sljedeci krug i broji se.
    expect(await judge({ limit: 0 })).toEqual({ state: {}, waiting: 1, guides: [] });
    await reader.close();
  });

  it('pad mreze ne brise ono sto se vec zna', async () => {
    const known = { [GUIDE]: { sha: 'a', kind: 'upute' } };
    const result = await watch(fakeWeb({ [HOME]: netError() }), { state: { sources: {}, pages: {}, documents: {}, guides: known }, accepted: { sources: {}, pages: {}, documents: {}, guides: {} } });
    expect(result.state.guides).toEqual(known);
  });
});

describe('grana pregleda', () => {
  const dirs: string[] = [];
  afterAll(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });
  const PAGE = 'https://f.example.hr/rokovi';
  const proposal = mergeProposals([{ facultyId: 'fsb', workType: 'diplomski', academicYear: '2026/2027', deadlineDate: '2027-01-28', quote: 'Predaja diplomskog rada | 28. 1. 2027.', locator: 'tablica 1', sourceUrl: PAGE, sourceSha256: sha256('x'), fetchedAt: TODAY, notes: [] }], { registry: [], rejectedIds: [] })[0];
  type View = ReturnType<typeof mergeResults>;
  const view = (over: Record<string, unknown> = {}) => ({
    pages: { version: 1, faculties: { fsb: { homepage: null as string | null, pages: [{ url: PAGE, kind: 'rokovi', status: 'potvrdjeno', foundOn: null }] } } },
    state: { checkedAt: '2026-12-01', sources: {}, pages: {}, documents: {} }, file: { schemaVersion: 1, checkedAt: '2026-12-01', proposals: [], manual: [], rejectedIds: [] }, registry: [],
    report: '# x\n\nPrijedlozi rokova: 0.\n\n## 1. Prijedlozi rokova predaje (čekaju tvoju potvrdu)\n\nNema.\n\n## 2. Promijenjeni\n', ...over,
  }) as unknown as View;
  const withProposal = () => view({ state: { checkedAt: TODAY, sources: {}, pages: {}, documents: {} }, file: { schemaVersion: 1, checkedAt: TODAY, proposals: [proposal], manual: [], rejectedIds: [] } });

  /** Pravi git: udaljeni repo, master s polaznim datotekama i radna kopija posla. */
  function repo() {
    const dir = mkdtempSync(join(tmpdir(), 'grana-'));
    dirs.push(dir);
    const env = (email: string) => ({ ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: email, GIT_CONFIG_GLOBAL: '/dev/null' });
    const sh = (cwd: string, email: string, ...args: string[]) => execFileSync('git', args, { cwd, env: env(email), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const [origin, work, owner] = ['origin.git', 'work', 'owner'].map((n) => join(dir, n));
    sh(dir, 'o@example.com', 'init', '-q', '--bare', '-b', 'master', origin);
    sh(dir, 'o@example.com', 'clone', '-q', origin, owner);
    sh(owner, 'o@example.com', 'checkout', '-q', '-b', 'master');
    const commit = (change: () => void, branch: string, email = 'o@example.com') => { change(); sh(owner, email, 'add', '.'); sh(owner, email, 'commit', '-q', '-m', 'x'); sh(owner, email, 'push', '-q', 'origin', `HEAD:${branch}`); };
    commit(() => writeResult(owner, view()), 'master');
    sh(dir, 'o@example.com', 'clone', '-q', origin, work);
    const git = gitIn(work);
    Object.assign(process.env, { GIT_AUTHOR_NAME: 'bot', GIT_AUTHOR_EMAIL: BOT_EMAIL, GIT_COMMITTER_NAME: 'bot', GIT_COMMITTER_EMAIL: BOT_EMAIL });
    const onBranch = (change: () => void) => { sh(owner, 'o@example.com', 'fetch', '-q'); sh(owner, 'o@example.com', 'checkout', '-q', '-B', 'rad', 'origin/bot/godisnji-pregled'); commit(change, 'bot/godisnji-pregled'); };
    const onMaster = (change: () => void) => { sh(owner, 'o@example.com', 'checkout', '-q', 'master'); commit(change, 'master'); sh(work, 'o@example.com', 'pull', '-q'); };
    const edit = (path: string, from: string, to: string) => { const text = readFileSync(join(owner, path), 'utf8'); expect(text).toContain(from); writeFileSync(join(owner, path), text.replace(from, to)); };
    return { git, work, owner, onBranch, onMaster, edit, publishFirst: () => pushResult({ git, compute: () => withProposal() }) };
  }

  it('nema grane nije isto sto i grana koja se ne moze procitati', () => {
    const { git } = repo();
    expect(readBranch(git).tip).toBeNull();
    git.run(['remote', 'set-url', 'origin', '/nema/takvog/repoa']);
    expect(() => readBranch(git)).toThrow('git ls-remote');
  }, 120_000);

  it('rucne izmjene stranica na grani i novije stanje mastera prezive novi krug', () => {
    const r = repo();
    r.publishFirst();
    const start = readBranch(r.git).view;
    r.onBranch(() => { r.edit(FILES.pages, '"homepage": null', '"homepage": "https://novi.example.hr/"'); r.edit(FILES.pages, 'potvrdjeno', 'odbaceno'); });
    r.onMaster(() => writeResult(r.owner, { state: { checkedAt: '2026-12-02', sources: { s1: { status: 'isto', sha: 'novi' } }, pages: {}, documents: {} } } as never));
    // Krug je poceo prije obiju izmjena i nosi svoj nalaz.
    const found = { ...start, state: { ...start.state, checkedAt: '2026-12-23', documents: { d: { etag: null } } }, registry: [] };
    const { result } = pushResult({ git: r.git, compute: weeklyResult({ start, found, names: {} }) });
    const after = readBranch(r.git).view;
    expect(after.pages.faculties.fsb).toMatchObject({ homepage: 'https://novi.example.hr/', pages: [{ status: 'odbaceno' }] });
    expect(after.state).toMatchObject({ sources: { s1: { sha: 'novi' } }, documents: { d: {} } });
    expect(result.file.proposals).toHaveLength(1);
  }, 120_000);

  it('rucno promijenjena druga datoteka na grani zaustavlja posao i imenuje je', () => {
    const r = repo();
    r.publishFirst();
    r.onBranch(() => { mkdirSync(join(r.owner, 'docs')); writeFileSync(join(r.owner, 'docs/moje.md'), 'x'); });
    expect(() => readBranch(r.git)).toThrow('docs/moje.md');
    const other = repo();
    other.publishFirst();
    other.onBranch(() => other.edit(FILES.report, '# x', '# moja biljeska'));
    expect(() => readBranch(other.git)).toThrow(FILES.report);
  }, 120_000);

  it('vracena strana i vracena vlastita datoteka vise ne zaustavljaju posao', () => {
    const r = repo();
    r.publishFirst();
    r.onBranch(() => { writeFileSync(join(r.owner, 'moje.md'), 'x'); r.edit(FILES.report, '# x', '# moja biljeska'); });
    expect(() => readBranch(r.git)).toThrow('ručno su promijenjene');
    r.onBranch(() => { rmSync(join(r.owner, 'moje.md')); r.edit(FILES.report, '# moja biljeska', '# x'); });
    expect(readBranch(r.git).view.file.proposals).toHaveLength(1);
  }, 120_000);

  it('rok maknut s mastera ne vraca se s grane koja je spojena squashom i nije obrisana', () => {
    const r = repo();
    r.publishFirst();
    const confirm = (now: View) => ({ ...now, ...decide({ file: now.file, registry: now.registry, confirmIds: [proposal.id] }) });
    const { result } = pushResult({ git: r.git, compute: confirm });
    // Negativna kontrola: dok PR nije spojen, potvrda s grane mora ostati.
    expect(readBranch(r.git).view.registry).toHaveLength(1);
    r.onMaster(() => writeResult(r.owner, result));
    r.onMaster(() => writeResult(r.owner, { registry: [] } as never));
    r.onBranch(() => r.edit(FILES.pages, 'potvrdjeno', 'odbaceno'));
    const { tip, view: now } = readBranch(r.git);
    expect(now.registry).toEqual([]);
    // Izmjena koju je vlasnik na istoj grani napravio poslije spajanja ostaje, i grana se i dalje moze pomaknuti naprijed.
    expect(now.pages.faculties.fsb.pages[0].status).toBe('odbaceno');
    expect(tip).not.toBeNull();
    expect(pushResult({ git: r.git, compute: (x: View) => x }).commit).not.toBeNull();
  }, 120_000);

  it('odluka donesena dok krug traje ne nestaje: odbijeno guranje racuna se ponovno', () => {
    const r = repo();
    r.publishFirst();
    const start = readBranch(r.git).view;
    const weekly = weeklyResult({ start, found: { ...start, state: { ...start.state, checkedAt: '2026-12-23' }, registry: [] }, names: {} });
    let runs = 0;
    const { result } = pushResult({ git: r.git, compute: (current: View) => {
      runs += 1;
      // Utrka: potvrda stigne na granu tocno izmedju citanja grane i guranja.
      if (runs === 1) pushResult({ git: gitIn(r.work), compute: (now: View) => ({ ...now, ...decide({ file: now.file, registry: now.registry, confirmIds: [proposal.id] }) }) });
      return weekly(current);
    } });
    expect(runs).toBe(2);
    expect(result.registry).toMatchObject([{ facultyId: 'fsb', deadlineDate: '2027-01-28', confirmed: true }]);
    expect(result.file.proposals).toEqual([]);
    expect(readBranch(r.git).view.registry).toHaveLength(1);
  }, 120_000);

  it('krug ne moze donijeti rok, a suprotne odluke o istoj stranici traze covjeka', () => {
    const entry = decide({ file: withProposal().file, registry: [], confirmIds: [proposal.id] }).registry;
    expect(() => weeklyResult({ start: view(), found: view({ registry: entry }), names: {} })).toThrow('nije došao iz koraka odluke');
    const status = (value: string) => { const v = view(); v.pages.faculties.fsb.pages[0].status = value; return v; };
    expect(() => mergeResults(status('kandidat'), status('potvrdjeno'), status('odbaceno'))).toThrow('različito mijenjaju');
    expect(mergeResults(status('potvrdjeno'), status('potvrdjeno'), status('odbaceno')).pages.faculties.fsb.pages[0].status).toBe('odbaceno');
    // Rok koji je vlasnik u meduvremenu maknuo s mastera ne vraca se s grane.
    expect(mergeResults(view({ registry: entry }), view(), view({ registry: entry })).registry).toEqual([]);
  }, 120_000);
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
    // Dva posla istodobno: drugi dobije 422, nadje PR prvoga i azurira njega umjesto da otvori issue.
    let listed = 0;
    const race = await publish({ repo, body: 'b', api: async (method: string, path: string) => (method === 'GET' ? { status: 200, data: (listed += 1) === 1 ? [] : [{ number: 8 }] } : method === 'POST' && path.endsWith('/pulls') ? { status: 422, data: null } : { status: 200, data: { number: 8 } }) });
    expect(race).toEqual({ kind: 'pr', number: 8 });
    expect([...open.calls, ...reuse.calls].some((c) => c.includes('merge'))).toBe(false);
  });

  it('opis nosi obvezne retke i stane u granicu; neispravan rezultat se odbija', () => {
    const file = { schemaVersion: 1, proposals: [], manual: [], rejectedIds: [] };
    const report = `# x\n\n## 2. Promijenjeni\n\n${'- redak\n'.repeat(20_000)}\n## 3. Ostali\n`;
    const body = buildBody({ file, report, names: {}, lines: ['Neto redaka: +1/-0', 'Nove ovisnosti: nema'], repo, confirmed: 0 });
    expect(body.length).toBeLessThan(65_536);
    expect(body).toContain('\nNeto redaka: +1/-0\nNove ovisnosti: nema\n');
    expect(resultProblems({ file, registry: [], masterRegistry: [], report: '# x' })).toEqual([]);
    const nasty = { ...mergeProposals([{ facultyId: 'fsb', workType: 'diplomski', academicYear: '2026/2027', deadlineDate: '2027-01-28', quote: 'q', locator: 'tablica 1', sourceUrl: 'https://a.hr/', sourceSha256: sha256('x'), fetchedAt: TODAY, notes: [] }], { registry: [], rejectedIds: [] })[0], notes: ['[klik](https://zlo.example) @netko'] };
    expect(resultProblems({ file: { ...file, proposals: [{ ...nasty, locator: 't @netko <img src=x>' }] }, registry: [], masterRegistry: [], report: '# x' })).toEqual([expect.stringContaining('lokator')]);
    const shown = buildBody({ file: { ...file, proposals: [nasty] }, report: '', names: {}, lines: [], repo, confirmed: 0 });
    expect(shown).toContain('pazi: `[klik](https://zlo.example) @netko`');
    expect(() => buildBody({ file, report: '\n## 2. A\n@netko\n## 3. B', names: {}, lines: [], repo, confirmed: 0 })).toThrow('opis PR-a');
    expect(resultProblems({ file: null, registry: [{ confirmed: false }], masterRegistry: [], report: '@netko' })).toHaveLength(3);
  });

  it('workflow: citanje weba nema pravo pisanja, pisanje nema npm, ulazi idu samo kroz env', () => {
    const raw = readFileSync(join(ROOT, '.github/workflows/source-watch.yml'), 'utf8');
    const doc = parse(raw) as { permissions: object; jobs: Record<string, { if?: string; permissions: Record<string, string>; steps: { run?: string; uses?: string }[] }> };
    const { pregled, objava, odluka } = doc.jobs;
    expect(doc.permissions).toEqual({});
    expect(pregled.permissions).toEqual({ contents: 'read' });
    expect(odluka.if).toContain('github.triggering_actor == github.repository_owner');
    // GitHub u redu za istu grupu cuva samo jedan posao, pa odluka ne smije cekati ni u kojoj.
    expect([Object.hasOwn(doc, 'concurrency'), Object.hasOwn(odluka, 'concurrency'), Object.hasOwn(pregled, 'concurrency')]).toEqual([false, false, true]);
    const runs = (job: typeof pregled) => job.steps.map((s) => s.run ?? '').join('\n');
    expect(`${runs(objava)}${runs(odluka)}`).not.toMatch(/npm|curl|pregled\.mjs/);
    expect(`${runs(pregled)}${runs(objava)}${runs(odluka)}`).not.toMatch(/\$\{\{|merge\b(?!-base)/);
    for (const step of [...pregled.steps, ...objava.steps, ...odluka.steps]) if (step.uses) expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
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

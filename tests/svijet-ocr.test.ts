/**
 * scripts/svijet-crawler/ocr.mjs bez mreze i bez alata: dohvat i `pdftoppm`/`tesseract` su laznjaci, a dokumenti izmisljeni.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error alat je obican .mjs bez tipova
import { jeziciOcr, obradi, odaberi, presudi, zapamceno } from '../scripts/svijet-crawler/ocr.mjs';

const PRAVILA = 'Upute za izradu diplomskog rada. Font Times New Roman 12 pt, prored 1,5, margine 2,5 cm. '.repeat(4);
const OPSEG = 'Pravilnik o diplomskom radu. Student predaje rad od najmanje 40 stranica u roku koji odredi vijece. '.repeat(4);
const sken = (ustanova: string, url: string, sha: string) => ({ ustanova, drzava: 'HR', url, naziv: 'Upute za izradu diplomskog rada', presuda: 'sken', sha });
const sjeme = [{ id: 'xa', drzava: 'HR', jezik: 'hr' }, { id: 'xb', drzava: 'HR', jezik: 'sr,hr' }, { id: 'xc', drzava: 'HR', jezik: 'sl' }];
const instalirani = new Set(['hrv', 'srp', 'eng']);

/** Laznjaci: svaki "PDF" nosi svoj tekst, `pdftoppm` ga kopira u stranice, a `tesseract` ih ispise. */
function svijet(dokumenti: Record<string, string>) {
  const trazeno: string[] = [];
  const pozivi: string[][] = [];
  const tekst = new Map<string, string>();
  return {
    trazeno,
    pozivi,
    fetcher: {
      get: async (url: string) => {
        trazeno.push(url);
        const t = dokumenti[url];
        return t === undefined ? { kind: 'nedostupno', reason: 'robots.txt ne dopušta' } : { kind: 'dohvaceno', url, contentType: '', bytes: new TextEncoder().encode(t) };
      },
    },
    exec: async (program: string, args: string[], { cwd }: { cwd: string }) => {
      pozivi.push([program, ...args]);
      if (program === 'pdftoppm') {
        tekst.set(cwd, readFileSync(join(cwd, 'a.pdf'), 'utf8'));
        const str = tekst.get(cwd)!.split('\f').slice(0, Number(args[args.indexOf('-l') + 1]));
        str.forEach((s, i) => writeFileSync(join(cwd, `p-${String(i).padStart(2, '0')}.pgm`), s));
        return { stdout: '' };
      }
      return { stdout: readFileSync(join(cwd, args[0]), 'utf8') };
    },
  };
}
const pdf = (...stranice: string[]) => `%PDF-1.4 ${stranice.join('\f')}`;

describe('jezik i presuda', () => {
  it('uzima rjecnike jezika ustanove, a tudji ne podmece kad pravi fali', () => {
    expect(jeziciOcr('sr,hr', instalirani)).toEqual({ lang: 'srp+hrv', razlog: 'tesseract nema jezik srp_latn' });
    expect(jeziciOcr('sl', instalirani)).toEqual({ lang: '', razlog: 'tesseract nema jezik slv' });
    expect(jeziciOcr(undefined, instalirani)).toEqual({ lang: '', razlog: 'nema jezika u sjemenu' });
  });

  it('upute trazi rad i dva pravila izgleda; sam opseg ni tudja tema nisu dovoljni', () => {
    const kao = (t: string, naziv = 'Upute za izradu diplomskog rada') => presudi(t, { naziv, url: 'https://f.example/a.pdf', jezik: 'hr' }).presuda;
    expect(kao(PRAVILA)).toBe('upute');
    expect(kao(OPSEG)).toBe('ne');
    expect(kao(`Odluka povjerenstva. ${PRAVILA}`, 'Odluka 06')).toBe('upute');
    expect(kao(`${OPSEG} Margine su 3 cm.`)).toBe('mozda');
    expect(kao('Font Times New Roman 12 pt, prored 1,5, margine 2,5 cm. '.repeat(6), 'Cjenik tiskanja')).toBe('ne');
    expect(kao('kratko')).toBe('necitljivo');
  });
});

describe('odabir i pamcenje', () => {
  it('cita jednom po sadrzaju, izmjenjuje domacine i preskace ostale presude', () => {
    const poslovi = odaberi([sken('xa', 'https://a.example/1.pdf', 's1'), sken('xa', 'https://a.example/2.pdf', 's2'), sken('xa', 'https://a.example/1.pdf', 's1'), sken('xb', 'https://b.example/1.pdf', 's1'), sken('xa', 'https://b.example/3.pdf', 's3'), { ...sken('xa', 'https://a.example/4.pdf', 's4'), presuda: 'upute' }]);
    expect(poslovi.map((p: { url: string }[]) => p.map((n) => n.url))).toEqual([['https://a.example/1.pdf', 'https://b.example/1.pdf'], ['https://b.example/3.pdf'], ['https://a.example/2.pdf']]);
  });

  it('pamti samo procitano', () => {
    const p = [{ sha256: 'abc123', presuda: 'nedostupno' }, { sha256: 'def456', presuda: 'ne' }];
    expect([zapamceno(p, 'abc'), zapamceno(p, 'def'), zapamceno(p, 'fff'), zapamceno(p, '')]).toEqual([undefined, p[1], undefined, undefined]);
  });
});

describe('cijeli posao', () => {
  const upute = [sken('xa', 'https://a.example/1.pdf', ''), sken('xa', 'https://a.example/zabrana.pdf', ''), sken('xc', 'https://c.example/1.pdf', ''), sken('xa', 'https://a.example/x.zip', '')];
  const dokumenti = { 'https://a.example/1.pdf': pdf(PRAVILA), 'https://a.example/x.zip': 'PK arhiva', 'https://c.example/1.pdf': pdf(PRAVILA) };

  it('zapisuje presudu bez teksta, a u iducem krugu isti sken ne dohvaca i ne cita', async () => {
    const prvi = svijet(dokumenti);
    const a = await obradi({ upute, sjeme, fetcher: prvi.fetcher, exec: prvi.exec, instalirani, procesa: 2 });
    const po = Object.fromEntries(a.zapisi.map((z: { url: string }) => [z.url, z]));
    expect(po['https://a.example/1.pdf']).toMatchObject({ ustanova: 'xa', presuda: 'upute', razlog: 'pročitano OCR-om, traži ljudsku potvrdu' });
    expect(po['https://a.example/zabrana.pdf']).toMatchObject({ presuda: 'nedostupno', razlog: 'robots.txt ne dopušta', sha256: null });
    expect(po['https://c.example/1.pdf']).toMatchObject({ presuda: 'nedostupno', razlog: 'tesseract nema jezik slv' });
    expect(po['https://a.example/x.zip'].presuda).toBe('nije-pdf');
    expect(JSON.stringify(a.zapisi)).not.toContain('Times New Roman');
    expect(prvi.trazeno).not.toContain('https://c.example/1.pdf');
    expect(prvi.pozivi.filter((p) => p[0] === 'tesseract').map((p) => p[p.indexOf('-l') + 1])).toEqual(['hrv']);

    const drugi = svijet(dokumenti);
    const sha = po['https://a.example/1.pdf'].sha256.slice(0, 24);
    const b = await obradi({ upute: [sken('xa', 'https://a.example/1.pdf', sha)], sjeme, pamcenje: a.zapisi, fetcher: drugi.fetcher, exec: drugi.exec, instalirani });
    expect([drugi.trazeno, drugi.pozivi, b.zbroj.iz_pamcenja]).toEqual([[], [], 1]);
    // Negativna kontrola: bez pamcenja isti sken se cita.
    const treci = svijet(dokumenti);
    await obradi({ upute: [sken('xa', 'https://a.example/1.pdf', sha)], sjeme, fetcher: treci.fetcher, exec: treci.exec, instalirani });
    expect(treci.pozivi.length).toBeGreaterThan(0);
  });

  it('cita dalje od prvih stranica samo dok nema presude', async () => {
    const s = svijet({ 'https://a.example/dugi.pdf': pdf(...Array(7).fill(OPSEG), PRAVILA), 'https://a.example/1.pdf': pdf(PRAVILA, ...Array(7).fill(OPSEG)) });
    const r = await obradi({ upute: [sken('xa', 'https://a.example/dugi.pdf', ''), sken('xa', 'https://a.example/1.pdf', 'z')], sjeme, fetcher: s.fetcher, exec: s.exec, instalirani, procesa: 1 });
    expect(r.zapisi.map((z: { presuda: string }) => z.presuda)).toEqual(['upute', 'upute']);
    expect(s.pozivi.filter((p) => p[0] === 'pdftoppm')).toHaveLength(3);
  });

  it('kvar alata i istekao rok ne ruse posao i ne pamte se', async () => {
    const s = svijet(dokumenti);
    const pad = await obradi({ upute: [upute[0]], sjeme, fetcher: s.fetcher, exec: async () => { throw new Error('nema alata'); }, instalirani });
    const rok = await obradi({ upute: [upute[0]], sjeme, fetcher: s.fetcher, exec: s.exec, instalirani, rokMs: 0 });
    expect([pad.zapisi[0].razlog, rok.zapisi[0].razlog]).toEqual(['OCR nije uspio', 'isteklo vrijeme posla']);
    expect(zapamceno(pad.zapisi, pad.zapisi[0].sha256)).toBeUndefined();
  });
});

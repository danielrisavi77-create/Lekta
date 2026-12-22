// @vitest-environment node
/**
 * Mutacije lokalne pohrane odluka o nalazima (`src/ui/finding-decisions.ts`). Razlog koji student
 * upise je osobni tekst: mora se obrisati s poviješću i ne smije zavrsiti na drugom radu ni na
 * promijenjenom nalazu.
 */
import { readFileSync } from 'node:fs';
import esbuild from 'esbuild';
import { describe, expect, it } from 'vitest';
import { computeFingerprint } from '../src/fingerprint/fingerprint';
import { buildFindingViewModels } from '../src/ui/finding-view-model';

const IZVOR = readFileSync('src/ui/finding-decisions.ts', 'utf8').replace(/\r\n?/g, '\n');
type Modul = typeof import('../src/ui/finding-decisions');
type Rezultat = Parameters<Modul['documentKey']>[0] & object;

function ucitaj(from?: string, to = ''): { m: Modul; pohrana: { v: unknown } } {
  const kod = from === undefined ? IZVOR : IZVOR.replace(from, to);
  if (from !== undefined && kod === IZVOR) throw new Error(`mutacija nije nasla izvor: ${from}`);
  const js = esbuild.transformSync(kod, { loader: 'ts', format: 'cjs' }).code;
  const pohrana = { v: {} as unknown };
  const uvoz = (put: string): unknown => put.includes('fingerprint') ? { computeFingerprint }
    : put.includes('finding-view-model') ? { buildFindingViewModels }
      : { STORAGE_KEYS: { findingDecisions: 'k' }, safeStorageGet: () => structuredClone(pohrana.v), safeStorageSet: (_: string, v: unknown) => { pohrana.v = structuredClone(v); } };
  const modul = { exports: {} as Modul };
  new Function('module', 'exports', 'require', js)(modul, modul.exports, uvoz);
  return { m: modul.exports, pohrana };
}

const rad = (title: string, detail = '2,0 cm', demo = false): Rezultat => ({
  demo, issues: [{ severity: 'warning', category: 'formatting', title: 'Margine', detail, where: 'Stranica' }], checks: [],
  documentStructure: { title, author: 'Autor Uzorak', headings: [{ level: 1, text: 'Uvod' }, { level: 1, text: 'Kraj' }] },
} as unknown as Rezultat);

/** Sto pravila traze; vraca popis prekrsenih. */
function prekrsaji({ m, pohrana }: ReturnType<typeof ucitaj>): string[] {
  const a = rad('Prvi rad');
  const id = buildFindingViewModels(a)[0]!.id;
  const vrati = (r: Rezultat): number => { const s = new Map(); m.restoreFindingDecisions(s, r); return s.size; };
  const out: string[] = [];
  m.decideFinding(new Map(), rad('Demo', '2,0 cm', true), id, { status: 'confirmed' });
  if (JSON.stringify(pohrana.v) !== '{}') out.push('demo');
  pohrana.v = {};
  m.decideFinding(new Map(), a, id, { status: 'ignored', ignoredReason: 'osobni razlog' });
  if (vrati(a) !== 1) out.push('ne prezivi');
  if (vrati(rad('Drugi rad')) !== 0) out.push('drugi rad');
  if (vrati(rad('Prvi rad', '9,9 cm')) !== 0) out.push('promijenjen nalaz');
  m.pruneFindingDecisions([]);
  if (JSON.stringify(pohrana.v).includes('osobni razlog')) out.push('brisanje');
  return out;
}

describe('mutacije: odluke o nalazima', () => {
  it('baseline: izvor ne krsi nijedno pravilo', () => expect(prekrsaji(ucitaj())).toEqual([]));

  it.each([
    ['brisanje povijesti ostavlja odluke', 'filter(([doc]) => zadrzi.has(doc))', 'filter(() => true)', 'brisanje'],
    ['svi radovi dijele isti kljuc', "`s:${digest(JSON.stringify(", "`s:${digest('' && JSON.stringify(", 'drugi rad'],
    ['otisak nalaza ne ukljucuje izmjereno', 'f.explanation, f.measured ?? null, ', '', 'promijenjen nalaz'],
    ['demo se sprema', 'if (!result || result.demo) return null;', 'if (!result) return null;', 'demo'],
  ])('%s: pada', (_ime, from, to, ocekivano) => {
    expect(prekrsaji(ucitaj(from, to))).toContain(ocekivano);
  });
});

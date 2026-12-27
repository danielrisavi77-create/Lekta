import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { verifiedOnSnapshot, type SourceEntry } from '../src/profiles/profile-schema';
import { planDegradations } from '../src/verification/source-change';

// Snimka domaceg dokumenta je njegov tekst, a original ostaje na webu (odluka vlasnika 2026-12-27, scripts/izvori_u_tekst.py).
const registar = JSON.parse(readFileSync('data/sources/source-registry.json', 'utf8')) as SourceEntry[];
const tekstovi = registar.filter((s) => s.original && !s.snapshotPath?.startsWith('data/sources/svijet-'));
const CIJELIH = 82;
const [T, O, X] = ['a', 'b', 'c'].map((z) => z.repeat(64)) as [string, string, string];

describe('tekst umjesto sluzbenog dokumenta', () => {
  it('pravilo potvrdeno na originalu vrijedi i na njegovu tekstu, a ni na cemu drugom', () => {
    const izvor = { snapshotHash: T, original: { type: 'pdf', hash: O } };
    expect([T, O, X].map((h) => verifiedOnSnapshot(izvor, h))).toEqual([true, true, false]);
    expect(verifiedOnSnapshot({ snapshotHash: T }, O)).toBe(false);
  });

  it('promjena na webu mjeri se prema originalu, a ne prema tekstu', () => {
    const izvor = { ...tekstovi[0]!, snapshotHash: T, original: { type: 'pdf', hash: O } };
    const profil = [{ id: 'p', rules: {}, ruleEntries: [{ ruleId: 'r', sourceId: izvor.id, status: 'verified' }] }] as never;
    const plan = (svjeze: string) => planDegradations(profil, [izvor], new Map([[izvor.id, svjeze]]));
    expect(plan(O)).toEqual([]);
    expect(plan(X)).toHaveLength(1);
  });

  it('svaki tekst ima original s otiskom i poveznicom, a zamijenjena datoteka vise nije u repou', () => {
    expect(tekstovi.length).toBeGreaterThan(350);
    const krivi = tekstovi.filter((s) => !s.snapshotPath!.endsWith('.txt') || !/^[a-f0-9]{64}$/.test(s.original!.hash) || !/^https?:/.test(s.url)
      || existsSync(s.snapshotPath!.replace(/\.txt$/, `.${s.original!.type}`)));
    expect(krivi.map((s) => s.id)).toEqual([]);
  });

  it('nova cijela datoteka ne ulazi neopazeno', () => {
    // Ostaju predlosci, datoteke koje cita kod i skenovi bez prijepisa; broj smije samo padati.
    const cijele = readdirSync('data/sources', { recursive: true, encoding: 'utf8' }).filter((f) => /\.(?:pdf|docx?|dot|rar)$/i.test(f));
    expect(cijele.length).toBeLessThanOrEqual(CIJELIH);
  });
});

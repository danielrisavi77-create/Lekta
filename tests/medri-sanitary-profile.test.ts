// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import sources from '../data/sources/source-registry.json';
import profiles from '../data/profiles/verified-profiles.json';
import draft from '../data/profiles/medri/drafts/medri-sanitarno-diplomski.json';

describe('MEDRI sanitarno inženjerstvo, diplomski profil', () => {
  it('veže samo pravila iz aktualnih uputa i zadržava profil kao djelomičan', () => {
    const profile = profiles.find((item) => item.id === 'medri-sanitarno-diplomski');
    expect(profile?.unitId).toBe('medri');
    expect(profile?.workTypes).toEqual(['graduate']);
    expect(profile?.status).toBe('partial');
    expect(profile?.programs).toContain('Sanitarno inženjerstvo');

    const source = sources.find((item) => item.id === 'medri-sanitarno-diplomski-2025-26');
    expect(source?.url).toBe('https://medri.uniri.hr/wp-content/uploads/2026/01/Upute-o-pisanju-diplomskog-rada-2025_26.pdf');
    expect(createHash('sha256').update(readFileSync(source!.snapshotPath)).digest('hex')).toBe(source?.snapshotHash);

    const entries = draft.entries;
    expect(entries.find((entry) => entry.checkId === 'paper-size')?.value).toBe('A4');
    expect(entries.find((entry) => entry.checkId === 'margins')?.value).toEqual({ top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 });
    expect(entries.find((entry) => entry.checkId === 'line-spacing')?.value).toBe(1.5);
    expect(entries.find((entry) => entry.checkId === 'font-size')?.value).toEqual([12]);
    expect(entries.find((entry) => entry.checkId === 'font')?.value).toEqual(['Times New Roman']);
    expect(entries.find((entry) => entry.checkId === 'page-count')?.value).toEqual({ min: 40, max: 90 });
    // Do 2026-12-09 svi unosi su bili nebodovani (needs-recheck). Vlasnik je u sesiji 2026-12-09
    // odobrio bodovanje nacrta vala 1, pa unosi sada nose verificirano bodovano stanje s datumom
    // provjere, a profil ostaje djelomican (gore).
    expect(entries.every((entry) => entry.scored === true && entry.status === 'verified')).toBe(true);
    expect(entries.every((entry) => entry.lastVerified === '2026-12-09')).toBe(true);
    expect((profile?.rules as Record<string, unknown> | undefined)?.pageMin).toBe(40);
    expect((profile?.rules as Record<string, unknown> | undefined)?.pageMax).toBe(90);
  });
});

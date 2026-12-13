// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { proveProfileRepair } from './helpers/profile-repair-proof';

describe('strogi dokaz profilnog popravka na sintetickom DOCX-u', () => {
  it('FER: bez bodovane profilne mete nema ni popravka ni tvrdnje o ocuvanju teksta', async () => {
    const row = await proveProfileRepair('fer-diplomski', 'graduate');
    expect(row.outcome).toBe('no-profile-targets');
    expect(row.axesResolved).toEqual([]);
    expect(row.textPreserved).toBeNull();
    expect(row.idempotent).toBeNull();
    expect(row.evidence.find((e) => e.axis === 'font')).toMatchObject({
      before: { id: 'format.font.dominant', max: 0 }, after: null, changed: false,
    });
  });

  it('FPZG: ne proglasava informativne margine popravljenima niti cijeli dokument uskladjenim', async () => {
    const row = await proveProfileRepair('fpzg-politologija-diplomski', 'graduate');
    expect(row.evidence.find((e) => e.axis === 'margins')).toMatchObject({
      before: { id: 'page.margins', max: 0 }, after: { id: 'page.margins', max: 0 }, status: 'not-assessed',
    });
    expect(row.axesResolved).toEqual(['font', 'font-size', 'line-spacing', 'justify', 'paper-size']);
    expect(row.remainingChecks).toContain('structure.sections.profile');
  });

  it.each([
    ['vuka-strojarski-diplomski', 'graduate', 'font', 'format.font.dominant', 8],
    ['forenzika-diplomski', 'graduate', 'margins', 'page.margins', 6],
    ['ffrz-bakalaureatski', 'final', 'margins', 'page.margins', 6],
    ['ffrz-diplomski', 'graduate', 'margins', 'page.margins', 6],
    ['efzg-specijalisticki', 'specialist', 'font-size', 'format.size.body', 6],
    ['mef-doktorski', 'doctoral', 'paper-size', 'page.size.a4-list', 3],
    ['fpzg-opci-akademski-rad', 'seminar', 'line-spacing', 'format.spacing.body', 6],
    ['fpzg-politologija-zavrsni', 'final', 'justify', 'format.justify.body', 4],
  ] as const)('%s: prekrsaj, primjena i ponovna provjera', async (id, workType, axis, check, max) => {
    const row = await proveProfileRepair(id, workType);
    expect(row.outcome).toBe('pass');
    expect(row.axesRemaining).toEqual([]);
    expect(row.regressions).toEqual([]);
    expect(row.textPreserved).toBe(true);
    expect(row.idempotent).toBe(true);
    const target = row.evidence.find((e) => e.axis === axis);
    expect(target).toMatchObject({
      before: { id: check, max }, after: { id: check, status: 'pass', earned: max, max },
      changed: true, status: 'resolved',
    });
    expect(target?.before?.earned).toBeLessThan(max);
  });

  it('poštuje jezik rada i zadržava zadane postavke za stil i strogost', async () => {
    const row = await proveProfileRepair('libertas-diplomski-en', 'graduate');
    expect(row.settings).toMatchObject({ language: 'en', citationStyle: 'fpzg', strictness: 'standard' });
    expect(row.outcome).toBe('pass');
  });

  it('ne izmisli vrstu za profil bez dodijeljene vrste', async () => {
    await expect(proveProfileRepair('pmf-geologija-zavrsni', 'final')).rejects.toThrow('Nedostaje profil za odabranu vrstu rada');
  });
});

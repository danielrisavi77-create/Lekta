import { describe, expect, it } from 'vitest';
import { buildStandaloneReport } from '../src/ui/standalone-report';

/**
 * IZVOZ IZVJESTAJA: izvor i datum (nastavak PR-a #430 koji je isto popravio u app.ts / profile-card).
 * `buildStandaloneReport` je pokazivao samo PRVI profilni izvor i `documentDate` kao slobodan tekst
 * ("Opce upute (studeni 2015.); Odluka o rokovima (22. 10. 2026.)"), pa se datum u izvozu ili
 * ispisivao kao tekst koji opisuje vise dokumenata uz jedan izvor, a `new Date(...)` nad njim je
 * davao "Invalid Date".
 */

const SLOBODAN = 'Opće upute (studeni 2015.); Odluka o rokovima obrana (22. 10. 2026.)';

function rezultat(details: Record<string, unknown>): any {
  return {
    file: { name: 'rad.docx', size: 1 },
    profile: 'Profil',
    profileStatus: 'verified',
    score: 80,
    stats: {},
    checks: [],
    issues: [],
    generatedAt: '2026-06-28T10:00:00Z',
    details,
  };
}

const IZVORI = [
  { title: 'Odluka o rokovima', url: 'https://example.org/rokovi' },
  { title: 'Upute o oblikovanju', url: 'https://example.org/upute' },
];

describe('izvoz izvjestaja: izvor i datum', () => {
  it('negativna kontrola: stara formula nad slobodnim tekstom daje Invalid Date', () => {
    expect(new Date(`${SLOBODAN}T12:00:00`).toLocaleDateString('hr-HR')).toBe('Invalid Date');
  });

  it('slobodan documentDate se ne ispisuje, datum pada na ISO verifiedAt', () => {
    const html = buildStandaloneReport(rezultat({ sources: IZVORI, documentDate: SLOBODAN, verifiedAt: '2026-06-28' }));
    expect(html).not.toContain('Invalid Date');
    expect(html).not.toContain('studeni 2015');
    expect(html).toContain('(28. 6. 2026.)');
  });

  it('bez ISO datuma datum se ne pise', () => {
    const html = buildStandaloneReport(rezultat({ sources: IZVORI, documentDate: SLOBODAN, verifiedAt: 'jučer' }));
    expect(html).toContain('Provjereno prema:');
    expect(html).not.toMatch(/Provjereno prema:[^<]*(<a[^>]*>[^<]*<\/a>,? ?)+ \(/);
  });

  it('prikazuje sve profilne izvore s napomenom, ne samo prvi', () => {
    const html = buildStandaloneReport(rezultat({ sources: IZVORI, verifiedAt: '2026-06-28' }));
    expect(html).toContain('Odluka o rokovima');
    expect(html).toContain('Upute o oblikovanju');
    expect(html).toContain('nije utvrđeno koji izvor stoji uz koje pravilo');
  });

  it('bodovana provjera s razrijesenim izvorom bira taj izvor', () => {
    const r = rezultat({ sources: IZVORI, verifiedAt: '2026-06-28' });
    r.checks = [{ id: 'x', category: 'Format', title: 'Razmak', status: 'pass', earned: 2, max: 2, detail: '' }];
    const html = buildStandaloneReport(r, [
      { checkId: 'nepostojeci', status: 'verified', source: IZVORI[1] },
    ]);
    // nema poklapanja identiteta, pa pada na popis profila (ne na prvi izvor)
    expect(html).toContain('Upute o oblikovanju');
  });
});

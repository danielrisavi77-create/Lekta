import { describe, expect, it } from 'vitest';
import advisory from '../data/profiles/advisory-map.json';
import heavy from '../data/profiles/verified-profiles-heavy.json';
import world from '../data/catalog/svijet-catalog.json';
import { FIELD_SPECS, buildMasterIndexPage, pageShell, facultyEntryHref, sourceLinkHtml, WORK_TYPE_META, WORK_TYPE_DISPLAY_ORDER } from '../scripts/generate-faculty-pages.mjs';
import { COUNTRY_SLUGS, buildWorldUnitPage, worldRuleRows } from '../scripts/lib/world-rule-pages.mjs';
import { publicSourceUrl } from '../src/shared/source-url.mjs';

const escapeHtml = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const shell = { headAssets: '', header: '', footer: '', bootScripts: '' };
const units = world.flatMap((inst) => inst.units.map((unit) => ({ inst, unit })));
const profilesOf = (id: string) => Object.values(heavy).filter((p) => p.unitId === id);
const page = (x: (typeof units)[number], profiles: unknown[] = profilesOf(x.unit.id)) => buildWorldUnitPage({
  ...x, profiles, advisory, fieldSpecs: FIELD_SPECS, workTypes: WORK_TYPE_META, order: WORK_TYPE_DISPLAY_ORDER,
  origin: 'https://lekta.hr', escapeHtml, sourceLinkHtml, entryHref: facultyEntryHref,
  pageShell: (o: Record<string, unknown>) => pageShell({ ...o, shell }),
});

describe('javne stranice s pravilima izvan Hrvatske', () => {
  it('svaka zemlja u katalogu ima adresu', () => {
    for (const inst of world) expect(COUNTRY_SLUGS[inst.country as keyof typeof COUNTRY_SLUGS], inst.country).toBeTruthy();
  });

  it('svaki profil je na stranici svog fakulteta: sva bodovana pravila i poveznica na izvorni dokument', () => {
    let profila = 0;
    // Obican includes: toContain za svaku od tisuca provjera ispisuje cijelu stranicu i traje predugo.
    const nedostaje: string[] = [];
    const trazi = (html: string | undefined, id: string, dio: string): void => { if (!html?.includes(dio)) nedostaje.push(`${id}: ${dio}`); };
    for (const x of units) {
      const profiles = profilesOf(x.unit.id);
      const html: string | undefined = page(x)?.html;
      expect(Boolean(html), x.unit.id).toBe(profiles.length > 0);
      for (const p of profiles) {
        profila += 1;
        const rows = worldRuleRows(p, (advisory as Record<string, string[]>)[p.id] ?? [], FIELD_SPECS);
        const defined = (['font', 'size', 'spacing', 'margins'] as const).filter((k) => (p.rules as Record<string, unknown>)[k] != null);
        expect(rows.length, p.id).toBe(defined.length);
        for (const r of rows) trazi(html, p.id, `<td>${escapeHtml(r.value)}</td><td>${r.advisory ? 'Preporuka' : 'Obvezno'}</td>`);
        for (const s of p.sources) trazi(html, p.id, `href="${escapeHtml(publicSourceUrl(s.url))}"`);
      }
    }
    expect(nedostaje).toEqual([]);
    expect(profila).toBeGreaterThan(700);
  });

  it('preporuka se ne prikazuje kao obveza, a pravilo bez potvrde se ne prikazuje', () => {
    const p = { id: 'x', rules: { checkFont: true, checkSize: false, checkMargins: true, font: ['Arial'], size: [12], margins: { top: 2.5, right: 3, bottom: 2.5, left: 3 } } };
    expect(worldRuleRows(p, ['font'], FIELD_SPECS)).toEqual([
      { label: 'Font', value: 'Arial', advisory: true },
      { label: 'Margine', value: 'gore 2,5 · desno 3 · dolje 2,5 · lijevo 3 cm', advisory: false },
    ]);
    expect(page(units[0], [])).toBeNull();
  });

  it('pregled zemlje navodi sve njezine fakultete, i one bez posebnih pravila', () => {
    const country = { country: 'ME', countryName: 'Crna Gora' };
    const institutions = world.filter((i) => i.country === 'ME');
    const { html } = buildMasterIndexPage(institutions, new Map(), [], { country, shell });
    for (const u of institutions.flatMap((i) => i.units)) expect(html, u.id).toContain(`data-unit="${escapeHtml(u.id)}"`);
  });
});

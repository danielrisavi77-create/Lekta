// @vitest-environment node
/**
 * Gard za P0-4 (docs/PLAN_POTPUNA_POKRIVENOST.md): javna tvrdnja o pokrivenosti mora se IZVODITI
 * iz completion ledgera, a ne nastajati u generatoru stranice.
 *
 * Zasto: `pokrivenost.html` je do sada imala vlastitu ljestvicu od cetiri razine, racunatu samo iz
 * udjela bodovanih pravila. Najvisa se zvala "Potpuno pokriveno", a dodjeljivala se profilu kojemu
 * automatski popravak nikad nije pokrenut ni na jednom dokumentu. Dvije ljestvice nad istim
 * podatkom, od kojih jaca ne zna za dokaz, upravo su nacin na koji marketinski tekst prestigne
 * ono sto je dokazano.
 *
 * Test ne provjerava izgled stranice nego LANAC: generator smije tvrdnju samo PREPISATI.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, mkdtempSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { Window } from 'happy-dom';
import catalog from '../data/catalog/zagreb-catalog.json';
import index from '../data/profiles/verified-profiles-index.json';
import departments from '../data/profiles/legal-departments.json';
import { CLAIM_LADDER, type ClaimLevel } from '../src/verification/completion-ledger';
import ledger from '../docs/generated/completion-ledger.json';

const GENERATOR = 'scripts/generate-coverage-page.mjs';
const source = readFileSync(resolve(process.cwd(), GENERATOR), 'utf8');

describe('stranica pokrivenosti: tvrdnja dolazi iz ledgera', () => {
  it('generira sve jedinice, razlikuje varijante i ne broji profil bez odabira', () => {
    const dir = mkdtempSync(resolve(tmpdir(), 'lekta-coverage-'));
    const win = new Window({ url: 'https://lekta.test/pokrivenost.html', settings: { disableJavaScriptFileLoading: true } });
    try {
      for (const name of [GENERATOR, 'scripts/site-origin.mjs', 'scripts/lib/theme-boot.mjs', 'scripts/lib/page-fonts.mjs', 'scripts/world-units.mjs', 'data/catalog/svijet-catalog.json', 'src/catalog/display-names.mjs', 'index.html', 'data/catalog/zagreb-catalog.json',
        'data/coverage/scored-coverage.json', 'data/work-type-labels.json', 'docs/generated/completion-ledger.json',
        'data/profiles/verified-profiles-index.json', 'data/profiles/legal-departments.json']) {
        const out = resolve(dir, name);
        mkdirSync(dirname(out), { recursive: true });
        copyFileSync(name, out);
      }
      mkdirSync(resolve(dir, 'dist'));
      execFileSync(process.execPath, [GENERATOR], { cwd: dir });
      const doc = win.document;
      doc.write(readFileSync(resolve(dir, 'dist/pokrivenost.html'), 'utf8'));
      const units = catalog.flatMap((i) => i.units);
      expect(doc.querySelectorAll('details.unit')).toHaveLength(units.length);
      // Stranica je o hrvatskim fakultetima; profili drugih zemalja u nju namjerno ne ulaze.
      const domace = new Set(units.map(u => u.id));
      const profiles = index.filter(p => p.workTypes.length && domace.has(p.unitId));
      expect(profiles.length).toBeLessThan(index.length);
      expect(doc.querySelectorAll('tbody tr')).toHaveLength(profiles.length + departments.length);
      for (const u of units) {
        const block = doc.getElementById('jedinica-' + u.id);
        expect(block, u.id).toBeTruthy();
        if (!profiles.some(p => p.unitId === u.id)) {
          expect(block?.textContent).toContain('Bez posebnog profila');
          expect(block?.querySelector('table')).toBeNull();
        }
      }
      for (const p of index) {
        const row = doc.getElementById('profil-' + p.id);
        expect(Boolean(row), p.id).toBe(p.workTypes.length > 0 && domace.has(p.unitId));
        if (row && p.variantLabel) expect(row?.textContent).toContain(p.variantLabel);
      }
      for (const d of departments) expect(doc.getElementById('profil-' + d.id)?.textContent).toContain(d.name);
      const script = readFileSync(resolve(dir, 'dist/pokrivenost-pretraga.js'), 'utf8');
      win.eval(script);
      const field = doc.querySelector('input')!;
      field.value = 'fpzg audiovizualni';
      field.dispatchEvent(new win.Event('input'));
      const found = doc.querySelectorAll('details:not([hidden]) tbody tr:not([hidden])');
      expect(found).toHaveLength(1);
      expect(found[0].id).toBe('profil-fpzg-novinarstvo-zavrsni-av');
      field.value = 'fpzg novinarstvo doktorski';
      field.dispatchEvent(new win.Event('input'));
      expect(doc.querySelectorAll('details.unit:not([hidden])')).toHaveLength(0);
      field.value = 'fpzg politologija';
      const type = doc.querySelector('select')!;
      type.value = 'doctoral';
      type.dispatchEvent(new win.Event('change'));
      const hit = doc.querySelectorAll('details:not([hidden]) tbody tr:not([hidden])');
      expect(hit).toHaveLength(1);
      expect(hit[0].id).toBe('profil-fpzg-doktorski-politologija');
      // Klik na profil i odmah nova pretraga. Zakašnjeli hashchange ne smije obrisati upit.
      win.location.hash = '#' + hit[0].id;
      field.value = 'novinarstvo';
      field.dispatchEvent(new win.Event('input'));
      win.dispatchEvent(new win.Event('hashchange'));
      expect(field.value).toBe('novinarstvo');
      expect(type.value).toBe('doctoral');
      expect(doc.getElementById('jedinica-fpzg')?.hidden).toBe(true);
      // Zasebna navigacija na skriveni profil i dalje mora otvoriti taj profil.
      win.location.hash = '#profil-fpzg-novinarstvo-zavrsni-av';
      win.dispatchEvent(new win.Event('hashchange'));
      expect(doc.getElementById('profil-fpzg-novinarstvo-zavrsni-av')?.hidden).toBe(false);
    } finally {
      void win.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('svaki redak ledgera nosi doslovnu formulaciju svoje razine', () => {
    for (const row of ledger.rows) {
      expect(row.claimLabel, `${row.profileId}: claimLabel ne odgovara razini ${row.claim}`).toBe(
        CLAIM_LADDER[row.claim as ClaimLevel],
      );
    }
  });

  it('generator cita ledger', () => {
    expect(source).toContain('docs/generated/completion-ledger.json');
    expect(source).toContain('claimLabel');
  });

  /**
   * Srz garda: nijedna formulacija razine ne smije postojati kao literal u generatoru. Da smije,
   * copy bi se mogao mijenjati bez prolaska kroz ijednu os ledgera - tocno ono sto P0-4 sprjecava.
   */
  it('nijedna formulacija razine nije hardkodirana u generatoru', () => {
    for (const [level, label] of Object.entries(CLAIM_LADDER)) {
      expect(source, `razina ${level} je prepisana u generator umjesto da se cita iz ledgera`).not.toContain(label);
    }
  });

  it('najjaca oznaka pokrivenosti vise ne tvrdi dovrsenost', () => {
    // "Potpuno pokriveno" je znacilo samo "sva pravila bodovana"; naziv je citan kao "gotovo".
    expect(source).not.toContain('Potpuno pokriveno');
    expect(source).toContain('Sva pravila bodovana');
  });

  it('generirana stranica ne sadrzi tvrdnju koje nema u ledgeru', () => {
    const built = resolve(process.cwd(), 'dist/pokrivenost.html');
    if (!existsSync(built)) return; // stranica se gradi tek nakon `vite build`; suite se sam preskace
    const html = readFileSync(built, 'utf8');
    const used = Object.values(CLAIM_LADDER).filter((label) => html.includes(label));
    const inLedger = new Set(ledger.rows.map((r) => r.claimLabel));
    for (const label of used) expect(inLedger.has(label)).toBe(true);
  });
});

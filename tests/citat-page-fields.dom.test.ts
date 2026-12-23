// @vitest-environment happy-dom
// citat.html sa stvarnim obrascem: skrivena polja, novi DOI, ustanova, bulk poredak i poruke.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureFacultySpecsLoaded } from '../src/citations/faculty-styles';

vi.mock('../src/shared/ui-boot', () => ({}));
vi.mock('../src/tools/tool-analytics', () => ({ trackToolEvent: async () => false }));

const $ = (s: string): any => document.querySelector(s);
const set = (id: string, v: string, event = 'input') => { const el = $(id); el.value = v; el.dispatchEvent(new Event(event, { bubbles: true })); };
const shown = (field: string) => $(`#panel-single [data-field="${field}"]`).style.display !== 'none';
const crossref = (message: unknown) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ message }) })));

describe('citat.html: polja i podaci', () => {
  beforeAll(async () => {
    const html = fs.readFileSync(path.resolve(__dirname, '../citat.html'), 'utf-8');
    document.body.innerHTML = html.slice(html.indexOf('<body'), html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '');
    await import('../src/tools/citat-page');
    await ensureFacultySpecsLoaded();
  });
  beforeEach(() => { $('#c-clear').click(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('skriveni DOI ne ostaje u citatu nakon promjene vrste izvora, ni u jednom stilu', () => {
    const leaks: string[] = [];
    let hidden = 0;
    for (const faculty of [...$('#f-faculty').options].map((o: any) => o.value)) {
      set('#f-faculty', faculty, 'change');
      set('#f-type', 'clanak', 'change');
      set('#f-authors', 'Ivić, Ivan'); set('#f-title', 'Naslov'); set('#f-doi', '10.1234/abc');
      for (const type of ['knjiga', 'poglavlje', 'mrezni', 'zavrsni', 'propis']) {
        set('#f-type', type, 'change');
        if (shown('doi')) continue;
        hidden++;
        if ($('#out').textContent.includes('10.1234/abc')) leaks.push(`${faculty} ${type}`);
      }
    }
    expect(hidden).toBeGreaterThan(50);
    expect(leaks).toEqual([]);
  });

  it('novi DOI zamjenjuje sve podatke starog izvora, bez HTML oznaka', async () => {
    crossref({ type: 'journal-article', author: [{ family: 'Prvi', given: 'Ana' }], title: ['Uloga <i>E. coli</i> &amp; voda'], 'container-title': ['Voda'], volume: '3' });
    set('#f-doi', '10.1/a'); $('#f-doi-fill').click();
    await vi.waitFor(() => expect($('#f-title').value).toBe('Uloga E. coli & voda'));
    crossref({ type: 'journal-article', title: ['Drugi rad'], author: [{ name: 'World Health Organization' }] });
    set('#f-doi', '10.1/b'); $('#f-doi-fill').click();
    await vi.waitFor(() => expect($('#f-title').value).toBe('Drugi rad'));
    expect([$('#f-container').value, $('#f-volume').value]).toEqual(['', '']);
    expect($('#out').textContent).toContain('World Health Organization');
    expect($('#out').textContent).not.toMatch(/Prvi|[{}]/);
  });

  it('kvacica "Autor je ustanova" cuva puni naziv', () => {
    set('#f-authors', 'World Health Organization'); set('#f-title', 'Izvješće');
    expect($('#out').textContent).toContain('Organization, W. H.');
    $('#f-authors-org').click();
    expect($('#out').textContent).toContain('World Health Organization');
    expect($('#f-authors-preview').textContent).toContain('World Health Organization');
  });

  it('obrazac nudi mjesto za zavrsni rad kad ga stil fakulteta trazi', () => {
    set('#f-type', 'zavrsni', 'change');
    expect(shown('place')).toBe(false);
    const option = [...$('#f-faculty').options].find((o: any) => o.value === 'vhzk') as any;
    expect(option).toBeTruthy();
    set('#f-faculty', 'vhzk', 'change');
    expect([shown('place'), shown('workKind')]).toEqual([true, true]);
  });

  it('bulk: svi brojevi NN, vidljiv ostatak, poredak po imenu', () => {
    set('#bulk-input', 'Zakon o radu, Narodne novine, 93/14, 127/17, 98/19.\nAnić, Z. (2010). Prvi. Zagreb: Naklada.\nAnić A. Drugi. 13th ed. Zagreb: Naklada; 2020.');
    $('#bulk-parse').click();
    expect($('#bulk-entries [data-key="issue"]').value).toBe('93/14, 127/17, 98/19');
    expect($('.bulk-card-rest').textContent).toContain('Nije raspoređeno: 13th');
    $('#bulk-generate').click();
    const lines = $('#bulk-result').value.split('\n');
    expect(lines.map((l: string) => l.slice(0, 7))).toEqual(['Anić, A', 'Anić, Z', 'Zakon o']);
  });

  it('uvoz javlja da BibTeX zapis ne navodi sve autore', async () => {
    $('#bulk-entries').innerHTML = ''; $('#bulk-input').value = '';
    const bib = '@book{x, author={Horvat, Ivan and others}, title={Naslov}, year={2020}}';
    Object.defineProperty($('#bulk-import'), 'files', { value: [new File([bib], 'a.bib')], configurable: true });
    $('#bulk-import').dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect($('.bulk-card-rest')?.textContent).toBe('Datoteka ne navodi sve autore (piše „and others”). Dopuni popis prema izvoru.'));
  });

  it('uvoz trazi provjeru autora za kojeg se ne zna je li osoba, a popis ide po zamjeni za autora', async () => {
    set('#f-faculty', 'pbf', 'change');
    $('#bulk-entries').innerHTML = ''; $('#bulk-input').value = '';
    const ris = ['AU  - Horvat I\nTI  - Prvi', 'AU  - Babić, Ana\nTI  - Drugi', 'TI  - Zebra'].map((x) => `TY  - ELEC\n${x}\nPY  - 2020\nUR  - https://a.hr\nER  - \n`).join('');
    Object.defineProperty($('#bulk-import'), 'files', { value: [new File([ris], 'a.ris')], configurable: true });
    $('#bulk-import').dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(document.querySelectorAll('#bulk-entries .bulk-card')).toHaveLength(3));
    expect([...document.querySelectorAll('.bulk-card-rest')].map((e) => e.textContent)).toEqual([expect.stringContaining('Provjeri autora: „Horvat I”')]);
    // happy-dom ne postuje atribut selected na <option>; preglednik ovdje vec ima 'mrezni'.
    document.querySelectorAll('#bulk-entries .card-type').forEach((el: any) => { el.value = 'mrezni'; });
    $('#bulk-generate').click();
    expect($('#bulk-result').value.split('\n').map((l: string) => l.slice(0, 5))).toEqual(['Anony', 'Babić', 'Horva']);
  });
});

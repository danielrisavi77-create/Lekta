// @vitest-environment node
// Regresije alata za citiranje: podatak se ne gubi presutno, a oblik prati uputu.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { formatFromSpec, type CitationSpec } from '../src/citations/citation-spec';
import { asInstitution, formatCitation, markInstitutions, parseAuthors, type CitationInput } from '../src/tools/citation';
import { parseReferenceFile } from '../src/citations/import-references';
import { parseForReview } from '../src/citations/parse-for-review';
import { crossrefText } from '../src/citations/crossref-text';
import { compareReferences, resultHint, visibleFields } from '../src/citations/card-model';
import { SOURCE_TYPES } from '../src/citations/citation-web';

const spec = (file: string) => JSON.parse(fs.readFileSync(
  path.resolve(__dirname, `../data/tools/citation-specs/verified/${file}.json`), 'utf-8')) as CitationSpec;
const cite = (file: string, inp: CitationInput) => formatFromSpec(spec(file), inp);
const WEB: CitationInput = { type: 'mrezni', title: 'Popis stanovništva', year: '2022', url: 'https://dzs.hr', accessed: '3. 7. 2026.' };

describe('izvor bez autora', () => {
  it('naslov preuzima mjesto autora, i u tekstu', () => {
    const r = cite('vhzk', WEB);
    expect(r.citation).toMatch(/^Popis stanovništva, \(2022\), /);
    expect(r.citation.match(/Popis stanovništva/g)).toHaveLength(1);
    expect(r.inText).toBe('(Popis stanovništva, 2022)');
    expect(resultHint(r)).toMatchObject({ complete: false });
  });

  it('izricita uputa fakulteta ima prednost', () => {
    expect(cite('pbf', WEB).citation).toMatch(/^Anonymous \(2022\) Popis/);
    expect(cite('pbf', WEB).inText).toContain('Anonymous');
    expect(cite('pmfst', WEB).citation).toMatch(/^Anonymus/);
    expect(cite('ffrz', WEB).citation).toMatch(/^Anon\. \(2022\)\. Popis/);
    expect(cite('rgnf', WEB).inText).toBe('(anon., 2022)');
    expect(cite('unin-apa7', { type: 'knjiga', title: 'Priručnik', year: '2003', publisher: 'APA' }).citation)
      .toMatch(/^Priručnik\. \(2003\)/);
    // Pravilo vrijedi samo za vrstu izvora za koju ga izvor propisuje.
    expect(cite('pbf', { type: 'knjiga', title: 'Knjiga', year: '2003', publisher: 'N' }).citation).not.toContain('Anonymous');
  });

  it('opci autor-datum stilovi', () => {
    const r = formatCitation(WEB, 'autor-godina');
    expect(r.citation).toMatch(/^Popis stanovništva\. \(2022\)\. /);
    expect(r.inText).toBe('(Popis stanovništva, 2022)');
    expect(resultHint(r).text).not.toContain('Unesena su sva preporučena polja');
    for (const style of ['apa', 'harvard', 'chicago-author-date'] as const) {
      const out = formatCitation(WEB, style);
      expect(out.citation, style).toMatch(/^Popis stanovništva/);
      expect(out.inText, style).toContain('Popis stanovništva');
    }
    expect(formatCitation({ type: 'propis', title: 'Zakon o radu', container: 'Narodne novine', issue: '93/14' }, 'autor-godina').inText)
      .toBe('(Zakon o radu)');
  });
});

describe('ustanova kao autor', () => {
  const WHO = '{World Health Organization}';
  it('oznaka ostaje doslovna, neoznaceno ime i dalje je osoba', () => {
    expect(parseAuthors(`${WHO}; Horvat, Ana`)).toEqual([{ last: 'World Health Organization', first: '' }, { last: 'Horvat', first: 'Ana' }]);
    expect(parseAuthors('{Food, Drug; and Trade Agency}')).toEqual([{ last: 'Food, Drug; and Trade Agency', first: '' }]);
    expect(markInstitutions('World Health Organization; UNICEF', true)).toBe(`${WHO}; {UNICEF}`);
    expect(asInstitution(' { } ')).toBe('');
    const r = formatCitation({ type: 'knjiga', authors: WHO, title: 'Izvješće', year: '2021' }, 'apa');
    expect(r.citation).toMatch(/^World Health Organization\. \(2021\)/);
    expect(r.citation + r.inText).not.toMatch(/[{}]/);
  });

  it('uvoz cuva oznaku iz BibTeX-a, CSL-a i RIS-a', () => {
    const bib = (author: string) => parseReferenceFile(`@book{a, author = {${author}}, title = {T}, year = {2020}}`)[0].fields.authors;
    expect(bib(WHO)).toBe(WHO);
    expect(bib('{Health and Safety Executive} and Horvat, Ana')).toBe('{Health and Safety Executive}; Horvat, Ana');
    expect(bib('{\\v{C}}ović, Ana and Ivić, Ivan')).toBe('Čović, Ana; Ivić, Ivan');
    expect(bib('{Državni zavod za statistiku}')).toBe('Državni zavod za statistiku');
    expect(parseReferenceFile('[{"type":"book","title":"T","author":[{"literal":"World Health Organization"}]}]')[0].fields.authors).toBe(WHO);
    expect(parseReferenceFile('TY  - BOOK\nAU  - World Health Organization\nAU  - Horvat, Ana\nTI  - T\nER  - ')[0].fields.authors).toBe(`${WHO}; Horvat, Ana`);
  });
});

describe('zalijepljeni popis ne gubi podatke presutno', () => {
  it('svi brojevi Narodnih novina i datum pristupa', () => {
    const law = parseForReview('Zakon o radu, Narodne novine, 93/14, 127/17, 98/19.');
    expect(law).toMatchObject({ type: 'propis', fields: { title: 'Zakon o radu', container: 'Narodne novine', issue: '93/14, 127/17, 98/19' }, unparsed: [] });
    expect(parseForReview('Zakon o radu (NN br. 93/14, 127/17)').fields).toMatchObject({ title: 'Zakon o radu', issue: '93/14, 127/17' });
    const web = parseForReview('Ivić, I. (2022). Naslov stranice. https://primjer.hr/a (pristupljeno 3. 7. 2026.)');
    expect(web.fields).toMatchObject({ year: '2022', url: 'https://primjer.hr/a', accessed: '3. 7. 2026.' });
    expect(web.unparsed).toEqual([]);
  });

  it('godina pristupa ne postaje godina izdanja', () => {
    expect(parseForReview('Portal. Naslov stranice. https://primjer.hr/a (pristupljeno 3. srpnja 2026.)').fields.year).toBeUndefined();
  });

  it('nerasporedeni dio je vidljiv, a uredna referenca nema laznih dojava', () => {
    expect(parseForReview('Horvat A. Naslov knjige. 13th ed. Zagreb: Naklada; 2019.').unparsed).toEqual(['13th']);
    for (const raw of [
      'Ivić, I. (2020). Naslov knjige. Zagreb: Izdavač.',
      'Horvat, A. (2019). Naslov članka. Časopis, 28(3), 45-67.',
      'Horvat A, Ivić IB. Naslov članka. Lijec Vjesn. 2019;141(3):45-52.',
      'Horvat, Ana. "Naslov članka." Časopis 12, no. 3 (2019): 45-67.',
    ]) expect(parseForReview(raw).unparsed, raw).toEqual([]);
  });

  it('polje koje stil ne ispisuje dobiva poruku i ostaje vidljivo na kartici', () => {
    const r = cite('vhzk', { type: 'knjiga', authors: 'Ivić, Ivan', title: 'N', year: '2020', place: 'Zagreb', publisher: 'P', issue: '7' });
    expect(r.notes.join(' ')).toContain('Ovaj stil ne ispisuje: broj.');
    expect(visibleFields('clanak', null, { url: 'https://a.hr' })).toContain('url');
    expect(visibleFields('clanak', null, {})).not.toContain('url');
  });
});

describe('Crossref tekst', () => {
  it('skida oznake i entitete, ne dira znakove nejednakosti', () => {
    expect(crossrefText(['Uloga <i>E. coli</i> &amp; <jats:sub>2</jats:sub>'])).toBe('Uloga E. coli & 2');
    expect(crossrefText('&amp;lt;i&amp;gt;In vitro&amp;lt;/i&amp;gt; &#x2013; &#269;')).toBe('In vitro – č');
    expect(crossrefText('p < 0,05 i q > 1')).toBe('p < 0,05 i q > 1');
    expect(crossrefText(undefined)).toBe('');
  });
});

describe('polja i vrsta zavrsnog rada', () => {
  it('mjesto se nudi kad ga predlozak trazi', () => {
    expect(visibleFields('zavrsni', spec('vhzk'))).toContain('place');
    expect(visibleFields('zavrsni', spec('vhzk'))).toContain('workKind');
  });

  it('odabrana vrsta zamjenjuje oznaku iz predloska, bez odabira ostaje zadana i to se javlja', () => {
    const thesis: CitationInput = { type: 'zavrsni', authors: 'Ivić, Ivan', title: 'N', year: '2020', place: 'Zagreb', institution: 'FPZG' };
    expect(cite('vhzk', thesis).citation).toContain('(završni rad)');
    expect(cite('vhzk', thesis).missing).toContain('vrsta rada');
    expect(cite('vhzk', { ...thesis, workKind: 'diplomski rad' }).citation).toContain('(diplomski rad)');
    expect(cite('zsem', { ...thesis, workKind: 'doktorska disertacija' }).citation).toContain('(neobjavljena doktorska disertacija)');
    expect(cite('mev-harvard', { ...thesis, workKind: 'diplomski rad' }).citation).toContain('. Diplomski rad. ');
    expect(cite('riteh', { ...thesis, workKind: 'diplomski rad' }).citation).toMatch(/diplomski rad/i);
    expect(cite('riteh', { ...thesis, workKind: 'diplomski rad' }).citation).not.toMatch(/disertacija/i);
    expect(formatCitation({ ...thesis, workKind: 'doktorska disertacija' }, 'autor-godina').citation).toContain('Neobjavljena doktorska disertacija');
  });

  it('nijedan predlozak ni oznaka obrasca nisu bez dijakritike', () => {
    for (const file of fs.readdirSync(path.resolve(__dirname, '../data/tools/citation-specs/verified'))) {
      const templates = (spec(file.replace('.json', '')).sourceTypes ?? []).map((t) => t.template).join(' ');
      expect(templates, file).not.toMatch(/zavrsni|specijalisticki|azurirano|mrezn/i);
    }
    const labels = SOURCE_TYPES.flatMap((s) => [s.label, ...s.fields.map((f) => f.label)]).join(' | ');
    expect(labels).not.toMatch(/Izdavac|Godiste|vise|Casopis|Sluzbeni|sluzbeni|Clanak|Mrezni|Zavrsni|[\u2013\u2014]/);
    expect(cite('vhzk', { ...WEB, accessed: '' }).missing.join(' ')).not.toMatch(/[a-z]+ed\b/);
  });
});

describe('poredak literature', () => {
  it('prezime, ime, godina, hrvatska abeceda', () => {
    const list = [
      { authors: 'Anić, Zoran', year: '2010', title: 'A' }, { authors: 'Čović, Ana', year: '2000', title: 'B' },
      { authors: 'Anić, Ana', year: '2020', title: 'C' }, { authors: 'Anić, Ana', year: '2015', title: 'D' },
      { authors: 'Cukor, Ana', year: '2000', title: 'E' }, { authors: 'Anić, Ana; Babić, B.', year: '2001', title: 'F' },
      { authors: 'Anić, Ana', title: 'G' }, { title: 'Bez autora', year: '2001' },
    ];
    expect([...list].sort(compareReferences).map((x) => x.title)).toEqual(['D', 'C', 'G', 'F', 'A', 'Bez autora', 'E', 'B']);
  });
});

describe('godina u opcim stilovima bez nje', () => {
  it('fusnota i brojcani stilovi', () => {
    expect(formatCitation({ ...WEB, authors: 'Ivić, Ivan' }, 'fusnota').citation).toContain('2022');
    const law: CitationInput = { type: 'propis', title: 'Zakon o radu', container: 'Narodne novine', issue: '93', year: '2014' };
    for (const style of ['fusnota', 'ieee', 'vancouver'] as const) {
      expect(formatCitation(law, style).citation, style).toContain('2014');
      // Broj glasila vec nosi godinu.
      expect(formatCitation({ ...law, issue: '93/14' }, style).citation, style).not.toContain('2014');
    }
  });
});

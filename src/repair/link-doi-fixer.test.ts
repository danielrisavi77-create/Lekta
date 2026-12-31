import { describe, expect, it } from 'vitest';
// Isti parser koji vrti produkcijski Web Worker analize (src/docx/xml-dom-install.ts).
import { DOMParser } from '@xmldom/xmldom';
import { extractBodyParagraphs } from '../analysis/typography-structure';
import { linkDoiFixer, type LinkDoiFixParams } from './link-doi-fixer';

const documentXml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>doi:10.1234/abc</w:t></w:r></w:p></w:body></w:document>';
const parts = { documentXml, stylesXml: '', documentRelsXml: '<Relationships></Relationships>' };

describe('link DOI fixer', () => {
  it('pretvara DOI u hyperlink i dodaje relaciju', () => {
    const anchor = extractBodyParagraphs(documentXml)[0];
    const params: LinkDoiFixParams = { version: 1, operations: [{ id: 'doi', part: 'word/document.xml', paragraphIndex: 1, start: 0, end: 15, anchorFingerprint: anchor.fingerprint, before: 'doi:10.1234/abc', replacementText: 'https://doi.org/10.1234/abc', targetUrl: 'https://doi.org/10.1234/abc', action: 'normalize-doi', confirmed: true }] };
    const result = linkDoiFixer(parts, params);
    expect(result.applied).toBe(true);
    expect(result.parts.documentXml).toContain('w:hyperlink');
    expect(result.parts.documentRelsXml).toContain('https://doi.org/10.1234/abc');
  });

  it('odbija zastarjelo sidro i drugu primjenu označava already-ok', () => {
    const anchor = extractBodyParagraphs(documentXml)[0];
    const params: LinkDoiFixParams = { version: 1, operations: [{ id: 'doi', part: 'word/document.xml', paragraphIndex: 1, start: 0, end: 15, anchorFingerprint: anchor.fingerprint, before: 'doi:10.1234/abc', replacementText: 'https://doi.org/10.1234/abc', targetUrl: 'https://doi.org/10.1234/abc', action: 'normalize-doi', confirmed: true }] };
    const first = linkDoiFixer(parts, params);
    const second = linkDoiFixer(first.parts, params);
    expect(second.reason).toBe('already-ok');
    expect(linkDoiFixer(parts, { ...params, operations: [{ ...params.operations[0], anchorFingerprint: 'stale' }] }).reason).toBe('stale-anchor');
  });

  it('dvije poveznice u istom odlomku: drugi prolaz ne dira nijednu', () => {
    const [a, b] = ['https://primjer.hr/a?x=1&y=2', 'https://primjer.hr/b'];
    const text = `Vidi ${a} i ${b}`;
    const xml = documentXml.replace('doi:10.1234/abc', text.replaceAll('&', '&amp;'));
    const { fingerprint } = extractBodyParagraphs(xml)[0];
    const operations = [a, b].map((url, i) => ({ id: `l${i}`, part: 'word/document.xml', paragraphIndex: 1, start: text.indexOf(url), end: text.indexOf(url) + url.length, anchorFingerprint: fingerprint, anchorText: text, before: url, replacementText: url, targetUrl: url, action: 'make-hyperlink' as const, confirmed: true as const }));
    const first = linkDoiFixer({ ...parts, documentXml: xml }, { version: 1, operations });
    expect(first.parts.documentXml.match(/<w:hyperlink\b/g)).toHaveLength(2);
    expect(linkDoiFixer(first.parts, { version: 1, operations }).reason).toBe('already-ok');
  });

  /**
   * REGRESIJA (2026-08-29): fixer je radio SAMO na runu bez ijednog svojstva.
   *
   * `enclosingRun` je pocetak runa trazio s `lastIndexOf('<w:r', ...)`, a taj niz doslovno
   * pocinje i `<w:rPr>` i `<w:rFonts>`. Kandidat tada ne prolazi `/^<w:r(?:\s|>)/` i fixer
   * odustaje s `unsupported-structure`. Oba oblika ispod Word pise u svakom drugom dokumentu, pa
   * je popravak u praksi bio mrtav; oba testa iznad koriste gol `<w:r><w:t>`, dakle jedini oblik
   * koji je prolazio, pa je kvar godinama bio nevidljiv.
   */
  it.each([
    ['rPr s rFonts (Wordov uobicajen zapis)', '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="24"/></w:rPr>'],
    ['rPr bez rFonts', '<w:rPr><w:sz w:val="24"/></w:rPr>'],
    ['bez rPr (jedini oblik koji je radio i prije)', ''],
  ])('primjenjuje se na run koji ima svojstva: %s', (_label, rPr) => {
    const xml =
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      `<w:p><w:r>${rPr}<w:t>doi:10.1234/abc</w:t></w:r></w:p>` +
      '</w:body></w:document>';
    const localParts = { documentXml: xml, stylesXml: '', documentRelsXml: '<Relationships></Relationships>' };
    const anchor = extractBodyParagraphs(xml)[0];
    const params: LinkDoiFixParams = {
      version: 1,
      operations: [{ id: 'doi', part: 'word/document.xml', paragraphIndex: 1, start: 0, end: 15, anchorFingerprint: anchor.fingerprint, before: 'doi:10.1234/abc', replacementText: 'https://doi.org/10.1234/abc', targetUrl: 'https://doi.org/10.1234/abc', action: 'normalize-doi', confirmed: true }],
    };
    const result = linkDoiFixer(localParts, params);
    expect(result.reason).not.toBe('unsupported-structure');
    expect(result.applied).toBe(true);
    expect(result.parts.documentXml).toContain('w:hyperlink');
    // Svojstva runa moraju PREZIVJETI zahvat: popravak DOI-ja ne smije usput promijeniti font
    // ni velicinu, jer bi to bila izmjena oblikovanja koju korisnik nije trazio.
    if (rPr) expect(result.parts.documentXml).toContain(rPr);
  });

  /**
   * REGRESIJA (2026-08-29): DVIJE poveznice u ISTOM runu kvarile su paket.
   *
   * Svaka operacija racuna `beforeText`/`afterText` nad cijelim tekstom svojega runa i gura
   * zamjenu preko CIJELOG raspona tog runa. Dvije operacije nad istim runom time upisu dva zapisa
   * s identicnim `start`/`end`, pa druga zamjena rezuje po vec izmijenjenom nizu.
   *
   * Izmjereno na stvarnom diplomskom radu: jedan bibliografski zapis s dvije URL adrese dao je
   * `word/document.xml: ocekivan </w:p>, a nadjen </w:hyperlink>`. Svaka operacija SAMA je
   * prolazila uredno, pa se kvar vidi tek kad se posalju zajedno. Vrata integriteta su ga uhvatila,
   * ali su odbila CIJELI popravak: korisnik je zbog jedne poveznice gubio i svih ostalih sest
   * zahvata na tom dokumentu.
   */
  it('dvije poveznice u istom runu ne kvare paket', () => {
    const text = 'Vidi https://example.org/prvi i https://example.org/drugi u popisu.';
    const xml =
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      `<w:p><w:r><w:rPr><w:sz w:val="24"/></w:rPr><w:t>${text}</w:t></w:r></w:p>` +
      '</w:body></w:document>';
    const localParts = { documentXml: xml, stylesXml: '', documentRelsXml: '<Relationships></Relationships>' };
    const anchor = extractBodyParagraphs(xml)[0];
    const op = (id: string, start: number, end: number, url: string) => ({
      id, part: 'word/document.xml', paragraphIndex: 1, start, end,
      anchorFingerprint: anchor.fingerprint, before: url, replacementText: url, targetUrl: url,
      action: 'make-hyperlink' as const, confirmed: true as const,
    });
    const first = text.indexOf('https://example.org/prvi');
    const second = text.indexOf('https://example.org/drugi');
    const params: LinkDoiFixParams = {
      version: 1,
      operations: [
        op('a', first, first + 'https://example.org/prvi'.length, 'https://example.org/prvi'),
        op('b', second, second + 'https://example.org/drugi'.length, 'https://example.org/drugi'),
      ],
    };
    const result = linkDoiFixer(localParts, params);
    expect(result.reason).toBeUndefined();
    expect(result.applied).toBe(true);
    const out = result.parts.documentXml;
    // Uravnotezenost je srz tvrdnje: prije popravka je izlaz imao visak zatvaranja hiperveze.
    expect((out.match(/<w:hyperlink\b/g) ?? []).length).toBe((out.match(/<\/w:hyperlink>/g) ?? []).length);
    expect((out.match(/<w:p\b/g) ?? []).length).toBe((out.match(/<\/w:p>/g) ?? []).length);
    // Autorov tekst mora prezivjeti: mijenja se mehanika poveznice, ne recenica.
    expect(out.replace(/<[^>]+>/g, '')).toBe(text);
  });

  /**
   * TEKSTUALNO SIDRO (2026-08-30), isti kvar i isti lijek kao na `required-section-fixer`.
   *
   * Otisak se racuna nad CIJELIM XML-om odlomka, pa ga promijeni i zahvat koji dira samo
   * oblikovanje: `heading-style-fixer` dodaje `pStyle`, `final-document-inspector-fixer` brise
   * `w:rsid*` kroz cijeli paket. Izmjereno u punom lancu: `link-doi-fixer` je odbijao uz
   * `stale-anchor` na 3 od 4 profila, a sam je prolazio.
   */
  describe('tekstualno sidro kad je oblikovanje promijenilo otisak', () => {
    const TEXT = 'doi:10.1234/abc';
    const plain = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${TEXT}</w:t></w:r></w:p></w:body></w:document>`;
    const reformatted = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p w:rsidR="00AB12CD"><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${TEXT}</w:t></w:r></w:p></w:body></w:document>`;
    const partsOf = (xml: string) => ({ documentXml: xml, stylesXml: '', documentRelsXml: '<Relationships></Relationships>' });
    const params = (anchorText?: string): LinkDoiFixParams => ({
      version: 1,
      operations: [{
        id: 'doi', part: 'word/document.xml', paragraphIndex: 1, start: 0, end: TEXT.length,
        anchorFingerprint: extractBodyParagraphs(plain)[0].fingerprint,
        ...(anchorText === undefined ? {} : { anchorText }),
        before: TEXT, replacementText: 'https://doi.org/10.1234/abc', targetUrl: 'https://doi.org/10.1234/abc',
        action: 'normalize-doi', confirmed: true,
      }],
    });

    it('BASELINE: otisak se doista razlikuje nakon promjene oblikovanja', () => {
      expect(extractBodyParagraphs(reformatted)[0].fingerprint).not.toBe(extractBodyParagraphs(plain)[0].fingerprint);
    });

    it('tekstualno sidro spasava zahvat koji bi otisak lazno odbio', () => {
      const result = linkDoiFixer(partsOf(reformatted), params(TEXT));
      expect(result.reason).toBeUndefined();
      expect(result.applied).toBe(true);
      expect(result.parts.documentXml).toContain('w:hyperlink');
    });

    it('NEGATIVNA KONTROLA: bez tekstualnog sidra ostaje stale-anchor', () => {
      expect(linkDoiFixer(partsOf(reformatted), params()).reason).toBe('stale-anchor');
    });

    it('NEGATIVNA KONTROLA: promijenjen TEKST i dalje daje stale-anchor', () => {
      expect(linkDoiFixer(partsOf(reformatted), params('nesto drugo')).reason).toBe('stale-anchor');
    });

    it('prazno tekstualno sidro se ne priznaje', () => {
      expect(linkDoiFixer(partsOf(reformatted), params('')).reason).toBe('stale-anchor');
    });
  });

  /**
   * REGRESIJA (2026-08-31), nadjena neovisnim adversarijalnim pregledom.
   *
   * Gard `claimedRanges` je isprva stajao na KRAJU tijela petlje, a `updateRelationshipTarget` i
   * `addRelationship` iznad njega. Operacija koja se potom preskoci vec je promijenila `rels`:
   *
   *   dvije `make-hyperlink` nad istim runom -> `applied: true`, natpis "2 poveznica",
   *   JEDNA hiperveza u dokumentu i VISAK relacije koju nista ne referencira;
   *   uz postojecu hipervezu isti put prepise `Target` tudje relacije, pa poveznica A
   *   pokazuje na URL B. Paket ostaje valjan, Word ga otvara, korisnik ne dobije nikakav signal.
   *
   * Zato se tvrdi TROJE: nema viska relacija, broj hiperveza odgovara broju relacija, i natpis ne
   * prijavljuje vise popravaka nego sto ih je izvedeno.
   */
  it('dvije poveznice u istom runu: obje izvedene, bez viska relacija, s tocnim natpisom', () => {
    const text = 'doi:10.1/a i doi:10.2/b';
    const xml =
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      `<w:p><w:r><w:rPr><w:sz w:val="24"/></w:rPr><w:t>${text}</w:t></w:r></w:p>` +
      '</w:body></w:document>';
    const localParts = { documentXml: xml, stylesXml: '', documentRelsXml: '<Relationships></Relationships>' };
    const anchor = extractBodyParagraphs(xml)[0];
    const op = (id: string, start: number, end: number, url: string) => ({
      id, part: 'word/document.xml' as const, paragraphIndex: 1, start, end,
      anchorFingerprint: anchor.fingerprint, before: text.slice(start, end),
      replacementText: url, targetUrl: url, action: 'make-hyperlink' as const, confirmed: true as const,
    });
    const params: LinkDoiFixParams = {
      version: 1,
      operations: [op('a', 0, 10, 'https://doi.org/10.1/a'), op('b', 13, 23, 'https://doi.org/10.2/b')],
    };
    const result = linkDoiFixer(localParts, params);
    expect(result.applied).toBe(true);

    const hyperlinks = (result.parts.documentXml.match(/<w:hyperlink\b/g) ?? []).length;
    const relations = [...(result.parts.documentRelsXml ?? '').matchAll(/<Relationship\b/g)].length;
    // BASELINE: zahvat je doista nesto napravio, inace bi tvrdnje nize prolazile nad no-opom.
    expect(hyperlinks).toBeGreaterThan(0);
    expect(relations, 'svaka relacija mora imati svoju hipervezu').toBe(hyperlinks);
    expect(result.beforeLabel, 'natpis ne smije tvrditi vise popravaka nego sto ih je izvedeno').toBe(`${hyperlinks} poveznica`);
    // Od 2026-12-24 druga poveznica istog runa ide u iduci prolaz istog popravka, pa su primijenjene obje.
    expect(hyperlinks).toBe(2);
    expect(result.parts.documentRelsXml).toContain('10.1/a');
    expect(result.parts.documentRelsXml).toContain('10.2/b');
  });

  /**
   * F2 (2026-08-31), nalaz neovisnog pregleda: tekstualno sidro je lazno ODBIJANJE zamijenilo
   * tihim lazno PRIHVACANJEM.
   *
   * Indekse u istoj fazi pomicu `element-caption-fixer` (umece natpise, sortira PRIJE ovoga) i
   * `field-integrity-fixer` (sazme rucni sadrzaj u polje). Ako tada indeks N pokazuje na DRUGI
   * odlomak s ISTIM tekstom, staro sidro bi ga prihvatilo i zahvat bi sletio na krivo mjesto.
   * Ponovljeni tekst nije rubni slucaj: `element-caption-fixer` sam generira "Izvor: Izrada
   * autora" ispod svake tablice.
   *
   * Zato tekstualno sidro vrijedi SAMO uz jedinstven tekst; inace se vraca glasan `stale-anchor`.
   */
  describe('tekstualno sidro trazi JEDINSTVEN tekst', () => {
    const LINE = 'Izvor: doi:10.1/a';
    const doc = (drugi: string) =>
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      `<w:p w:rsidR="00AA"><w:r><w:t>${LINE}</w:t></w:r></w:p>` +
      `<w:p><w:r><w:t>${drugi}</w:t></w:r></w:p>` +
      '</w:body></w:document>';
    const partsOf = (xml: string) => ({ documentXml: xml, stylesXml: '', documentRelsXml: '<Relationships></Relationships>' });
    /** Otisak je NAMJERNO tudji, pa o ishodu odlucuje iskljucivo tekstualno sidro. */
    const params = (): LinkDoiFixParams => ({
      version: 1,
      operations: [{
        id: 'doi', part: 'word/document.xml', paragraphIndex: 1, start: 7, end: LINE.length,
        anchorFingerprint: 'zastarjelo', anchorText: LINE,
        before: 'doi:10.1/a', replacementText: 'https://doi.org/10.1/a', targetUrl: 'https://doi.org/10.1/a',
        action: 'normalize-doi', confirmed: true,
      }],
    });

    it('JEDINSTVEN tekst: sidro vrijedi i zahvat prolazi', () => {
      const result = linkDoiFixer(partsOf(doc('Neki drugi odlomak.')), params());
      expect(result.reason).toBeUndefined();
      expect(result.applied).toBe(true);
    });

    it('PONOVLJEN tekst: sidro se odbija umjesto da sleti na krivi odlomak', () => {
      const result = linkDoiFixer(partsOf(doc(LINE)), params());
      expect(result.reason).toBe('stale-anchor');
      expect(result.parts.documentXml).toBe(doc(LINE));
    });
  });

  /**
   * F9 (2026-08-31), nalaz neovisnog pregleda: dvije operacije nad ISTIM nalazom obarale su cijeli
   * popravak. Graditelj emitira po jednu operaciju za svaki `safeOperation`, a sve dijele
   * `start`/`end` svojega nalaza; provjera preklapanja (`end > start`) je za identicne raspone bila
   * uvijek istinita, pa je vracala `invalid-params` i gasila SVE poveznice u dokumentu, ne samo tu.
   */
  describe('ista meta nije preklapanje', () => {
    const TEXT = 'Vidi doi:10.1/a i drugi doi:10.2/b u popisu.';
    const xml =
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      `<w:p><w:r><w:t>${TEXT}</w:t></w:r></w:p>` +
      '</w:body></w:document>';
    const partsOf = () => ({ documentXml: xml, stylesXml: '', documentRelsXml: '<Relationships></Relationships>' });
    const at = (needle: string) => ({ start: TEXT.indexOf(needle), end: TEXT.indexOf(needle) + needle.length });
    const build = (id: string, needle: string, action: 'make-hyperlink' | 'remove-tracking') => {
      const { start, end } = at(needle);
      return {
        id, part: 'word/document.xml' as const, paragraphIndex: 1, start, end,
        anchorFingerprint: extractBodyParagraphs(xml)[0].fingerprint, before: needle,
        replacementText: `https://doi.org/${needle.replace('doi:', '')}`,
        targetUrl: `https://doi.org/${needle.replace('doi:', '')}`,
        action, confirmed: true as const,
      };
    };

    it('dvije operacije nad istim nalazom ne obaraju ostale poveznice', () => {
      const params: LinkDoiFixParams = {
        version: 1,
        operations: [
          build('a1', 'doi:10.1/a', 'make-hyperlink'),
          build('a2', 'doi:10.1/a', 'remove-tracking'),
          build('b1', 'doi:10.2/b', 'make-hyperlink'),
        ],
      };
      const result = linkDoiFixer(partsOf(), params);
      expect(result.reason, 'ista meta se rjesava zauzimanjem, ne odbacivanjem cijelog zahtjeva').not.toBe('invalid-params');
      expect(result.applied).toBe(true);
    });

    it('NEGATIVNA KONTROLA: stvarno DJELOMICNO preklapanje se i dalje odbija', () => {
      const first = build('x', 'doi:10.1/a', 'make-hyperlink');
      const params: LinkDoiFixParams = {
        version: 1,
        operations: [first, { ...first, id: 'y', start: first.start + 2, end: first.end + 2 }],
      };
      expect(linkDoiFixer(partsOf(), params).reason).toBe('invalid-params');
    });
  });

  /**
   * RE-60 (2026-09-12): `xmlns:r` deklariran LOKALNO na nekom elementu, a ne na korijenu.
   *
   * `ensureRNamespace` je postojanje deklaracije provjeravao uzorkom `/xmlns:r=["']/` nad CIJELIM
   * `document.xml`, dakle BILO GDJE. Dokument koji prefiks deklarira lokalno (posve legalan XML,
   * i to oblik koji nas vlastiti graditelj fixtura pise na `w:footerReference`) time je prolazio
   * kao "vec ima deklaraciju", pa se na korijen nije upisivalo nista. Hiperveza se zatim umetne u
   * TIJELO, izvan dosega te lokalne deklaracije, i izlazni `word/document.xml` prestane biti
   * namespace-well-formed.
   *
   * Ispravan uzorak vec postoji u istom repozitoriju, u `xml-patch.ts`
   * (`ensureRelationshipsNamespace`): sidri se na korijenski tag, `/<w:document\b[^>]*\sxmlns:r=/`.
   *
   * XML JE SASTAVLJEN RUCNO, namjerno: `tests/helpers/docx-builder.ts` lokalnu deklaraciju danas
   * pise samo na `w:footerReference`, i to je grana koja se mijenja neovisno o ovom fixeru. Da se
   * reprodukcija oslanja na graditelja, prva promjena graditelja bi je tiho ugasila, bez ijednog
   * crvenog signala (CLAUDE.md: "generator ulaza je i sam neprovjeren").
   *
   * @xmldom/xmldom, koji na obicnom lose oblikovanom XML-u NE baca, ovdje BACA
   * `ParseError ... NamespaceError: prefix is non-null and namespace is null`, i to je tvrdnja
   * nize.
   */
  describe('xmlns:r se sidri na korijen, ne bilo gdje u dokumentu', () => {
    const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const TEXT = 'doi:10.1234/abc';
    /** Korijen NEMA `xmlns:r`; deklaracija zivi lokalno na `w:footerReference` u `w:sectPr`. */
    const localDecl =
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
      + `<w:p><w:r><w:t>${TEXT}</w:t></w:r></w:p>`
      + `<w:sectPr><w:footerReference w:type="default" r:id="rId9" xmlns:r="${REL_NS}"/></w:sectPr>`
      + '</w:body></w:document>';
    /** Kontrola: isti dokument BEZ ijedne `xmlns:r` deklaracije (put koji je oduvijek radio). */
    const noDecl =
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
      + `<w:p><w:r><w:t>${TEXT}</w:t></w:r></w:p>`
      + '</w:body></w:document>';
    const partsOf = (xml: string) => ({ documentXml: xml, stylesXml: '', documentRelsXml: '<Relationships></Relationships>' });
    const params = (xml: string): LinkDoiFixParams => ({
      version: 1,
      operations: [{
        id: 'doi', part: 'word/document.xml', paragraphIndex: 1, start: 0, end: TEXT.length,
        anchorFingerprint: extractBodyParagraphs(xml)[0].fingerprint,
        before: TEXT, replacementText: 'https://doi.org/10.1234/abc', targetUrl: 'https://doi.org/10.1234/abc',
        action: 'make-hyperlink', confirmed: true,
      }],
    });
    const parse = (xml: string): void => { new DOMParser().parseFromString(xml, 'text/xml'); };

    it('BASELINE: ULAZ s lokalnom deklaracijom je valjan XML (kvar dolazi od zahvata, ne od ulaza)', () => {
      expect(() => parse(localDecl)).not.toThrow();
      expect(/<w:document\b[^>]*\sxmlns:r=/.test(localDecl), 'korijen namjerno NEMA xmlns:r').toBe(false);
      expect(localDecl).toContain(`xmlns:r="${REL_NS}"`);
    });

    it('izlaz je namespace-well-formed: korijen nosi xmlns:r, umetnut r:id je vezan', () => {
      const result = linkDoiFixer(partsOf(localDecl), params(localDecl));
      expect(result.applied).toBe(true);
      const out = result.parts.documentXml;
      // BASELINE za tvrdnje nize: zahvat je doista umetnuo hipervezu s `r:id`.
      expect(out).toMatch(/<w:hyperlink\b[^>]*\br:id=/);
      expect(/<w:document\b[^>]*\sxmlns:r=/.test(out), 'korijen mora dobiti xmlns:r').toBe(true);
      expect(() => parse(out), 'nevezan prefiks r: daje NamespaceError').not.toThrow();
      // Lokalna deklaracija je autorova i ostaje netaknuta.
      expect(out).toContain('<w:footerReference w:type="default" r:id="rId9"');
    });

    it('KONTROLA: dokument bez ijedne deklaracije i dalje dobiva xmlns:r na korijen', () => {
      const out = linkDoiFixer(partsOf(noDecl), params(noDecl)).parts.documentXml;
      expect(/<w:document\b[^>]*\sxmlns:r=/.test(out)).toBe(true);
      expect(() => parse(out)).not.toThrow();
    });

    it('KONTROLA: korijen koji vec ima xmlns:r ne dobiva drugu deklaraciju', () => {
      const withRoot = noDecl.replace('<w:document ', `<w:document xmlns:r="${REL_NS}" `);
      const out = linkDoiFixer(partsOf(withRoot), params(withRoot)).parts.documentXml;
      expect((out.match(/xmlns:r=/g) ?? []).length, 'atribut ponovljen na istom elementu je fatalna XML greska').toBe(1);
      expect(() => parse(out)).not.toThrow();
    });

    /**
     * IDEMPOTENCIJA: ugovor koji jednoprolazni test po konstrukciji ne vidi (CLAUDE.md, tocka 3).
     * Drugi prolaz nad VEC popravljenim dokumentom ne smije dodati drugi `xmlns:r` ni promijeniti
     * ijedan bajt.
     */
    it('druga primjena je bajt-identican no-op', () => {
      const first = linkDoiFixer(partsOf(localDecl), params(localDecl));
      const second = linkDoiFixer({ ...partsOf(first.parts.documentXml), documentRelsXml: first.parts.documentRelsXml }, params(localDecl));
      expect(second.parts.documentXml).toBe(first.parts.documentXml);
      expect((first.parts.documentXml.match(/xmlns:r=/g) ?? []).length, 'jedna na korijenu, jedna autorova lokalna').toBe(2);
      expect(() => parse(second.parts.documentXml)).not.toThrow();
    });
  });

  it('povezuje adresu razlomljenu na vise runova i nalazi je kad se odlomak pomakne', () => {
    const redak = '<w:p><w:r><w:t xml:space="preserve">Vidi https://primjer</w:t></w:r><w:proofErr w:type="spellStart"/><w:r><w:rPr><w:i/></w:rPr><w:t>.hr/rad</w:t></w:r><w:r><w:t>. Kraj.</w:t></w:r></w:p>';
    const omot = (tijelo: string) => documentXml.replace(/<w:body>[\s\S]*<\/w:body>/, `<w:body>${tijelo}</w:body>`);
    const tekst = (xml: string) => [...xml.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
    const url = 'https://primjer.hr/rad';
    const params: LinkDoiFixParams = { version: 1, operations: [{ id: 'a', part: 'word/document.xml', paragraphIndex: 1, start: 5, end: 5 + url.length, anchorFingerprint: extractBodyParagraphs(omot(redak))[0].fingerprint, anchorText: 'vidi https primjer hr rad kraj', before: url, replacementText: url, targetUrl: url, action: 'make-hyperlink', confirmed: true }] };
    for (const prije of ['', '<w:p><w:r><w:t>Umetnut natpis</w:t></w:r></w:p>']) {
      const r = linkDoiFixer({ ...parts, documentXml: omot(prije + redak) }, params);
      expect(r.applied).toBe(true);
      const veza = /<w:hyperlink[^>]*>([\s\S]*?)<\/w:hyperlink>/.exec(r.parts.documentXml)![1];
      expect(tekst(veza)).toBe(url);
      expect(veza).toContain('<w:i/>');
      expect(tekst(r.parts.documentXml)).toContain('Vidi https://primjer.hr/rad. Kraj.');
      expect(new DOMParser().parseFromString(r.parts.documentXml, 'text/xml').getElementsByTagName('w:hyperlink')).toHaveLength(1);
      expect(linkDoiFixer(r.parts, params).applied).toBe(false);
    }
  });
});

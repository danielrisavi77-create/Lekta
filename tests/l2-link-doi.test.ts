// @vitest-environment node
/**
 * L2 (DAN-1628) D: tri Codex ispravka u src/repair/link-doi-fixer.ts iz Ducturine zakrpe nad Lektom
 * (Institution_front_web_chrome packages/lekta, ductura/codex-nalazi.test.ts):
 *   1. `\b` u template literalu je bio backspace, pa postojeca relacija nije nadjena (dupla relacija);
 *   2. zamjena kroz funkciju: `$&` i `$1` u URL-u zapisuju se doslovno;
 *   3. prva hiperveza STVARA dokument relacija; remove-tracking gleda trenutnu adresu u tekstu i relaciji.
 */
import { describe, expect, it } from 'vitest';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

describe('linkDoiFixer: prva hiperveza stvara dokument relacija', () => {
  it('bez dokumenta relacija r:id pokazuje na relaciju koja stvarno postoji', async () => {
    const { linkDoiFixer } = await import('../src/repair/link-doi-fixer');
    const { extractBodyParagraphs } = await import('../src/analysis/typography-structure');
    const documentXml = `<w:document ${W}><w:body><w:p><w:r><w:t>doi:10.1234/abc</w:t></w:r></w:p></w:body></w:document>`;
    const anchor = extractBodyParagraphs(documentXml)[0];
    const operation = { id: 'doi', part: 'word/document.xml', paragraphIndex: 1, start: 0, end: 15, anchorFingerprint: anchor.fingerprint, before: 'doi:10.1234/abc', replacementText: 'https://doi.org/10.1234/abc', targetUrl: 'https://doi.org/10.1234/abc', action: 'normalize-doi' as const, confirmed: true as const };
    for (const documentRelsXml of [undefined, '', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>']) {
      const out = linkDoiFixer({ documentXml, stylesXml: '', documentRelsXml } as never, { version: 1, operations: [operation] });
      expect(out.applied).toBe(true);
      const rels = (out.parts as { documentRelsXml: string }).documentRelsXml;
      expect(rels).toContain('<Relationships');
      expect(rels).toContain('</Relationships>');
      const id = out.parts.documentXml.match(/<w:hyperlink r:id="([^"]+)"/)?.[1];
      expect(id).toBeTruthy();
      expect(rels).toContain(`Id="${id}"`);
      expect(rels).toContain('https://doi.org/10.1234/abc');
    }
  });
});

describe('linkDoiFixer: uklanjanje pracenja gleda trenutnu adresu', () => {
  it('adresa s utm_ parametrom u tekstu i relaciji se stvarno ocisti, ne preskace se', async () => {
    const { linkDoiFixer } = await import('../src/repair/link-doi-fixer');
    const { extractBodyParagraphs } = await import('../src/analysis/typography-structure');
    const dirty = 'https://primjer.hr/rad?utm_source=x';
    const clean = 'https://primjer.hr/rad';
    const documentXml = `<w:document ${W} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:hyperlink r:id="rId1"><w:r><w:t>${dirty}</w:t></w:r></w:hyperlink></w:p></w:body></w:document>`;
    const rels = `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${dirty}" TargetMode="External"/></Relationships>`;
    const anchor = extractBodyParagraphs(documentXml)[0];
    const operation = { id: 't', part: 'word/document.xml', paragraphIndex: 1, start: 0, end: dirty.length, anchorFingerprint: anchor.fingerprint, before: dirty, replacementText: clean, targetUrl: clean, action: 'remove-tracking' as const, confirmed: true as const };
    const out = linkDoiFixer({ documentXml, stylesXml: '', documentRelsXml: rels } as never, { version: 1, operations: [operation] });
    expect(out.reason).not.toBe('already-ok');
    expect(out.applied).toBe(true);
    expect(out.parts.documentXml).not.toContain('utm_source');
    expect((out.parts as { documentRelsXml: string }).documentRelsXml).not.toContain('utm_source');
    // Vec ocisceno stanje i dalje je already-ok.
    expect(linkDoiFixer(out.parts, { version: 1, operations: [operation] }).reason).toBe('already-ok');
  });
});

// Niti vlaka #1988: svaki test pada bez ispravka u zakrpi.
describe('linkDoiFixer: adresa s "$&" zapisuje se doslovno', () => {
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink';
  it('uklanjanje pracenja ne tumaci "$&" u Target atributu', async () => {
    const { linkDoiFixer } = await import('../src/repair/link-doi-fixer');
    const { extractBodyParagraphs } = await import('../src/analysis/typography-structure');
    const dirty = 'https://primjer.hr/$&/rad?utm_source=x';
    const clean = 'https://primjer.hr/$&/rad';
    const esc = (s: string) => s.replace(/&/g, '&amp;');
    const documentXml = `<w:document ${W} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:hyperlink r:id="rId1"><w:r><w:t>${esc(dirty)}</w:t></w:r></w:hyperlink></w:p></w:body></w:document>`;
    const rels = `<Relationships><Relationship Id="rId1" Type="${REL}" Target="${esc(dirty)}" TargetMode="External"/></Relationships>`;
    const anchor = extractBodyParagraphs(documentXml)[0];
    const operation = { id: 't', part: 'word/document.xml', paragraphIndex: 1, start: 0, end: dirty.length, anchorFingerprint: anchor.fingerprint, before: dirty, replacementText: clean, targetUrl: clean, action: 'remove-tracking' as const, confirmed: true as const };
    const out = linkDoiFixer({ documentXml, stylesXml: '', documentRelsXml: rels } as never, { version: 1, operations: [operation] });
    expect(out.applied).toBe(true);
    const outRels = (out.parts as { documentRelsXml: string }).documentRelsXml;
    expect(outRels).toContain(`Target="${esc(clean)}"`);
    expect(outRels).not.toContain('Target="Target=');
  });
  it('nova relacija s "$&" u adresi ne umece pronadjeni tekst', async () => {
    const { linkDoiFixer } = await import('../src/repair/link-doi-fixer');
    const { extractBodyParagraphs } = await import('../src/analysis/typography-structure');
    const before = 'doi:10.1234/a$&b';
    const target = 'https://doi.org/10.1234/a$&b';
    const documentXml = `<w:document ${W}><w:body><w:p><w:r><w:t>${before.replace(/&/g, '&amp;')}</w:t></w:r></w:p></w:body></w:document>`;
    const anchor = extractBodyParagraphs(documentXml)[0];
    const operation = { id: 'doi', part: 'word/document.xml', paragraphIndex: 1, start: 0, end: before.length, anchorFingerprint: anchor.fingerprint, before, replacementText: target, targetUrl: target, action: 'normalize-doi' as const, confirmed: true as const };
    for (const documentRelsXml of ['<Relationships xmlns="x"></Relationships>', '<Relationships xmlns="x"/>']) {
      const out = linkDoiFixer({ documentXml, stylesXml: '', documentRelsXml } as never, { version: 1, operations: [operation] });
      expect(out.applied).toBe(true);
      const rels = (out.parts as { documentRelsXml: string }).documentRelsXml;
      expect(rels).toContain('Target="https://doi.org/10.1234/a$&amp;b"');
      expect(rels.match(/<\/Relationships>/g)).toHaveLength(1);
    }
  });
});

describe('linkDoiFixer: idempotencija normalizacije DOI-ja (src/repair/CLAUDE.md)', () => {
  it('druga primjena iste operacije je already-ok i ne dodaje drugu relaciju', async () => {
    const { linkDoiFixer } = await import('../src/repair/link-doi-fixer');
    const { extractBodyParagraphs } = await import('../src/analysis/typography-structure');
    const documentXml = `<w:document ${W}><w:body><w:p><w:r><w:t>doi:10.1234/abc</w:t></w:r></w:p></w:body></w:document>`;
    const anchor = extractBodyParagraphs(documentXml)[0];
    const operation = { id: 'doi', part: 'word/document.xml', paragraphIndex: 1, start: 0, end: 15, anchorFingerprint: anchor.fingerprint, before: 'doi:10.1234/abc', replacementText: 'https://doi.org/10.1234/abc', targetUrl: 'https://doi.org/10.1234/abc', action: 'normalize-doi' as const, confirmed: true as const };
    const first = linkDoiFixer({ documentXml, stylesXml: '', documentRelsXml: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>' } as never, { version: 1, operations: [operation] });
    expect(first.applied).toBe(true);
    const second = linkDoiFixer(first.parts, { version: 1, operations: [operation] });
    expect(second.reason).toBe('already-ok');
    const rels = (second.parts as { documentRelsXml: string }).documentRelsXml;
    expect(rels.match(/<Relationship\b/g)).toHaveLength(1);
  });
});

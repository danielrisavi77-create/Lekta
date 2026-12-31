import { describe, expect, it } from 'vitest';
import { prepareUpload, type ImportModules } from './document-import';
import { applyImportLimits, IMPORT_SOURCE_PART, parseImportSource } from './import-source';
import { unsupportedUploadMessage, uploadKind } from './upload-format';

const file = (name: string) => new File([new Uint8Array([1, 2])], name);
const modules = (over: Partial<ImportModules> = {}): ImportModules => ({
  odt: async () => async () => ({ docxBytes: new Uint8Array([3]), warnings: ['w'] }),
  pdf: async () => async () => ({ docxBytes: new Uint8Array([4]), warnings: [], producer: 'latex', unmeasurable: ['heading.styles'], pages: 9 }),
  addPart: async (_docx, name, content) => new TextEncoder().encode(`${name}|${content}`),
  ...over,
});

describe('vrsta datoteke', () => {
  it.each([['rad.docx', 'docx'], ['RAD.ODT', 'odt'], ['rad.v2.pdf', 'pdf'], ['rad.doc', 'unsupported'], ['rad', 'unsupported'], ['pdf', 'unsupported']])('%s: %s', (name, kind) => {
    expect(uploadKind(name)).toBe(kind);
  });

  it('za ostale programe kaze kako spremiti rad', () => {
    expect(unsupportedUploadMessage('rad.tex')).toContain('PDF');
    expect(unsupportedUploadMessage('rad.pages')).toContain('Izvezi');
    expect(unsupportedUploadMessage('rad.gdoc')).toContain('Preuzmi');
    expect(unsupportedUploadMessage('rad.xyz')).toContain('.odt');
  });
});

describe('priprema rada', () => {
  it('docx prolazi netaknut i ne ucitava pretvarace', async () => {
    const input = file('rad.docx');
    expect((await prepareUpload(input, modules({ odt: () => { throw new Error('ne'); } }))).file).toBe(input);
  });

  it('odt postaje docx istog imena, bez oznake PDF-a', async () => {
    const { file: out, warnings } = await prepareUpload(file('moj rad.odt'), modules());
    expect([out.name, warnings, [...new Uint8Array(await out.arrayBuffer())]]).toEqual(['moj rad.docx', ['w'], [3]]);
  });

  it('pdf nosi oznaku izvora u paketu', async () => {
    const { file: out } = await prepareUpload(file('rad.pdf'), modules());
    const [part, json] = (await out.text()).split('|');
    expect(out.name).toBe('rad (iz PDF-a).docx');
    expect(part).toBe(IMPORT_SOURCE_PART);
    expect(parseImportSource(json)).toEqual({ version: 1, kind: 'pdf', producer: 'latex', pages: 9, unmeasurable: ['heading.styles'], warnings: [], downloadable: true });
  });

  it('nepodrzana vrsta i neucitan pretvarac imaju poruku za studenta, a poruka pretvaraca prolazi', async () => {
    await expect(prepareUpload(file('rad.rtf'), modules())).rejects.toThrow('RTF');
    await expect(prepareUpload(file('rad.odt'), modules({ odt: async () => { throw new Error('chunk'); } }))).rejects.toThrow('nije se učitao');
    await expect(prepareUpload(file('rad.odt'), modules({ odt: async () => async () => { throw new Error('Dokument je zaštićen lozinkom.'); } }))).rejects.toThrow('lozinkom');
  });
});

describe('granice PDF-a u bodovanju', () => {
  it('nemjerljivo gubi bodove i nalaz, ostalo ostaje', () => {
    const checks = [{ id: 'a', status: 'warn', earned: 1, max: 4, issue: {} }, { id: 'b', status: 'warn', earned: 1, max: 4, issue: {} }];
    applyImportLimits(checks, { version: 1, kind: 'pdf', producer: 'word', pages: 1, unmeasurable: ['a'], warnings: [] });
    expect(checks[0]).toMatchObject({ status: 'unmeasurable', earned: 0, max: 0, issue: null });
    expect(checks[1]).toMatchObject({ status: 'warn', max: 4 });
  });

  it.each([null, '', 'x', '{}', '{"version":1,"kind":"pdf","producer":"haker","unmeasurable":[]}', '{"version":1,"kind":"pdf","producer":"word","unmeasurable":[1]}'])('ostecena oznaka %s ne vrijedi', (text) => {
    expect(parseImportSource(text)).toBeNull();
  });
});

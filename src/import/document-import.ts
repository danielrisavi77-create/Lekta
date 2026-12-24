/**
 * Ulaz rada koji nije Word: lokalna pretvorba prije prijema. Pretvaraci se ucitavaju tek kad zatrebaju,
 * pa student s .docx-om ne preuzima nista vise. Datoteka ne napusta uredjaj.
 */
import { IMPORT_SOURCE_PART, type ImportSource } from './import-source.ts';
import { unsupportedUploadMessage, uploadKind } from './upload-format.ts';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Poruka je namijenjena studentu i smije se prikazati doslovno. */
export class DocumentImportError extends Error {}

export interface PreparedUpload { file: File; warnings: string[] }

export interface ImportModules {
  odt: () => Promise<(bytes: Uint8Array) => Promise<{ docxBytes: Uint8Array; warnings: string[] }>>;
  pdf: () => Promise<(bytes: Uint8Array) => Promise<{ docxBytes: Uint8Array; warnings: string[]; producer: ImportSource['producer']; unmeasurable: readonly string[]; pages: number }>>;
  addPart: (docx: Uint8Array, name: string, content: string) => Promise<Uint8Array>;
}

const MODULES: ImportModules = {
  odt: async () => (await import('./odt/odt-to-docx.ts')).odtToDocx,
  pdf: async () => (await import('./pdf/pdf-to-docx.ts')).pdfToDocx,
  addPart: async (docx, name, content) => {
    const { readZip, writeZip } = await import('../repair/zip-codec.ts');
    return writeZip([...(await readZip(docx)), { name, data: new TextEncoder().encode(content) }]);
  },
};

const stem = (name: string): string => name.replace(/\.[^.]+$/, '');

export async function prepareUpload(file: File, modules: ImportModules = MODULES): Promise<PreparedUpload> {
  const kind = uploadKind(file.name);
  if (kind === 'docx') return { file, warnings: [] };
  if (kind === 'unsupported') throw new DocumentImportError(unsupportedUploadMessage(file.name));
  let convert: Awaited<ReturnType<ImportModules['odt']>> | Awaited<ReturnType<ImportModules['pdf']>>;
  try {
    convert = await modules[kind]();
  } catch {
    throw new DocumentImportError('Dio aplikacije za čitanje ove vrste datoteke nije se učitao. Provjeri vezu i pokušaj ponovno.');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (kind === 'odt') {
    const { docxBytes, warnings } = await convert(bytes);
    return { file: new File([docxBytes as Uint8Array<ArrayBuffer>], `${stem(file.name)}.docx`, { type: DOCX_MIME }), warnings };
  }
  const read = await (convert as Awaited<ReturnType<ImportModules['pdf']>>)(bytes);
  const source: ImportSource = { version: 1, kind: 'pdf', producer: read.producer, pages: read.pages, unmeasurable: [...read.unmeasurable] };
  const marked = await modules.addPart(read.docxBytes, IMPORT_SOURCE_PART, JSON.stringify(source));
  return { file: new File([marked as Uint8Array<ArrayBuffer>], `${stem(file.name)} (iz PDF-a).docx`, { type: DOCX_MIME }), warnings: read.warnings };
}

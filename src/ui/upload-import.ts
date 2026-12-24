import { unsupportedUploadMessage, uploadKind } from '../import/upload-format';

/** Rad koji nije `.docx` u radnom prostoru: lokalna pretvorba ili greska s porukom za studenta. */
export async function uvezi(file: File): Promise<File> {
  if (uploadKind(file.name) === 'unsupported') throw new Error(unsupportedUploadMessage(file.name));
  const { prepareUpload } = await import('../import/document-import');
  return (await prepareUpload(file)).file;
}

/**
 * Uvoz LibreOffice i OpenOffice dokumenata: cista pretvorba .odt -> .docx, lokalno u pregledniku ili
 * Nodeu. Rezultat ulazi u postojecu analizu i popravak bez ijedne njihove izmjene.
 *
 * Vidljivi autorski tekst ostaje isti; sto se ne prenosi, javlja se u `warnings`.
 */
import { Converter } from './convert.ts';
import { child, odtError, OdtImportError, openOdt } from './reader.ts';

export { OdtImportError, type OdtErrorCode } from './reader.ts';

export async function odtToDocx(bytes: Uint8Array): Promise<{ docxBytes: Uint8Array; warnings: string[] }> {
  const pkg = await openOdt(bytes), content = pkg.xml('content.xml');
  if (!content || !child(child(content, 'office:body'), 'office:text')) throw odtError('nije-odt');
  try {
    const converter = new Converter(pkg, content), docxBytes = await converter.build();
    return { docxBytes, warnings: [...converter.warnings].map(([text, n]) => (n > 1 ? `${text} (${n} puta)` : text)) };
  } catch (e) {
    if (e instanceof OdtImportError) throw e;
    // Neocekivan oblik: korisnik dobiva jasnu poruku, uzrok ostaje u `cause`.
    throw Object.assign(odtError('ostecen'), { cause: e });
  }
}

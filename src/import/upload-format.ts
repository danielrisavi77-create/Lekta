/**
 * Koje datoteke Lekta prima i sto kaze za ostale. Jedan izvor za pocetnu stranicu i radni prostor.
 *
 * `.docx` ide izravno, `.odt` se lokalno pretvara u `.docx` (analiza i popravak), a PDF se lokalno cita
 * samo za analizu: tako ulaze i radovi iz LaTeX-a. Za ostalo poruka kaze kako spremiti rad.
 */
export type UploadKind = 'docx' | 'odt' | 'pdf' | 'unsupported';

export const UPLOAD_ACCEPT = '.docx,.odt,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.oasis.opendocument.text,application/pdf';

const extension = (name: string): string => /\.([a-z0-9]+)$/i.exec(name.trim())?.[1].toLowerCase() ?? '';

export function uploadKind(name: string): UploadKind {
  const ext = extension(name);
  return ext === 'docx' || ext === 'odt' || ext === 'pdf' ? ext : 'unsupported';
}

const LATEX = 'Rad u LaTeX-u učitaj kao PDF: prevedi ga i odaberi dobiveni .pdf.';
const HOW_TO_SAVE: Readonly<Record<string, string>> = {
  doc: 'Stariji .doc format nije podržan. U Wordu odaberi Datoteka pa Spremi kao i odaberi .docx.',
  docm: 'Dokumenti s makronaredbama (.docm i .dotm) nisu podržani. U Wordu spremi rad kao .docx bez makronaredbi.',
  dotm: 'Dokumenti s makronaredbama (.docm i .dotm) nisu podržani. U Wordu spremi rad kao .docx bez makronaredbi.',
  rtf: 'RTF nije podržan. Otvori rad u Wordu ili LibreOfficeu i spremi ga kao .docx.',
  pages: 'Rad iz programa Pages izvezi: Datoteka, Izvezi u, Word. Zatim odaberi dobiveni .docx.',
  gdoc: 'To je samo poveznica na Google dokument. U Google dokumentima odaberi Datoteka, Preuzmi, Microsoft Word (.docx).',
  tex: LATEX,
  zip: `Arhivu nije moguće provjeriti. Raspakiraj je i odaberi rad (.docx, .odt ili .pdf). ${LATEX}`,
  md: 'Markdown nije podržan. Izvezi rad kao .docx ili .pdf pa ga ponovno odaberi.',
  txt: 'Obična tekstna datoteka nema oblikovanje koje bi se provjerilo. Odaberi rad kao .docx, .odt ili .pdf.',
};

export function unsupportedUploadMessage(name: string): string {
  return HOW_TO_SAVE[extension(name)] ?? 'Odaberi rad kao Word (.docx), LibreOffice (.odt) ili PDF. Iz drugih programa rad prvo izvezi u jedan od tih formata.';
}

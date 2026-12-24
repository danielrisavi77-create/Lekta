/**
 * Ulaz .odt paketa: zip, zastita, granice i XML. Granice paketa su iste kao za .docx
 * (`docx-budget`); broj elemenata i dubina mjere se PRIJE gradnje DOM-a, jednim linearnim prolazom.
 */
import { DOCX_MAX_UPLOAD_BYTES } from '../../repair/docx-budget.ts';
import { readZip } from '../../repair/zip-codec.ts';
import { MAX_SCAN_PARAGRAPHS, parseXml } from '../../docx/parser.ts';

export type OdtErrorCode = 'nije-odt' | 'sifriran' | 'ostecen' | 'prevelik';

/** Greska s porukom za korisnika; `code` je za sucelje i testove. */
export class OdtImportError extends Error {
  readonly code: OdtErrorCode;
  constructor(code: OdtErrorCode, message: string) {
    super(message);
    this.name = 'OdtImportError';
    this.code = code;
  }
}

export const MAX_ELEMENTS = 1_000_000;
export const MAX_DEPTH = 200;

const PORUKE: Record<OdtErrorCode, string> = {
  'nije-odt': 'Datoteka nije LibreOffice ili OpenOffice dokument (.odt). Provjeri da nije preimenovana datoteka drugog tipa.',
  sifriran: 'Dokument je zaštićen lozinkom pa ga nije moguće pročitati. U LibreOfficeu ga otvori i spremi ponovno bez lozinke.',
  ostecen: 'Datoteka .odt je oštećena i ne može se pročitati. Otvori je u LibreOfficeu i spremi ponovno.',
  prevelik: 'Dokument .odt je prevelik ili presložen za sigurnu obradu. Smanji slike pa ga spremi ponovno.',
};
export const odtError = (code: OdtErrorCode, message = PORUKE[code]): OdtImportError => new OdtImportError(code, message);

export interface OdtPackage {
  files: Map<string, Uint8Array>;
  /** Vraca korijen XML dijela ili `null` kad ga nema. */
  xml(name: string): Element | null;
}

/** Broji elemente i dubinu bez DOM-a; linearno i kad je XML neispravan. */
export function assertXmlBudget(xml: string): void {
  let depth = 0, elements = 0, paragraphs = 0;
  for (let i = xml.indexOf('<'); i >= 0; i = xml.indexOf('<', i)) {
    const block = xml.startsWith('<!--', i) ? '-->' : xml.startsWith('<![CDATA[', i) ? ']]>' : xml[i + 1] === '?' ? '?>' : null;
    if (block) {
      const end = xml.indexOf(block, i + 2);
      if (end < 0) throw odtError('ostecen');
      i = end + block.length;
      continue;
    }
    const start = i++;
    while (i < xml.length && xml[i] !== '>') {
      if (xml[i] === '"' || xml[i] === "'") i = xml.indexOf(xml[i], i + 1);
      if (i < 0) throw odtError('ostecen');
      i++;
    }
    if (i >= xml.length) throw odtError('ostecen');
    if (xml[start + 1] === '/') depth--;
    else {
      elements++;
      if (/^<text:[ph][\s/>]/.test(xml.slice(start, start + 8))) paragraphs++;
      if (xml[i - 1] !== '/' && ++depth > MAX_DEPTH) throw odtError('prevelik');
    }
    if (elements > MAX_ELEMENTS || paragraphs > MAX_SCAN_PARAGRAPHS) throw odtError('prevelik');
  }
}

export async function openOdt(bytes: Uint8Array): Promise<OdtPackage> {
  if (bytes.length > DOCX_MAX_UPLOAD_BYTES) throw odtError('prevelik');
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw odtError('nije-odt');
  const files = new Map<string, Uint8Array>();
  try {
    for (const entry of await readZip(bytes)) files.set(entry.name.replace(/^\.?\//, ''), entry.data);
  } catch (e) {
    const poruka = e instanceof Error ? e.message : '';
    if (/lozinkom|sifriran/.test(poruka)) throw odtError('sifriran');
    if (/budzet|previse|ZIP64/.test(poruka)) throw odtError('prevelik');
    throw odtError('ostecen');
  }
  const text = (name: string) => { const d = files.get(name); return d ? new TextDecoder().decode(d) : ''; };
  const mime = text('mimetype').trim();
  if (mime ? !/^application\/vnd\.(?:oasis\.opendocument|sun\.xml\.writer)/.test(mime) : !files.has('content.xml')) throw odtError('nije-odt');
  if (mime && !/^application\/vnd\.oasis\.opendocument\.text/.test(mime)) {
    throw odtError('nije-odt', 'Datoteka nije tekstualni dokument .odt (npr. tablica ili prezentacija). Učitaj rad spremljen iz Writera.');
  }
  if (/<(?:\w+:)?encryption-data\b/.test(text('META-INF/manifest.xml')) || files.has('encrypted-package')) throw odtError('sifriran');
  if (!files.get('content.xml')?.length) throw odtError('ostecen');
  return {
    files,
    xml(name) {
      const s = text(name);
      if (!s) return null;
      assertXmlBudget(s);
      try { return parseXml(s, `Dio ${name}`).documentElement; } catch { throw odtError('ostecen'); }
    },
  };
}

export const attr = (el: Element | null | undefined, name: string): string | undefined => {
  const v = el?.getAttribute(name);
  // DOM vraca null, stariji xmldom prazan niz: prazan zapisan atribut (`style:list-style-name=""`) nosi znacenje.
  return v == null || (v === '' && !el?.hasAttribute(name)) ? undefined : v;
};

export function children(el: Element | null | undefined, name?: string): Element[] {
  const out: Element[] = [];
  for (let n = el?.firstChild ?? null; n; n = n.nextSibling) if (n.nodeType === 1 && (!name || n.nodeName === name)) out.push(n as Element);
  return out;
}
export const child = (el: Element | null | undefined, name: string): Element | undefined => children(el, name)[0];

export const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const TWIPS: Record<string, number> = { in: 1440, cm: 1440 / 2.54, mm: 144 / 2.54, pt: 20, pc: 240, px: 15 };
/** Duljina ODF-a u twipovima; postotak, `auto` i nepoznata jedinica daju `undefined`. */
export function twips(v: string | undefined): number | undefined {
  const m = v?.trim().match(/^(-?\d*\.?\d+)(in|cm|mm|pt|pc|px)$/);
  return m ? Math.round(Number(m[1]) * TWIPS[m[2]]) : undefined;
}
export const percent = (v: string | undefined): number | undefined => {
  const m = v?.trim().match(/^(-?\d*\.?\d+)%$/);
  return m ? Number(m[1]) : undefined;
};

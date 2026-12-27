/** Citanje preuzetih dokumenata (HTML, PDF, Word, ZIP) u obican tekst. Nista iz njih se ne izvrsava. */
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { extractText, getDocumentProxy } from 'unpdf';
import { readHtml } from './html.mjs';
import { fold, squash } from './text.mjs';

// Japanski i kineski PDF cesto ne nosi tablicu znakova. unpdf je trazi na adresi file://, koju Node ne cita, pa bi tekst ostao prazan.
export const TABLICE_ZNAKOVA = join(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'cmaps') + sep;
const MAX_HTML_BYTES = 4 * 1024 * 1024;

export function documentFormat(url, contentType, bytes) {
  const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
  if (head.startsWith('%PDF-')) return 'pdf';
  if (head.startsWith('\xd0\xcf\x11\xe0')) return 'word';
  if (head.startsWith('PK')) return /wordprocessingml/.test(contentType) || /\.docx(?:$|[?#])/i.test(url) ? 'word' : 'other';
  if (/html/.test(contentType) || /^\s*(?:\ufeff|\xef\xbb\xbf)?\s*<(?:!doctype html|html)/i.test(head)) return 'html';
  return 'other';
}

/** Imena u ZIP-u su cesto u starom kodnom listu; slovo koje nije ASCII odgovara bilo kojem jednom slovu. */
function sameZipName(raw, utf8, wanted) {
  const name = fold(raw.toString(utf8 ? 'utf8' : 'latin1')).split('/').at(-1);
  const want = fold(wanted);
  return name.length === want.length && [...name].every((c, i) => c === want[i] || (!utf8 && c > '\x7f'));
}

/** Jedna datoteka iz ZIP arhive (izvor s `archiveMember`), ili null kad je nema ili ime nije jednoznacno. */
export function zipMember(bytes, name) {
  const buf = Buffer.from(bytes);
  const eocd = buf.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (eocd < 0) return null;
  const hits = [];
  let at = buf.readUInt32LE(eocd + 16);
  for (let i = buf.readUInt16LE(eocd + 10); i > 0 && at + 46 <= buf.length; i -= 1) {
    const [size, nameLength, extra, comment] = [buf.readUInt32LE(at + 20), buf.readUInt16LE(at + 28), buf.readUInt16LE(at + 30), buf.readUInt16LE(at + 32)];
    if (sameZipName(buf.subarray(at + 46, at + 46 + nameLength), Boolean(buf.readUInt16LE(at + 8) & 0x800), name)) {
      hits.push({ size, method: buf.readUInt16LE(at + 10), local: buf.readUInt32LE(at + 42) });
    }
    at += 46 + nameLength + extra + comment;
  }
  if (hits.length !== 1) return null;
  const [{ size, method, local }] = hits;
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const data = buf.subarray(start, start + size);
  return new Uint8Array(method === 0 ? data : inflateRawSync(data, { maxOutputLength: 40 * 1024 * 1024 }));
}

function decodeHtml(bytes, contentType) {
  const head = Buffer.from(bytes.subarray(0, 4096)).toString('latin1');
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8';
  try { return new TextDecoder(charset).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}

function htmlDocument(html) {
  const { title, links, tables, blocks } = readHtml(html);
  return {
    format: 'html', title, links, tables, text: blocks.map((b) => b.text).join('\n\n'),
    // Tablice se citaju kroz `tables`; kao obican odlomak bi spojile zaglavlje i tudji datum.
    blocks: blocks.flatMap((b, i) => (b.table ? [] : [{ ...b, locator: `odlomak ${i + 1}` }])),
  };
}

/** Skenirani PDF nakon citanja slike: isti oblik kao PDF s tekstom. */
export function scannedDocument(pages) {
  return { format: 'pdf', ocr: true, title: '', links: [], tables: [], text: pages.join('\n\n'), blocks: pages.map((text, i) => ({ text, locator: `stranica ${i + 1}` })) };
}

/** Biblioteka za .doc nevidljivu spojnicu usred rijeci (znak 0x1F) ispise kao "undefined", pa citat ne bi bio doslovan. */
export const bezSpojnica = (tekst) => tekst.replace(/(?<=\p{L})undefined(?=\p{L})/gu, '');

/** Vraca { format, title, links, blocks, tables, text, scanned, partial } ili null za format bez podrske. */
export async function readDocument({ url, contentType = '', bytes }) {
  const format = documentFormat(url, contentType, bytes);
  const empty = { title: '', links: [], tables: [] };
  if (format === 'html') return bytes.length > MAX_HTML_BYTES ? null : htmlDocument(decodeHtml(bytes, contentType));
  if (format === 'pdf') {
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(bytes), { cMapUrl: TABLICE_ZNAKOVA }), { mergePages: false });
    const joined = text.join('\n\n');
    return {
      ...empty, format, text: joined, scanned: joined.replace(/\s/g, '').length <= 200,
      // Stranica gotovo bez teksta je vjerojatno slika, pa izostanak citata nije dokaz da ga nema.
      partial: text.some((page) => page.replace(/\s/g, '').length < 200),
      blocks: text.map((page, i) => ({ text: page, locator: `stranica ${i + 1}` })),
    };
  }
  if (format === 'word') {
    const WordExtractor = createRequire(import.meta.url)('word-extractor');
    const body = (await new WordExtractor().extract(Buffer.from(bytes))).getBody();
    const paragraphs = bezSpojnica(body).split('\n').map(squash).filter(Boolean);
    return { ...empty, format, text: paragraphs.join('\n\n'), blocks: paragraphs.map((text, i) => ({ text, locator: `odlomak ${i + 1}` })) };
  }
  return null;
}

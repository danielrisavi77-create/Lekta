/** Slaganje .docx paketa: dijelovi, relacije, vrste sadrzaja i mediji. */
import { writeZip, type ZipEntry } from '../../repair/zip-codec.ts';
import { esc } from './reader.ts';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WML = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"`;
const MIME: Record<string, string> = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', tiff: 'image/tiff', emf: 'image/x-emf', wmf: 'image/x-wmf', svg: 'image/svg+xml' };

/** Vrsta slike iz sadrzaja: ODF nastavak nije pouzdan, a zamjenske slike ga nemaju. */
export function imageKind(b: Uint8Array): string | null {
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'jpeg';
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'gif';
  if (at(0, 0x42, 0x4d)) return 'bmp';
  if (at(0, 0x49, 0x49, 0x2a, 0) || at(0, 0x4d, 0x4d, 0, 0x2a)) return 'tiff';
  if (at(0, 1, 0, 0, 0) && at(40, 0x20, 0x45, 0x4d, 0x46)) return 'emf';
  if (at(0, 0xd7, 0xcd, 0xc6, 0x9a) || at(0, 1, 0, 9, 0)) return 'wmf';
  return /<svg[\s>]/.test(new TextDecoder().decode(b.subarray(0, 2048))) ? 'svg' : null;
}

/** Dio s vlastitim relacijama (document, footnotes, header1...). */
export class Part {
  readonly name: string;
  private readonly rels: string[] = [];
  private readonly known = new Map<string, string>();
  constructor(name: string) { this.name = name; }
  rel(type: string, target: string, external = false): string {
    const key = `${type}|${target}`, hit = this.known.get(key);
    if (hit) return hit;
    const id = `rId${this.rels.length + 1}`;
    this.rels.push(`<Relationship Id="${id}" Type="${REL}/${type}" Target="${esc(target)}"${external ? ' TargetMode="External"' : ''}/>`);
    this.known.set(key, id);
    return id;
  }
  relsXml(): string { return this.rels.length ? `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.rels.join('')}</Relationships>` : ''; }
}

export class DocxPackage {
  readonly document = new Part('document');
  private readonly entries: ZipEntry[] = [];
  private readonly overrides: string[] = [];
  private readonly media = new Map<Uint8Array, string>();
  private readonly kinds = new Set<string>();

  /** Isti bajtovi se spremaju jednom. */
  image(bytes: Uint8Array, kind: string): string {
    let target = this.media.get(bytes);
    if (!target) {
      target = `media/image${this.media.size + 1}.${kind}`;
      this.media.set(bytes, target);
      this.kinds.add(kind);
    }
    return target;
  }
  private put(name: string, xml: string, type?: string): void {
    this.entries.push({ name, data: new TextEncoder().encode(xml) });
    if (type) this.overrides.push(`<Override PartName="/${name}" ContentType="${type}"/>`);
  }
  /** Dodaje dio vezan uz document.xml i vraca njegovu relaciju. */
  add(part: Part, root: string, inner: string, type: string): string {
    this.put(`word/${part.name}.xml`, `${HEAD}<w:${root} ${NS}>${inner}</w:${root}>`, `${WML}.${type}+xml`);
    const rels = part.relsXml();
    if (rels) this.put(`word/_rels/${part.name}.xml.rels`, rels);
    return this.document.rel(type, `${part.name}.xml`);
  }

  async build(body: string, core: string, app: string): Promise<Uint8Array> {
    this.put('word/document.xml', `${HEAD}<w:document ${NS}><w:body>${body}</w:body></w:document>`, `${WML}.document.main+xml`);
    this.put('word/_rels/document.xml.rels', this.document.relsXml());
    this.put('docProps/core.xml', `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${core}</cp:coreProperties>`, 'application/vnd.openxmlformats-package.core-properties+xml');
    this.put('docProps/app.xml', `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">${app}</Properties>`, 'application/vnd.openxmlformats-officedocument.extended-properties+xml');
    const root = `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/></Relationships>`;
    const types = `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...this.kinds].map((k) => `<Default Extension="${k}" ContentType="${MIME[k]}"/>`).join('')}${this.overrides.join('')}</Types>`;
    const encode = (s: string) => new TextEncoder().encode(s);
    return writeZip([{ name: '[Content_Types].xml', data: encode(types) }, { name: '_rels/.rels', data: encode(root) }, ...this.entries, ...[...this.media].map(([data, target]) => ({ name: `word/${target}`, data }))]);
  }
}

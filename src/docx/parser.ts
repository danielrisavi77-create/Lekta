/**
 * OOXML/DOCX parser izvucen iz monolita (src/main.ts), korak 2 porta enginea.
 *
 * Framework-agnosticno: cita .docx (ZIP) i OOXML XML cvorove, bez UI-ja i globalnog
 * stanja. Tijela funkcija prepisana su 1:1 iz monolita, dodani su samo tipovi, pa golden
 * snapshoti ostaju nepromijenjeni. Tipovi OOXML cvorova su labavi (`any`) jer je ovo
 * granica prema monolitu (CLAUDE.md dopusta `any` na granici dok traje split); XML
 * pomocnici (attr/els/first/direct) dolaze iz utils/helpers.
 *
 * Okruzenje: ZipReader koristi `DecompressionStream('deflate-raw')` (preglednik) ili
 * cita pohranjene (method 0) zapise izravno; parseXml koristi globalni DOMParser
 * (u testu podmetnut @xmldom/xmldom, vidi tests/setup/xml-dom.ts).
 */
import { DOCX_MAX_ZIP_ENTRIES, DOCX_MAX_DECOMPRESSED_BYTES_PER_ENTRY } from '../repair/docx-budget.ts';
import { attr, els, first, direct } from '../utils/helpers.ts';

interface ZipEntry {
  name: string;
  method: number;
  comp: number;
  uncomp: number;
  local: number;
}

/**
 * Gornja granica dekomprimiranog sadrzaja PO ZAPISU (obrana od dekompresijske bombe).
 * Realan diplomski `document.xml` je nekoliko MB, pa 200 MB daje velik zazor bez laznih
 * odbijanja, a zaustavlja mali .docx koji deflate omjerom (~1000:1) cilja gigabajte.
 */
export const MAX_DECOMPRESSED_BYTES = DOCX_MAX_DECOMPRESSED_BYTES_PER_ENTRY;

/**
 * Gornja granica broja zapisa u arhivi. Realan .docx ima 10-40 zapisa, doktorat prepun
 * slika 200-300 (svaka slika je zapis); 512 daje visestruki zazor, a napadacki zipovi
 * deklariraju do 65535 (EOCD count je uint16) da napusu central-directory obradu.
 */
export const MAX_ZIP_ENTRIES = DOCX_MAX_ZIP_ENTRIES;

/**
 * Sigurnosna granica broja odlomaka za jeftini regex pre-scan XML dijelova PRIJE DOM
 * parsiranja. Ista vrijednost kao MAX_ANALYZE_PARAGRAPHS u analyze-docx.ts (tamo lokalna
 * konstanta da se engine import graf ne dira); ovdje exportana za intake sloj (UI).
 */
export const MAX_SCAN_PARAGRAPHS = 300000;

/** Greska kad zapis premasi sigurnosnu granicu dekompresije (razlikovanje od korupcije). */
export class ZipLimitError extends Error {}

/** OLE/CFB potpis (D0 CF 11 E0 A1 B1 1A E1). Nije ZIP: takav je stari .doc i .docx zasticen lozinkom. */
const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

const CFB_END_OF_CHAIN = 0xfffffffe;
const CFB_MAX_REGULAR_SECTOR = 0xfffffffa;

/**
 * Imena tokova iz STVARNIH zapisa CFB direktorija (MS-CFB 2.6), ne pretraga bajtova bilo gdje u
 * datoteci (Codex pregled #168, #16). Cita zaglavlje, FAT iz prvih 109 DIFAT unosa i lanac
 * direktorijskih sektora. Sve granice su provjerene; neocekivan oblik vraca `null`, pa se datoteka
 * tada ne klasificira specificno. Vece datoteke s prosirenim DIFAT-om (vise od 109 FAT sektora)
 * takodjer vracaju `null`: to je pad na neutralnu poruku, ne pogresna dijagnoza.
 */
export function cfbStreamNames(bytes: Uint8Array): Set<string> | null {
  if (bytes.length < 512 || CFB_MAGIC.some((b, i) => bytes[i] !== b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const shift = view.getUint16(0x1e, true);
  if (shift !== 9 && shift !== 12) return null;
  const sectorSize = 1 << shift;
  const sectorOffset = (sector: number) => (sector + 1) * sectorSize;
  const fatSectorCount = view.getUint32(0x2c, true);
  if (fatSectorCount === 0 || fatSectorCount > 109) return null;
  const fat: number[] = [];
  for (let i = 0; i < fatSectorCount; i++) {
    const fatSector = view.getUint32(0x4c + i * 4, true);
    if (fatSector >= CFB_MAX_REGULAR_SECTOR) return null;
    const base = sectorOffset(fatSector);
    if (base + sectorSize > bytes.length) return null;
    for (let j = 0; j < sectorSize; j += 4) fat.push(view.getUint32(base + j, true));
  }
  const names = new Set<string>();
  const maxSectors = Math.ceil(bytes.length / sectorSize);
  let sector = view.getUint32(0x30, true);
  for (let steps = 0; sector !== CFB_END_OF_CHAIN; steps++) {
    if (steps > maxSectors || sector >= CFB_MAX_REGULAR_SECTOR || sector >= fat.length) return null;
    const base = sectorOffset(sector);
    if (base + sectorSize > bytes.length) return null;
    for (let entry = base; entry < base + sectorSize; entry += 128) {
      const nameBytes = view.getUint16(entry + 0x40, true);
      const type = bytes[entry + 0x42];
      if (type !== 2 || nameBytes < 2 || nameBytes > 64 || nameBytes % 2) continue; // 2 = tok
      let name = '';
      for (let k = 0; k < nameBytes - 2; k += 2) name += String.fromCharCode(view.getUint16(entry + k, true));
      names.add(name);
    }
    sector = fat[sector];
  }
  return names;
}

/**
 * Sto je CFB datoteka, ako to jest (audit 22. 9., nalaz #16). OOXML zasticen lozinkom sprema se
 * kao CFB s tokovima `EncryptionInfo` I `EncryptedPackage` (oba moraju postojati kao zapisi
 * direktorija); stari Word 97-2003 .doc ima tok `WordDocument`. Isti par tokova ima i sifrirani
 * XLSX ili PPTX, pa poruka govori o zasticenoj datoteci, ne tvrdi da je to Word rad.
 * `null` znaci da datoteka nema CFB potpis; `other` da je CFB, ali bez prepoznatog para tokova.
 */
export function cfbKind(bytes: Uint8Array): 'encrypted-docx' | 'legacy-doc' | 'other' | null {
  if (bytes.length < CFB_MAGIC.length || CFB_MAGIC.some((b, i) => bytes[i] !== b)) return null;
  const names = cfbStreamNames(bytes);
  if (!names) return 'other';
  if (names.has('EncryptionInfo') && names.has('EncryptedPackage')) return 'encrypted-docx';
  if (names.has('WordDocument')) return 'legacy-doc';
  return 'other';
}

/** Korisnicka poruka za CFB datoteku; `null` za sve ostalo. */
export function cfbMessage(bytes: Uint8Array): string | null {
  const kind = cfbKind(bytes);
  if (kind === 'encrypted-docx') return 'Datoteka je zaštićena lozinkom pa je nije moguće pročitati. Ako je to tvoj rad, u Wordu otvori Datoteka > Informacije > Zaštiti dokument > Šifriraj lozinkom, obriši lozinku i spremi ponovno kao .docx.';
  if (kind === 'legacy-doc') return 'Datoteka je u starom Word formatu (.doc). U Wordu je otvori i spremi kao .docx (Spremi kao > Word dokument).';
  return null;
}

/** DecompressionStream iz globalnog opsega (preglednik ili Node 18+); null izvan oba. */
function getDecompressionStream(): any {
  const g: any = typeof globalThis !== 'undefined' ? globalThis : undefined;
  return g && g.DecompressionStream ? g.DecompressionStream : null;
}

/**
 * Raspakiraj deflate-raw uz TVRDI cap na izlaz: cita stream u komadima i prekida cim
 * ukupno premasi `maxBytes`, pa lazljiva bomba (mala deklarirana velicina, golem stvarni
 * izlaz) ne moze alocirati vise od granice. Vraca spojene bajtove.
 */
async function inflateWithCap(compressed: Uint8Array, maxBytes: number, ds: any): Promise<Uint8Array> {
  const reader = new Blob([compressed as any]).stream().pipeThrough(ds).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const res = await reader.read();
    if (res.done) break;
    const chunk = res.value as Uint8Array;
    total += chunk.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch { /* prekid nakon prekoracenja */ }
      throw new ZipLimitError(
        `Dekomprimirani sadrzaj premasuje sigurnosnu granicu (${Math.round(maxBytes / 1024 / 1024)} MB). Datoteka je odbijena kao moguca dekompresijska bomba.`,
      );
    }
    chunks.push(chunk);
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) { out.set(c, pos); pos += c.byteLength; }
  return out;
}

/** Cita ZIP/DOCX arhivu iz ArrayBuffera; vraca pojedine dijelove kao bajtove ili tekst. */
export class ZipReader {
  view: DataView;
  bytes: Uint8Array;
  entries: Map<string, ZipEntry>;
  maxBytes: number;
  // Agregatni cross-entry cap: zbroj SVIH dekomprimiranih bajtova ove arhive ne smije
  // premasiti 2x per-entry budzet. Legitimna analiza cita document.xml (dominira) + stilove,
  // temu, fusnote, rels i zaglavlja, ukupno daleko ispod 2x; bomba od stotina zapisa pada
  // s teoretskih N x maxBytes na 2x. Ponovljena citanja istog zapisa dvostruko se broje
  // (prihvatljivo uz 2x zazor; partPageCache u analyzeDocx ionako sprjecava ponavljanja).
  usedBytes = 0;
  aggregateMax: number;

  constructor(buffer: ArrayBuffer, opts: { maxDecompressedBytes?: number } = {}) {
    this.view = new DataView(buffer);
    this.bytes = new Uint8Array(buffer);
    this.entries = new Map();
    this.maxBytes = opts.maxDecompressedBytes ?? MAX_DECOMPRESSED_BYTES;
    this.aggregateMax = this.maxBytes * 2;
    this.parse();
  }

  parse() {
    let eocd = -1;
    for (let i = this.bytes.length - 22; i >= Math.max(0, this.bytes.length - 65557); i--) {
      if (this.view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error(cfbMessage(this.bytes) ?? 'Datoteka nije valjana ZIP/DOCX arhiva.');
    const count = this.view.getUint16(eocd + 10, true), offset = this.view.getUint32(eocd + 16, true);
    if (count > MAX_ZIP_ENTRIES) {
      throw new ZipLimitError(
        `DOCX arhiva sadrži previše zapisa i premašuje sigurnosnu granicu (${MAX_ZIP_ENTRIES} zapisa). Datoteka je odbijena.`,
      );
    }
    let p = offset;
    for (let i = 0; i < count; i++) {
      if (this.view.getUint32(p, true) !== 0x02014b50) break;
      const method = this.view.getUint16(p + 10, true), comp = this.view.getUint32(p + 20, true), uncomp = this.view.getUint32(p + 24, true), nameLen = this.view.getUint16(p + 28, true), extraLen = this.view.getUint16(p + 30, true), commentLen = this.view.getUint16(p + 32, true), local = this.view.getUint32(p + 42, true);
      const name = new TextDecoder().decode(this.bytes.slice(p + 46, p + 46 + nameLen));
      this.entries.set(name, { name, method, comp, uncomp, local });
      p += 46 + nameLen + extraLen + commentLen;
    }
  }

  names(): string[] { return [...this.entries.keys()]; }

  /**
   * Zbroj DEKLARIRANIH dekomprimiranih velicina svih zapisa, iz central directoryja.
   *
   * Jeftino (bez ijedne dekompresije) i dostupno odmah nakon `parse()`. Sluzi `docxCapability`
   * da JOS PRIJE analize zna hoce li popravak moci progutati paket, umjesto da korisnik to sazna
   * tek nakon privole i slanja na server. Deklarirana velicina moze lagati (bomba deklarira malo),
   * ali za ovu namjenu je dovoljna: streaming capovi u `data()` i zip-codecu hvataju lazljivca.
   */
  declaredUncompressedTotal(): number {
    let total = 0;
    for (const e of this.entries.values()) total += e.uncomp;
    return total;
  }

  /** Broj zapisa u arhivi (nakon `parse()`). */
  entryCount(): number { return this.entries.size; }

  async data(name: string): Promise<Uint8Array | null> {
    const e = this.entries.get(name);
    if (!e) return null;
    const p = e.local;
    if (this.view.getUint32(p, true) !== 0x04034b50) throw new Error('Oštećen lokalni zapis u DOCX datoteci.');
    // Efektivni cap za OVAJ zapis: per-entry granica, dodatno stegnuta preostalim agregatnim
    // budzetom (2x per-entry preko cijele arhive), da zbroj mnogo "urednih" zapisa ne moze
    // napuhati memoriju iako je svaki pojedinacno ispod granice.
    const cap = Math.min(this.maxBytes, this.aggregateMax - this.usedBytes);
    // Jeftin pred-filtar: deklarirana nekomprimirana velicina iznad granice = odbij odmah.
    // Lazljivu bombu (mali uncomp, golem stvarni izlaz) hvata streaming cap ispod.
    if (e.uncomp > cap) {
      throw new ZipLimitError(
        `Deklarirana velicina zapisa premasuje sigurnosnu granicu (${Math.round(cap / 1024 / 1024)} MB). Datoteka je odbijena kao moguca dekompresijska bomba.`,
      );
    }
    const nameLen = this.view.getUint16(p + 26, true), extraLen = this.view.getUint16(p + 28, true), start = p + 30 + nameLen + extraLen, compressed = this.bytes.slice(start, start + e.comp);
    if (e.method === 0) {
      if (compressed.byteLength > cap) throw new ZipLimitError('Zapis premasuje sigurnosnu granicu.');
      this.usedBytes += compressed.byteLength;
      return compressed;
    }
    if (e.method === 8) {
      const DS = getDecompressionStream();
      if (!DS) throw new Error('Ovaj preglednik ne podržava lokalno raspakiravanje DOCX datoteka. Otvori aplikaciju u novijem Chromeu, Edgeu ili Firefoxu.');
      let ds;
      try { ds = new DS('deflate-raw'); } catch (err) { throw new Error('Preglednik ne podržava deflate-raw raspakiravanje. Upotrijebi noviji Chrome ili Edge.'); }
      const out = await inflateWithCap(compressed, cap, ds);
      this.usedBytes += out.byteLength;
      return out;
    }
    throw new Error(`Nepodržana ZIP kompresija (${e.method}).`);
  }

  async text(name: string): Promise<string> {
    const d = await this.data(name);
    return d ? new TextDecoder('utf-8').decode(d) : '';
  }
}

/** Tocna poruka xmldoma 0.9.12 (lib/sax.js) za znak U+FFFD; usporeduje se cijela, ne podniz. */
const XMLDOM_REPLACEMENT_CHAR_WARNING = 'Unicode replacement character detected, source encoding issues?';
/** Sticky (`y`): provjerava se od pozicije iza `&` nad cijelim tekstom, bez rezanja (duge numericke reference). */
const REFERENCE_AFTER_AMPERSAND = /(?:amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);/y;

/**
 * Ima li XML goli `&` izvan CDATA, komentara i processing instructiona (u njima je `&` dopusten),
 * ili nezatvoren takav blok. Jedan prolaz s `indexOf` od trenutne pozicije: vrijeme je linearno
 * i za ulaz od tisuca nezatvorenih `<!--` (Codex runda 2; regex s lijenim `[\s\S]*?` bio je
 * kvadratan). Bez DTD-a (odbijen ranije) `&` smije zapoceti samo predefiniranu ili numericku
 * referencu.
 */
export function hasBareAmpersand(s: string): boolean {
  const blocks: [string, string][] = [['<!--', '-->'], ['<![CDATA[', ']]>'], ['<?', '?>']];
  const marks = /[<&]/g;
  for (let m = marks.exec(s); m; m = marks.exec(s)) {
    const at = m.index;
    if (s[at] === '&') {
      REFERENCE_AFTER_AMPERSAND.lastIndex = at + 1;
      if (!REFERENCE_AFTER_AMPERSAND.test(s)) return true;
      continue;
    }
    const block = blocks.find(([open]) => s.startsWith(open, at));
    if (!block) continue;
    const end = s.indexOf(block[1], at + block[0].length);
    if (end === -1) return true; // nezatvoren blok nije well-formed XML
    marks.lastIndex = end + block[1].length;
  }
  return false;
}

/**
 * Odbacuje li xmldom dijagnostika dokument (audit 22. 9., nalaz #14; Codex pregled #168, #14a).
 * `error` i `fatalError` uvijek znace da XML nije well-formed. `warning` u xmldomu 0.9 pokriva
 * neispravne oblike atributa (bez navodnika, bez razmaka, bez vrijednosti), ali i JEDNU pojavu
 * koja je valjan XML: znak U+FFFD, koji XML 1.0 dopusta i koji u tekst lako udje kopiranjem.
 * Zato se samo ta poruka propusta; test s doslovnim U+FFFD pada ako xmldom promijeni tekst poruke.
 */
export function xmlDiagnosticRejects(level: string, message: unknown): boolean {
  if (level === 'error' || level === 'fatalError') return true;
  if (level === 'warning') return String(message ?? '') !== XMLDOM_REPLACEMENT_CHAR_WARNING;
  return false;
}

/** Parsiraj XML string u dokument; baci gresku ako ima parsererror cvor.
 *  Odbija dokumente s DTD-om (`<!DOCTYPE`): preglednicki DOMParser ne siri vanjske entitete,
 *  ali interni ugnijezdeni entiteti (billion laughs) su nepotreban rizik u .docx dijelovima
 *  koje Word nikad ne pise, pa ih odbacujemo prije parsiranja (defense-in-depth). */
export function parseXml(s: string, label = 'XML'): Document {
  if (/<!DOCTYPE/i.test(s)) throw new Error(`${label} sadrži DTD deklaraciju i odbijen je iz sigurnosnih razloga.`);
  const unreadable = () => new Error(`${label} nije moguće pročitati.`);
  // xmldom goli `&` iza kojeg slijedi razmak ili kraj teksta (`x & y`, `a&`) prihvaca BEZ ikakve
  // dijagnostike, pa ga `onError` ne vidi (koordinator lekta-32 na #168).
  if (hasBareAmpersand(s)) throw unreadable();
  // @xmldom/xmldom (worker i testovi) greske razine `error` i `warning` (goli `&` ili `<` u tekstu,
  // nepoznati entitet, atribut bez navodnika) samo ispise i vrati djelomican DOM, pa se osteceni
  // dokument tiho bodovao (audit 22. 9., nalaz #14). `onError` svaku dijagnostiku pretvara u
  // gresku; preglednikov DOMParser argument ignorira i takav ulaz ionako vraca kao parsererror.
  // Poruka nosi samo oznaku dijela: xmldomova poruka moze citirati imena i sadrzaj dokumenta.
  let diagnosed = false;
  let x: Document;
  try {
    const Parser = DOMParser as unknown as new (options?: { onError?: (level: string, message: unknown) => void }) => DOMParser;
    x = new Parser({ onError: (level, message) => { if (xmlDiagnosticRejects(level, message)) diagnosed = true; } }).parseFromString(s, 'application/xml');
  } catch {
    throw unreadable();
  }
  if (diagnosed || first(x as any, 'parsererror')) throw unreadable();
  return x;
}

/**
 * Efektivno skrivanje runa po OOXML pravilu za toggle svojstva (ECMA-376 dio 1, 17.7.3; Codex
 * pregled #168, #17a). `readRPr` samo cita `w:vanish` na jednoj razini; `merge` bi zadnju razinu
 * uzeo kao istinu, sto je krivo za stilove:
 *  - izravno oblikovanje na runu je APSOLUTNO (`<w:vanish/>` skriva, `w:val="0"` otkriva);
 *  - inace svaka razina stila koja ukljucuje `vanish` PREOKRECE stanje: stil odlomka i znakovni
 *    stil s `vanish` zajedno daju VIDLJIV tekst, jedan od njih skriven;
 *  - `docDefaults` daje polaziste. `vanish w:val="0"` u stilu ne preokrece nista.
 * Unutar jednog stila `parseStyles` vec preokrece po svakoj razini `basedOn` lanca, pa ovdje
 * `paragraphStyle.hidden` i `runStyle.hidden` nose rezultat cijelog lanca.
 */
export function effectiveHidden(levels: { defaults?: any; paragraphStyle?: any; runStyle?: any; direct?: any }): boolean {
  if (levels.direct && typeof levels.direct.hidden === 'boolean') return levels.direct.hidden;
  let hidden = levels.defaults?.hidden === true;
  if (levels.paragraphStyle?.hidden === true) hidden = !hidden;
  if (levels.runStyle?.hidden === true) hidden = !hidden;
  return hidden;
}

/** Procitaj run (znakovna) svojstva: font, velicina, bold, italic. */
export function readRPr(rPr: any): any {
  if (!rPr) return {};
  const out: any = {}, fonts = direct(rPr, 'w:rFonts'), sz = direct(rPr, 'w:sz'), b = direct(rPr, 'w:b'), i = direct(rPr, 'w:i');
  // LATINICU ODREDJUJU SAMO w:ascii I w:hAnsi.
  //
  // `w:rFonts` nosi cetiri nezavisna atributa, svaki za svoje pismo: `w:ascii`/`w:hAnsi` za
  // latinicu, `w:eastAsia` za istocnoazijska pisma, `w:cs` za slozena (arapsko, hebrejsko) i to
  // samo za runove koji su takvi. Lanac je do 2026-09-03 zavrsavao s `|| w:cs`, pa je run koji ima
  // SAMO `w:cs` dobivao taj font kao font tijela rada. Word u istom slucaju latinicu iscrtava
  // fontom iz stila, jer `w:cs` na latinicni tekst ne utjece.
  //
  // IZMJERENO na stvarnom radu (`local-04-zavrsni`): 57% teksta nosi tocno
  // `<w:rFonts w:eastAsia="Book Antiqua" w:cs="Book Antiqua"/>`. Nakon popravka fonta Word taj
  // dokument iscrtava kao 100% Times New Roman (COM, `Range.Font.Name`), a analiza je javljala
  // `fail` uz "Book Antiqua (57%)". Besplatna provjera je time obarala rad koji pravilo POSTUJE, a
  // popravak je tu os prikazivao kao automatski nerijesenu iako je vec bila rijesena.
  // Pogodjeno 6 od 38 stvarnih radova; 0 od 19 golden fixtura ima takav run.
  const font = attr(fonts, 'w:ascii') || attr(fonts, 'w:hAnsi');
  if (font) out.font = font;
  // Dokument u zadanoj Wordovoj temi (npr. Calibri) nema eksplicitni w:ascii, samo
  // w:asciiTheme (minorHAnsi/majorHAnsi). Zapamti temu da je analyzeDocx razrijesi iz
  // theme1.xml; bez toga font ostaje null i provjera fonta lazno prolazi. Vidi AUD-04.
  // `w:cstheme` je iz istog razloga izostavljen kao i `w:cs`: on imenuje temu SLOZENIH pisama
  // (`minorBidi`), pa bi na latinicnom tekstu bio ista pogresna atribucija.
  else { const ft = attr(fonts, 'w:asciiTheme') || attr(fonts, 'w:hAnsiTheme'); if (ft) out.fontTheme = ft; }
  if (sz && attr(sz, 'w:val') != null) out.size = Number(attr(sz, 'w:val')) / 2;
  if (b) out.bold = !['0', 'false', 'off'].includes(String(attr(b, 'w:val') || '1').toLowerCase());
  if (i) out.italic = !['0', 'false', 'off'].includes(String(attr(i, 'w:val') || '1').toLowerCase());
  // Znakovni stilovi za vjeran prikaz (faksimil): podcrtavanje, verzal (w:caps), kapitalke,
  // precrtano, boja. Toggle svojstva slijede istu logiku kao b/i (prisutnost = ukljuceno, val 0/off
  // = iskljuceno). Aditivno: analiza (font/velicina/prored) ih ne cita, samo preview ih propusta.
  const u = direct(rPr, 'w:u'), caps = direct(rPr, 'w:caps'), smallCaps = direct(rPr, 'w:smallCaps'), strike = direct(rPr, 'w:strike'), color = direct(rPr, 'w:color'), vertAlign = direct(rPr, 'w:vertAlign');
  const toggle = (el: any) => !['0', 'false', 'off'].includes(String(attr(el, 'w:val') || '1').toLowerCase());
  if (u && String(attr(u, 'w:val') || 'single').toLowerCase() !== 'none') out.underline = true;
  if (caps) out.caps = toggle(caps);
  if (smallCaps) out.smallCaps = toggle(smallCaps);
  if (strike) out.strike = toggle(strike);
  if (color) { const cv = attr(color, 'w:val'); if (cv && String(cv).toLowerCase() !== 'auto') out.color = '#' + cv; }
  // Skriveni tekst (w:vanish) Word ne prikazuje ni ne ispisuje, pa ne smije odlucivati o fontu
  // i velicini rada (audit 22. 9., nalaz #17). Toggle kao b/i; kroz merge lanac vrijedi i iz stila.
  // `w:specVanish` skriva samo oznaku odlomka, a `w:webHidden` samo web prikaz: nisu skriveni tekst.
  const vanish = direct(rPr, 'w:vanish');
  if (vanish) out.hidden = toggle(vanish);
  if (vertAlign) {
    const value = String(attr(vertAlign, 'w:val') || '').toLowerCase();
    if (value === 'superscript' || value === 'subscript') out.vertAlign = value;
  }
  return out;
}

/** Procitaj paragraph svojstva: prored, poravnanje, outline razina, stil, numeriranje. */
export function readPPr(pPr: any): any {
  if (!pPr) return {};
  const sp = direct(pPr, 'w:spacing'), jc = direct(pPr, 'w:jc'), ol = direct(pPr, 'w:outlineLvl'), ps = direct(pPr, 'w:pStyle'), numPr = direct(pPr, 'w:numPr');
  let line = null;
  // Samo lineRule='auto' kodira prored kao visekratnik (240-tine). 'exact'/'atLeast' su
  // apsolutne tocke (20-tine) i NISU usporedivi s profilnim omjerom (npr. 1.5), pa ih
  // ostavljamo null (prored "nije pouzdano ocitljiv") umjesto laznog pada. Vidi AUD-01.
  if (sp && attr(sp, 'w:line')) { const v = Number(attr(sp, 'w:line')), rule = attr(sp, 'w:lineRule') || 'auto'; if (rule === 'auto') line = v / 240; }
  // Prekidaci ulaze samo kad su zapisani, da izostanak ne ponisti vrijednost iz stila.
  const flags: { pageBreakBefore?: boolean; numbered?: boolean } = {};
  const pbb = direct(pPr, 'w:pageBreakBefore');
  if (pbb) flags.pageBreakBefore = !/^(?:0|false|off)$/.test(attr(pbb, 'w:val') ?? '');
  const ownNumId = numPr ? attr(direct(numPr, 'w:numId'), 'w:val') : null; // samo `w:ilvl` nije numeracija
  if (ownNumId) flags.numbered = ownNumId !== '0';
  return { ...flags, styleId: attr(ps, 'w:val') || null, line, lineRule: attr(sp, 'w:lineRule') || null, before: sp && attr(sp, 'w:before') ? Number(attr(sp, 'w:before')) / 20 : null, after: sp && attr(sp, 'w:after') ? Number(attr(sp, 'w:after')) / 20 : null, align: attr(jc, 'w:val') || null, outline: ol ? Number(attr(ol, 'w:val')) : null, num: !!numPr, numId: numPr ? (attr(direct(numPr, 'w:numId'), 'w:val') || null) : null, numIlvl: numPr && attr(direct(numPr, 'w:ilvl'), 'w:val') != null ? Number(attr(direct(numPr, 'w:ilvl'), 'w:val')) : null };
}

/** Spoji vise objekata preskacuci falsy (kaskada stilova). */
export function merge(...objs: any[]): any { return Object.assign({}, ...objs.filter(Boolean)); }

interface ParagraphProperties {
  pageBreakBefore?: boolean;
  numbered?: boolean;
  line?: number | null;
  lineRule?: string | null;
  align?: string | null;
  before?: number | null;
  after?: number | null;
  outline?: number | null;
  num?: boolean;
  numId?: string | null;
  numIlvl?: number | null;
}

/**
 * readPPr vraća null i za odsutno svojstvo i za prored izražen u točkama.
 * Prvo nasljeđuje vrijednost, drugo izričito poništava omjer roditelja.
 * Isti redoslijed vrijedi za basedOn, zadane postavke i izravno oblikovanje.
 */
export function mergeParagraphProperties(...layers: ParagraphProperties[]): ParagraphProperties {
  const result: ParagraphProperties = Object.assign({}, ...layers);
  for (const layer of layers) {
    if (layer.align != null) result.align = layer.align;
    // Razmaci se nasljeđuju neovisno, a izričita nula poništava razmak roditelja.
    if (layer.before != null) result.before = layer.before;
    if (layer.after != null) result.after = layer.after;
    if (layer.line != null || layer.lineRule === 'exact' || layer.lineRule === 'atLeast') {
      result.line = layer.line ?? null;
      result.lineRule = layer.lineRule ?? 'auto';
    }
  }
  return result;
}

/** Izgradi rjesavac kaskade stilova iz styles.xml. */
export function parseStyles(xml: any): any {
  const styles = new Map<string, any>();
  let defaultR: any = {}, defaultP: any = {}, defaultParagraphStyleId: string | null = null;
  const dd = first(xml, 'w:docDefaults');
  if (dd) { defaultR = readRPr(first(first(dd, 'w:rPrDefault'), 'w:rPr')); defaultP = readPPr(first(first(dd, 'w:pPrDefault'), 'w:pPr')); }
  for (const s of els(xml, 'w:style')) {
    const id = attr(s, 'w:styleId');
    if (!id) continue;
    const styleType = attr(s, 'w:type') || '';
    if (styleType === 'paragraph' && /^(?:1|true|on)$/i.test(attr(s, 'w:default') || '')) defaultParagraphStyleId = id;
    styles.set(id, { id, name: attr(direct(s, 'w:name'), 'w:val') || id, basedOn: attr(direct(s, 'w:basedOn'), 'w:val') || null, type: attr(s, 'w:type') || '', r: readRPr(direct(s, 'w:rPr')), p: readPPr(direct(s, 'w:pPr')) });
  }
  /**
   * FALLBACK PO IMENU kad nijedan stil nema uključenu zastavicu `w:default`.
   *
   * Do 2026-09-01 je zadani paragraf stil bio ISKLJUCIVO onaj sa zastavicom. Dokument bez nje je
   * time za analizu ostajao bez ijednog nasljedivog paragraf stila, pa su odlomci bez `w:pStyle`
   * dobivali `align`, `line`, `before` i `after` = null. Poravnanje takvih odlomaka zavrsavalo je u
   * kanti `'default'`, koja nikad nije `both`, pa `format.justify.body` nije mogao proci NI NAKON
   * ispravnog popravka.
   *
   * Presudio je Word, ne citanje sheme: u popravljenom `fpzg-novinarstvo-bibliografija` (stil
   * `Normal` doveden na `w:jc="both"`, odlomci bez vlastitog `w:jc`) `Paragraph.Alignment` za
   * odlomke 19, 20 i 21 vraca wdAlignParagraphJustify. Word dakle `Normal` PRIMJENJUJE i bez
   * zastavice; stroga izvedba je bila nasa, ne njegova.
   *
   * Nije rijec o rubnom slucaju nase fixture: zastavice nema 14 od 19 commitanih fixtura, medju
   * njima STVARNI LibreOffice izlaz (`lo-fpzg-zavrsni-*`) i `mef-doktorski-disertacija`.
   *
   * Isti fallback popravak ima odavno (`resolveDefaultParagraphStyleId` u `src/repair/xml-patch.ts`,
   * `DEFAULT_PARAGRAPH_NAME_RE`), pa je analiza dosad citala drugi stil od onoga koji popravak pise.
   */
  if (!defaultParagraphStyleId) {
    for (const [id, s] of styles) {
      if (s.type !== 'paragraph') continue;
      if (/^\s*(?:normal|standard|standardno)\s*$/i.test(id) || /^\s*(?:normal|standard|standardno)\s*$/i.test(s.name)) {
        defaultParagraphStyleId = id;
        break;
      }
    }
  }

  const cache = new Map<string, any>();
  function resolve(id: string | null, seen = new Set<string>()): any {
    if (!id || !styles.has(id)) return { r: {}, p: {}, name: id || '' };
    if (cache.has(id)) return cache.get(id);
    if (seen.has(id)) return { r: {}, p: {}, name: id };
    seen.add(id);
    const s = styles.get(id), b = resolve(s.basedOn, seen), o = { r: merge(b.r, s.r), p: mergeParagraphProperties(b.p, s.p), name: s.name, id };
    // Naziv i tematska oznaka su dva zapisa istog fonta. Sačuvaj samo jači
    // zapis prije nego što analiza razriješi temu iz word/theme/theme1.xml.
    if (s.r.fontTheme) delete o.r.font;
    if (s.r.font) delete o.r.fontTheme;
    // `w:vanish` je toggle: svaka razina `basedOn` lanca koja ga ukljucuje preokrece stanje, pa dva
    // ukljucena vanish-a u lancu daju vidljiv tekst (Codex runda 2, #17a). `merge` bi uzeo zadnji.
    o.r.hidden = (b.r.hidden === true) !== (s.r.hidden === true);
    cache.set(id, o);
    return o;
  }
  return { styles, resolve, defaultR, defaultP, defaultParagraphStyleId };
}

/**
 * Razrijesi sheme numeriranja iz word/numbering.xml: `numId` -> format po razini (`w:ilvl`).
 *
 * Postoji zbog provjere dubine decimalnog numeriranja. Kad naslove numerira Word, broj koji se
 * ispisuje NIJE u tekstu odlomka, pa se dubina moze doznati samo iz `w:ilvl`. Sama `ilvl` nije
 * dovoljna: duboko NABRAJANJE (bullet) nije decimalno numeriranje i ne smije se kazniti, pa treba
 * i `w:numFmt` te razine.
 *
 * `w:num` pokazuje na `w:abstractNum` preko `w:abstractNumId`; format je na `w:lvl` po `w:ilvl`.
 * Vraca null kad dijela nema ili je neispravan, pa se ponasanje vraca na "samo tekstualna dubina".
 */
export function parseNumbering(xmlText: string | null | undefined): { rootStart: (numId:string|null)=>number|undefined; fmtFor: (numId: string | null, ilvl: number) => string | null } | null {
  if (!xmlText) return null;
  let xml: any;
  try { xml = parseXml(xmlText, 'Word numeriranje'); } catch { return null; }
  const abstractFmt = new Map<string, Map<number, string>>();
  for (const an of els(xml, 'w:abstractNum')) {
    const id = attr(an, 'w:abstractNumId');
    if (!id) continue;
    const byLvl = new Map<number, string>();
    for (const lvl of els(an, 'w:lvl')) {
      const ilvl = Number(attr(lvl, 'w:ilvl'));
      const fmt = attr(direct(lvl, 'w:numFmt'), 'w:val');
      if (Number.isFinite(ilvl) && fmt) byLvl.set(ilvl, String(fmt).toLowerCase());
    }
    abstractFmt.set(id, byLvl);
  }
  const starts = new Map<string,number>();
  const numToAbstract = new Map<string, string>();
  for (const n of els(xml, 'w:num')) {
    const id = attr(n, 'w:numId'), a = attr(direct(n, 'w:abstractNumId'), 'w:val');
    if (id && a) numToAbstract.set(id, a);
    for(const override of els(n,'w:lvlOverride')) {
      if(attr(override,'w:ilvl')!=='0') continue;
      const raw=attr(direct(override,'w:startOverride'),'w:val');
      if(id && raw && /^\d+$/.test(raw)) starts.set(id,Number(raw));
    }
  }
  if (!abstractFmt.size && !numToAbstract.size) return null;
  return {
    rootStart(numId) { return starts.get(String(numId)); },
    fmtFor(numId, ilvl) {
      if (numId == null) return null;
      const a = numToAbstract.get(String(numId));
      if (a == null) return null;
      return abstractFmt.get(a)?.get(ilvl) ?? null;
    },
  };
}

/** Razrijesi tema-fontove iz word/theme/theme1.xml: minor (tijelo) i major (naslovi) latin
 *  typeface. asciiTheme='minorHAnsi' -> minor; 'majorHAnsi' -> major. Vraca null ako teme nema
 *  ili je neispravna, pa se ponasanje vraca na "font nije eksplicitan". */
export function parseThemeFonts(xmlText: string | null | undefined): { minor: string | null; major: string | null } | null {
  if (!xmlText) return null;
  let x: any;
  try { x = parseXml(xmlText, 'Word tema'); } catch { return null; }
  const scheme = first(x, 'a:fontScheme');
  if (!scheme) return null;
  const latin = (node: any) => { const f = node ? first(node, 'a:latin') : null; return f ? (attr(f, 'typeface') || null) : null; };
  return { minor: latin(first(scheme, 'a:minorFont')), major: latin(first(scheme, 'a:majorFont')) };
}

/** Izvuci tekst odlomka (tabovi, prijelomi, nbsp). */
/**
 * Pripada li cvor BAS ovom odlomku, a ne nekom ugnjezdenom unutar njega.
 *
 * Odlomci se mogu ugnjezditi: tekstualni okvir je `w:p > w:r > w:pict > ... > w:txbxContent > w:p`,
 * dakle unutarnji `w:p` je POTOMAK vanjskog. Buduci da `els` i `getElementsByTagName` vracaju sve
 * potomke, tekst okvira je do 2026-08-21 ulazio i u vlastiti odlomak i u tekst nadredjenog, pa se
 * brojao dvaput (izmjereno: 10 rijeci u okviru dalo je +20). Isto za runove, pa je okvirni font
 * dobivao dvostruku tezinu u modeWeighted.
 *
 * Pravilo je namjerno opce ("najblizi `w:p` predak"), a ne popis okvirnih tagova: pokriva i VML
 * (`w:pict`) i DrawingML (`wps:txbx`) i svako budu ugnjezdenje, bez odrzavanja popisa.
 */
export function ownsNode(p: any, node: any, tag = 'w:p'): boolean {
  const local = tag.split(':').pop();
  for (let a = node?.parentNode; a; a = a.parentNode) {
    if (a === p) return true;
    if (a.nodeName === tag || a.localName === local) return false;
  }
  return false;
}

/**
 * Je li cvor u granici `mc:Fallback` koju citatelj NE bi prikazao?
 *
 * Word od 2010. okvire pise kao `mc:AlternateContent` s dvije reprezentacije ISTOG sadrzaja:
 * `mc:Choice Requires="wps"` (DrawingML) i `mc:Fallback` (VML). Citatelj prikazuje tocno jednu,
 * ovisno o tome podrzava li trazeni namespace; obje nikad nisu na ekranu istovremeno.
 *
 * Do 2026-08-21 su se brojale obje (izmjereno: okvir s 10 rijeci dao je +20 rijeci i +3 odlomka
 * umjesto +1). To je CESCI oblik od golog `w:pict`, jer ga Word pise po zadanom.
 *
 * Fallback se potiskuje SAMO kad uz njega stvarno stoji `mc:Choice`; kad ga nema, Fallback je
 * jedina reprezentacija i mora se citati.
 */
export function inSuppressedFallback(node: any): boolean {
  for (let a = node?.parentNode; a; a = a.parentNode) {
    if (a.nodeName !== 'mc:Fallback' && a.localName !== 'Fallback') continue;
    const alt = a.parentNode;
    if (!alt) return false;
    for (const sib of alt.childNodes || []) {
      if (sib !== a && (sib.nodeName === 'mc:Choice' || sib.localName === 'Choice')) return true;
    }
    return false;
  }
  return false;
}

/** Odlomci tijela dokumenta: bez potisnute `mc:Fallback` grane. Vidi `inSuppressedFallback`. */
export function bodyParagraphs(root: any): any[] {
  return [...root.getElementsByTagName('w:p')].filter((p: any) => !inSuppressedFallback(p));
}

/** Runovi koji pripadaju BAS ovom odlomku (bez onih iz ugnjezdenih okvira). Vidi `ownsNode`. */
export function ownRuns(p: any): any[] {
  return [...p.getElementsByTagName('w:r')].filter((r: any) => ownsNode(p, r));
}

export function paragraphText(p: any): string {
  let out = '';
  for (const n of p.getElementsByTagName('*')) {
    if (!ownsNode(p, n)) continue;
    if (n.nodeName === 'w:t' || n.localName === 't') out += n.textContent;
    // `w:ptab` je apsolutni tabulator (Word ga pise u zaglavljima i predloscima), `w:cr`
    // prijelom retka unutar runa. Oba su RAZDJELNICI: bez njih se tekst s obje strane slijepi,
    // pa dvije rijeci postaju jedna. Kvari i brojanje i prepoznavanje po tekstu ("Uvod" + w:cr
    // + "u temu" -> "Uvodu temu", pa se dio rada ne prepozna). Popravci su ih poznavali vec
    // prije (src/repair/fixers.ts), analiza nije.
    else if (n.nodeName === 'w:tab' || n.localName === 'tab'
      || n.nodeName === 'w:ptab' || n.localName === 'ptab') out += '\t';
    else if (n.nodeName === 'w:br' || n.localName === 'br'
      || n.nodeName === 'w:cr' || n.localName === 'cr') out += '\n';
  }
  return out.replace(/\u00a0/g, ' ');
}

/** Odredi razinu naslova iz imena stila ili outline razine. */
export function headingLevel(styleName: any, pProps: any): number | null {
  const n = String(styleName || '');
  // [1-9] uz negativni lookahead: "Heading 10" (viseznamenkasti custom stil) se NE cita kao
  // razina 1, nego pada na pouzdaniji outlineLvl. Word ugradjeni naslovi su 1-9.
  let m = n.match(/(?:heading|naslov)\s*([1-9])(?![0-9])/i);
  if (m) return Number(m[1]);
  // OOXML w:outlineLvl val 0-8 su razine 1-9; val 9 znaci "Body Text" (bez outline razine),
  // pa se NE smije tumaciti kao naslov razine 10 (onecistio bi hijerarhiju i broj naslova). AUD-06.
  if (Number.isFinite(pProps.outline) && pProps.outline >= 0 && pProps.outline <= 8) return pProps.outline + 1;
  return null;
}

/** Inspekcija oznaka fusnota (w:footnoteReference) u tijelu dokumenta.
 *  Granicni znakovi (znak prije/poslije markera) racunaju se u O(n) po odlomku: tekst po
 *  runu se predizracuna jednom, "znak prije" iz akumulatora zadnjeg ne-praznog znaka, a
 *  "znak poslije" iz unaprijed izracunatog polja prvog ne-praznog znaka. Prije je svaki
 *  marker re-serijalizirao SVE ostale runove (O(n^2), meta za freeze na dokumentu s mnogo
 *  fusnota u jednom odlomku). Ponasanje je identicno (golden to dokazuje). */
export function inspectFootnoteMarkers(doc: any, styleData: any): any[] {
  const out: any[] = [];
  for (const [pi, p] of els(doc, 'w:p').entries()) {
    const runs = els(p, 'w:r');
    const runText = runs.map((r) => paragraphText(r));
    // firstNonWsFrom[j] = prvi ne-prazni znak u spoju runova j..kraj (ekvivalent ltrim + prvi znak)
    const firstNonWsFrom: string[] = new Array(runs.length + 1);
    firstNonWsFrom[runs.length] = '';
    for (let j = runs.length - 1; j >= 0; j--) {
      const m = runText[j].match(/\S/);
      firstNonWsFrom[j] = m ? m[0] : firstNonWsFrom[j + 1];
    }
    let lastNonWsBefore = ''; // zadnji ne-prazni znak u runovima prije trenutnog (ekvivalent rtrim + zadnji znak)
    for (let i = 0; i < runs.length; i++) {
      const ref = first(runs[i], 'w:footnoteReference');
      if (ref) {
        const id = Number(attr(ref, 'w:id'));
        if (id >= 1) {
          const rPr = direct(runs[i], 'w:rPr'),
            rStyleId = attr(direct(rPr, 'w:rStyle'), 'w:val'),
            rs = styleData.resolve(rStyleId),
            rp = merge(styleData.defaultR, rs.r, readRPr(rPr));
          out.push({ id, paragraph: pi + 1, before: lastNonWsBefore, after: firstNonWsFrom[i + 1], italic: rp.italic === true });
        }
      }
      const trimmed = runText[i].replace(/\s+$/, '');
      if (trimmed) lastNonWsBefore = trimmed.slice(-1);
    }
  }
  return out;
}

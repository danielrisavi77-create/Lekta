/** Zajednicki tipovi, granice i greske uvoza PDF-a. */

/** Stabilni identitet provjere iz `src/scoring/check-id-registry.ts` (clanstvo dokazuje test). */
export type CheckId = string;
export type PdfProducer = 'latex' | 'word' | 'libreoffice' | 'drugo';

export interface PdfImport {
  /** Ulaz analize i verzija za preuzimanje. Ne ide na popravak. */
  docxBytes: Uint8Array;
  producer: PdfProducer;
  /** Provjere koje iz ovog PDF-a nemaju smisla; razlozi su u `nemjerljivo.ts`. */
  unmeasurable: CheckId[];
  /** Kratke recenice za korisnika, na hrvatskom. */
  warnings: string[];
  /** Broj stranica rada, bez omotnice repozitorija. */
  pages: number;
}

export interface PdfUvozOpcije {
  signal?: AbortSignal;
  /** Udio od 0 do 1. */
  onProgress?: (udio: number) => void;
  granice?: Partial<PdfGranice>;
}

export interface PdfGranice {
  stranica: number;
  bajtova: number;
  znakova: number;
  milisekundi: number;
}

/** Doktorat od 260 stranica ima oko 800 000 znakova i traje oko 3 s u Nodeu. */
export const PDF_GRANICE: Readonly<PdfGranice> = {
  stranica: 600,
  bajtova: 60 * 1024 * 1024,
  znakova: 5_000_000,
  milisekundi: 120_000,
};

export type PdfGreskaKod =
  | 'nije-pdf' | 'ostecen' | 'sifriran' | 'skeniran' | 'necitljiv' | 'prevelik'
  | 'previse-stranica' | 'isteklo' | 'prekinuto';

const PORUKE: Record<PdfGreskaKod, string> = {
  'nije-pdf': 'Datoteka nije PDF.',
  ostecen: 'PDF je oštećen i ne može se pročitati. Izvezi ga ponovno iz programa u kojem je rad pisan.',
  sifriran: 'PDF je zaštićen lozinkom. Spremi ga bez lozinke i učitaj ponovno.',
  skeniran: 'PDF nema teksta, vjerojatno je skeniran. Učitaj PDF izvezen izravno iz programa u kojem je rad pisan.',
  necitljiv: 'Tekst u PDF-u nije moguće pročitati jer fontovi nemaju zapisane znakove. Izvezi PDF ponovno, po mogućnosti s ugrađenim fontovima.',
  prevelik: 'PDF je prevelik za provjeru u pregledniku.',
  'previse-stranica': 'PDF ima previše stranica za provjeru u pregledniku.',
  isteklo: 'Čitanje PDF-a traje predugo pa je zaustavljeno.',
  prekinuto: 'Čitanje PDF-a je prekinuto.',
};

export class PdfUvozGreska extends Error {
  readonly kod: PdfGreskaKod;
  constructor(kod: PdfGreskaKod, dodatak = '') {
    super(PORUKE[kod] + (dodatak ? ` ${dodatak}` : ''));
    this.name = 'PdfUvozGreska';
    this.kod = kod;
  }
}

/** Pravokutnik u tockama, y raste prema dolje. */
export interface Okvir { x0: number; y0: number; x1: number; y1: number }
/** Bijela crta na papiru se ne vidi: sluzi prepoznavanju tablice, ali nije njezin rub. */
export interface Crta extends Okvir { bijela?: true }

/** Stranica s manje znakova nosi samo sliku (skeniran prilog), a s vise je velika slika podloga teksta. */
export const NAJVISE_ZNAKOVA_UZ_SLIKU = 40;
export const prekoStranice = (o: Okvir, s: { w: number; h: number }): boolean => o.x1 - o.x0 > 0.85 * s.w && o.y1 - o.y0 > 0.85 * s.h;

/** Jedan znak na stranici; `y` je osnovica. */
export interface Znak {
  c: string;
  x0: number;
  x1: number;
  y: number;
  /** Velicina u PDF tockama (1/72 palca). */
  s: number;
  /** Redni broj fonta u `PdfSirovo.fontovi`. */
  f: number;
  /** Zaglavlje ili podnozje po oznaci u samom PDF-u (Word je pise). */
  art: boolean;
  /** Podebljano crtanjem ruba, bez podebljanog fonta. */
  rub: boolean;
  /** Razina naslova iz strukture oznacenog PDF-a; 0 kad je nema. */
  h: number;
}

/** Slika na stranici. Bez `medij` njezini bajtovi nisu procitani pa ostaje samo mjesto. */
export interface SlikaStranice extends Okvir {
  medij?: number;
  /** Udio slike odrezan slijeva, odozgo, zdesna i odozdo. */
  rez?: [number, number, number, number];
}
export interface PdfMedij { vrsta: 'png' | 'jpeg'; bajtovi: Uint8Array }

export interface SirovaStranica {
  w: number;
  h: number;
  znakovi: Znak[];
  slike: SlikaStranice[];
  /** Vodoravne i okomite crte. */
  crte: Crta[];
  /** Ostali crtezi (grafovi, dijagrami). */
  crtezi: Okvir[];
  /** Znakovi pisani okomito ili ukoso; ne ulaze u tekst. */
  zakrenutih: number;
}

export interface SiroviFont {
  /** Ime bez prefiksa podskupa. */
  ime: string;
  type3: boolean;
  /** Sirine znakova u 1/1000 em, za fontove bez imena. */
  sirine: Map<string, number>;
}

export interface PdfSirovo {
  stranice: SirovaStranica[];
  fontovi: SiroviFont[];
  /** Bajtovi slika na koje pokazuje `SlikaStranice.medij`. */
  mediji?: PdfMedij[];
  /** Producer i Creator iz metapodataka. */
  opisPrograma: string;
  /** Udio znakova bez citljivog zapisa. */
  bezZapisa: number;
  /** Udio nevidljivih znakova (tekst iz prepoznavanja iznad skena). */
  nevidljivih: number;
}

/** Rijec na stranici. `spojena` znaci da ispred nje nema razmaka. */
export interface Rijec {
  t: string;
  x0: number;
  x1: number;
  y: number;
  s: number;
  f: number;
  rub: boolean;
  spojena: boolean;
  indeks: boolean;
  /** Sirina prvog znaka. */
  prvi: number;
}

export interface Redak {
  r: Rijec[];
  t: string;
  x0: number;
  x1: number;
  y: number;
  /** Prevladavajuca velicina, vec zaokruzena na velicinu koju je autor zadao. */
  s: number;
  f: number;
  bold: boolean;
  art: boolean;
  h: number;
}

/** Celija su njezini retci; spojena celija drzi ih u gornjem lijevom polju, a ostala njezina polja su prazna. */
export type Celija = Redak[];
export interface SpojCelija { r: number; c: number; sirina: number; visina: number }
/** Rubovi celije kao zbroj; crta izmedju dviju celija dovoljna je na jednoj od njih. */
export const RUB = { gore: 1, lijevo: 2, dolje: 4, desno: 8 } as const;
export interface PdfTablica { okvir: Okvir; stupci: number[]; redovi: Celija[][]; spojevi: SpojCelija[];
  /** Crte koje PDF stvarno ima, po redu i stupcu (`RUB`). */
  rubovi: number[][];
  /** Broj redaka zaglavlja koji se ponavlja na svakoj stranici. */
  zaglavlje?: number;
}

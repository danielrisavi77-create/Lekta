/**
 * JEDAN izvor gornjih granica dokumenta za CIJELI put: intake -> analiza -> popravak.
 *
 * Zasto postoji: granice su prije bile razasute i MEDJUSOBNO NEUSKLADJENE, pa je dokument
 * mogao proci analizu i onda biti odbijen na popravku:
 *  - analiza je na desktopu primala do 50 MB (`uploadCapBytes`),
 *  - klijent i Edge funkcija za popravak odbijaju sve preko 20 MB
 *    (`REPAIR_MAX_UPLOAD_BYTES`, `REPAIR_MAX_DOCX_BYTES`).
 * Obecati analizu pa odbiti popravak nakon privole je losa granica proizvoda, cak i kad je
 * svaka pojedina brojka tehnicki opravdana. Zato je gornja granica sada zajednicka.
 *
 * Vrijednost je 20 MB jer je popravak uze grlo: radi na Edge funkciji (256 MB) i zip-codec
 * drzi 64 MB ukupno dekomprimirano uz tranzijentni 2x concat peak.
 */
const MB = 1024 * 1024;

/** Najveci .docx koji se prima na BILO KOJEM koraku (analiza i popravak dijele ovu granicu). */
export const DOCX_MAX_UPLOAD_BYTES = 20 * MB;

/**
 * Gornja granica uploada PRILAGODJENA UREDJAJU (BL-P0-05-7: OOM na slabom mobitelu).
 *
 * Zivi ovdje, uz zajednicku tvrdu granicu, a ne u `src/analysis/memory-budget.ts`, jer je
 * potrebna vec na INTAKEU: minimalni ulazni put mora znati odbiti prevelik dokument bez
 * povlacenja cijelog analitickog grafa (`src/analysis/**`) u pocetni bundle.
 * `src/analysis/memory-budget.ts` ju re-exporta, pa postojeci pozivatelji ostaju netaknuti.
 *
 * Granice:
 *  - vrlo slab uredaj (deviceMemory <= 2 GB): 12 MB,
 *  - mobilni (coarse pointer ILI deviceMemory <= 4 GB): 20 MB,
 *  - ostalo (desktop): DOCX_MAX_UPLOAD_BYTES.
 * deviceMemory je gruba, zaokruzena vrijednost (ili nedostupna); coarsePointer hvata dodir.
 * Obje vrijednosti citaju pozivatelji (navigator.deviceMemory, matchMedia('(pointer:coarse)'))
 * i prosljedjuju ih ovamo, pa je funkcija cista i jedinicno testabilna.
 *
 * Desktop granica je spustena s 50 MB na zajednicki DOCX_MAX_UPLOAD_BYTES: analiza vise ne smije
 * primiti dokument koji popravak zatim odbija. Rad od 21-50 MB se time vise ne analizira, sto je
 * namjerno: bolje odbiti odmah nego nakon privole.
 *
 * MOBILNA GRANA SE NE KRATI u `return sharedCapBytes`, iako su te dvije vrijednosti DANAS
 * jednake (obje 20 MB). Kracenje bi tiho vezalo mobilnu granicu za zajednicku: podizanje
 * `DOCX_MAX_UPLOAD_BYTES` na 30 MB dalo bi mobitelu 30 MB, sto je upravo OOM koji ovaj proracun
 * sprjecava.
 *
 * ZAJEDNICKA GRANICA JE PARAMETAR, i to je jedini razlog zasto ovaj potpis postoji.
 *
 * Dok je bila zakucana na `DOCX_MAX_UPLOAD_BYTES`, brisanje mobilne grane bilo je NEVIDLJIVO:
 * adversarijalni prolaz 2026-08-31 je skratio funkciju i svih 11 testova ovog proracuna, plus
 * intake-gate i gate-mutations, ostalo je zeleno (69 prolaza). Odluka da se grana zadrzi bila je
 * time proza, ne gard. S parametrom se ista tablica moze provrtjeti uz PODIGNUTU zajednicku
 * granicu, gdje se skraceni oblik razilazi i test pocrveni (tests/memory-budget.test.ts).
 *
 * Zivi kod NE poziva ovu funkciju izravno nego `uploadCapBytes` ispod, koja uvijek prosljedjuje
 * pravu, zajednicku granicu.
 */
export function uploadCapBytesForSharedCap(
  sharedCapBytes: number,
  opts: { deviceMemory?: number | null; coarsePointer?: boolean } = {},
): number {
  const dm = typeof opts.deviceMemory === 'number' && opts.deviceMemory > 0 ? opts.deviceMemory : null;
  if (dm !== null && dm <= 2) return 12 * MB;
  if (opts.coarsePointer || (dm !== null && dm <= 4)) return 20 * MB;
  return sharedCapBytes;
}

/** Granica uploada za ovaj uredaj, uz STVARNU zajednicku granicu. Ovo zove aplikacija. */
export function uploadCapBytes(opts: { deviceMemory?: number | null; coarsePointer?: boolean } = {}): number {
  return uploadCapBytesForSharedCap(DOCX_MAX_UPLOAD_BYTES, opts);
}

/** Najveci ukupan dekomprimirani sadrzaj paketa (zip-bomba guard u zip-codecu). */
export const DOCX_MAX_TOTAL_DECOMPRESSED_BYTES = 64 * MB;

/**
 * Najveci broj zapisa u paketu.
 *
 * Prije je CHECK imao 512 a REPAIR 4096, dakle granica je bila neuskladjena i u OBRNUTOM
 * smjeru: analiza je odbijala paket koji bi popravak primio. Poravnato je na STROZU (512)
 * jer je ta brojka obrazlozena u src/docx/parser.ts: realan .docx ima 10-40 zapisa, doktorat
 * prepun slika 200-300, a napadacki zip deklarira do 65535 da napuse central-directory obradu.
 * Popustiti CHECK na 4096 znacilo bi oslabiti postojecu obranu radi kozmeticke simetrije.
 */
export const DOCX_MAX_ZIP_ENTRIES = 512;

/**
 * Najveci dekomprimirani sadrzaj JEDNOG zapisa pri ANALIZI.
 *
 * Analiza i popravak ne mjere isto, pa jedna brojka ne pokriva oba:
 *  - ANALIZA cita LIJENO, samo XML dijelove koje treba (document.xml, styles.xml, footnotes...),
 *    pa se media nikad ne dekomprimira; granica je per-zapis, s agregatom kao guardom protiv
 *    ponovljenog citanja istog zapisa.
 *  - POPRAVAK mora procitati CIJELI paket da ga ponovno zapise, pa je njegova granica UKUPNA
 *    (`DOCX_MAX_TOTAL_DECOMPRESSED_BYTES`) i po prirodi stroza.
 *
 * Zato dokument moze proci analizu i pasti na popravku. To se NE rjesava izjednacavanjem brojki
 * (mjere razlicite stvari) nego `docxCapability()` ispod, koji jos na intakeu iz zip central
 * directoryja procita DEKLARIRANE velicine i unaprijed kaze je li popravak uopce moguc.
 */
export const DOCX_MAX_DECOMPRESSED_BYTES_PER_ENTRY = 200 * MB;

/** Zasto popravak nije moguc za ovaj paket (null kad jest). */
export type DocxRepairBlocker = 'upload-too-large' | 'too-many-entries' | 'decompresses-too-large';

/** Sto se s ovim paketom realno moze, izvedeno PRIJE ijedne skupe operacije. */
export interface DocxCapability {
  canAnalyze: boolean;
  canRepair: boolean;
  /** Zbroj DEKLARIRANIH dekomprimiranih velicina svih zapisa (iz central directoryja). */
  totalDeclaredBytes: number;
  entryCount: number;
  repairBlocker: DocxRepairBlocker | null;
}

/**
 * Moze li se paket analizirati i, VAZNIJE, moze li se popraviti.
 *
 * Poanta je postenje sucelja: bez ovoga analiza prodje, korisnik dobije popis popravaka, klikne
 * "Popravi", potvrdi slanje na server i tek tada dobije 422 jer zip-codec ne moze progutati paket.
 * Ulaz je jeftin (velicina datoteke + central directory), pa se odgovor zna prije analize.
 */
export function docxCapability(input: { fileBytes: number; entryCount: number; totalDeclaredBytes: number }): DocxCapability {
  const { fileBytes, entryCount, totalDeclaredBytes } = input;
  const withinUpload = fileBytes > 0 && fileBytes <= DOCX_MAX_UPLOAD_BYTES;
  const withinEntries = entryCount <= DOCX_MAX_ZIP_ENTRIES;
  const withinDecompressed = totalDeclaredBytes <= DOCX_MAX_TOTAL_DECOMPRESSED_BYTES;
  const repairBlocker: DocxRepairBlocker | null = !withinUpload
    ? 'upload-too-large'
    : !withinEntries
      ? 'too-many-entries'
      : !withinDecompressed
        ? 'decompresses-too-large'
        : null;
  return {
    canAnalyze: withinUpload && withinEntries,
    canRepair: repairBlocker === null,
    totalDeclaredBytes,
    entryCount,
    repairBlocker,
  };
}

/** Kratko, korisniku razumljivo objasnjenje zasto popravak nije moguc (hrvatski, bez brojki iz koda). */
export function repairBlockerMessage(blocker: DocxRepairBlocker): string {
  switch (blocker) {
    case 'upload-too-large':
      return `Dokument je veći od ${Math.round(DOCX_MAX_UPLOAD_BYTES / MB)} MB, koliko automatski popravak može primiti.`;
    case 'too-many-entries':
      return `Dokument sadrži više od ${DOCX_MAX_ZIP_ENTRIES} ugrađenih dijelova, više nego što automatski popravak može sigurno obraditi.`;
    case 'decompresses-too-large':
      return `Raspakirani sadržaj dokumenta prelazi ${Math.round(DOCX_MAX_TOTAL_DECOMPRESSED_BYTES / MB)} MB, koliko automatski popravak može sigurno obraditi. Analiza je moguća, popravak nije.`;
  }
}

/**
 * Najveci broj zahtjeva za popravak u jednom pozivu.
 *
 * Postojao je vec kao gola brojka u repair-docx (`rawReqs.length > 64`); premjesten ovamo da
 * granice dokumenta stvarno budu na JEDNOM mjestu, kako ovaj modul i tvrdi.
 */
export const REPAIR_MAX_REQUESTS = 64;

/**
 * Najveca serijalizirana velicina `params` JEDNOG zahtjeva (audit DOCX-14).
 *
 * Broj zahtjeva je bio ogranicen, ali NJIHOV SADRZAJ nije: jedan zahtjev mogao je nositi niz od
 * desetaka tisuca indeksa odlomaka i time napuhati i parsiranje i obradu, unutar dopustenih 64
 * zahtjeva. 16 KB je daleko iznad svega sto stvarni recept proizvodi (najveci realni `params`
 * nosi nekoliko stotina bajtova), pa granica ne moze pogoditi ispravan poziv.
 */
export const REPAIR_MAX_PARAMS_BYTES = 16 * 1024;

/**
 * Najveca duljina niza unutar `params` (npr. `elements`, `entries`, indeksi odlomaka).
 *
 * Odvojeno od bajtne granice jer niz kratkih brojeva prodje bajtnu granicu, a i dalje moze
 * natjerati fixer na desetke tisuca prolaza kroz dokument. Realan dokument ima najvise nekoliko
 * stotina meta po pravilu, pa je 2000 velikodusan strop.
 */
export const REPAIR_MAX_PARAM_ARRAY_LENGTH = 2000;

/**
 * Fixeri ciji je `params` POPIS ZAHVATA PO POJAVI u tekstu (jedna operacija po tipografskoj pojavi
 * ili poveznici), pa njegova velicina raste s duljinom rada, a ne s receptom.
 *
 * Izmjereno 2026-12-09 nad zadanim zahtjevima stvarnih fakultetskih dokumenata: efos 331 KB,
 * vuka-lovstvo 159 KB, vuka-sigurnost 63 KB, pravst 19,7 KB (link-doi), rgnf 17,5 KB. Ravna granica
 * od 16 KB zato je odbijala placeni popravak svakog duljeg rada, cijelog, s 400.
 */
export const REPAIR_OPERATION_LIST_FIXERS: ReadonlySet<string> = new Set(['croatian-typography-fixer', 'link-doi-fixer']);

/**
 * Bajtna granica `params` za fixere iz `REPAIR_OPERATION_LIST_FIXERS`.
 *
 * SIGURNOSNO OBRAZLOZENJE (zasto ovo nije "samo podignuta granica"): DOCX-14 je stitio od
 * POJACANJA RADA, tj. od niza koji natjera fixer na desetke tisuca prolaza. Taj rad ne odredjuje
 * broj bajtova nego BROJ OPERACIJA, a on ostaje omedjen istom granicom kao i prije
 * (`REPAIR_MAX_PARAM_ARRAY_LENGTH`, 2000; link-doi-fixer sam odbija vise od 1000). Svaka operacija
 * je uz to omedjena u samom fixeru (tekst do 1000, odnosno 4000 znakova). Bajtna granica ovdje stiti
 * samo parsiranje i memoriju, a 768 KB JSON-a je zanemarivo uz dokument od 20 MB koji isti zahtjev
 * smije nositi. Vrijednost je oko 2,3 puta iznad najveceg izmjerenog zahtjeva i odgovara gornjoj
 * granici broja operacija pri realnoj velicini operacije (2000 x oko 250 B = oko 500 KB).
 * Svi ostali fixeri zadrzavaju 16 KB.
 */
export const REPAIR_MAX_OPERATION_PARAMS_BYTES = 768 * 1024;

/**
 * Granica cijelog `meta` dijela zahtjeva za popravak (JSON bez teksta rada, osim operacija iznad i
 * naslova literature). Mora primiti barem jedan najveci popis operacija uz ostatak recepta, pa je
 * 1 MB; prije je bila 256 KB i rusila je efos (331 KB) s 413 prije ijedne provjere zahtjeva.
 * Dijele je Edge funkcija i klijent, da klijent prevelik zahtjev odbije prije slanja.
 */
export const REPAIR_META_MAX_BYTES = 1024 * 1024;

/** Bajtna granica `params` za zadani fixer. */
export function paramsByteLimitFor(fixerId: string | null | undefined): number {
  return fixerId && REPAIR_OPERATION_LIST_FIXERS.has(fixerId) ? REPAIR_MAX_OPERATION_PARAMS_BYTES : REPAIR_MAX_PARAMS_BYTES;
}

/**
 * Je li `params` unutar granica. Vraca razlog kad nije, da ga pozivatelj moze prijaviti umjesto
 * da tiho odbaci zahtjev (tihi preskok je zaseban nalaz, DOCX-13).
 *
 * `fixerId` bira bajtnu granicu (`paramsByteLimitFor`); bez njega vrijedi stroza, opca granica.
 * Granica duljine niza je ista za sve fixere.
 */
export function paramsWithinBudget(params: unknown, fixerId?: string | null): { ok: true } | { ok: false; reason: 'params-too-large' | 'params-array-too-long' } {
  let serialized: string;
  try {
    serialized = JSON.stringify(params ?? {});
  } catch {
    // Ciklicka ili neserijalizabilna struktura: tretiraj kao prekoracenje, ne kao ispravan ulaz.
    return { ok: false, reason: 'params-too-large' };
  }
  if (serialized.length > paramsByteLimitFor(fixerId)) return { ok: false, reason: 'params-too-large' };

  const stack: unknown[] = [params];
  while (stack.length) {
    const node = stack.pop();
    if (Array.isArray(node)) {
      if (node.length > REPAIR_MAX_PARAM_ARRAY_LENGTH) return { ok: false, reason: 'params-array-too-long' };
      for (const v of node) if (v && typeof v === 'object') stack.push(v);
    } else if (node && typeof node === 'object') {
      for (const v of Object.values(node as Record<string, unknown>)) {
        if (v && typeof v === 'object') stack.push(v);
      }
    }
  }
  return { ok: true };
}

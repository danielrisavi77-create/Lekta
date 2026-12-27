/**
 * Datumi koji NISU godina izdanja: datum pristupa, godina u URL-u ili DOI-ju i puni datum u citatnici.
 * Cisto prepoznavanje oblika; nista ne pogadja i nista ne dodaje u tekst.
 */
/** Mjeseci koji nisu i prezimena (May, March, April, June i August jesu). */
const MJESEC_SIGURAN = 'sije[čc]anj|sije[čc]nja|velja[čc]a|velja[čc]e|o[žz]ujak|o[žz]ujka|travanj|travnja|svibanj|svibnja|lipanj|lipnja|srpanj|srpnja|kolovoz|kolovoza|rujan|rujna|listopad|listopada|studeni|studenog|studenoga|prosinac|prosinca|january|february|july|september|october|november|december';
const MJESEC = `(?:${MJESEC_SIGURAN}|march|april|may|june|august|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)`;
/** Uz oznaku pristupa dopusteni su i hrvatske kratice i rimski broj. */
const MJESEC_UZ_PRISTUP = `(?:${MJESEC}|sij|velj|o[žz]u|tra|svi|lip|srp|kol|ruj|lis|stu|pro|[ivx]{1,4})`;
const GODINA = '(?:18|19|20)\\d{2}';
const DATUM = `(?:\\d{1,2}\\s?[./-]\\s?\\d{1,2}\\s?[./-]\\s?${GODINA}|${GODINA}-\\d{1,2}-\\d{1,2}|${GODINA}\\s${MJESEC_UZ_PRISTUP}\\s\\d{1,2}|(?:\\d{1,2}(?:st|nd|rd|th)?\\.?\\s?)?${MJESEC_UZ_PRISTUP}\\.?,?\\s${GODINA}|${MJESEC_UZ_PRISTUP}\\.?\\s\\d{1,2}(?:st|nd|rd|th)?,?\\s${GODINA})(?!\\d)`;

const PRISTUP = new RegExp(`(?<!\\p{L})(?:pristup(?:ljen[oa]?|ano|i(?:o|la|li))?(?:\\s(?:ostvaren|stranici))?|datum\\spristupa|posje(?:[ćc]en[oa]?|ti(?:o|la|li))|preuze(?:to|o|la|li)|pregledan[oa]?|citirano|accessed|retrieved|viewed|cited)\\s{0,3}[:,(\\[]?\\s{0,3}(?:(?:from|sa?|na)?\\s{0,3}:?\\s{0,3}<?\\0+>?,?\\s{0,3})?(?:(?:on|dana|na\\sdan)\\s{1,3})?${DATUM}`, 'giu');
const ADRESA = /(?:https?:\/\/|www\.)\S+|\bdoi:?\s?10\.\S+/gi;
/** Nastavak prelomljenog URL-a: "content/uploads/2013/06/popis.pdf". */
const PUTANJA = /(?<!\S)[^\s/]*(?:\/[^\s/]*)*\/(?:18|19|20)\d{2}\/\S*/g;
const razmaci = (s: string) => ' '.repeat(s.length);
/** Adresa postaje niz znakova \0 iste duljine, da "Preuzeto s <adresa> dana 5. 11. 2025." ostane povezano. */
const bezAdresa = (text: string): string => (text.search(ADRESA) >= 0
  ? text.replace(ADRESA, (s) => '\0'.repeat(s.length)).replace(PUTANJA, razmaci) : text);

/** Isti tekst iste duljine, bez datuma pristupa i adresa; indeksi ostaju valjani. */
export function bezPristupaIAdresa(text: string): string {
  return bezAdresa(text).replace(PRISTUP, razmaci).replace(/\0/g, ' ');
}

/**
 * Datum bez prepoznate oznake pristupa, ali odmah iza adrese ("<adresa> (10.5.2020.)", "<adresa>, dostupno 10.5.2020.").
 * Vrijedi samo kad zapis nema oznaceni datum pristupa; inace je to datum objave.
 */
const DATUM_IZA_ADRESE = new RegExp(`(\\0>?[\\s.,;-]{0,4}[(\\[]?\\s?(?:(?!objav|izda|ažur|updat|publi)\\p{Ll}+[\\s:]{1,2}){0,3})${DATUM}`, 'giu');
/** Rijeci koje su i obicne rijeci naslova ("Prvi pristup, svibanj 2018.", "preuzela 10. travnja 1941."). */
const DVOZNACNA_OZNAKA = /^(?:pristup(?!ljen|\s(?:ostvaren|stranici)|\s?:)|preuze(?!to)|posjeti|pregledan)/iu;
/** Datum bez oznake u uglatoj zagradi ("[1.2.2020.]"); vrijedi samo u zapisu s adresom. */
const DATUM_U_UGLATOJ = new RegExp(`(\\[\\s?)${DATUM}(?=\\.?\\s?\\])`, 'giu');
const oznaci = (s: string) => '\u0001'.repeat(s.length);
/** Izbacuje oznacene znakove i samo oko njih sreduje interpunkciju; ostatak teksta ("I., Marić", "...") ostaje isti. */
export const makniOznaceno = (s: string): string => s
  .replace(/([.,;:]?)\s*\u0001+\s*([.,;]*)\s*/g, (_m, prije: string, iza: string) => `${prije || iza.slice(0, 1)} `)
  .replace(/\s+/g, ' ').trim();

/**
 * Zapis bez datuma pristupa, i neoznacenog uz adresu, ali s adresom i ostalim tekstom netaknutim.
 * Vraca isti niz kad datuma pristupa nema.
 */
export function bezDatumaPristupa(text: string): string {
  const maska = bezAdresa(text);
  const uz = (m: string, prije: string) => prije + oznaci(m.slice(prije.length));
  // Oznaka i adresa mogu biti u istom pogotku ("Preuzeto s <adresa> dana 5. 11. 2025."): adresa ostaje.
  const adresa = maska.indexOf('\0');
  const oznacen = (m: string, at: number) => !DVOZNACNA_OZNAKA.test(m) || (adresa >= 0 && (at > adresa || m.includes('\0'))) || /[(\[]\s?$/.test(maska.slice(0, at));
  let oznaceno = maska.replace(PRISTUP, (m, at: number) => (oznacen(m, at) ? m.replace(/[^\0]/g, '\u0001') : m));
  if (adresa >= 0 && !oznaceno.includes('\u0001')) oznaceno = oznaceno.replace(DATUM_IZA_ADRESE, uz).replace(DATUM_U_UGLATOJ, uz);
  if (!oznaceno.includes('\u0001')) return text;
  // Repovi datuma: "2020. godine" i engleski "Retrieved May 3, 2020, from <adresa>".
  oznaceno = oznaceno.replace(/\u0001\.?\s?(?:godine|god\.|g\.)(?!\p{L})/giu, oznaci).replace(/\u0001[\s,.]{0,3}(?:from|na|sa?)\s?:?(?=\s?<?\0)/giu, oznaci);
  const bez = [...Array(text.length).keys()].map((i) => (oznaceno[i] === '\u0001' ? '\u0001' : text[i])).join('');
  return makniOznaceno(bez.replace(/[(\[][\s.,:;]*\u0001[\u0001\s.,:;]*[)\]]/g, '\u0001'));
}

/** Isti tekst iste duljine, bez adresa; godina iz adrese ("/2018/") nije godina izdanja. */
export const maskaAdresa = (text: string): string => bezAdresa(text).replace(/\0/g, ' ');

export const imaDatumPristupa = (text: string): boolean => bezAdresa(text).search(PRISTUP) >= 0;

/**
 * Rezervna godina (iz autor-godina analize) samo kad u zapisu stoji i izvan datuma pristupa i adrese;
 * inace prazno. Parser tada godinu izdanja namjerno nema, pa je ni rezerva ne smije vratiti.
 */
export const godinaIzvanPristupa = (zapis: string, godina: unknown): string => {
  const g = String(godina ?? '').trim();
  return g && maskaAdresa(bezDatumaPristupa(zapis)).toLowerCase().includes(g.toLowerCase()) ? g : '';
};
/** Zapis ima datum pristupa, oznacen ili neoznacen uz adresu. */
export const nosiDatumPristupa = (zapis: string): boolean => bezDatumaPristupa(zapis) !== zapis;

const DATUM_ODLOMAK = new RegExp(`^(?:\\d{1,2}\\.\\s?\\d{1,2}\\.\\s?|(?:\\d{1,2}\\.\\s?)?${MJESEC}\\s)${GODINA}\\.?(?:$|\\s(?=autor|dostupno|pristup|preuzeto|http|www))`, 'iu');
/** Odlomak koji je ostatak datuma ("07. ožujka 2018.") ili prelomljenog URL-a ("%20rad.pdf") nastavlja zapis. */
export const ostatakDatuma = (text: string): boolean => /^%[0-9a-f]{2}/i.test(text) || DATUM_ODLOMAK.test(text.trim());

const PUNI_DATUM = new RegExp(`[\\s,](?:\\d{1,2}\\.\\s?\\d{1,2}\\.|(?:\\d{1,2}(?:st|nd|rd|th)?\\.?\\s)?${MJESEC}\\.?(?:\\s\\d{1,2},)?)\\s?$`, 'iu');
/**
 * Tekst ispred punog datuma u citatnici ("BBC News, 11.01." daje "BBC News"); null kad datuma nema,
 * prazno kad ispred datuma nije samo naziv (dvotocka, brojka ili nista: "(Mjesto: Izdavač, May 2015)").
 */
export function nazivPrijeDatuma(prefix: string): string | null {
  const m = PUNI_DATUM.exec(` ${prefix}`);
  if (!m) return null;
  const naziv = ` ${prefix}`.slice(0, m.index).replace(/[\s,]+$/, '').trim();
  // Samo mjesec koji je i prezime ("(March 1991)") ostaje autor.
  if (!naziv && !/\d/.test(m[0]) && !SIGURAN_MJESEC.test(m[0].trim())) return null;
  return /^\p{L}[^:;()\d]*$/u.test(naziv) ? naziv : '';
}
const SIGURAN_MJESEC = new RegExp(`^(?:${MJESEC_SIGURAN})\\.?$`, 'iu');
export const jeMjesec = (word: string): boolean => SIGURAN_MJESEC.test(word.trim());

/**
 * Godina u recenici, ne citatnica: "slučaj Mjesto 1991. godine", "zakona iz 1849.", "kao što je vježba
 * Naziv 2017". Samo oblici koje citatnica nema; "(npr. Prezime 2017)" ostaje citat.
 */
export function godinaURecenici(prefix: string, iza: string): boolean {
  if (/(?:^|\s)(?:iz|od|do|u|nakon|prije|tijekom|oko|početkom|krajem|sredinom|in|since|until)\s+$/iu.test(prefix)) return true;
  if (/,\s*$/.test(prefix)) return false;
  return /^\.?\s?(?:godin[aeiu]|god\.)/iu.test(iza) || /(?:^|\s)kao što (?:je|su)\s\p{Ll}[^,;]*$/iu.test(prefix);
}

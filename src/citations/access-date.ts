// Kanonizacija doi:10... u https://doi.org/10... ne smije dodati ni bodove
// ni kaznu. I nazivnik i provjera datuma koriste isti popis primjenjivih zapisa.
const IS_DOI_REF = /(doi\.org\/|(?:^|[\s(\[])doi\s*:\s*10\.)/i;

export function accessDateCandidates<T extends { text: string }>(refs: readonly T[]) {
  const urls = refs.filter(r => /(?:https?:\/\/|www\.)/i.test(r.text));
  const applicable = urls.filter(r => !IS_DOI_REF.test(r.text));
  return { applicable, onlyDoi: urls.length > 0 && !applicable.length };
}

// Normalizirani nazivi uključuju hrvatske padeže, engleske i kraće oblike.
const MONTHS = [
  'sijecanj sijecnja sij january jan i', 'veljaca veljace velj february feb ii',
  'ozujak ozujka ozu march mar iii', 'travanj travnja tra april apr iv',
  'svibanj svibnja svi may v', 'lipanj lipnja lip june jun vi',
  'srpanj srpnja srp july jul vii', 'kolovoz kolovoza kol august aug viii',
  'rujan rujna ruj september sep sept ix', 'listopad listopada lis october oct x',
  'studeni studenog studenoga stu november nov xi', 'prosinac prosinca pro december dec xii',
];
const months = new Map(MONTHS.flatMap((row, i) => row.split(' ').map(m => [m, i + 1] as const)));

function calendarDate(year: number, month: number, day: number): boolean {
  if (year < 1000 || month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// Ne dopuštamo da npr. 2025-03-123 prođe kao 2025-03-12. Kod dvosmislenih
// američkih datuma važno je samo postoji li valjan datum, ne redoslijed mjeseca i dana.
function startsWithDate(value: string): boolean {
  const numeric = /^(\d{1,4})\s*([./-])\s*(\d{1,2})\s*\2\s*(\d{1,4})(?![\da-z]|[./-]\d)/.exec(value);
  if (numeric) {
    const [, first, sep, middle, last] = numeric;
    if (first.length === 4 && last.length <= 2) return calendarDate(+first, +middle, +last);
    if (first.length > 2 || last.length !== 4) return false;
    return calendarDate(+last, +middle, +first) || (sep !== '.' && calendarDate(+last, +first, +middle));
  }

  // 4. kolovoza 2025., 2025 Aug 4 (Vancouver), August 4th, 2025.
  const written=value.replace(/^(\d{1,2})\s*\.\s*(?=[a-z])/,'$1. ');
  const dayOrYear = /^(\d{1,4})(?:st|nd|rd|th)?\.?[\s-]+([a-z]+)\.?,?[\s-]+(\d{1,4})(?![\da-z])/.exec(written);
  if (dayOrYear) {
    const [, first, name, last] = dayOrYear;
    const month = months.get(name) ?? 0;
    if (first.length === 4 && last.length <= 2) return calendarDate(+first, month, +last);
    return first.length <= 2 && last.length === 4 && calendarDate(+last, month, +first);
  }
  const monthFirst = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?![\da-z])/.exec(value);
  return !!monthFirst && calendarDate(+monthFirst[3], months.get(monthFirst[1]) ?? 0, +monthFirst[2]);
}

const MARKER = /(?:^|[^\p{L}\d])(pristupljen[oa]?|pristupi(?:o|la|li)|pristupano|datum pristupa|pristup ostvaren|pristup|posjecen[oa]?|posjeti(?:o|la|li)|preuzeto|preuze(?:o|la|li)|pregledan[oa]?|pribavljeno|citirano|accessed|retrieved|date of access|viewed|cited)(?!\p{L})/gu;
// Ograniči vezu s datumom na dopuštenu interpunkciju i uobičajene veznike.
// Ne prelazi granicu rečenice, opis izdanja ili nepopunjenu oznaku [DATUM].
const ADDRESS = /<?(?:https?:\/\/|www\.)[^\s<>]+>?/g;
const CONNECTOR = /^\s*[:,=-]?\s*(?:(?:from|s|sa|na)\s*:?\s*\0,?\s+)?(?:(?:on|dana|na dan)\s*:?\s+)?(?:\(|\[)?\s*/;

export function hasAccessDate(entry: string, profileId?: string | null): boolean {
  const text = entry.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ')
    // Sačuvaj razdjelnik nakon poveznice. Završna točka prekida rečenicu.
    .replace(ADDRESS, url => url.endsWith('.') ? '\0.' : url.endsWith(',') ? '\0,' : '\0');
  // Dvostruko početno slovo može biti tipfeler uz URL. Provjeravamo prisutnost
  // datuma, njegovu kalendarsku ispravnost i položaj, ne mijenjamo pravopis.
  const repeatedLetter=/\0[,]?\s+ppristupljeno\s+(.+)$/u.exec(text);
  if(repeatedLetter && startsWithDate(repeatedLetter[1])) return true;
  // FERIT Pravilnik 2024. Na kraju mrežnog zapisa slijedi URL [datum zadnje posjete].
  if(profileId==='ferit-diplomski' || profileId==='ferit-zavrsni'){
    const visit=/\bdostupno na:\s*\0\s+\[(\d{1,2}\.\s*\d{1,2}\.\s*\d{4}\.?)\]\.?\s*$/.exec(text);
    if(visit && startsWithDate(visit[1])) return true;
  }
  const firstUrl = text.indexOf('\0');
  for (const match of text.matchAll(MARKER)) {
    const end = match.index + match[0].length;
    // Riječ "pristup" može biti i dio naslova ispred URL-a.
    if (match[1] === 'pristup' && (firstUrl < 0 || end < firstUrl)) continue;
    const candidate = text.slice(end, end + 80).replace(CONNECTOR, '');
    if (startsWithDate(candidate)) return true;
  }
  // FSB (fsb-upute-radovi-2021, str. 2) stavlja oznaku iza datuma.
  // Samo zadnji podatak odmah uz URL, bez prelaska u drugu rečenicu.
  const labelled = /\0\s*,\s*(\d{1,2}\.\s*\d{1,2}\.\s*\d{4}\.?)\s*\(datum pristupa(?: toj internet stranici)?\)\.?\s*$/.exec(text);
  if (labelled) return startsWithDate(labelled[1]);

  // GEOF (geof-naputak-ocjenski-2026, str. 2 do 4) na kraju navodi
  // URL, zarez pa datum u zagradi. Drugi profili i dalje trebaju oznaku.
  const geof = profileId === 'geof-diplomski' || profileId === 'geof-doktorski';
  if (!geof) return false;
  const trailing = /\0\s*,\s*\(\s*(\d{1,2}\.\s*\d{1,2}\.\s*\d{4}\.?)\s*\)\.?\s*$/.exec(text);
  return !!trailing && startsWithDate(trailing[1]);
}

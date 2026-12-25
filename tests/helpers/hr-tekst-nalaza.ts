/**
 * Gard nad tekstom nalaza: broj 1 (21, 31...) uz genitiv mnozine i decimalna tocka uz mjernu jedinicu.
 *
 * Namjerno uzak popis oblika, da ne pada lazno: "od 1 naslova" i "1 citatnica" su ispravni.
 * Isjecci iz studentova rada ("odlomak N: ...") uklanjaju se prije provjere, to nije nas tekst.
 */
const KRIVO_UZ_JEDAN = 'izvora|zapisa|elemenata|naslova|odlomaka|zahtjeva|kandidata|skupina|sekcija nemaju|stavki|poveznica nisu';

const UZ_JEDAN = new RegExp(
  `(?<![\\d.,])(?<!\\bod )(?:\\d*(?<!1)1) (?:[a-zčćžšđ-]+ih (?:[a-zčćžšđ]+)?|javnih |(?:${KRIVO_UZ_JEDAN})(?![a-zčćžšđ]))`,
  'u',
);
const DECIMALNA_TOCKA = /\d\.\d+\s?(?:%|cm\b|pt\b)/;

/** Popis tekstova s kvarom (prazan je cisto). */
export function kvaroviTekstaNalaza(tekstovi: readonly string[]): string[] {
  return tekstovi.filter((tekst) => {
    const nas = tekst.replace(/(odlomak\s+\d+):\s*[^;]*/gi, '$1');
    return UZ_JEDAN.test(nas) || DECIMALNA_TOCKA.test(nas);
  });
}

const VI_GLAGOL = /(?<!\p{L})(?:provjer|zadrž|korist|razmisl|zamijen|preoblikuj|govor|uspored|uklon|isprav|dopun|odaber|otvor|potvrd|dodaj|pogledaj|naved)i?te(?!\p{L})/iu;

/** Popis nasih tekstova koji studentu govore "vi"; rijeci u navodnicima su primjeri, ne obracanje. */
export function viOblici(tekstovi: readonly string[]): string[] {
  return tekstovi.filter((tekst) => VI_GLAGOL.test(tekst.replace(/„[^”]*”/g, '')));
}

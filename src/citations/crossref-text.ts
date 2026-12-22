/** Cisti tekst iz Crossref metapodataka: naslovi nose HTML/JATS oznake i entitete, katkad dvostruko
 *  kodirane ("&amp;lt;i&amp;gt;"). Rezultat ide iskljucivo u .value polja obrasca, nikad u innerHTML. */
const ENTITY: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '\u2013', mdash: '\u2014',
  hellip: '\u2026', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201C', rdquo: '\u201D',
};
// Samo poznate oznake: "p < 0,05 i q > 1" je tekst naslova, ne HTML.
const TAG = /<\/?(?:i|em|b|strong|sub|sup|scp|sc|u|tt|br|span|(?:jats|mml):[\w-]+)(?:\s[^<>]*)?\/?>/gi;

function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,6}));/gi, (whole, dec, hex, name) => {
    if (name) return ENTITY[String(name).toLowerCase()] ?? whole;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' ';
  });
}

export function crossrefText(value: unknown): string {
  const first = Array.isArray(value) ? value[0] : value;
  let text = first == null ? '' : String(first);
  for (let pass = 0; pass < 2; pass++) text = decodeEntities(text.replace(TAG, ''));
  return text.replace(TAG, '').replace(/\s+/g, ' ').trim();
}

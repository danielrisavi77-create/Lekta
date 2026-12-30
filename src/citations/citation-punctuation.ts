/** Druga godina u nizu nije lokator stranice. Još uvijek provjeri
 * točku sa zarezom između prezimena i godine te ostale zagrade. */
export function oddCitationSeparator(text:string):boolean {
  return /\([\p{Lu}][\p{L}'’\-]{2,}(?:\s*,\s*[\p{Lu}][\p{L}'’\-]{2,}){0,4}\s*;\s*(?:18|19|20)\d{2}|\([^()]*\b(?:18|19|20)\d{2}\s*;\s*(?!(?:18|19|20)\d{2}\))\d{1,4}\)/u.test(text);
}

/** Ukloni samo prepoznate tehničke primjere iz teksta za provjeru.
 * Ostale poveznice u istom odlomku i dalje se provjeravaju.
 */
const androidNamespace = /\bxmlns:(?:android|app|tools)="https?:\/\/schemas\.android\.com\/(?:apk\/res\/android|apk\/res-auto|tools)"/gu;
const tileTemplate = /\bL\.tileLayer\(\s*(['"])https?:\/\/(?:\{s\}\.)?[a-z0-9.-]+\/\{z\}\/\{x\}\/\{y\}\.(?:png|jpg|webp)\1(?=\s*[,)])/gu;
const localExample = /\b(?:primjerice|primjer|npr\.)[:,]?\s+https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?\/(?:[\w-]+\/)+<\p{L}[\p{L}\d_-]{1,63}>(?=[.,;:]?(?:\s|$))/giu;

export function hasMalformedLink(text:string):boolean {
  const ordinary=text.replace(androidNamespace,' ').replace(tileTemplate,' ').replace(localExample,' ');
  return /https?:\/\/\S*\s+\S*\.(com|org|hr|net)|https?:\/\/[^\s]*[<>{}]/i.test(ordinary);
}

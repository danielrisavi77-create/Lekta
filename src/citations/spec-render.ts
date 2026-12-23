/**
 * Render predloska citatnog speca kad neka polja nedostaju.
 *
 * Predlosci su prepisani iz sluzbenih uputa i pretpostavljaju potpun unos. Prazno polje zato za
 * sobom ostavlja interpunkciju i oznake ("Nas. : FPZG.", "(, 2022)", "Pristupljeno ."). Umjesto
 * zakrpa u desecima datoteka, ovdje se uz prazno polje uklanja SAMO ono sto mu pripada: njegova
 * oznaka ("str.", "Dostupno na:"), zagrade koje su ostale prazne i jedan od dva razdjelnika.
 *
 * Vrijednosti korisnika se tijekom ciscenja zamjenjuju jednim znakom, pa pravila ne mogu dirati
 * njegov tekst. Potpuno ispunjen predlozak prolazi netaknut (tests/citation-tools-golden.test.ts).
 */
const TEMPLATE_KEYS = [
  'authors', 'authorsShort', 'year', 'title', 'container', 'editor', 'place', 'publisher', 'volume',
  'issue', 'pages', 'url', 'doi', 'doiUrl', 'link', 'accessed', 'institution', 'n', 'published',
];
const MOVED = '\uE1FF'; // staro mjesto naslova koji je preuzeo mjesto autora
const full = (key: string) => String.fromCharCode(0xe000 + TEMPLATE_KEYS.indexOf(key));
const none = (key: string) => String.fromCharCode(0xe100 + TEMPLATE_KEYS.indexOf(key));
const E = '[\\uE100-\\uE1FE]';
const S = '[\\s.,;:]*';
const re = (source: string, flags = 'gu') => new RegExp(source, flags);

// Oznaka koja stoji ispred polja i bez njega nema smisla.
const LABEL_BEFORE: Record<string, string> = {
  pages: '(?:str|pp?)\\.',
  volume: '(?:vol\\.|sv\\.|ažurirano)',
  issue: '(?:br|no)\\.',
  year: 'iz',
  url: '(?:dostupno(?: na(?: adresi)?)?:|raspoloživo na:|url:|online:|preuzeto s|sa|u:)',
  accessed: '(?:pristupljeno:?|pristup:|citirano|datum pristupa:|pribavljeno|postavljeno)',
  doi: 'doi:',
  editor: '(?:(?:ur|ed)\\.|urednik:)',
};

const RULES: Array<[RegExp, string]> = [
  [re(`["„“']${none('title')}[.,]?["”“']`), none('title')],
  // Oznaka urednika iza imena, pa "U:" koje ostaje uz naslov zbornika.
  [re(`${none('editor')},?\\s*(?:\\((?:ur|eds?)\\.?\\)|(?:ur|eds?|urednici)\\.)`, 'giu'), none('editor')],
  [re(`(Postavljeno|Pribavljeno) ${none('accessed')},?\\s*(?=sa ${full('url')})`), '$1 '],
  ...Object.entries(LABEL_BEFORE).map(([key, label]): [RegExp, string] => [
    re(`(?<!\\p{L})${label}\\s*${none(key)}`, 'giu'), none(key),
  ]),
  [re(`(?<!\\p{L})(?:U|u|In|in|V):?\\s*(?:${none('editor')}[\\s,]*)?${none('container')}`), none('container')],
  [re(`((?<!\\p{L})(?:U|u|In|in|V):?\\s*)${none('editor')}[\\s,]*`), '$1'],
  [re(`${none('container')}\\s*/\\s*`), ''],
  [re(`//\\s*${none('container')}`), none('container')],
  // "Mjesto: Izdavač": dvotocka pripada paru i ispada cim jednog nema.
  [re(`${none('place')}:`), none('place')],
  [re(`:\\s*([${none('publisher')}${none('institution')}])`), '$1'],
  [re(`;\\s*${none('volume')}\\s*:`), ':'],
  [re(`${none('year')}\\.(?=,)`), none('year')],
];

/** Od razdjelnika oko praznih polja ostaje najjaci; razmak ostaje ako ga je imao ijedan. */
function joinSeparators(gap: string): string {
  const mark = ['.', ';', ':', ','].find((c) => gap.includes(c)) ?? '';
  return mark + (/\s/.test(gap) ? ' ' : '');
}

function dropEmptyFields(text: string): string {
  let out = text;
  for (const [pattern, to] of RULES) out = out.replace(pattern, to);
  out = out.replace(re(`${S}${MOVED}(${S})`), '$1');
  let previous = '';
  while (previous !== out) {
    previous = out;
    out = out
      .replace(re(`[(\\[<]${S}(?:${E}${S})+[)\\]>]`), none('n'))
      .replace(re(`([(\\[<])${S}(?:${E}${S})+`), '$1')
      .replace(re(`${S}(?:${E}${S})+([)\\]>])`), '$1');
  }
  return out
    .replace(re(`^${S}(?:${E}${S})+`, 'u'), '')
    .replace(re(`${S}(?:${E}${S})+$`, 'u'), (gap) => (gap.includes('.') ? '.' : ''))
    .replace(re(`${S}(?:${E}${S})+`), joinSeparators);
}

/** Zamijeni {polja}, rijesi [[...]] grupe i makni sve sto je ostalo iza praznih polja. */
export function renderSpecTemplate(template: string, values: Record<string, string>): string {
  const has = (key: string) => (values[key] ?? '').trim() !== '';
  const marked = template
    .replace(/\[\[(.*?)\]\]/g, (_m, group: string) =>
      ([...group.matchAll(/\{(\w+)\}/g)].some((m) => has(m[1])) ? group : ''))
    .replace(/\{(\w+)\}/g, (_m, key: string) => (has(key) ? full(key) : none(key)));
  return dropEmptyFields(marked)
    // Naslov koji zavrsava upitnikom ili uskličnikom ne dobiva jos i tocku.
    .replace(/([\uE000-\uE0FF])(\.?)/g, (_m, token: string, dot: string) => {
      const value = values[TEMPLATE_KEYS[token.charCodeAt(0) - 0xe000]].trim();
      return value + (/[?!…]$/.test(value) ? '' : dot);
    });
}

/**
 * Izvor bez autora: naslov preuzima mjesto autora. Dira se samo predlozak u kojem izmedju autora i
 * naslova stoji godina ("{authors} ({year}). {title}. ..."); inace je naslov ionako prvi.
 */
export function titleInsteadOfAuthor(template: string, terminator = ''): string {
  const m = template.match(/^((?:\[\[)?)\{authors\}((?:(?!\{title\}).)*?\{year\}(?:(?!\{title\}).)*?)(["„“']?)\{title\}[.,]?(["”“']?)/u);
  if (!m) return template;
  const [whole, open, between, q1, q2] = m;
  const quoted = q1 && q2;
  const title = quoted ? `${q1}{title}${q2}` : '{title}';
  // Interpunkcija iza naslova bez navodnika ostaje u predlosku (dio je razdjelnika).
  const tail = quoted ? '' : whole.slice(whole.indexOf('{title}') + '{title}'.length);
  return `${open}${title}${terminator}${between}${MOVED}${tail}${template.slice(whole.length)}`;
}

/** Vrste rada koje korisnik moze odabrati; oznake su hrvatski nazivi, ne izmisljeni oblici. */
export const WORK_KINDS = [
  'završni rad', 'diplomski rad', 'specijalistički rad', 'magistarski rad', 'doktorski rad', 'doktorska disertacija',
];
const KIND_IN_TEXT = /(neobjavljen[ia]? )?(završni rad|diplomski rad|doktorska disertacija)/iu;

export function hasWorkKind(text: string): boolean {
  return KIND_IN_TEXT.test(text);
}

/** Zamijeni samo oznaku vrste rada koju predlozak vec ima; polozaj i interpunkcija ostaju iz upute. */
export function withWorkKind(text: string, kind: string | undefined): string {
  const chosen = (kind ?? '').trim();
  if (!chosen) return text;
  return text.replace(KIND_IN_TEXT, (match, adjective: string | undefined) => {
    const adj = !adjective ? '' : /disertacija$/iu.test(chosen) ? 'neobjavljena '
      : /a $/u.test(adjective) ? 'neobjavljen ' : adjective.toLowerCase();
    const out = adj + chosen;
    return /^\p{Lu}/u.test(match) ? out[0].toLocaleUpperCase('hr-HR') + out.slice(1) : out;
  });
}

/**
 * Zona rasporeda plutajucih okvira: odlomci tijela koje popravak ne smije brisati ni mijenjati im
 * djelotvornu visinu.
 *
 * Zasto postoji, izmjereno 2026-12-09 (`data/sources/vub/vub-tehnicki-upute-zavrsni.docx`,
 * LibreOffice PDF): uzorci naslovnice su VML pravokutnici (`v:rect`, `position:absolute`) vezani
 * uz odlomak, a niz praznih odlomaka izmedju dva takva sidra drzi drugi okvir na sljedecoj
 * stranici. `empty-paragraph-fixer` je te prazne odlomke kolabirao, okviri su se preklopili i PDF
 * je ostao bez 50 rijeci (3 stranice manje); `line-spacing-fixer` je istim praznim odlomcima
 * preko stila Normal povecao prored, pa je sidro zadnjeg okvira palo nize i okvir je presao dno
 * stranice (-8 rijeci).
 *
 * Zona je namjerno uska i konzervativna ("radije ne diraj"): unutar jednog segmenta stranice
 * (izmedju dvaju izricitih prijeloma: `w:br w:type="page"`, `w:pageBreakBefore`, prijelom odjeljka
 * u `w:pPr`) koji sidri bar jedan plutajuci okvir, u zonu ulaze sidra i odlomci bez vidljivog teksta.
 * Cijeli segment, ne samo dio iza prvog sidra: prazni odlomci ISPRED sidra (vub: stranica obrasca
 * ispred stranice sa zahvalom) odredjuju na kojoj visini stranice sidro pada, a okvir visok gotovo
 * kao stranica tada prelazi njezino dno. Odlomci s tekstom ostaju izvan zone. Plutajuci okvir je
 * `wp:anchor` (DrawingML, i unutar `mc:AlternateContent`), VML oblik sa `position:absolute`
 * (`w:pict`, `w:object`); `wp:inline` i VML bez apsolutnog polozaja su u retku i ne pripadaju zoni.
 * Okvir odlomka `w:framePr` nije sidro: fiksnu visinu (`w:hRule="exact"`) vec stiti
 * `fixed-box-guard.ts`, a okvir bez nje raste sa sadrzajem i smije dobiti novi prored.
 *
 * Modul je bez ijedne ovisnosti (smije u Deno Edge Function, isti razlog kao `package-integrity.ts`).
 */

const TOKEN_RE = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;

/** Odlomci kojima je roditelj `w:body` (ne tablica, okvir ni kontrola), s rasponom u izvornom XML-u. */
function bodyParagraphs(xml: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const stack: string[] = [];
  let paragraphStart = -1;
  const re = new RegExp(TOKEN_RE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const name = m[2];
    if (!name) continue;
    if (m[1] === '/') {
      if (stack[stack.length - 1] !== name) continue;
      stack.pop();
      if (name === 'w:p' && stack[stack.length - 1] === 'w:body' && paragraphStart >= 0) {
        out.push([paragraphStart, re.lastIndex]);
        paragraphStart = -1;
      }
      continue;
    }
    const atBody = stack[stack.length - 1] === 'w:body';
    if (m[4] === '/') {
      if (name === 'w:p' && atBody) out.push([m.index, re.lastIndex]);
      continue;
    }
    if (name === 'w:p' && atBody) paragraphStart = m.index;
    stack.push(name);
  }
  return out;
}

/** Sidri li odlomak plutajuci okvir. */
function anchorsFloatingObject(paragraph: string): boolean {
  if (/<wp:anchor\b/.test(paragraph)) return true;
  return /<v:[A-Za-z]+\b[^>]*\bstyle\s*=\s*"[^"]*\bposition\s*:\s*absolute/i.test(paragraph);
}

function hasVisibleText(paragraph: string): boolean {
  for (const t of paragraph.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)) if (t[1].trim() !== '') return true;
  return false;
}

function ownPPr(paragraph: string): string {
  return /^<w:p\b[^>]*>\s*(<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>)/.exec(paragraph)?.[1] ?? '';
}

function breaksBefore(paragraph: string): boolean {
  return /<w:pageBreakBefore\b(?![^>]*w:val="(?:0|false|off)")/.test(ownPPr(paragraph));
}

function breaksAfter(paragraph: string): boolean {
  return /<w:br\b[^>]*w:type="page"/.test(paragraph) || /<w:sectPr\b/.test(ownPPr(paragraph));
}

/**
 * Rasponi `[pocetak, kraj)` odlomaka tijela u zoni rasporeda plutajucih okvira. Prazan popis kad
 * dokument nema plutajuci okvir na razini tijela.
 */
export function floatingLayoutRanges(documentXml: string): Array<[number, number]> {
  if (!/<wp:anchor\b|position\s*:\s*absolute/i.test(documentXml)) return [];
  const out: Array<[number, number]> = [];
  let segment: Array<{ range: [number, number]; anchor: boolean; empty: boolean }> = [];
  const close = () => {
    if (segment.some((p) => p.anchor)) for (const p of segment) if (p.anchor || p.empty) out.push(p.range);
    segment = [];
  };
  for (const [start, end] of bodyParagraphs(documentXml)) {
    const paragraph = documentXml.slice(start, end);
    if (breaksBefore(paragraph)) close();
    segment.push({ range: [start, end], anchor: anchorsFloatingObject(paragraph), empty: !hasVisibleText(paragraph) });
    if (breaksAfter(paragraph)) close();
  }
  close();
  return out;
}

export function insideFloatingLayout(offset: number, ranges: ReadonlyArray<[number, number]>): boolean {
  return ranges.some(([start, end]) => offset >= start && offset < end);
}

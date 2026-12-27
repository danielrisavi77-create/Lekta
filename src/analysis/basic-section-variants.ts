import { sectionName } from '../utils/helpers.ts';

type Row = {text:string; headingLevel?:number|null; cell?:unknown; styleId?:string|null};

export const referenceTitles = ['popiscitiraneliterature', 'popiskoristeneliterature', 'popisizvorailiterature'];

// "Popis izvora" može biti i popis podataka ili slika. Traži stvarne bibliografske retke.
export function sourceList(rows: readonly Row[], at: number, draft = false): boolean {
  const title = rows[at];
  if (title.cell || title.text.length > 70 || /^(?:toc|sadrzaj|contents)\d/i.test(title.styleId ?? '')) return false;
  const name = sectionName(title.text);
  const final = name === 'popisizvora' || name === 'literaturaiizvori';
  if (!final && !(draft && /^(?:radnipopisizvora|preliminarnaliteratura|preliminarnipopisliterature|inicijalnokoristenaliteratura)$/.test(name))) return false;
  let count = 0;
  for (const p of rows.slice(at + 1, at + 11)) {
    if (p.headingLevel === 1) break;
    if (p.cell || p.headingLevel || p.text.length > 650) continue;
    if (/^\s*(?:\[?\d+[.)\]]\s*)?\p{Lu}[^\n]{1,125}\((?:19|20)\d{2}[a-z]?\.?\).{5}/u.test(p.text) && ++count === 2) return true;
  }
  return false;
}

// Razlikuj naslov od pojedinačnog nalaza poput "Zaključak: H1 odbačena".
export function conclusionVariant(rows: readonly Row[], at: number): boolean {
  const row = rows[at];
  if (row.cell || (row.headingLevel && row.headingLevel !== 1) || row.text.length > 125) return false;
  const text = row.text.trim();
  const bare = /^(?:\d{1,2}\.\s*)?zaklju[čc]n(?:a razmatranja|e napomene)$/iu.test(text);
  const extended = /^(?:\d{1,2}\.\s*)?zaklju[čc]ak(?:\s+i\s+\p{L}|:\s+\p{L})/iu.test(text);
  if (!bare && !(extended && (row.headingLevel === 1 || /^\d{1,2}\.\s/.test(text)) && !/[.!?\d]$/.test(text))) return false;
  const body = rows.slice(at+1,at+5).find(p => p.text.trim());
  return !!body && !body.cell && !body.headingLevel && body.text.trim().length >= 70;
}

import { ownsNode } from '../docx/parser.ts';
import { attr } from '../utils/helpers.ts';

// Isti prolaz kroz polja kao u nacrtu #459. Poziv i za popise slika
// sprječava da njihov prikazani tekst postane dokaz za obveznu cjelinu.
// Word moze sakriti brojeve i dati stavkama prilagodjeni stil. Tada samo
// granice rezultata TOC polja razlikuju stavku od naslova istog teksta.
// Za slozeno polje potvrdi tek zatvoren par: ugnijezdeni PAGEREF/HYPERLINK
// ne zatvara TOC, a prekinuto polje ne smije sakriti ostatak dokumenta.
export function tocFieldEntries(body: readonly Element[]): Set<number> {
  const result = new Set<number>();
  const stack: string[] = [];
  let active: { depth: number; entries: Set<number> } | undefined;
  const isToc = (instruction: string) => /^\s*TOC(?:\s|$)/i.test(instruction);
  for (const [i, p] of body.entries()) {
    const index = i + 1;
    let outside = false;
    for (const node of Array.from(p.getElementsByTagName('*'))) {
      const tag = node.localName;
      if ((tag !== 'fldChar' && tag !== 'instrText' && tag !== 't') || !ownsNode(p, node)) continue;
      if (tag === 'fldChar') {
        const marker = attr(node, 'w:fldCharType');
        if (marker === 'begin') stack.push('');
        if (marker === 'separate' && !active && isToc(stack.at(-1) ?? '')) {
          active = { depth: stack.length, entries: new Set() };
        }
        if (marker === 'end') {
          if (active?.depth === stack.length) {
            for (const entry of active.entries) result.add(entry);
            active = undefined;
          }
          stack.pop();
        }
      } else if (tag === 'instrText') {
        if (stack.length) stack[stack.length - 1] += node.textContent ?? '';
      } else if (node.textContent?.trim()) {
        if (active) active.entries.add(index);
        else if (insideSimpleToc(node, p)) result.add(index);
        else outside = true;
      }
    }
    // Zavrsna oznaka polja i pocetak pravog naslova mogu dijeliti odlomak.
    if (outside) {
      result.delete(index);
      active?.entries.delete(index);
    }
  }
  return result;

  function insideSimpleToc(node: Element, p: Element): boolean {
    for (let parent = node.parentNode; parent && parent !== p; parent = parent.parentNode) {
      if (parent.nodeName === 'w:fldSimple' && isToc(attr(parent as Element, 'w:instr') ?? '')) return true;
    }
    return false;
  }
}

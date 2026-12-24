/** Formula (MathML iz ugradjenog objekta) -> OMML. Nepoznati element daje svoju djecu, znakovi se ne gube. */
import { children, esc } from './reader.ts';

const run = (s: string) => (s ? `<m:r><m:t xml:space="preserve">${esc(s)}</m:t></m:r>` : '');

export function mathToOmml(el: Element): string {
  const name = el.localName, kids = children(el), arg = (i: number) => (kids[i] ? mathToOmml(kids[i]) : '');
  const all = () => kids.map(mathToOmml).join('');
  const box = (tag: string, i: number) => `<m:${tag}>${arg(i)}</m:${tag}>`;
  switch (name) {
    case 'annotation': case 'annotation-xml': return '';
    case 'mi': case 'mn': case 'mo': case 'mtext': case 'ms': return run(el.textContent ?? '');
    case 'mspace': return run(' ');
    case 'mfrac': return `<m:f>${box('num', 0)}${box('den', 1)}</m:f>`;
    case 'msup': case 'mover': return `<m:sSup>${box('e', 0)}${box('sup', 1)}</m:sSup>`;
    case 'msub': case 'munder': return `<m:sSub>${box('e', 0)}${box('sub', 1)}</m:sSub>`;
    case 'msubsup': case 'munderover': return `<m:sSubSup>${box('e', 0)}${box('sub', 1)}${box('sup', 2)}</m:sSubSup>`;
    case 'msqrt': return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${all()}</m:e></m:rad>`;
    case 'mroot': return `<m:rad>${box('deg', 1)}${box('e', 0)}</m:rad>`;
    case 'mtable': return `<m:m>${kids.map((r) => `<m:mr>${children(r).map((c) => `<m:e>${mathToOmml(c)}</m:e>`).join('')}</m:mr>`).join('')}</m:m>`;
    default: return all();
  }
}

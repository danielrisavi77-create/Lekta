import { parseXml } from '../docx/parser.ts';
import { tableLayoutTargets } from '../analysis/table-context.ts';
import { bodyChildren } from './element-caption-fixer.ts';
import type { DocxXmlParts, FixerOutput } from './fixers.ts';
import { patchParagraphTargets } from './xml-patch.ts';

// Ponovo provjeri raspored prije pisanja. Indeksi odlomaka iz pregleda mogu
// se razlikovati od položaja u XML-u zbog kontrola sadržaja i tekstnih okvira.
export function tableLayoutFixer(parts:DocxXmlParts, requested:unknown):FixerOutput {
  const skip:FixerOutput={parts,applied:false,beforeLabel:'',afterLabel:'',reason:'invalid-params'};
  const xml=parts.documentXml;
  const body=bodyChildren(xml);
  if(!body || !Array.isArray(requested) || !requested.length || /<!--|<!\[CDATA\[/.test(xml)) return skip;
  const doc=parseXml(xml);
  const nodes=Array.from(doc.getElementsByTagName('w:body')[0].childNodes).filter(n=>n.nodeType===1);
  const offsets=nodes.map((node,index)=>({node,index})).filter(({node})=>/^w:(p|tbl|sectPr|sdt)$/.test(node.nodeName));
  if(offsets.length!==body.children.length || offsets.some(({node},i)=>node.nodeName.toLowerCase()!=='w:'+body.children[i].tag)) return skip;
  const byIndex=new Map(offsets.map(({index},i)=>[index,body.children[i]]));
  const targets=tableLayoutTargets(doc);
  if(!targets.length) return {...skip,reason:'already-ok'};
  if(targets.length!==requested.length || targets.some((v,i)=>requested[i]!==v)) return skip;
  let documentXml=xml;
  for(const i of targets.reverse()) {
    const child=byIndex.get(i);
    if(!child || child.tag!=='p') return skip;
    const patch=patchParagraphTargets(child.xml,[{paragraphIndex:0,keepNext:true,keepLines:true}]);
    if(!patch.applied) return skip;
    documentXml=documentXml.slice(0,body.before.length+child.start)+patch.xml+documentXml.slice(body.before.length+child.end);
  }
  return {parts:{...parts,documentXml},applied:true,beforeLabel:'Naslov se može odvojiti od tablice',
    afterLabel:'Naslov ostaje uz tablicu pri prijelomu stranice'};
}

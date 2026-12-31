import type { HeadingCandidate } from './heading-structure';
import { brokenTocRows } from '../repair/non-heading-lines';
import { matchPageTail } from '../repair/page-tail';

type Row = {text:string; index?:number; headingLevel?:number|null; cell?:unknown; numbered?:boolean; decimalRoot?:boolean; runs?:Array<{bold?:boolean}>};
const prefix = /^(\d{1,2}(?:\.\d{1,2})*)(\.?)\s+\p{Lu}/u;

/** Redak rucno pisanog sadrzaja ("1. Uvod ........ 3" ili tabulator i broj stranice) nije naslov. */
export const TOC_LINE = /(?:\.{3,}|\u2026|\t)\s*(?:\d{1,4}|[ivxlc]+)\s*$/i;
const APPENDIX = /^(?:prilog|privitak|appendix)\s+[\dA-Z]+[.:-]?\s+/i;
const QUESTIONNAIRE = /\b(?:upitnik|anketa|questionnaire|survey)\b/i;
const QUESTION_NUMBER = /^\d+[.)]\s+/;
const NUMBERED_QUESTION = /^\d+[.)]\s+.+\?$/;
/** Ponudeni odgovor "150 – 300 km": raspon brojeva, ne broj poglavlja. */
const ANSWER_RANGE = /^\d[\d.,]*\s*[-\u2013]\s*\d/;
const titleKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\d]+/gu,' ').trim();

/**
 * Broj pitanja u upitniku nije broj poglavlja; hijerarhijski naslov ("2.1. Upute") ostaje. Upitnik
 * otvara prilog ili Heading 1 s tim imenom, a zatvara sljedeci takav odlomak. Zato popravak ne smije
 * pitanje upisati kao Heading 1: ostala pitanja bi ponovna analiza prijavila kao naslove.
 */
function questionnaireRows(rows: readonly Row[]): Set<number> {
  const out = new Set<number>();
  const texts = rows.map(r=>r.text.trim());
  const tocRows = brokenTocRows(rows);
  const lastAt = new Map(texts.map((t,i)=>[titleKey(t),i]));
  const lastItem = texts.reduce((last,t,i)=>QUESTION_NUMBER.test(t) ? i : last,-1);
  let open = false;
  for (const [i,t] of texts.entries()) {
    if (TOC_LINE.test(t) || tocRows.has(i)) continue;
    const heading = rows[i].headingLevel === 1;
    if (heading || APPENDIX.test(t)) {
      // Redak sadrzaja "Prilog 1. Anketni upitnik 45" ima istoimeni prilog s pitanjima kasnije u radu;
      // popis priloga na kraju rada nema pitanja iza sebe.
      const same = lastAt.get(titleKey(matchPageTail(t)?.[1] ?? t)) ?? i;
      const listed = !heading && same > i && same < lastItem;
      open = !listed && QUESTIONNAIRE.test(t);
    }
    const paired = NUMBERED_QUESTION.test(t) && [texts[i-1],texts[i+1]].some(q=>q && NUMBERED_QUESTION.test(q));
    if (paired || (open && (QUESTION_NUMBER.test(t) || ANSWER_RANGE.test(t)))) out.add(rows[i].index ?? i+1);
  }
  return out;
}

// Isti odlomak ne smije biti izuzet iz nalaza, a predodabran za stil naslova.
export function nonChapterRows(rows: readonly Row[], kind?:string) {
  const skip = questionnaireRows(rows);
  const texts = rows.map(r=>r.text.trim());
  let references = false;
  let questions = false;
  let outlineUntil = -1;
  for (const [i,t] of texts.entries()) {
    if (/^(?:inicijalno korištena literatura|popis inicijalno korištene literature)$/iu.test(t)) references = true;
    if (rows[i].headingLevel === 1 && !/literatur/iu.test(t)) references = false;
    if (/^anticipirana pitanja s odgovorima$/iu.test(t)) questions = true;
    else if (rows[i].headingLevel) questions = false;
    if (/^(?:(?:\d+\.|I\.)\s*)?(?:dispozicija rada|finalna struktura rada|sadržaj(?: diplomskog rada)?(?:\s*\((?:dispozicija|pregled).*)?)$/iu.test(t)) {
      // Niz planiranih poglavlja bez teksta između, do početka razrade.
      let j=i+1, n=0;
      for (;j<texts.length && j<i+150;j++) {
        const line=texts[j];
        if (!line || (!n && j===i+1 && /^Struktura u nastavku/i.test(line))) continue;
        if (line.length>155 || !prefix.test(line) || /[.!?]$/.test(line)) break;
        n++;
      }
      if (n>=5) outlineUntil=j;
    }
    if (!/^\d/.test(t)) continue;
    // Izvan potvrđenog popisa bibliografske retke ne isključujemo kao prozu.
    const prose = !/\((?:1[5-9]|20)\d{2}[a-z]?\)/i.test(t) && /^\d{1,2}\.\s+/.test(t) && t.length>60 &&
      (/[.!]$/.test(t) || /\n[^\n]*=/.test(t)) &&
      [texts[i-1],texts[i+1]].some(s=>s && /^\d{1,2}\.\s+/.test(s) && s.length>60);
    if (/^\d+\.\s+.*(?:\?|kategorija:).*\|$/iu.test(t) ||
        (i>0 && /^\d+(?:\.\d+)+\.?\s+.*\s\d{1,3}$/.test(t) &&
          [texts[i-1],texts[i+1]].some(v=>v && /^\d+(?:\.\d+)+\.?\s+.*\s\d{1,3}$/.test(v))) ||
        i<outlineUntil || prose || (references && /^\d+\.\s/.test(t)) ||
        (questions && /\?/.test(t)) || /^\d+\.\s+.+:\s*oko \d+ stranic/iu.test(t) ||
        /^\d+\s+(?:GB|MB|TB)\s+RAM[,;]$/i.test(t) || (t.match(/\|/g)?.length ?? 0)>=3 ||
        (kind==='questionnaire' && /^\d+[.)]\s/.test(t)) ||
        (kind==='presentation' && /^0\d\s/.test(t)) ||
        (kind==='bibliography' && /^\d+\.\s/.test(t)))
      skip.add(rows[i].index ?? i+1);
  }
  return skip;
}

// Pretvorba je dopuštena samo ako bi Word ponovio svaki izvorni broj.
export function decimalSequence(titles: string[]) {
  const path:number[]=[];
  let dot:boolean|undefined;
  let depth=0;
  if (titles.length<3) return;
  for (const t of titles) {
    const m=prefix.exec(t.trim());
    if (!m || (dot!==undefined && dot!==!!m[2])) return;
    dot=!!m[2];
    const parts=m[1].split('.');
    if (parts.length>path.length+1 || parts.length>9) return;
    path.length=parts.length;
    const last=path.length-1;
    path[last]=(path[last]??0)+1;
    if (path.join('.')!==m[1]) return;
    depth=Math.max(depth,path.length);
  }
  return {maxLevel:depth,format:'decimal' as const,trailingDot:dot};
}

export function chapterTargets(rows: readonly Row[], candidates: HeadingCandidate[], indices:number[], maxLevel:number) {
  const reported=new Set(indices);
  const known=new Map(candidates.filter(c=>c.selectedByDefault).map(c=>[c.paragraphIndex,c]));
  const used=new Set<string>();
  const repeated=new Set<string>();
  for (const row of rows) {
    const key=row.text.trim().toLowerCase().replace(/\s+/g,' ');
    if (used.has(key)) repeated.add(key);
    used.add(key);
  }
  // Word već numerira glavne naslove. Za prepoznavanje tražimo i dvije
  // neovisne potvrde iz redoslijeda ručno numeriranih potpoglavlja.
  const native = rows.filter(p=>p.decimalRoot && !p.cell && p.text.length<125 && /^\p{Lu}/u.test(p.text.trim()) &&
    !/^(?:izvor|slika|tablica|grafikon)\b/i.test(p.text.trim()));
  const start=native.findIndex(p=>/^uvod$/iu.test(p.text.trim()));
  const end=native.findIndex(p=>/^zaključak$/iu.test(p.text.trim()));
  const roots=new Map<number,number>();
  if (start>=0 && end>=start+2 && !rows.some(p=>p.headingLevel) && maxLevel>=2) {
    const group=native.slice(start,end+1);

    for (const [j,p] of group.entries()) {
      if (!p.index) continue;
      roots.set(p.index,j+1);
    }
    let current=0;
    const matches=new Set<number>();
    for (const row of rows) {
      if (roots.has(row.index!)) current=roots.get(row.index!)!;
      if (!reported.has(row.index!)) continue;
      const match=prefix.exec(row.text.trim());
      if (!current || !match?.[1].startsWith(current+'.')) { roots.clear(); break; }
      if (match[1]===current+'.1') matches.add(current);
    }
    if (matches.size<2) roots.clear();
  }
  const parents:string[]=[];
  const selected:HeadingCandidate[]=[];
  const seen=new Set<string>();
  let complete=true;
  const titles:string[]=[];
  for (const [i,p] of rows.entries()) {
    const index=p.index ?? i+1;
    const existing=p.headingLevel;
    if (roots.has(index)) {
      if (repeated.has(p.text.trim().toLowerCase().replace(/\s+/g,' '))) return {selected:[],numbering:undefined};
      parents.length=1;
      parents[0]=String(roots.get(index));
      complete=false;
      selected.push({paragraphIndex:index,text:p.text.trim(),proposedLevel:1,confidence:'high',score:9,
        evidence:['Wordov broj i podudarna potpoglavlja'],numbered:true,numberPrefix:null,existingHeading:false,selectedByDefault:true});
      continue;
    }
    if (p.decimalRoot && !existing && !/^https?:/i.test(p.text.trim())) {
      parents.length=0;
      complete=false;
    }
    if (!existing && !reported.has(index)) continue;
    const t=p.text.trim(), m=prefix.exec(t);
    if (!m || p.cell || p.numbered) {
      complete=false;
      if (existing) parents.length=0;
      continue;
    }
    const parts=m[1].split('.');
    const level=parts.length;
    const parent=parts.slice(0,-1).join('.');
    let candidate=known.get(index);
    // Iza podnaslova literature moraju slijediti zasebni URL-ovi, ne autorski zapisi.
    if (!candidate && !existing && level===2 && /^\d+\.\d+\.?\s+(?:internetske stranice|mrežni izvori|videa|videozapisi)$/iu.test(t) &&
        p.runs?.some(r=>r.bold) && [rows[i+1],rows[i+2]].every(q=>q && /^https?:\/\/\S+$/i.test(q.text.trim()))) {
      candidate={paragraphIndex:index,text:t,proposedLevel:level,confidence:'high',score:9,numbered:true,numberPrefix:m[1],
        existingHeading:false,selectedByDefault:true,evidence:['podnaslov s više poveznica']};
      complete=false;
    }
    if (existing && existing===level) {
      parents.length=level;
      parents[level-1]=m[1];
      complete=false;
      continue;
    }
    const duplicate=repeated.has(t.toLowerCase().replace(/\s+/g,' '));
    if (level>maxLevel || (level>1 && parents[level-2]!==parent) || duplicate ||
        (existing ? existing!==level : !candidate) || /\*\*|[|]|[,;?]$/.test(t)) {
      complete=false;
      parents.length=Math.min(parents.length,level-1);
      continue;
    }
    if (seen.has(m[1])) complete=false;
    seen.add(m[1]);
    parents.length=level;
    parents[level-1]=m[1];
    if (existing) { complete=false; continue; }
    if (!rows[i+1]?.text || rows[i+1].text.trim().length<55 || rows[i+1].cell || rows[i+1].headingLevel) complete=false;
    titles.push(t);
    selected.push({...candidate!,proposedLevel:level});
  }
  const numbering=complete && selected.length===reported.size ? decimalSequence(titles) : undefined;
  return {selected,numbering};
}

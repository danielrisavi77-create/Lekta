import {normalize, sectionName} from '../utils/helpers.ts';

type FrontRow = {text:string; cell?:unknown; styleId?:string|null; styleName?:string|null};

// FPZG, Upute za pisanje akademskih radova, str. 16, slike 3 i 4.
// Mentor je na potkoricama. Granica fizičke prve stranice i dalje vrijedi
// za provjeru redoslijeda, godine na koricama i popravke položaja.
export function mentorOnInnerCover(rows:readonly FrontRow[], profileId?:string|null) {
  if(!profileId?.startsWith('fpzg-')) return false;
  const lines=rows.slice(0,90).filter(p=>!p.cell && p.text.trim()).map(p=>p.text.trim());
  const boundary=lines.findIndex(t=>/^(?:izjav|zahval|predgovor|sadržaj|sažetak|abstract|(?:1\.?\s*)?uvod\b)/iu.test(t) || t.length>260);
  const front=lines.slice(0,boundary<0?lines.length:boundary);
  const names=front.map(normalize);
  const uni='sveucilisteuzagrebu', faculty='fakultetpolitickihznanosti';
  const first=names.indexOf(uni), second=names.indexOf(uni,first+1);
  if(first<0 || first>2 || second<0 || names[first+1]!==faculty || names[second+1]!==faculty) return false;
  const outer=names.slice(first+2,second);
  const kind=outer.find(s=>/^(?:diplomski|zavrsni|specijalisticki)rad$/u.test(s));
  if(!kind) return false;
  const work=names.indexOf(kind,second+2);
  if(work<0 || work-second>10) return false;
  // Uz ponovljeni naziv ustanove i vrstu rada tražimo i isti naslov.
  const title=names[work-1];
  if(title.length<10 || title!==outer[outer.indexOf(kind)-1] || /studij/u.test(title.slice(0,12))) return false;
  const mentor=front[work+1]??'';
  if(!/^mentor(?:ica|\/ica)?\s*:\s*/iu.test(mentor) || /[\[\]<>_]|ime i prezime/iu.test(mentor)) return false;
  const value=mentor.slice(mentor.indexOf(':')+1).trim();
  return /^(?:(?:prof|doc|izv|dr|sc|mr|asist)\.\s*)*\p{Lu}[\p{L}’-]+(?:\s+\p{Lu}[\p{L}’-]+){1,4}$/u.test(value)
    && /^student(?:ica|\/ica)?\s*:/iu.test(front[work+2]??'');
}

// U nazivu ustanove i oznaci vrste rada može stajati genitiv.
// Uspoređuj samo cijele oznake na samoj naslovnici.
export function coverSearchText(rows:readonly FrontRow[]) {
  return rows.map((row,i)=>{
    const text=normalize(row.text);
    if(text==='pravnifakultetsveucilistauzagrebu') return text+' sveucilisteuzagrebu';
    const title=rows[i+1]?.text.trim()??'';
    if(/^naziv diplomskog rada\s*:\s*$/iu.test(row.text.trim()) && title.length>=8 &&
       !/[:_\[\]<>]/u.test(title) && !/^(?:mentor|ime i prezime|naslov rada|student)/iu.test(title))
      return text+' diplomskirad';
    return text;
  }).join(' ');
}

// Sažetak na kraju rada ima prednost pred retkom iz sadržaja.
export function findFrontSectionIndex(rows:readonly FrontRow[],terms:readonly string[]) {
  const wanted=terms.map(normalize);
  const intro=rows.findIndex(p=>['uvod','introduction'].includes(sectionName(p.text)));
  const candidates:number[]=[];
  rows.forEach((p,i)=>{
    if(/^(?:toc|sadrzaj|contents)\d+$/u.test(normalize(p.styleId)) ||
       /^(?:toc|sadrzaj|contents)\d+$/u.test(normalize(p.styleName)) ||
       /(?:\t|\.{2,}|…)\s*(?:\d{1,4}|[ivxlcdm]+)\s*$/iu.test(p.text)) return;
    const name=sectionName(p.text);
    if(wanted.some(t=>name===t || name.startsWith(t))) candidates.push(i);
  });
  const front=candidates.filter(i=>intro<0 || i<intro);
  return (front.length?front:candidates).at(-1)??-1;
}

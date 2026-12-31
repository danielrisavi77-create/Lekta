import { croatianSurnameStems } from './author-year.ts';

type Entry = {author:string;year:string;text:string;glava?:string};
type Citation = {author:string;year:string;raw:string;p:number;kind:string};

// A statute has an identifying title and gazette issue(s), not a personal author.
// Do not infer publication dates from the last two digits of an issue.
export function isGazetteStatute(text:string) {
  const entry=text.trim().replace(/^(?:\[\d+\]|\d+[.)])\s+/u,'');
  const gazette=/[.,]\s*(?:Narodne novine|NN)(?:\s+[–-]\s+Međunarodni ugovori)?,?\s+(?:br\.\s*)?/iu.exec(entry);
  if(!gazette) return false;
  const title=entry.slice(0,gazette.index);
  const issues=entry.slice(gazette.index+gazette[0].length);
  const validTitle=/^(?:Zakon o |Uredba o |Odluka o |Pravilnik o |Konvencija o |Europska konvencija za |Strategija |Hrvatski standardi |Ustav )\p{L}[\p{L}\s-]{2,150}$/iu.test(title)
    || /^\p{L}{3,30} zakon$/iu.test(title)
    || /^(?:Ministarstvo [\p{L} -]{3,110}\. )?Tehnički propis za \p{L}[\p{L} -]{2,100}$/iu.test(title);
  return validTitle && /^[1-9]\d{0,2}\/(?:\d{2}|(?:19|20)\d{2})(?:,\s*[1-9]\d{0,2}\/(?:\d{2}|(?:19|20)\d{2}))*(?:\s+i\s+[1-9]\d{0,2}\/(?:\d{2}|(?:19|20)\d{2}))?\.?$/u.test(issues);
}

/** Isti naziv ustanove u punom i kracem zapisu: "RH", "EU" i "prostornoga/prostornog". */
const kanon=(s:string)=>s.replace(/(?<!\p{L})RH(?!\p{L})/gu,'Republike Hrvatske').replace(/(?<!\p{L})EU(?!\p{L})/gu,'Europske unije')
  .toLowerCase().replace(/(\p{L}{3,}og)a(?!\p{L})/gu,'$1').replace(/\s+/g,' ').trim();

/** Nazivi pod kojima se zapis smije citirati, svi procitani iz samog zapisa. */
function naziviZapisa(r:Entry) {
  const bezZagrade=r.author.split(/\s+\(/)[0];
  const out=[r.author,bezZagrade];
  // "Zavod za more.org" i "ABCDE.edu"; jednu obicnu rijec ("Glasnik.hr") ne izjednacuj s nazivom bez domene.
  const domena=/^(.{2,}?)\.\s?(?:org|com|net|edu|int|eu|hr)$/iu.exec(bezZagrade);
  if(domena && (domena[1].includes(' ') || /^\p{Lu}{2,10}$/u.test(domena[1]))) out.push(domena[1]);
  // Ustanova sa zarezom u imenu; iza zareza je malo slovo, pa "Prezime, Ime" ne prolazi.
  const glava=r.text.slice(0,Math.max(0,r.text.indexOf('('+r.year))).trim();
  if(/^\p{Lu}[^,()]* [^,()]*, \p{Ll}[^()]*$/u.test(glava)) out.push(glava);
  return [...new Set(out.map(kanon))].filter(Boolean);
}
const zavrsavaNazivom=(prije:string,naziv:string)=> {
  const k=kanon(prije);
  return k===naziv || (k.endsWith(naziv) && !/[\p{L}\d.-]/u.test(k[k.length-naziv.length-1]));
};
/** "Dom (2021)" iza "Harbour": pripada li SVAKO pojavljivanje istom visedijelnom nazivu iz literature. */
function visedijelniNaziv(c:Citation, group:Entry[], text:string) {
  const mjesta:string[]=[];
  for(let i=text.indexOf(c.raw);i>=0;i=text.indexOf(c.raw,i+1)) mjesta.push(text.slice(0,i)+c.raw.split(/\s*\(/)[0]);
  const hits=group.filter(r=>naziviZapisa(r).some(n=>n.includes(' ') && mjesta.length>0 && mjesta.every(m=>zavrsavaNazivom(m,n))));
  return hits.length===1 ? hits[0].author : undefined;
}

/** Autorski dio zapisa; uz "———. 2012" to je dio prethodnog zapisa istog autora. */
const glava=(r:Entry)=>(r.glava ?? r.text).replace(/^\s*(?:\[\d+\]|\d+[.)])\s*/,'').split(/[(\d]/)[0];
/** Ime ispred prezimena odgovara zapisu "Prezime, Ime" ili "Prezime, I."; drugo ime ga ne potvrdjuje. */
function imePotvrdeno(r:Entry, ime:string) {
  const [prezime,ostatak='']=glava(r).split(/,\s*/);
  if(prezime.trim()!==r.author) return false;
  const oblici=[ime.toLowerCase(),...croatianSurnameStems(ime)];
  return ostatak.trim().split(/\s+/).slice(0,2).some(w=>oblici.includes(w.replace(/\.$/,'').toLowerCase()) || (/^\p{Lu}\.$/u.test(w) && w[0]===ime[0]));
}
const prezimeOdgovara=(r:Entry, prezime:string)=>r.author===prezime || croatianSurnameStems(prezime).includes(r.author.toLowerCase());
const GLAGOL_NAVODENJA=/(?<!\p{L})(?:ističe|navodi|tvrdi|smatra|piše|zaključuje|upozorava|objašnjava|naglašava|primjećuje)\s$/iu;

// Confirm ambiguous narrative forms against the document's own bibliography.
// Keep the original text and paragraph number so that findings remain traceable.
export function confirmedAuthor(c:Citation, group:Entry[], text:string) {
  const candidates = new Set<string>();
  const name=c.author;
  if(c.kind==='narrative') {
    // Oba prezimena u genitivu traže jedinstven bibliografski par iste godine.
    const pair = /^(\p{Lu}[\p{L}’-]{3,})og i (\p{Lu}[\p{L}’-]{3,})a \(/u.exec(c.raw);
    if (pair && name === pair[1]+'og') {
      const first = pair[1]+'y';
      const entries = group.filter(r => r.author === first && r.year === c.year);
      if (entries.length === 1 && new RegExp('^'+first+', [^,()]+, (?:&|i) '+pair[2]+', ').test(entries[0].text)) return first;
    }
    // Posvojni pridjev ili kratica u padežu. Ne skraćuj stvarno prezime u literaturi.
    const stem=/^(\p{Lu}[\p{L}’-]{3,}?)(?:ov|ev|jev)(?:a|o|e|oj|im|om|u|og|ih|ima)?$/u.exec(name);
    if(stem) {
      candidates.add(stem[1]);
      if(name.includes('jev')) candidates.add(name.replace(/jev(?:a|o|e|oj|im|om|u|og|ih|ima)?$/u,''));
    }
    // Posvojni pridjev na -in ("Sosina" od Sosa). Obican padez prezimena na -in ima prednost.
    const zenski=/^(\p{Lu}[\p{L}’-]{2,}?)in(?:a|o|e|oj|im|om|u|og|ih|ima)$/u.exec(name);
    if(zenski && !group.some(r=>prezimeOdgovara(r,name))) {
      if(zenski[1].length>=4) candidates.add(zenski[1]);
      candidates.add(zenski[1]+'a');
    }
    const acronym=/^(\p{Lu}{2,10})-(?:a|e|u|om)$/u.exec(name);
    if(acronym) for(const r of group) {
      if(r.author.split(/\s+\(/)[0]===acronym[1]) candidates.add(r.author);
    }
    if (/^\p{Lu}\p{Ll}{4,}la$/u.test(name)) candidates.add(name.slice(0,-1)+'o');
  } else {
    // Posredna citatnica „A u B” traži izvor B iz iste godine.
    const via=/^.{2,80}\s+u\s+(\p{Lu}[\p{L}’'-]{2,})$/u.exec(name);
    if(via && /[:,]\s*\d/.test(c.raw.split(c.year).pop() || '')) candidates.add(via[1]);
    for(const r of group) {
      if(/^Zakon\s+o\s+/i.test(name) && r.text.startsWith(name+'. Narodne novine ') &&
        r.text.split('Preuzeto')[0].includes('/'+c.year)) candidates.add(r.author);
      if(/^Nacionalni plan /i.test(name) && r.text.startsWith(name+' za razdoblje od '+c.year+'.')) candidates.add(r.author);
      if(/^[\w-]+\.hr$/i.test(name) && new RegExp('https?://(?:www\\.)?'+name.replace('.', '\\.')+'(?:/|\\s|$)','i').test(r.text)) candidates.add(r.author);
    }
    // Inicijal ispred prezimena: "(A. Kos 2019)" potvrdjuje samo zapis "Kos, A..." ili "Kos, Ana".
    const inicijal=/^(\p{Lu})\.[\s-]*(?:\p{Lu}\.[\s-]*){0,2}(\p{Lu}\p{Ll}[\p{L}’-]+)$/u.exec(name);
    const poInicijalu=inicijal && group.find(r=>r.author===inicijal[2] && glava(r).split(/,\s*/)[1]?.startsWith(inicijal[1]));
    if(poInicijalu) return poInicijalu.author;
    if(name.endsWith(' u BiH')) {
      const title=name.slice(0,-3)+'Bosni i Hercegovini';
      for(const r of group) if(r.author.split(/\s+\(/)[0]===title) candidates.add(r.author);
    }
  }
  const matches=group.filter(r=>candidates.has(r.author));
  if(matches.length===1) return matches[0].author;
  if(c.kind!=='narrative')return;
  const pos=text.indexOf(c.raw);
  if(pos<0 || text.lastIndexOf(c.raw)!==pos)return;
  // Naslov knjige može završiti riječju koja izgleda kao prezime.
  const before=text.slice(Math.max(0,pos-120),pos);
  if(!/\b(?:knjig[aeiu]|zborniku|djelu)\s+/iu.test(before))return;
  const words=(before+name).split(/\s+/);
  const hits=group.filter(r=> {
    const rest=r.text.slice(r.text.indexOf(r.year)+r.year.length).replace(/^[).\s]+/,'');
    for(let i=0;i<words.length-2;i++){
      const title=words.slice(i).join(' ');
      if(title.length>=10 && (rest.startsWith(title+'.') || rest.startsWith(title+':')))return true;
    }
    return false;
  });
  return hits.length===1 ? hits[0].author : undefined;
}

export function contextualCitations(paragraphs:{text:string}[], refs:Entry[], original:Citation[]) {
  const years=new Map<string,Entry[]>();
  for (const r of refs) {
    if (!r.year || !r.author) continue;
    const group=years.get(r.year) ?? [];
    group.push(r);
    years.set(r.year,group);
  }
  const result:Citation[]=[];
  for(const c of original) {
    // Dvije godine istog ustavnog teksta nisu dva zasebna izvora.
    const period=/^(Ustav [\p{L} ]+),\s*((?:19|20)\d\d)\/((?:19|20)\d\d)/u.exec(c.raw.slice(1));
    if(period && c.author===period[1] && c.year===period[3] &&
       years.get(period[2])?.some(r=>r.text.startsWith(c.author+' ('+period[2]+'/'+c.year+')'))) continue;
    const group=years.get(c.year);
    if (!group || group.some(r=>r.author===c.author)) {result.push(c);continue}
    const text=paragraphs[c.p-1]?.text ?? '';
    const naziv=c.kind==='narrative' ? visedijelniNaziv(c,group,text)
      : group.find(r=>naziviZapisa(r).includes(kanon(c.author)))?.author;
    if(naziv){result.push({...c,author:naziv});continue}
    // "(Autor u Urednik, 2005)": poglavlje je citirano samo ako mu zapis imenuje tog urednika.
    const poglavlje=c.kind==='narrative' ? null : /^(\p{Lu}[\p{L}’-]+) u (\p{Lu}[\p{L}’-]+)$/u.exec(c.author);
    const uZborniku=poglavlje ? group.filter(r=>r.author===poglavlje[1] &&
      (r.text.split(/\sU:\s/)[1]?.split('(')[0].split(/[^\p{L}’-]+/u).includes(poglavlje[2]))) : [];
    if(uZborniku.length===1) result.push({...c,author:uZborniku[0].author});
    const confirmed=confirmedAuthor(c,group,text);
    if(confirmed){result.push({...c,author:confirmed});continue}
    if(uZborniku.length===1) continue;
    if (c.kind==='narrative') {
      const pair=/^(?:Strukturno|Institucionalno|Primjerice|Nadalje|Međutim|Konačno),\s+(\p{Lu}[\p{L}’-]+)\s+i\s+(\p{Lu}[\p{L}’-]+)\s+\(/u.exec(c.raw);
      if (pair && group.some(r=>r.author===pair[1] && r.text.split('(')[0].split(/[^\p{L}’-]+/u).includes(pair[2]))) {
        result.push({...c,author:pair[1]});continue;
      }
      // A collection title followed by its year is not a surname. Require
      // the same full title in a chapter reference from that year.
      const pos=text.indexOf(c.raw);
      const title=/(?:zbornik|zborniku|knjiga|knjizi)\s+([\p{L}’ -]{3,90} )$/iu.exec(text.slice(Math.max(0,pos-100),pos));
      if (pos>=0 && title && text.lastIndexOf(c.raw)===pos &&
          group.some(r=>r.text.includes(title[1]+c.author+' ('))) continue;
    }
    if (/^[A-Z]{4,10}$/.test(c.author)) {
      const matches=group.filter(r=>r.text.split('(')[0].trim().split(/\s+/).filter(w=>/^[A-Z]/.test(w)).map(w=>w[0]).join('')===c.author &&
        r.text.split(/[^\p{L}]+/u).includes(c.author));
      if(matches.length===1){result.push({...c,author:matches[0].author});continue}
    }
    result.push(c);
  }
  // Slovo iza dvotocke ("2024: A") razlikuje zapise iste ustanove i godine. Zapisi dijele autora i godinu, pa se
  // potvrdjuju tek kad je svako slovo citirano; inace bi citat A sakrio necitirani B.
  const slova=new Map<string,Set<string>>();
  const DIO=/^(?:(?:vidi|usp\.?|prema)\s+)?(.{2,200}?),?\s*((?:18|19|20)\d{2}[a-z]?)(?:\s*:\s*([A-Z])(?!\p{L}))?(?!\d)/u;
  const dijelovi=paragraphs.map(({text})=>[...text.matchAll(/\(([^()]{5,400})\)/g)].flatMap(m=>m[1].split(';').map(d=>DIO.exec(d.trim()))).filter(d=>d!==null));
  for(const d of dijelovi.flat()) if(d[3]) {
    const key=kanon(d[1])+'|'+d[2];
    slova.set(key,(slova.get(key) ?? new Set()).add(d[3]));
  }
  const seen=new Set(result.map(c=>[c.p,c.author,c.year].join('|')));
  paragraphs.forEach(({text},i)=>{
    function add(r:Entry,raw:string) {
      const key=[i+1,r.author,r.year].join('|');
      if(seen.has(key))return;
      seen.add(key);
      result.push({author:r.author,year:r.year,p:i+1,kind:'narrative',raw});
    }
    // Naziv iz zagrade jednak nazivu iz zapisa: "(obzor, 2026)", "(Intervju 1, 2016)", "(Ministarstvo A, b i c, 2025)".
    for(const d of dijelovi[i]) {
      // Obicno prezime vec cita parser; ovdje bi izvornik iz "(Prvi, 1975, u: Drugi, 2019)" ispao citiran.
      if(/^\p{Lu}[\p{L}’-]+$/u.test(d[1])) continue;
      const naziv=kanon(d[1]);
      const hits=(years.get(d[2])??[]).filter(r=>naziviZapisa(r).includes(naziv));
      const oznake=hits.map(r=>new RegExp('\\('+r.year+'\\s*:\\s*([A-Z])\\)').exec(r.text)?.[1]).filter(o=>o!==undefined);
      if(oznake.every(o=>slova.get(naziv+'|'+d[2])?.has(o))) for(const r of hits) add(r,d[0]);
    }
    // Ustavni zakon potvrđuje samo isti naslov s istim identifikatorom.
    for(const m of text.matchAll(/\bUstav Republike \p{Lu}\p{L}+, ustavni zakon br\. \d+\/((?:19|20)\d{2}) Sb\./gu)){
      for(const r of years.get(m[1])??[]) if(r.text.startsWith(m[0])) add(r,m[0]);
    }
    // Isti broj glasila može označavati više akata. Potvrdi i naslov.
    for(const m of text.matchAll(/\b(Zakon)(?:a|u|om)? (o [\p{L} -]{4,150}) \((?:Narodne novine|NN),? (\d{1,3}\/((?:19|20)\d\d))\)/gu)){
      const name=m[1]+' '+m[2];
      for(const r of years.get(m[4])??[]) if(r.author===name && r.text===name+', Narodne novine, '+m[3]+'.') add(r,m[0]);
      // Isti akt sa zasebnom godinom iza naslova: "(2026) Narodne novine, br. 45/2026."
      for(const r of years.get(m[4])??[]) if(r.text.replace(' br. ',' ')===name+' ('+r.year+') Narodne novine, '+m[3]+'.') add(r,m[0]);
    }
    for(const m of text.matchAll(/\bDugoročn(?:i|og) plan(?:a)? razvoja (\p{Lu}[\p{L} -]{3,80}) ((?:19|20)\d\d)\. do ((?:19|20)\d\d)\. godine[^.!?]{0,80}\((?:Narodne novine|NN),? (\d{1,3}\/\d{2})\)/gu)){
      const title='Dugoročni plan razvoja '+m[1]+' Republike Hrvatske '+m[2]+'. – '+m[3]+'.';
      for(const r of years.get(m[2])??[]) if(r.text===title+', Narodne novine, '+m[4]+'.') add(r,m[0]);
    }
    // Prihvati točnu oznaku u jednom od dvaju oblika samo uz jedinstveni zapis.
    for(const m of text.matchAll(/(?<![\p{L}\d])Direktiv(?:a|u|i|e|om)\s+(\(EU\)\s+)?((?:19|20)\d\d)\/([1-9]\d{0,5})(\/EU)?(?![\p{L}\d/])/gu)){
      if(Boolean(m[1])===Boolean(m[4])) continue;
      const directive='Direktiva '+(m[1]?'(EU) ':'')+m[2]+'/'+m[3]+(m[4]??'');
      const matches=(years.get(m[2])??[]).filter(r=>r.text.startsWith(directive+' '));
      if(matches.length===1) add(matches[0],m[0]);
    }
    // Ista uredba na hrvatskom; u tekstu smije stajati i bez oznake u zagradi.
    for(const m of text.matchAll(/(?<!\p{L})Uredb(?:a|u|i|e|om)\s+(\([^()]{2,30}\)\s+)?((?:19|20)\d\d\/\d{1,6})(?![\p{L}\d/])/gu)){
      const hits=(years.get(m[2].slice(0,4))??[]).filter(r=>{
        const z=/^Uredba (\([^()]{2,30}\)\s+)?((?:19|20)\d\d\/\d{1,6})(?!\d)/u.exec(r.text);
        return z?.[2]===m[2] && (!m[1] || z[1]===m[1]);
      });
      if(hits.length===1) add(hits[0],m[0]);
    }
    for(const m of text.matchAll(/\bUredb(?:a|u|i|e|om)\s+\(EU\)\s+((?:19|20)\d\d)\/(\d{1,6})\b/gu)){
      const id='Regulation (EU) '+m[1]+'/'+m[2];
      for(const r of years.get(m[1])??[])if(r.text.startsWith(id+' '))add(r,m[0]);
    }
    for(const m of text.matchAll(/\(((?:18|19|20)\d{2}[a-z]?)(?:\.|:\s*\d+(?:[–-]\d+)?|,\s*(?:str|s|pp?)\.\s*\d+(?:\s*[–-]\s*\d+)?)?\)/gu)){
      const group=years.get(m[1]) ?? [];
      const before=text.slice(Math.max(0,m.index-150),m.index).trimEnd();
      const last=/(?<!\p{L})(\p{Lu}[\p{L}’-]+)(?:\s+i\s+(?:dr\.?|suradni(?:ka|ci)|\p{Lu}[\p{L}’-]+))?$/u.exec(before);
      const given=last && /(?:^|\s)(\p{Lu}\p{Ll}{2,})\s+$/u.exec(before.slice(0,last.index))?.[1];
      // Puno ime ispred prezimena, i uz drugog autora: "Prema Ani Kos (2019: 4)", "Ana Kos i Ivo Lah (2019)".
      const puno=/(?<!\p{L})(\p{Lu}\p{Ll}{2,})\s+(?:\p{Lu}\.\s*){0,2}(\p{Lu}[\p{L}’-]+)(?:\s+(?:i|and|&)\s+\p{Lu}\p{Ll}{2,}\s+(?:\p{Lu}\.\s*){0,2}(\p{Lu}[\p{L}’-]+))?$/u.exec(before);
      if(puno) {
        const isti=group.filter(r=>prezimeOdgovara(r,puno[2]));
        const hits=isti.filter(r=>imePotvrdeno(r,puno[1]) && (!puno[3] || glava(r).split(/[^\p{L}’-]+/u).slice(1)
          .some(w=>w===puno[3] || croatianSurnameStems(puno[3]).includes(w.toLowerCase()))));
        for(const r of hits) add(r,puno[0]+' '+m[0]);
        // Uz glagol navodjenja je to citatnica i kad zapisa u literaturi nema.
        const potvrden=group.some(r=>naziviZapisa(r).some(n=>zavrsavaNazivom(before,n)));
        if(!isti.length && !potvrden && GLAGOL_NAVODENJA.test(before.slice(0,puno.index)) &&
           !result.some(c=>c.p===i+1 && c.year===m[1] && c.author===puno[2]))
          result.push({author:puno[2],year:m[1],p:i+1,kind:'narrative',raw:puno[0]+' '+m[0]});
      }
      const title=/\b(?:knjizi|knjiga|djelu)\s+(.{5,100})$/iu.exec(before)?.[1];
      const names=given ? [given,given.replace(/a$/,'')] : [];
      // Dvostruko prezime drugog autora, potvrđeno u istom zapisu.
      const pair=/(?<!\p{L})(\p{Lu}[\p{L}’-]+) i (\p{Lu}[\p{L}’-]+ \p{Lu}[\p{L}’-]+)$/u.exec(before);
      if(pair) {
        const hits=group.filter(r=>r.author===pair[1] && r.text.startsWith(pair[1]+', ') && r.text.split('(')[0].includes(' i '+pair[2]+', '));
        if(hits.length===1) add(hits[0],pair[0]+' '+m[0]);
      }
      // Strano prezime na -i s hrvatskim genitivnim nastavkom -ja.
      if(given && last && /ija$/u.test(last[1])) {
        const root=last[1].slice(0,-2);
        const hits=group.filter(r=>r.author===root && (r.text.startsWith(root+', '+given[0]+'. ') || imePotvrdeno(r,given)));
        if(root.length>=4 && hits.length===1 && !group.some(r=>r.author===last[1])) add(hits[0],last[0]+' '+m[0]);
      }
      const stems=given && last ? croatianSurnameStems(last[1]) : [];
      for(const r of group) {
        const name=r.author;
        if((name.includes(' ') && (before===name || before.endsWith(' '+name))) ||
          naziviZapisa(r).some(n=>/[ .\d]/.test(n) && zavrsavaNazivom(before,n)) || (/^\p{Ll}/u.test(name) && zavrsavaNazivom(before,kanon(name)))) {
          add(r,name+' '+m[0]);continue;
        }
        if(last && ((name===last[1] && (m[0].endsWith('.)') || / i (?:dr\.?|suradni(?:ka|ci))$/.test(last[0]))) ||
          (stems.includes(name.toLowerCase()) && names.some(first=>
            r.text.split('(')[0].split(/\s+i\s+/).some(part=>part.trim().startsWith(name+', '+first+' ') || part.trim()===name+', '+first))))) {
          add(r,last[0]+' '+m[0]);continue;
        }
        if(title && r.text.includes('('+r.year+') '+title+'.') && text.slice(m.index+m[0].length).trimStart().split(/[^\p{L}’-]/u)[0]===name)
          add(r,title+' '+m[0]);
      }
    }
    // "u radovima Kovača (2008, 2009)": svaka godina treba vlastiti zapis istog autora.
    for(const m of text.matchAll(/\(((?:18|19|20)\d{2}[a-z]?(?:(?:\s*[,;]\s*|\s+i\s+)(?:18|19|20)\d{2}[a-z]?)+)\)/gu)){
      const autor=/(?:^|[^\p{L}])(?:(?!Prema\s)(\p{Lu}\p{Ll}{2,})\s+)?(\p{Lu}[\p{L}’-]+)$/u.exec(text.slice(Math.max(0,m.index-80),m.index).trimEnd());
      if(!autor) continue;
      for(const y of m[1].match(/\d{4}[a-z]?/g) ?? []) for(const r of years.get(y) ?? [])
        if(prezimeOdgovara(r,autor[2]) && (!autor[1] || imePotvrdeno(r,autor[1]))) add(r,autor[2]+' '+m[0]);
    }
  });
  return result;
}

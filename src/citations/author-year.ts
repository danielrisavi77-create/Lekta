/**
 * Autor-godina citatni engine izvucen iz monolita (src/main.ts), korak 6 porta enginea.
 *
 * Ekstrakcija autor-godina citatnica i popisa literature (bibliografije). Tijela prepisana
 * 1:1 pa golden snapshoti (FPZG autor-godina dokumenti) ostaju nepromijenjeni.
 *
 * Tipizirano na granici (`: any` za dinamicne citatne strukture i inline callbacke),
 * bez promjene ponasanja; golden snapshoti ostaju nepromijenjeni.
 */
import { sourceList } from '../analysis/basic-section-variants.ts';
import { normalize, sectionName } from '../utils/helpers.ts';
import { bezPristupaIAdresa, godinaURecenici, imaDatumPristupa, jeMjesec, nazivPrijeDatuma, ostatakDatuma } from './zapis-datumi.ts';

// "Prema: Prezime, Ime (2015a)": zapis iz literature uz oznaku izvora ili na pocetku odlomka. Bez toga se ne
// razlikuje od "Nadalje, Prezime (2015)", pa na pocetku odlomka iza zagrade mora slijediti ". Naslov".
const IME_U_ZAPISU="\\p{Lu}[\\p{L}'’-]+(?:\\s\\p{Lu}[\\p{L}'’-]+)?,\\s\\p{Lu}[\\p{L}'’-]+(?:\\s\\p{Lu}\\.)?";
const ZAPIS_U_TEKSTU=new RegExp(`(^\\s*|(?<!\\p{L})(?:izvor|prema|source|vidi|usp\\.?|preuzeto iz|adapted from)\\s?:\\s*)(${IME_U_ZAPISU}(?:\\s(?:i|and|&)\\s${IME_U_ZAPISU})?)\\s*\\((?:18|19|20)\\d{2}[a-z]?\\)(?=(\\.\\s*["„“«]?\\p{Lu})?)`,'giu');
interface ZapisUTekstu { start: number; end: number; prezime: string }
function zapisiUTekstu(text: string): ZapisUTekstu[]{
 const out: ZapisUTekstu[]=[];
 for(const m of text.matchAll(ZAPIS_U_TEKSTU)){
  // Zastavica `i` sluzi samo oznaci izvora; imena moraju poceti velikim slovom.
  if((!m[1].trim()&&!m[3])||!m[2].split(/,?\s+/).every(w=>/^(?:i|and|&|\p{Lu}.*)$/u.test(w)))continue;
  out.push({start:m.index+m[1].length,end:m.index+m[0].length,prezime:m[2].split(',')[0].trim()})
 }
 return out
}
// Zatvoren popis mjesta i drzava u lokativu ili akuzativu ("u Hrvatskoj", "u Splitu") i drzava u genitivu.
// Kratice stranaka i nazivi koji su i prezimena namjerno nisu ovdje: za njih nalaz ostaje.
const PRIDJEVNE='(?:Hrvat|Polj|Mađar|Nizozem|Dan|Šved|Fin|Tur|Ir|Engle|Francu|Španjol|Škot|Bugar|Rumunj)sk|(?:Njemač|Češ|Slovač|Čehoslovač|Grč|Norveš)k';
const DRZAVE='Srbij|Austrij|Italij|Slovenij|Rusij|Belgij|Britanij|Makedonij|Albanij|Jugoslavij|Ukrajin|Europ';
const U_MJESTU=new RegExp(`^(?:(?:${PRIDJEVNE})(?:oj|u)|(?:${DRZAVE})[iu]|Bosni|Dalmaciji|Slavoniji|Istri|Kosovu|Zagrebu|Splitu|Rijeci|Osijeku|Zadru|Vukovaru|Dubrovniku|Šibeniku|Varaždinu|Karlovcu|Sisku|Puli|Beogradu|Sarajevu|Mostaru|Ljubljani|Bruxellesu|Beču|Parizu|Londonu)$`,'u');
const DRZAVE_GENITIV=new RegExp(`^(?:(?:${PRIDJEVNE})e|(?:${DRZAVE})e)$`,'u');
const DOGADAJ=/(?<!\p{L})(?:osamostaljenj|neovisnost|raspad|priznanj|pristupanj|ulask|ulazak)\p{L}*\s$/iu;
// Ustanova ili djelo u istoj recenici ("Prema Institutu u Zagrebu (2019)") moze biti izvor, pa nalaz ostaje.
const MOGUCI_IZVOR=/(?<!\p{L})(?:prema|autor|vlad|ministarst|zavod|institut|fakultet|sveučiliš|agencij|ured|cent[ae]?r|udrug|komor|bank|sabor|sud|akademij|mrež|knji[gz]|član(?:ak|k|c)|studij|zborni|djel[aou]|izvješ|izvještaj|istraživanj|analiz|rad(?:u|a|om)?(?!\p{L})|naslov)/iu;
function mjestoPrijeZagrade(text: string,start: number,ime: string){
 const recenica=text.slice(Math.max(0,start-120),start).split(/[.!?;]\s/).pop() ?? '';
 if(MOGUCI_IZVOR.test(recenica))return false;
 return (/(?<!\p{L})u\s$/iu.test(recenica)&&U_MJESTU.test(ime))||(DOGADAJ.test(recenica)&&DRZAVE_GENITIV.test(ime))
}
/** Naslov u navodnicima ("„Naslov (1971)“"), mjesec ("Listopad (2014)") i mjesto ("u Splitu (2019)") nisu autori. */
function nijeAutorPrijeZagrade(text: string,start: number,end: number,ime: string){
 return jeMjesec(ime)||mjestoPrijeZagrade(text,start,ime)||(/^["”“»]/.test(text.slice(end))&&/[„“«"][^„”“«»"]*$/.test(text.slice(Math.max(0,start-120),start)))
}

// Veznik na pocetku recenice nije prvi autor niza: "Moreover, Kos and Lah (2010)".
const VEZNIK=/^(?:Accordingly|Additionally|Afterwards|Alternatively|Consequently|Conversely|Finally|Furthermore|Hence|However|Importantly|Indeed|Instead|Later|Likewise|Meanwhile|Moreover|Nevertheless|Nonetheless|Notably|Overall|Recently|Similarly|Specifically|Subsequently|Therefore|Thus|Dakle|Ipak|Naime|Naposljetku|Posljedično|Slično|Stoga|Također|Zatim)\s*,/u;
/** "———. 2012" (Chicago, Zotero): isti autor kao u zapisu neposredno iznad. Crtica kao oznaka natuknice nije to. */
export const PONOVLJEN_AUTOR=/^\s*(?:(?:[—―–-]\s?){3,}|_{3,}|[—―]{1,2})[\s.,]*(?=\(?(?:18|19|20)\d{2}|(?:eds?|ur|trans)\.|(?:and|i|&)\s)/u;
/** Siri oblik, i "---. Naslov": zapis bez vlastitog autora cita se samo uz zapis iznad, i kad mu autor nije razrijesen. */
export function bezVlastitogAutora(zapis: string): boolean {
 const tekst=zapis.replace(/^\s*(?:\[\d+\.?\]\.?|\d+[.)])\s*/u,'');
 return /^\s*(?:(?:[—―–-]\s?){3,}|_{3,}|[—―]{1,2}\s*[.,])/u.test(tekst)||PONOVLJEN_AUTOR.test(tekst);
}

function citationAuthor(raw: any){
 let a=String(raw||'').replace(/^[\s,;:]+|[\s,;:]+$/g,'').replace(/^(?:vidi|usp\.?|prema|navedeno\s+u)\s+/i,'').trim();
 a=a.replace(/\bet\s+al\.?\b/gi,'').replace(/\bi\s+dr\.?\b/gi,'').trim();if(!a)return'';
 if(a.includes(','))a=a.split(',')[0].trim();const joined=a.split(/\s+(?:i|and|&)\s+/i);if(joined.length>1)a=joined[0].trim();
 return a.replace(/^[^\p{L}]+|[^\p{L}.'’\-\s]+$/gu,'').trim()
}
// Sačuvaj česticu samo kad je zaista napisana neposredno prije prezimena.
function withParticle(prefix:string, surname:string) {
 const at=prefix.lastIndexOf(surname);
 const particle=at>0 && /(?:^|\s)((?:van|von|de)(?:\s+(?:der|den|la))?)\s+$/iu.exec(prefix.slice(0,at));
 return particle ? particle[1]+' '+surname : surname;
}
function citationAuthorFromPrefix(raw: any){
 let p=String(raw||'').replace(/[,:;\s]+$/g,'').trim();if(!p)return'';
 // Niz s tri ili više prezimena. Zarez razdvaja autore, a ne zasebne citate.
 const list=p.replace(/^(?:vidi|usp\.?|prema)\s+/i,'');
 if (/^\p{Lu}[\p{L}’'-]+(?:\s*,\s*\p{Lu}[\p{L}’'-]+(?:\s+\p{Lu}[\p{L}’'-]+)?){1,12},?\s+(?:i|and|&)\s+(?:(?:van|von|de)\s+)?\p{Lu}[\p{L}’'-]+(?:\s+\p{Lu}[\p{L}’'-]+)?$/u.test(list.replace(/^(?:\p{Lu}\.\s*){1,3}/u,''))) return list.split(',')[0].trim();
 if (/^[A-Z]{2,8}\/[A-Z]{2,8}$/.test(p)) return p;
 const matches=[...p.matchAll(/([\p{Lu}][\p{L}.'’\-]*(?:\s+(?:[\p{L}.'’\-]+)){0,7})$/gu)];if(!matches.length)return'';
 return citationAuthor(matches[matches.length-1][1])
}
// Oznaka posrednog navoda izmedju dvaju datiranih navoda: ", u: ", ", cited in ".
const POSREDNO=/(?<=(?:18|19|20)\d{2}[^;]*),\s*(?:u:|(?:as\s+)?cited in|citirano u|navedeno u)\s+(?=\p{Lu}[^;]*(?:18|19|20)\d{2})/u;
/**
 * `puniDatumi` ukljucuje i "(Ustanova, 11. 1. 2017.)", s oznakom `datum`. Isti oblik nosi i mjesto i dogadaj
 * ("(Grad, 5. svibnja 1991.)"), pa ga pozivatelj smije brojati samo uz podudaran zapis u literaturi.
 * Istu oznaku, uz `izvornik`, nosi i izvornik posrednog navoda.
 */
function pageNumberInRange(prefix:string) {
  return /(?:^|[\s,])(?:str|pp|p|s)\.\s*(?:\d{1,4}\s*[–—-]\s*)?$/i.test(prefix);
}

function extractCitations(paragraphs: any,opcije: { puniDatumi?: boolean }={}){
 const found: any[]=[];const yearRe=/\b(?:18|19|20)\d{2}[a-z]?\b/giu;
 paragraphs.forEach((p: any,idx: any)=>{const t=p.text;if(!t)return;
  // Dopusti jednu razinu ugnijezdenih zagrada (npr. "(Markovic, 2019 (vidi tablicu 3))") tako da
  // trailing/umetnuta zagrada ne obori citat; godina mora ostati na vrhu. Determinizam po prvom
  // znaku (`[^()]` ILI `\(...\)`) drzi match linearnim (bez katastrofalnog backtrackinga).
  const par=/\(((?:[^()]|\([^()]*\)){0,360}\b(?:18|19|20)\d{2}[a-z]?(?:[^()]|\([^()]*\)){0,220})\)/giu;let m;
  while((m=par.exec(t))){let inner: any=m[1];if(/\bprema\b/i.test(inner))inner=inner.split(/\bprema\b/i).pop();let inherited='';
   // Posredni izvor: "(Prvi, 1975, u: Drugi, 2019: 204)" i "(Prvi, 2010: 138, cited in Drugi, 2011)" citiraju Drugoga.
   // Izvornik neposredno ispred oznake smije nedostajati u literaturi, pa se broji samo uz podudaran zapis; raniji navodi su obicni.
   for(const rawPart of inner.split(';')){const dionice=rawPart.split(POSREDNO);for(const [red,dionica] of dionice.entries()){const od=found.length,part=dionica.trim();const years=[...part.matchAll(yearRe)].map((x: any)=>({value:x[0].toLowerCase(),index:x.index||0,length:x[0].length}));if(!years.length)continue;let prevEnd=0;
    for(const y of years){const prefix=part.slice(prevEnd,y.index);if(pageNumberInRange(part.slice(0,y.index))||godinaURecenici(prefix,part.slice(y.index+y.length,y.index+y.length+12))){prevEnd=y.index+y.length;continue}
     const naziv=nazivPrijeDatuma(prefix);if(naziv!==null){const autor=opcije.puniDatumi&&naziv&&citationAuthorFromPrefix(naziv);if(autor)found.push({author:autor,year:y.value,raw:m[0],p:idx+1,kind:'parenthetical',datum:true});prevEnd=y.index+y.length;continue}
     const a=citationAuthorFromPrefix(prefix);
     if(a&&/^\p{Lu}/u.test(a))inherited=withParticle(prefix,a);else if(/[\p{L}]/u.test(prefix)&&!a){prevEnd=y.index+y.length;continue}
     if(inherited&&!/^\s*\d{1,4}\s*[\/.-]\s*$/.test(prefix))found.push({author:inherited,year:y.value,raw:m[0],p:idx+1,kind:'parenthetical'});prevEnd=y.index+y.length
    }
    if(red<dionice.length-1){const izvornik=found.at(-1)?.author;let j=found.length;while(j>od&&found[j-1].author===izvornik)j--;
     const zadnji=found.splice(j);if(opcije.puniDatumi)for(const c of zadnji)found.push({...c,datum:true,izvornik:true})}
    }
   }
  }
  // Vodeca granica je Unicode-svjesna (lookbehind), NE ASCII \b: prezime koje pocinje
  // dijakritikom (C/C/S/Z/Dj) nema ASCII granicu ispred sebe pa ga \b nikad ne uhvati.
  // NIZ OD TRI I VISE (2026-12-20): "Mrakovcic, Boneta i Ivkovic (2019: 25)" daje PRVOG autora niza; prije je
  // match poceo tek na predzadnjem prezimenu pa je citat citan kao "Boneta". Match pocinje na prvom prezimenu.
  // Uz "Prezime1 i Prezime2 (godina)" prihvati i skupne oblike "Prezime i sur./et al. (godina)".
  // LOKATOR IZA GODINE (2026-09-08): "Kumar (2022, str. 1470)" je standardan APA oblik, a broj
  // stranice je OBVEZAN uz doslovan navod. Prije ovoga se nije prepoznavao kao citatnica, jer je
  // ova grana trazila zatvorenu zagradu ODMAH iza godine, a parentetska grana unutar zagrade ne
  // nalazi autora (prefiks je prazan). Posljedica je bila BODOVANA: reference.uncited (7 bodova)
  // javljao je ispravno citiran izvor kao NECITIRAN, a citation.recognized (3 boda) podbrojavao.
  // Nasla ga je sinteticka fixtura fpzg--project--diplomski, ne stvarni rad.
  // GRANICA JE UZA NEGO STO BI MOGLA BITI, i to namjerno: prihvaca se str./s./p./pp. s brojem te
  // dvotocje s brojem, a GOLI zarez s brojem NE, jer bi "(2023, 45 posto)" tada postao citatnica.
  const narr=/(?<![\p{L}\p{N}])([\p{Lu}][\p{L}'’\-]{2,})(?:(?:\s*,\s*[\p{Lu}][\p{L}'’\-]{2,})+(?:\s*,)?\s+(?:i|and|&)\s+[\p{Lu}][\p{L}'’\-]{2,}|\s+(?:i|and|&)\s+[\p{Lu}][\p{L}'’\-]{2,}|\s+i\s+sur\.?|\s+et\s+al\.?)?\s*\(((?:18|19|20)\d{2}[a-z]?)(?:\s*[,:]\s*(?:str|pp|p|s)\.?\s*\d{1,4}(?:\s*[‐-―-]\s*\d{1,4})?|\s*:\s*\d{1,4}(?:\s*[‐-―-]\s*\d{1,4})?)?\)/gu;
  const zapisi=zapisiUTekstu(t);for(const z of zapisi)found.push({author:citationAuthor(z.prezime),year:/\(([^()]*)\)$/.exec(t.slice(z.start,z.end))![1].toLowerCase(),raw:t.slice(z.start,z.end),p:idx+1,kind:'narrative'});
  while((m=narr.exec(t))){const poc: number=m.index,kraj=poc+m[0].length;if(VEZNIK.test(m[0])){narr.lastIndex=poc+m[0].indexOf(',')+1;continue}if(zapisi.some(z=>kraj>z.start&&poc<z.end)||nijeAutorPrijeZagrade(t,poc,kraj,m[1]))continue;const before=t.slice(Math.max(0,m.index-40),m.index);const nameGuard=/([\p{Lu}][\p{L}'’\-]{2,})\s+$/u.exec(before);
   // Guard sprjecava da se drugi dio punog imena ("Ivan Horvat") uhvati kao samostalna citatnica,
   // ali SAMO kad ta prethodna velika rijec nije sama pocetak recenice (inace "Prema Horvat (2020)"
   // tiho gubi citat jer "Prema" povrsno izgleda kao ime).
   if(nameGuard&&!/^(?:De|Van|Von)$/.test(nameGuard[1])){const prior=before.slice(0,nameGuard.index).replace(/\s+$/,'');if(prior!==''&&!/[.!?:]$/.test(prior))continue}
   found.push({author:withParticle(before+m[1],citationAuthor(m[1])),year:m[2].toLowerCase(),raw:m[0],p:idx+1,kind:'narrative'})}
 });
 const unique: any[]=[];const seen=new Set();for(const c of found){if(!c.author)continue;const k=`${normalize(c.author)}|${c.year}|${c.p}|${c.kind}|${c.izvornik?'izvornik':''}`;if(!seen.has(k)){seen.add(k);unique.push(c)}}return unique
}
// Podnaslov sastavljen samo od rijeci za vrste izvora ("Pravni akti", "Popis internetskih izvora", "Knjige i zbornici").
const VRSTA_PRIDJEV='(?:znanstven|strucn|pravn|zakonsk|sluzben|internetsk|elektronick|elektronsk|mrezn|medijsk|novinsk|statistick|arhivsk|zavrsn|diplomsk|doktorsk|ostal|drug|primarn|sekundarn)(?:ih|i|e|a|o)|web|online';
const VRSTA_IMENICA='rad(?:ovi|ova)|izvor[ia]?|akt[ia]|propis[ia]|norm[ea]|dokumen(?:ti|ata|tacija)|izvjesc[ae]|izvjestaj[ia]|clan(?:ci|aka)|portal[ia]|knjig[ae]|zborni(?:ci|ka)|casopis[ia]|publikacij[ae]|stranic[ae]|poda(?:ci|taka)|internet[a]?|zakon[ia]|monografij[ae]';
const VRSTA_IZVORA=new RegExp(`^(?:popis)?(?:(?:${VRSTA_PRIDJEV})(?:i)?)*(?:${VRSTA_IMENICA})(?:(?:iz|i|sa|s)?(?:${VRSTA_PRIDJEV}|${VRSTA_IMENICA}))*$`);
const zavrsenZapis=(t: string)=>/(?:[.)\]]|https?:\/\/\S+)\s*$/.test(t);
/** Rijeci iz `VRSTA_IZVORA` stoje i u prelomljenom naslovu ("Vijesti s portala na / internet"), pa vrijede tek iza zavrsenog zapisa. */
function podnaslovPopisa(t: string,prethodni?: string){const n=sectionName(t);return bibliographySubheading(n)||(VRSTA_IZVORA.test(n)&&/^\P{L}*\p{Lu}/u.test(t)&&(prethodni===undefined||zavrsenZapis(prethodni)))}
function bibliographySubheading(n: any){return /(?:izvori|sources|dokumenti|documents|bibliografija|literatura)$/.test(n)||['elektronskiizvori','elektronickiizvori','mrezniizvori','mrezniimedijskiizvori','medijskiizvori','internetskiizvori','onlinesources','websources','ostalizvori','arhivskiizvori','pravniizvori','pravniizvorieuropskeunije','sluzbenidokumenti','novinskiizvori','znanstveniliteratura','knjigeiclanci','knjigeiznanstveniclanci','knjigeistrucniclanci','internetstranice','internetskestranice','mreznestranice','webstranice','websites','knjige','clanci','books','articles','monografije','znanstveniclanci','znanstveniistrucniclanci','strucniiznanstveniclanci','znanstveniistrucniradovi','strucniiznanstveniradovi','novinskiclanci','clanciucasopisima','poglavljauknjigama','radoviuzbornicima','zakoni','zakoniipropisi','propisi'].includes(n)}
function referenceAuthor(before: any){
 let a=String(before||'').replace(/^\s*(?:\[\d+\]|\d+[.)]?)\s*/,'').replace(/^[\s,;:]+|[\s,;:]+$/g,'').trim();if(!a)return'';
 if(a.includes('/'))a=a.split('/')[0].trim();a=a.replace(/\s*\([^)]*$/,'').trim();
 if(a.includes(','))return a.split(',')[0].trim();const joined=a.split(/\s+(?:i|and|&)\s+/i);if(joined.length>1&&joined[0].trim().split(/\s+/).length<=3)return joined[0].trim();
 return a.replace(/[.(\[]+$/,'').trim()
}
const NO_DATE_MARK=/\((?:b\.\s?g\.|b\.\s?d\.|n\.\s?d\.|s\.\s?a\.|bez\s+godine|bez\s+datuma|u\s+tisku|in\s+press)\)|(?:^|[,;]\s*)bez (?:godine|datuma)(?: objave| izdanja)?\.?$/i;
const REF_YEAR=/\b((?:18|19|20)\d{2}[a-z]?|\?)\b/i;
const URL_START=/^(?:https?:\/\/|www\.|doi:|pristupljen|pristupljeno|(?:autor(?:ica|i)?\s+)?pristupi(?:o|la|li)\s|accessed|retrieved|dostupno|preuzeto|available)/i;
// Godina u POLOZAJU DATUMA: u zagradi ("(2011)", "(2011b)") ili iza zareza na kraju zapisa (", 2011.").
const DATE_POSITION_YEAR=/\((?:18|19|20)\d{2}[a-z]?\)|,\s*(?:18|19|20)\d{2}[a-z]?\.?\s*$/;
/**
 * Metapodaci jednog zapisa iz njegova teksta. T91 (pregled R1): oznaka bez godine vrijedi osim kad zapis ima
 * godinu u polozaju datuma; goli broj u naslovu nije datum. "Horvat, A. (2011). Mediji (u tisku)." i
 * "Horvat, A. Mediji (u tisku). Zagreb, 2011." zadrzavaju 2011; "Horvat, A. (u tisku). Mediji 2011." zadrzava oznaku.
 */
function referenceMeta(t: string){
 // Godina iz datuma pristupa ili URL putanje nije godina izdanja, ali i dalje svjedoci da odlomak nosi cijeli
 // zapis: `pocinje` zato gleda izvorni tekst, a `ym` (autor i godina) tekst bez njih.
 const cisto=bezPristupaIAdresa(t);
 const nd=cisto.trimEnd().match(NO_DATE_MARK),y=cisto.match(REF_YEAR);
 const noDate=nd&&!DATE_POSITION_YEAR.test(cisto)?nd:null;
 const ym=noDate||y,urlOnly=URL_START.test(t);
 const izvorna=ym||t.match(REF_YEAR);
 const pocinje=!!izvorna&&!!referenceAuthor(t.slice(0,izvorna.index))&&!urlOnly;
 const author=ym?referenceAuthor(t.slice(0,ym.index)):izvorna?nositeljBezGodine(cisto):'';
 // Mrezni zapis s datumom pristupa, a bez datuma objave, uobicajen je i potpun oblik.
 const samoPristup=!ym&&!!author&&imaDatumPristupa(t);
 const year=ym&&!noDate&&/^\d{4}/.test(ym[1])?ym[1].toLowerCase():'';
 return{ym,pocinje,samoPristup,noDate:noDate?noDate[0]:'',author,year,urlOnly,
  numbered:/^\s*(?:\d+[.)]|\[\d+\.?\]\.?)\s+/.test(t),
  // T91: zapis bez autora koji pocinje s "(2012)." je NOV zapis, ne nastavak prethodnoga (D1: 4 od 72 prijavljeno).
  leadYear:/^\s*\((?:18|19|20)\d{2}[a-z]?\)\./.test(t)};
}
/** Autor ili naslov s pocetka zapisa bez godine; prazno za goli URL. */
function nositeljBezGodine(cisto: string){
 const bez=cisto.replace(/^\s*(?:\[\d+\.?\]\.?|\d+[.)])\s*/,'').replace(/^[\s"„“«*]+/,'');
 // Tehnološki naziv s vodećom točkom, uz isti uvjet datuma pristupa kao za druge naslove.
 const platform=/^\.\p{Lu}{2,8}\s+\p{L}[\p{L} -]{3,100}/u.exec(bez);
 if(platform) return platform[0].trim();
 // Numbered web references can use inverted initials before a quoted title.
 const inverted = /^((?:\p{Lu}\.\s*){1,4},\s*\p{Lu}[\p{L}'’-]{2,}),\s*[„“"]/u.exec(bez);
 if (inverted) return inverted[1];
 const m=/^(?:\p{Lu}\.\s?){0,3}[^.,;:"„“”«»*()]{3,120}/u.exec(bez);
 return m&&/\p{L}{2}/u.test(m[0])?m[0].trim():'';
}
/** Zapis kakav bi nastao od ovog teksta kao JEDNOG odlomka bez prethodnika (ista grananja kao petlja nize). */
function referenceFields(t: string){
 const m=referenceMeta(t);
 if(m.pocinje||m.numbered||(m.leadYear&&!m.urlOnly))return{author:m.author,year:m.year,...(m.noDate?{noDate:m.noDate}:{}),...(m.samoPristup?{samoPristup:true}:{})};
 return{author:'',year:''};
}
/**
 * Predikat `reference.completeness` za autor-godina profil. Zapis s izricitom oznakom bez godine
 * ("b.g.", "s. a.", "u tisku") nije nepotpun zbog godine; bez autora ili prekratak i dalje jest.
 */
function isIncompleteReference(r: { text: string; author?: string; year?: string; noDate?: string; samoPristup?: boolean }){
 return !r.author||(!r.year&&!r.noDate&&!r.samoPristup)||r.text.length<25;
}
/**
 * T91 (pregled R2, R2b): POZITIVAN dokaz da je odlomak samo autorov dio zapisa, bez godine i bez vise
 * recenica: "Prezime, I." s inicijalom (i vise autora), kratica velikim slovima ("HZZ."), ili naziv ustanove s
 * kljucnom rijeci (zavod, ministarstvo, institut...). Naslov bez interpunkcije ("Socijalna politika") NIJE autor.
 * Vrijedi samo uz odlomak iza njega koji pocinje datumom (vidi `datumNaPocetku`).
 */
function authorOnlyParagraph(t: string){
 if(t.length>120||REF_YEAR.test(t)||NO_DATE_MARK.test(t)||URL_START.test(t))return false;
 if(/^\p{Lu}{2,}\.?$/u.test(t))return true;
 const bezInicijala=t.replace(/(^|[\s,;&(-])\p{Lu}\./gu,'$1');
 if(/[.:;!?]/.test(bezInicijala))return false;
 const osoba=/^\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+)?,\s*\p{Lu}\./u.test(t);
 const ustanova=/^\p{Lu}/u.test(t)&&/(?:^|\s)(?:zavod|ministarstv|institut|sveu[cč]ili[sš]t|fakultet|agencij|ured|komor|udrug|akademij)/iu.test(t);
 return osoba||ustanova;
}
const datumNaPocetku=(t: string)=>/^\s*\((?:(?:18|19|20)\d{2}[a-z]?|b\.\s?g\.|b\.\s?d\.|n\.\s?d\.|s\.\s?a\.|bez\s+godine|bez\s+datuma|u\s+tisku|in\s+press)\)\./i.test(t);
// Granice se koriste samo za provjeru redoslijeda, bez izmjene zapisa i sidara.
export function referenceOrderBreaks(entries: readonly {author?:string;p:number}[], paragraphs: readonly {text:string}[]) {
 const breaks: number[] = [];
 let previous = '', from = 0;
 for (const entry of entries) {
  if (!entry.author) continue;
  // Nepopunjena oznaka ("[UPISATI: ...") i naziv s vodecom znamenkom ("24sata") nemaju prvo slovo prezimena.
  if (/^\s*(?:\[\s*\p{L}|\d+\p{L})/u.test(paragraphs[entry.p - 1]?.text ?? '')) continue;
  const name = entry.author.trim().toLowerCase();
  const between = paragraphs.slice(from, entry.p - 1).filter(p => p.text.trim());
  const group = between.some((p, i) => p.text.length < 65 && !/[?!@/]/.test(p.text) && podnaslovPopisa(p.text, from ? (between[i - 1] ?? paragraphs[from - 1]).text : undefined));
  if (!group && previous && previous.localeCompare(name, 'hr') > 0) breaks.push(entry.p);
  previous = name;
  from = entry.p;
 }
 return breaks;
}

interface Redak { text: string; cell?: unknown; headingLevel?: number | null }
// A bare bibliography label can be the last row of a typed contents list.
// Require the next body heading to repeat a contents row AND a later bibliography.
function redakSadrzaja(paragraphs: Redak[],i: number,heads: string[]){
 const next = paragraphs[i+1];
 if (!next?.headingLevel || paragraphs[i].headingLevel) return false;
 return iznadJeSadrzaj(paragraphs,i,sectionName(next.text)) && paragraphs.slice(i+2).some(p=>heads.includes(sectionName(p.text)));
}
/** Stoji li iznad retka naslov sadrzaja i, kad je zadan, ispod njega redak `naslov`. */
function iznadJeSadrzaj(paragraphs: Redak[],i: number,naslov?: string){
 const front = paragraphs.slice(Math.max(0,i-200),i).map(p=>sectionName(p.text));
 const toc = Math.max(front.lastIndexOf('sadrzaj'), front.lastIndexOf('contents'));
 return toc >= 0 && (naslov===undefined || front.slice(toc+1).includes(naslov));
}
function extractReferences(paragraphs: any,lang: any){
 const heads=lang==='en'?['references','bibliography']:['literatura','bibliografija','izvoriiliteratura','popisliterature','popiscitiraneliterature','popiskoristeneliterature','popisizvorailiterature','spisakliterature'];let start=-1;
 for(let i=0;i<paragraphs.length;i++) {
   if(!heads.includes(sectionName(paragraphs[i].text)) && !(lang !== 'en' && sourceList(paragraphs,i))) continue;
   // Redak kontrolnog popisa s kvačicom u zadnjem stupcu nije naslov bibliografije.
   const cell=paragraphs[i].cell;
   if(cell?.col===0 && cell.tableId!=null && [1,2].every(j=>{
     const c=paragraphs[i+j]?.cell;
     return c?.tableId===cell.tableId && c.row===cell.row && c.col===j;
   }) && /^[✓✔]$/u.test(paragraphs[i+2].text.trim())) continue;
   if(redakSadrzaja(paragraphs,i,heads)) continue;
   start=i+1;break;
 }
 // Rad na engleskom pod hrvatskim profilom: engleski naslov vrijedi samo kad iza njega odmah dolazi zapis.
 const engleskiNaslov=start<0&&lang!=='en';
 if(engleskiNaslov)start=1+paragraphs.findIndex((p: Redak,i: number)=>{
   const engleski=['references','bibliography'];
   if(p.cell||!engleski.includes(sectionName(p.text))||redakSadrzaja(paragraphs,i,engleski))return false;
   // Redak sadrzaja bez oznacenih naslova: iznad je "Contents", a isti naslov se ponavlja nize.
   if(!p.headingLevel&&iznadJeSadrzaj(paragraphs,i)&&paragraphs.slice(i+1).some((q: Redak)=>engleski.includes(sectionName(q.text))))return false;
   const iza=paragraphs.slice(i+1).filter((q: Redak)=>q.text.trim());
   const prvi=iza.find((q: Redak)=>!podnaslovPopisa(q.text));
   // Zapis ima interpunkciju ispred godine ("Kos, Ana. 2010", "Kos (2010)"); recenica "In 1990 the country" nema.
   return !!prvi&&!prvi.cell&&!prvi.headingLevel&&/^[^\d]*[.,([]/.test(prvi.text.replace(/^\s*\[?\d+[.)\]]+\s*/,'').split(/(?:18|19|20)\d{2}/)[0])&&/^\s*(?:\[?\d+[.)\]]+\s*)?\p{Lu}/u.test(prvi.text)&&prvi.text.length>=25&&referenceMeta(prvi.text.trim()).pocinje;
 })||-1;
 if(start<0)return{start,entries:[]};
 // Zavrsni dijelovi iza literature (popisi tablica i slika, izjava o akademskoj cestitosti, zivotopis)
 // NISU zapisi. Do 2026-09-05 ih nije bilo ovdje, pa su se ti odlomci LIJEPILI na zadnji zapis (vidi nize).
 const stopTerms=lang==='en'?['appendix','appendices','abstract','summary','listoftables','listoffigures','declaration','curriculumvitae']:['prilozi','prilog','sazetak','summary','abstract','kljucnerijeci','keywords','popistablica','popisslika','popisgrafikona','popisilustracija','popiskratica','popisoznaka','izjava','zivotopis','biografija',...(engleskiNaslov?['appendix','appendices','listoftables','listoffigures','declaration','curriculumvitae']:[])];
 const entries: any[]=[];let current: any=null;const autorskiRedovi=new WeakSet<object>();
 for(let i=start;i<paragraphs.length;i++){const t=paragraphs[i].text.trim();if(!t)continue;const n=sectionName(t);if(stopTerms.some((x: any)=>n===x||n.startsWith(x)))break;
  // Brojevi na zasebnim završnim recima nakon potpunog broja glasila
  // ne pripadaju popisu brojeva izdanja (ne diraj prijelom usred popisa).
  if(current && /Narodne novine,?(?: br\.)? \d+\/\d{2}/iu.test(current.text) &&
     /\d\/\d{2,4}\.$/u.test(current.text) && /^\d{1,3}$/u.test(t) &&
     paragraphs.length-i<=3 && paragraphs.slice(i).every((p:any)=>/^\d{1,3}$/u.test(p.text.trim()))) break;
  // Urednička napomena mora prethoditi stvarnoj bibliografskoj jedinici.
  if(!entries.length && (/^\[(?:Bibliografski podaci provjereni\.|Provjerena jezgra,|FORMAT:\s+uskladi\b)[^\]]+\]$/iu.test(t)
     || /^Obrađeni izvori \([\p{L} ]+\)\. Sekundarne reference navedene u tekstu\b/iu.test(t)) &&
     paragraphs.slice(i+1,i+5).some((p:any)=>/^\p{Lu}[\p{L}’'-]+, [^()]{1,140}\((?:19|20)\d\d[a-z]?\)/u.test(p.text))) continue;
  // Editorial note before the first item, not a bracketed numeric reference.
  if (!entries.length && /^\[(?:pročišćen|provjeren|uređen|ažuriran)\b[^\]]*\bpopis\b[^\]]*\]$/iu.test(t)) continue;
  if(podnaslovPopisa(t,current?.text) && !DATE_POSITION_YEAR.test(t)){current=null;continue}
  if(paragraphs[i].headingLevel&&entries.length)break;
  // "(b.d.)" i "(s.a.)" su jednako cesti kao "(b.g.)"; bez njih zapis bez godine nije prepoznat kao NOV.
  // T91: i razmaknuti oblici ("s. a.", "n. d.", "b. g.") te "u tisku"/"in press"; bez njih je potpun zapis bez
  // godine izgledao nepotpun (D1: 128 od 144 laznih nalaza). Godina ostaje prazna, oznaka ide u `noDate`.
  // Numeracija u uglatim zagradama ("[3] Steel Alliance...") je standardni IEEE zapis; bez nje se svaki takav zapis lijepio na prethodni.
  const{ym,pocinje:startsNew,urlOnly,numbered,leadYear}=referenceMeta(t);
  // Keep the first URL attached to its description. Successive URL-only paragraphs
  // are separate sources, even when the bibliography has a numbered subsection.
  const bare = /^(?:https?:\/\/|www\.)\S+$/i;
  if (current && bare.test(current.text) && /^\d+(?:\.\d+)+\.?\s+\p{L}[^\d]{0,50}$/u.test(t)) {
    current=null;continue;
  }
  if (bare.test(t) && (!current || bare.test(current.text) ||
      (current.ps.length > 1 && bare.test(paragraphs[current.ps[current.ps.length - 1] - 1].text.trim())))) {
    current={text:t,author:'',year:'',p:i+1,ps:[i+1]};entries.push(current);continue;
  }
  // A journal, volume(issue), page range continues the preceding dated article.
  if(current?.year && !numbered && !ym && /^\p{Lu}[^\d]{2,120},\s*\d{1,4}\s*\(\d{1,3}\),\s*\d+\s*[-–—]\s*\d+\.?$/u.test(t)){
    current.text+=' '+t;current.ps.push(i+1);continue;
  }
  if(current&&ostatakDatuma(t)){current.text+=' '+t;current.ps.push(i+1);continue}
  /**
   * NASTAVAK ILI NOV ODLOMAK. Do 2026-09-05 se SVAKI odlomak koji nije izgledao kao nov zapis lijepio na
   * prethodni, ukljucujuci rucno oblikovane podnaslove popisa ("Propisi i norme", "ZNANSTVENI I STRUCNI
   * CLANCI") i cijele sekcije iza literature. Zapis je tada nosio tekst tudjih odlomaka, a sidro
   * (`bibliographyAnchorFingerprint(paragraphIndices, rawText)`) hashiralo je taj spojeni tekst uz indeks
   * SAMO prvog odlomka, pa ga fixer nad netaknutim dokumentom nije mogao potvrditi.
   *
   * IZMJERENO 2026-09-05 na 8 od 38 stvarnih radova: 17 zapisa spojenih s tudjim tekstom, a JEDAN takav
   * zapis obara popravak CIJELE literature (`stale-anchor`). Na 7 commitanih fixtura: nula.
   *
   * Nastavak je vjerojatan dok prethodni zapis NIJE zavrsen (ne zavrsava tockom ili zagradom) ili dok
   * novi odlomak pocinje malim slovom ili URL-om. Kratak odlomak bez znamenki iza zavrsenog zapisa je
   * podnaslov popisa; dulji je nov (neprepoznat) zapis, isto kao i danas kad `current` ne postoji.
   */
  // T91 (pregled R2): autorov red ("Horvat, A.", "HZZ.", "Hrvatski zavod za zaposljavanje") iza kojeg dolazi
  // "(2011)." ili "(b.g.)." je pocetak zapisa bez obzira na duljinu i zavrsnu tocku inicijala ili kratice.
  let iduci='';for(let j=i+1;j<paragraphs.length;j++){const s=String(paragraphs[j].text||'').trim();if(s){iduci=s;break}}
  if(authorOnlyParagraph(t)&&datumNaPocetku(iduci)){current={text:t,author:'',year:'',p:i+1,ps:[i+1]};autorskiRedovi.add(current);entries.push(current);continue}
  const zavrsen=!!current&&/[.)\]]\s*$/.test(current.text);
  const podnaslov=zavrsen&&!ym&&/^\p{Lu}/u.test(t)&&!/\d/.test(t)&&t.length<=60&&!urlOnly;
  if(podnaslov){current=null;continue}
  const nastavak=!!current&&!(zavrsen&&/^\p{Lu}/u.test(t)&&!urlOnly);
  const iza=!!current&&autorskiRedovi.has(current)&&current.ps.length===1;
  if(startsNew||numbered||(leadYear&&!urlOnly&&!iza)){current={text:t,...referenceFields(t),p:i+1,ps:[i+1]};entries.push(current)}
  else if(iza){current.text+=' '+t;current.ps.push(i+1)}
  else if(nastavak){current.text+=' '+t;current.ps.push(i+1)}
  else if(t.length>20){current={text:t,author:'',year:'',p:i+1,ps:[i+1]};entries.push(current)}
 }
 // T91 (pregled R4): metapodaci viserednog zapisa izvode se tek nakon zavrsenog spajanja, iz cijelog teksta,
 // istim pravilom kao za jedan odlomak; inace drugi prolaz nad spojenim tekstom daje drugog autora ili godinu.
 for(const e of entries){if(e.ps.length<2)continue;const f: { author: string; year: string; noDate?: string; samoPristup?: boolean }=referenceFields(e.text);e.author=f.author;e.year=f.year;if(f.noDate)e.noDate=f.noDate;else delete e.noDate;if(f.samoPristup)e.samoPristup=true;else delete e.samoPristup}
 // Bez prekida (podnaslov ili drugi tekst) izmedju dvaju zapisa crtica preuzima autora; prva u popisu nema od koga.
 entries.forEach((e,i)=>{const prije=entries[i-1];
  if(!prije?.author||!PONOVLJEN_AUTOR.test(e.text)||PONOVLJEN_AUTOR.test(prije.text)&&!prije.glava)return;
  if(paragraphs.slice(prije.ps[prije.ps.length-1],e.p-1).some((p: Redak)=>/\p{L}/u.test(p.text)))return;
  e.author=prije.author;e.glava=prije.glava??prije.text});
 return{start,entries}
}

export interface CitationOccurrenceDetail {
  paragraphIndex: number;
  start: number;
  end: number;
  rawText: string;
  author: string;
  year: string;
  suffix?: string;
  locator?: { label: string; value: string };
  form: 'parenthetical' | 'narrative';
  directQuote: boolean;
}

function citationLocator(raw: string, yearEnd: number): { label: string; value: string } | undefined {
  const tail = raw.slice(yearEnd);
  const match = tail.match(/\b(str\.?|pp?\.?|pages?)\s*([0-9]+(?:\s*[-–]\s*[0-9]+)?)/i);
  return match ? { label: match[1].replace(/\.$/, ''), value: match[2].replace(/\s+/g, '') } : undefined;
}

function quoteBefore(text: string, start: number): boolean {
  const before = text.slice(Math.max(0, start - 300), start);
  return /[„“"](?:[^„“"]{8,300})[”"“]\s*[,;:]?\s*[([{]?\s*$/u.test(before);
}

function detailedCitationAuthor(prefix: string): string {
  return prefix
    .replace(/^\s*(?:vidi|usp\.?|prema|navedeno\s+u)\s+/i, '')
    .replace(/[\s,;:]+$/g, '')
    .trim();
}

/** Detaljna, kompatibilna varijanta extractCitations s rasponima za asistirani repair. */
export function extractCitationOccurrences(paragraphs: Array<{ index?: number; text: string; cell?: unknown }>): CitationOccurrenceDetail[] {
  const found: CitationOccurrenceDetail[] = [];
  const parenthetical = /\(((?:[^()]|\([^()]*\)){0,360}\b(?:18|19|20)\d{2}[a-z]?(?:[^()]|\([^()]*\)){0,220})\)/giu;
  const yearRe = /\b((?:18|19|20)\d{2})([a-z]?)\b/giu;
  for (const [fallbackIndex, paragraph] of paragraphs.entries()) {
    if (!paragraph || paragraph.cell || !paragraph.text) continue;
    const text = paragraph.text;
    const paragraphIndex = Number(paragraph.index) || fallbackIndex + 1;
    let match: RegExpExecArray | null;
    while ((match = parenthetical.exec(text))) {
      const inner = match[1];
      let offset = 0;
      for (const part of inner.split(';')) {
        const trimmed = part.trim();
        if (!trimmed) { offset += part.length + 1; continue; }
        const leading = part.indexOf(trimmed);
        const years = [...trimmed.matchAll(yearRe)];
        for (const yearMatch of years) {
          const yearOffset = yearMatch.index ?? 0;
          const prefix = trimmed.slice(0, yearOffset);
          if (pageNumberInRange(prefix) || godinaURecenici(prefix, trimmed.slice(yearOffset + yearMatch[0].length).slice(0, 12)) || nazivPrijeDatuma(prefix) === '') continue;
          const author = citationAuthor(detailedCitationAuthor(prefix));
          if (!author) continue;
          const rawText = trimmed;
          const start = match.index + 1 + offset + leading;
          const yearEnd = yearOffset + yearMatch[0].length;
          const locator = citationLocator(rawText, yearEnd);
          const suffix = yearMatch[2]?.toLowerCase() || undefined;
          found.push({
            paragraphIndex,
            start,
            end: start + rawText.length,
            rawText,
            author,
            year: `${yearMatch[1]}${suffix || ''}`.toLowerCase(),
            ...(suffix ? { suffix } : {}),
            ...(locator ? { locator } : {}),
            form: 'parenthetical',
            directQuote: quoteBefore(text, start),
          });
          break;
        }
        offset += part.length + 1;
      }
    }

    const narrative = /(?<![\p{L}\p{N}])([\p{Lu}][\p{L}'’\-]{2,}(?:\s+(?:i|and|&)\s+[\p{Lu}][\p{L}'’\-]{2,})?)\s*\(((?:18|19|20)\d{2})([a-z]?)\)/gu;
    const zapisi = zapisiUTekstu(text);
    while ((match = narrative.exec(text))) {
      const kraj = match.index + match[0].length;
      if (nijeAutorPrijeZagrade(text, match.index, kraj, match[1])) continue;
      const zapis = zapisi.find((z) => kraj > z.start && match!.index < z.end);
      const author = citationAuthor(zapis ? zapis.prezime : detailedCitationAuthor(match[1]));
      if (!author) continue;
      const suffix = match[3]?.toLowerCase() || undefined;
      const rawText = match[0];
      found.push({
        paragraphIndex,
        start: match.index,
        end: match.index + rawText.length,
        rawText,
        author,
        year: `${match[2]}${suffix || ''}`.toLowerCase(),
        ...(suffix ? { suffix } : {}),
        form: 'narrative',
        directQuote: quoteBefore(text, match.index),
      });
    }
  }
  const seen = new Set<string>();
  return found.filter((citation) => {
    const key = `${citation.paragraphIndex}|${citation.start}|${citation.end}|${citation.rawText}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => a.paragraphIndex - b.paragraphIndex || a.start - b.start || a.end - b.end);
}

/**
 * Hrvatski padezni nastavci prezimena, od duljih prema kracima (dulji se skida prvi).
 *
 * Popis je namjerno kratak i pokriva jedninu, jer se u citatnici prezime javlja u jednini:
 * genitiv (Galtunga, Wallacea), dativ i lokativ (Galtungu, Wallaceu), instrumental (Galtungom,
 * Wallaceem). Mnozina i pridjevski oblici se NE dodaju: donose vise sudara nego pogodaka.
 */
const HR_PADEZNI_NASTAVCI = ['ovima', 'evima', 'ima', 'ova', 'eva', 'om', 'em', 'ju', 'a', 'e', 'i', 'u'];

/**
 * KANDIDATI ZA NOMINATIV sklonjenog prezimena.
 *
 * Zasto postoji, izmjereno 2026-09-07 usporedbom dvaju alata nad istim dokumentom: proza je pisala
 * ISPRAVAN hrvatski ("Prema Galtungu i Rugeu (1965)", "U analizi Wallacea (2018)"), literatura je
 * imala tocne jedinice ("Galtung, J. i Ruge, M. H."), a usporedba je radila nad doslovnim nizom, pa
 * "galtungu" nikad nije bilo jednako "galtung". Posljedica nije kozmeticka: `citation.author-year.
 * missing-reference` je bodovana provjera od 10 bodova sa statusom `fail`, a isti uzrok istovremeno
 * proizvodi i lazan `reference.uncited` (7 bodova), jer jedinica ostaje "necitirana". Rad koji
 * citira po pravilima hrvatskog jezika time gubi bodove.
 *
 * Isti razred repozitorij je vec platio na unakrsnim uputama (RE-58, "u Tablici 1"), gdje je izraz
 * trazio samo nominativ. Ondje je rjesenje bio korijen plus nastavci nad POZNATIM rjecnikom; ovdje
 * je rjecnik otvoren, pa se skida nastavak i trazi tocno podudaranje s prezimenom iz literature.
 *
 * GRANICA PROTIV PRETJERANOG SKRACIVANJA: nastavak se skida samo ako korijen ostane duljine >= 4.
 * Bez toga bi "Mara" postala "Mar", a kratka prezimena bi pocela sudarati. Uz to se svodi SAMO
 * citatnica, nikad jedinica literature, i podudaranje i dalje trazi i godinu, pa je sudar dvaju
 * razlicitih prezimena s istim korijenom I istom godinom vrlo malo vjerojatan.
 */
export function croatianSurnameStems(word: string): string[] {
  const w = String(word || '')
    .trim()
    .toLowerCase();
  if (!w) return [];
  const out: string[] = [];
  for (const n of HR_PADEZNI_NASTAVCI) {
    if (!w.endsWith(n)) continue;
    const korijen = w.slice(0, w.length - n.length);
    if (korijen.length < 4) continue;
    out.push(korijen);
    // ZENSKA SKLONIDBA: kod prezimena na -a korijen se ne vraca u nominativ sam od sebe
    // ("Bandure" -> "bandur", a jedinica glasi "Bandura"). Zato uz korijen ide i korijen + "a".
    // Kandidat je prijedlog, ne tvrdnja: presudu i dalje donosi TOCNO podudaranje s prezimenom iz
    // literature, uz slaganje godine.
    if (korijen !== w) out.push(korijen + 'a');
  }
  return [...new Set(out)].filter((k) => k !== w);
}

export function referenceGap(r: {text:string;author?:string;year?:string;noDate?:string;samoPristup?:boolean}) {
 const text = r.text.replace(/^\s*(?:\[\d+\.?\]\.?|\d+[.)])\s*/, '').trim();
 if (/^(?:https?:\/\/|www\.)\S+$/i.test(text)) return 'samo poveznica, provjeri naslov, autora ili ustanovu i datum';
 if (!r.year && !r.noDate && !r.samoPristup && /(?:https?:\/\/|www\.)/i.test(text))
   return 'provjeri datum objave, oznaku bez godine ili datum pristupa';
 if (!r.author) return 'autor nije prepoznat';
 if (!r.year && !r.noDate && !r.samoPristup) return 'godina nije prepoznata';
 return 'provjeri potpunost zapisa';
}

export { extractCitations, extractReferences, isIncompleteReference };

// Short stems remain forbidden in croatianSurnameStems. Only accept this
// dative when a separate citation AND one reference confirm the full name.
type NamedYear = {author?:string; year?:string};
export function confirmedShortDative(
  cite: NamedYear & {kind?:string;raw?:string}, paragraph:string,
  citations: NamedYear[], references: NamedYear[],
) {
  const name=cite.author;
  if (cite.kind!=='narrative' || !name || !/^\p{Lu}\p{Ll}{2}i$/u.test(name) ||
      !cite.year || !cite.raw || !cite.raw.startsWith(name+' (')) return false;
  const pos=paragraph.indexOf(cite.raw);
  if (pos<0 || paragraph.lastIndexOf(cite.raw)!==pos || !/\bprema\s+$/i.test(paragraph.slice(0,pos))) return false;
  const nominative=name.slice(0,-1)+'a';
  return citations.some(c=>c.author===nominative && c.year===cite.year)
    && references.filter(r=>r.author===nominative && r.year===cite.year).length===1;
}

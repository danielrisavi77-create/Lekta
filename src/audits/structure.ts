/**
 * Auditi strukture (naslovi, razmaci odlomaka, prva stranica, TOC) izvuceni iz monolita,
 * korak 4 porta enginea. Tijela prepisana 1:1 iz monolita pa golden snapshoti ostaju
 * nepromijenjeni.
 *
 * Tipizirano na granici (`: any` za OOXML cvorove i inline callbacke), bez promjene
 * ponasanja; golden snapshoti ostaju nepromijenjeni.
 */
// Eksplicitne .ts ekstenzije: u Deno grafu Academic Core sava (evaluateZeroParagraphSpacing).
import { normalize, sectionName } from '../utils/helpers.ts';
import { broj, oblik } from '../scoring/broj.ts';
import { hrNumber } from '../scoring/evaluate/display.ts';
import { atParagraphs, makeCheck, issue, paragraphList } from '../scoring/checks.ts';
import { runMetrics, headingNumberInfo, isUppercaseText, isFrontMatterHeading, near } from './metrics.ts';

/**
 * Oblikovanje naslova po razinama (6 bodova). Podrzava `rules.levels[N].{uppercase,bold,italic}` i
 * velicinu.
 *
 * VELICINA PO RAZINI dodana 2026-08-24. Dotad je `rules.size` bila JEDNA vrijednost za sve razine,
 * pa izvor koji propisuje stepenicu (vuka: glave 16, poglavlja 14, potpoglavlja 12) nije imao cime
 * to izraziti. `expected.size` ima prednost pred `rules.size`; profil koji ni jedno ne postavlja
 * ostaje netaknut, pa golden ne mice.
 *
 * `coverIndices` su odlomci ispred pocetka rada (`coverParagraphIndices`): naslov rada nije poglavlje, pa se
 * njegovo oblikovanje, numeriranje ni poravnanje ne mjere. Kad drugih naslova nema, provjere su nebodovane.
 * `uncertainIndices` su naslovi medju njima za koje se ne zna; kad odstupaju, izlaze kao rucna provjera.
 */
export function auditHeadingRules(headings: any, rules: any, coverIndices: ReadonlySet<number> = new Set(), uncertainIndices: ReadonlySet<number> = new Set()): any{const measured=headings.filter((h: any)=>h.headingLevel&&h.headingLevel<=Number(rules.maxLevel||9)&&!isFrontMatterHeading(h.text)),candidates=measured.filter((h: any)=>!coverIndices.has(h.index));const coverOnly=!candidates.length&&measured.length>0,unscored=(title: string)=>makeCheck('structure',title,'warn',0,0,'Nema naslova koji je pouzdano poglavlje, pa ova provjera nije bodovana');if(!measured.length)return[makeCheck('structure','Oblikovanje naslova po razinama','warn',0,0,'Nema dovoljno Heading/Naslov odlomaka za detaljnu provjeru')];const formatBad=[],numberBad=[],alignBad=[],invisible: any[]=[];for(const h of candidates){const state=headingState(h,rules),{meta,expected}=state;if(!meta.total&&(h.runs||[]).some((r: any)=>r.hidden===true&&String(r.text||'').trim()))invisible.push(h);else if(!state.formatOk)formatBad.push({h,meta,expected});if(!state.numberOk)numberBad.push(h);if(!state.alignOk)alignBad.push(h)}const fOk=!formatBad.length,nOk=!numberBad.length,aOk=!alignBad.length;const visibleCount=candidates.length-invisible.length,hiddenNote=invisible.length?` · ${broj(invisible.length,['naslov nema','naslova nemaju','naslova nema'])} vidljiv tekst (skriveni tekst) pa ${oblik(invisible.length,['njegovo','njihovo','njihovo'])} oblikovanje nije provjereno`:'';/* Naslov bez ijednog vidljivog runa (w:vanish) nema oblikovanje koje se moze izmjeriti. Prazne metrike (total 0) ne smiju dati prolaz: kad takvi naslovi nisu ni ocijenjeni ni kaznjeni, a nijedan vidljiv naslov ne ostaje, provjera je NEBODOVANA (0/0), nikad 6/6 (Codex pregled #168, runda 2). */
 const checks = coverOnly?[unscored('Oblikovanje naslova po razinama'),unscored('Numeriranje naslova')]:[visibleCount===0?makeCheck('structure','Oblikovanje naslova po razinama','warn',0,0,`${broj(invisible.length,['naslov nema','naslova nemaju','naslova nema'])} vidljiv tekst (skriveni tekst), pa oblikovanje naslova nije moguće provjeriti`,atParagraphs(issue('warning','structure','Naslovi sadrže samo skriveni tekst',invisible.slice(0,7).map((h: any)=>`odlomak ${h.index}: ${h.text.slice(0,70)}`).join('; '),'Naslovi'),invisible.map((h: any)=>h.index))):makeCheck('structure','Oblikovanje naslova po razinama',fOk?'pass':'warn',fOk?6:Math.max(1,6-formatBad.length),6,(fOk?`${broj(visibleCount,['naslov odgovara','naslova odgovaraju','naslova odgovara'])} profilnim pravilima veličine i isticanja`:`${formatBad.length} od ${visibleCount} naslova ${oblik(formatBad.length,['odstupa','odstupaju','odstupa'])} od očekivanog velikog slova/bold/italic obrasca`)+hiddenNote,fOk?null:atParagraphs(issue('warning','structure','Naslovi ne prate profil razina',formatBad.slice(0,7).map((x: any)=>`odlomak ${x.h.index}: ${x.h.text.slice(0,70)}`).join('; '),'Naslovi'),formatBad.map((x: any)=>x.h.index))),makeCheck('structure','Numeriranje naslova',nOk?'pass':'warn',nOk?4:Math.max(1,4-numberBad.length),4,nOk?'Prepoznato je dosljedno numeriranje u skladu s razinom naslova':`${broj(numberBad.length,['naslov nema','naslova nemaju','naslova nema'])} odgovarajuću oznaku razine ili završnu točku`,nOk?null:atParagraphs(issue('warning','structure','Numeriranje naslova nije dosljedno',numberBad.slice(0,7).map((h: any)=>`odlomak ${h.index}: ${h.text.slice(0,70)}`).join('; '),'Naslovi'),numberBad.map((h: any)=>h.index)))];
 // Pravilo o veličini, isticanju ili broju naslova ne propisuje njegovo poravnanje.
 if (rules.align === 'left') {
   checks.push(coverOnly ? unscored('Poravnanje naslova slijeva') : makeCheck('structure', 'Poravnanje naslova slijeva', aOk ? 'pass' : 'warn', aOk ? 3 : 1, 3,
     aOk ? 'Nisu pronađeni naslovi izričito poravnani drugačije od lijevog ruba'
       : `${broj(alignBad.length,['naslov izričito je poravnan','naslova izričito su poravnana','naslova izričito je poravnano'])} drugačije`,
     aOk ? null : atParagraphs(issue('warning', 'structure', 'Naslovi nisu poravnani slijeva',
       alignBad.slice(0, 7).map(h => `odlomak ${h.index}: ${h.text.slice(0, 55)}`).join('; '), 'Naslovi'), alignBad.map(h => h.index))));
 }
 const doubtful = measured.filter((h: any) => uncertainIndices.has(h.index) && deviates(h, rules));
 if (doubtful.length) checks.push(uncertainHeadingCheck(doubtful));
 return checks;
}

/** Odgovara li jedan naslov profilu: isticanje i velicina, numeriranje, poravnanje. Ista mjera za ocjenu i za rucnu provjeru. */
function headingState(h: any, rules: any): { meta: any; expected: any; formatOk: boolean; numberOk: boolean; alignOk: boolean } {
 const expected=(rules.levels||{})[String(h.headingLevel)]||{},
  meta=runMetrics(h.runs),num=headingNumberInfo(h.text),autoNumber=!!h.pProps.num;const _wantSize=expected.size??rules.size,sizeOk=!_wantSize||!meta.size||near(meta.size,_wantSize,.15),upperOk=!expected.uppercase||isUppercaseText(h.text),boldOk=!expected.bold||meta.boldShare>=.65,italicOk=!expected.italic||meta.italicShare>=.65;
 const auxiliary=(!String(h.text??"").trim() && !autoNumber) || /^popis oznaka i kratica$/iu.test(String(h.text).trim());
 const numberExists=auxiliary||!rules.numberRequired||!!num||autoNumber,depthOk=!num||num.depth===h.headingLevel||(num.roman&&h.headingLevel===1&&rules.romanLevelOneAllowed),romanOk=!num||!num.roman||h.headingLevel===1&&rules.romanLevelOneAllowed,dotOk=!rules.trailingDot||!num||num.trailingDot;
 const a=h.pProps.align;
 return { meta, expected, formatOk: sizeOk && upperOk && boldOk && italicOk, numberOk: !!(numberExists && depthOk && romanOk && dotOk), alignOk: !a || ['left','start'].includes(a) };
}

/** Odstupa li naslov od bilo kojeg propisanog pravila; samo takav trazi rucnu provjeru. */
function deviates(h: any, rules: any): boolean {
 const { meta, formatOk, numberOk, alignOk } = headingState(h, rules);
 return (meta.total > 0 && !formatOk) || !numberOk || (String(rules['align'] ?? '') === 'left' && !alignOk);
}

/** Nebodovano i bez popravka: ne zna se je li to naslov rada ili poglavlje. */
function uncertainHeadingCheck(headings: any[]): any {
 return makeCheck('structure', 'Naslov nesigurnog položaja', 'warn', 0, 0,
  `${broj(headings.length,['naslov na početku dokumenta može','naslova na početku dokumenta mogu','naslova na početku dokumenta može'])} biti naslov rada ili poglavlje, pa oblikovanje i numeriranje nisu ocijenjeni ni ponuđeni za popravak`,
  atParagraphs(issue('info', 'structure', 'Provjeri ručno je li naslov poglavlje ili naslov rada',
   headings.slice(0, 7).map((h: any) => `odlomak ${h.index}: ${h.text.slice(0, 55)}`).join('; '), 'Naslovi'), headings.map((h: any) => h.index)));
}
// Faza D (cisti sav): mjerenje i evaluacija razmaka su razdvojeni. measure trosi
// odlomke (tekst mu treba samo za length filter), a u mjerenje ulaze ISKLJUCIVO
// indeksi i pt vrijednosti; evaluate je cista (measurement, label) -> Check i moze
// zivjeti bez odlomaka (buduci Academic Core). Stari export je kompozicija.
// Osnovno mjesto odlomka je njegov `index`; odlomak fusnote nema svoj, pa mjesto daje pozivatelj.
export function measureZeroParagraphSpacing(paragraphs: any, placesOf: (p: any)=>number[]=(p)=>[p.index]): import('../scoring/evaluate/measurements.ts').ZeroSpacingMeasurement{const candidates=paragraphs.filter((p: any)=>p.text&&p.text.length>15&&!p.headingLevel&&!/^(?:toc|sadrzaj)\s*\d*/i.test(p.styleName||'')),known=candidates.filter((p: any)=>p.pProps.before!=null||p.pProps.after!=null),bad=known.filter((p: any)=>Math.abs(Number(p.pProps.before||0))>.6||Math.abs(Number(p.pProps.after||0))>.6);return{knownCount:known.length,badCount:bad.length,badSamples:bad.slice(0,8).map((p: any)=>({index:p.index||'fusnota',before:p.pProps.before??null,after:p.pProps.after??null})),badParagraphs:paragraphList(bad.flatMap(placesOf))}}
export function evaluateZeroParagraphSpacing(m: import('../scoring/evaluate/measurements.ts').ZeroSpacingMeasurement, label: any, category: any='formatting'): any{if(!m.knownCount)return makeCheck(category,label,'pass',3,3,'Razmak prije/poslije nije izričito zapisan u analiziranim stilovima; nema bodovnog kažnjavanja');const ok=!m.badCount,share=m.knownCount?Math.round(m.badCount/m.knownCount*100):0;return makeCheck(category,label,ok?'pass':'warn',ok?3:Math.max(1,3-m.badCount/5),3,ok?`${broj(m.knownCount,['provjerljiv odlomak ima','provjerljiva odlomka imaju','provjerljivih odlomaka ima'])} razmak 0 prije i poslije`:`${m.badCount} od ${m.knownCount} ${oblik(m.knownCount,['provjerljivog odlomka','provjerljivih odlomaka','provjerljivih odlomaka'])} ${oblik(m.badCount,['odstupa','odstupaju','odstupa'])} (${share}%)`,ok?null:atParagraphs(issue('warning',category,`${label} nije postavljen na 0`,m.badSamples.map((s)=>`odlomak ${s.index}: prije ${hrNumber(s.before??'?')} pt / poslije ${hrNumber(s.after??'?')} pt`).join('; '),label),m.badParagraphs??[]))}
export function auditZeroParagraphSpacing(paragraphs: any, label: any, category: any='formatting'): any{return evaluateZeroParagraphSpacing(measureZeroParagraphSpacing(paragraphs),label,category)}
export { firstPageParagraphs } from '../shared/cover-section.ts';
export function tocEntryParagraphs(paragraphs: any): any{const styled=paragraphs.filter((p: any)=>/^(?:toc|sadrzaj)\s*[1-9]$/i.test(String(p.styleName||'').trim())||/^(?:toc|sadrzaj)[1-9]$/i.test(normalize(p.styleName||'')));if(styled.length)return styled.filter((p:any)=>String(p.text??'').trim()).filter((p:any,i:number)=>!(i===0 && /^(?:sadržaj|contents|table of contents)$/iu.test(p.text.trim())));const start=paragraphs.findIndex((p: any)=>['sadrzaj','contents','tableofcontents'].includes(sectionName(p.text)));if(start<0)return[];const out=[];for(let i=start+1;i<Math.min(paragraphs.length,start+100);i++){const p=paragraphs[i];if(p.headingLevel&&!/^(?:toc|sadrzaj)/i.test(p.styleName||''))break;if(p.text&&(/\t\s*\d+\s*$/.test(p.text)||/\s\d+\s*$/.test(p.text))&&p.text.length<250)out.push(p)}return out}

import { oddCitationSeparator } from '../citations/citation-punctuation.ts';
import { hasMalformedLink } from './malformed-link.ts';
import { horizontalRule, scannedDecision, extraFigureTitles, combinedIllustrationList, illustrationListKinds } from './figure-context.ts';
import { mentorOnInnerTitlePage, titlePagesEnd } from './inner-title-page.ts';
import {tableContext, appendixTitle, tableLayoutTargets} from './table-context.ts';
import {hierarchyExclusions} from './chapter-recovery';
/**
 * Orkestrator DOCX analize (analyzeDocx) i njegovi auditni helperi, izvuceni iz
 * monolita (src/ui/app.ts) u modul bez @ts-nocheck. Tijela su prenesena 1:1 (dodani
 * samo tipovi na granici prema monolitu) pa golden snapshoti ostaju nepromijenjeni;
 * izmjena ponasanja ovdje mora prvo proci golden harness (CLAUDE.md: parser i auditi
 * se ne diraju bez golden testa). Bez DOM-a: koriste ga UI (src/ui/app.ts) i
 * golden/sinteticki testovi (golden-entry.ts).
 */
import { clamp, fmt, rangeLabel, normalize, sectionName, attr, els, first, textOf, direct, reframeStatusNote } from '../utils/helpers';
import { ZipReader, parseXml, readRPr, readPPr, merge, mergeParagraphProperties, effectiveHidden, parseStyles, parseThemeFonts, parseNumbering, paragraphText, ownsNode, ownRuns, bodyParagraphs, headingLevel, inspectFootnoteMarkers } from '../docx/parser';
import { docxCapability } from '../repair/docx-budget';
import { applyCitationChoice } from './citation-choice';
import { applyImportLimits, IMPORT_SOURCE_PART, parseImportSource } from '../import/import-source.ts';

import { atParagraphs, makeCheck, issue, categoryTotals, paragraphList, unmeasurableCheck } from '../scoring/checks';
import { broj, oblik } from '../scoring/broj.ts';
import { hrNumber } from '../scoring/evaluate/display';
import { blankBodyParagraphs, bodyRangeParagraphs, elementsWithoutCaption, footnoteReferenceParagraphs, owningParagraph, withMarkerParagraphs } from './issue-paragraphs';
import { MEASUREMENTS_VERSION, HEADING_EXCERPT_MAX, type DocumentMeasurements } from '../scoring/evaluate/measurements';
import { modeWeighted, addWeight, near, runMetrics, lettersOnly, isUppercaseText, isFrontMatterHeading } from '../audits/metrics';
import { confidentTitlePageIndices, coverParagraphIndices, isProse, titlePageParagraphs, uncertainHeadingIndices } from '../shared/cover-section';
import { auditHeadingRules, measureZeroParagraphSpacing, firstPageParagraphs, tocEntryParagraphs } from '../audits/structure';
import { evaluateFormatting } from '../scoring/evaluate/formatting';
import { abstractAdvice, keywordAdvice } from '../scoring/evaluate/front-matter-advice.ts';
import { abstractLengthChecks } from '../scoring/evaluate/abstract-length.ts';
import { keywordLine, evaluateKeywordLines } from '../scoring/evaluate/keywords.ts';
import { withCoverage } from '../scoring/evaluate/dominant-coverage';
import { numericCoverage } from '../scoring/evaluate/citation-numeric';
import { unmeasuredCitedToReferences, unmeasuredReferencesToCited, unmeasuredReferenceCompleteness, accessDateNotScored } from '../scoring/evaluate/citation-coverage';
import { evaluatePageNumbers, evaluateScopePages, evaluateEmptyParagraphs, evaluateHeadingHierarchy, evaluateHeadingDepth, evaluateTocPresent } from '../scoring/evaluate/structure';
import { buildLegalCitationEngine } from '../citations/legal-citation';
import { unmeasuredLegalBibliography } from './legal-bibliography-coverage';
import { contextualCitations, isGazetteStatute } from '../citations/reference-context';
import { confirmedShortDative, extractCitations, croatianSurnameStems, referenceGap, isIncompleteReference } from '../citations/author-year';
import { referenceOrderBreaks } from '../citations/author-year';
import { dodatniAliasi, drugiAutor } from '../citations/author-aliases';
import { accessDateCandidates, hasAccessDate } from '../citations/access-date';
import { manualHeadingCandidates } from './manual-heading-candidates';
import { typoLint, typoLintSummary } from '../tools/typo-lint';
import { registerLint, registerLintSummary } from '../audits/register';
import { grammarLint, grammarLintSummary } from '../audits/grammar-hr';
import { submissionLint, submissionLintSummary } from '../audits/submission-lint';
import { analyzeNumericConsistency } from '../audits/numeric-consistency';
import { detectTitleWorkTypeMarker } from '../report/work-type-estimate';
import { analyzeSectionStructure, readPageStart } from './section-structure';
import { buildTriage } from './triage';
import { announcementChecks, conclusionSourceChecks, summaryFigureChecks, wholeWorkDoc, withElementMentions } from './whole-work';
import { analyzeElementStructure } from './element-structure';
import { confirmedPageScheme } from './page-scheme';
import { elementSources, listedUrls, logicalTables, nonTabularExample } from './element-sources';
import { bibliographyTable, IMAGE_CAPTION, TABLE_CAPTION, captionParagraphs, countSources, imagesNeedingCaption, listedFigureSources, markedCoverLogo, possibleEndScan } from './element-captions';
import { analyzeBibliographyStructure, hasUnfilledTemplateField, unfilledTemplateLabels } from './bibliography-structure';
import { analyzeCitationBibliographySync } from './citation-bibliography-sync';
import { analyzeLegalFootnoteStructure } from './legal-footnote-structure';
import { analyzeFinalDocumentInspector } from './final-document-inspector';
import { analyzeTableFigureRescue } from './table-figure-rescue';
import { analyzeFieldIntegrity, scanDocumentFields, manualTocCandidates, isBodyContentsField } from './field-integrity';
import { analyzeTypographyStructure } from './typography-structure';
import { analyzeConsistencyStructure } from './consistency-structure';
import { analyzeRequiredSectionsStructure } from './required-sections-structure';
import { addMissingPlaceReason } from './required-section-reason';
import { emptyMainSections } from './empty-main-section';
import { bakGuide, bakObservations } from '../profiles/bak-seminar';
import { BASIC_SECTION_LABEL, detectScoredSections } from './scored-sections';
import { analyzeLinkDoiStructure } from './link-doi-structure';
import { inspectionCoverageFromPackage, inspectionCoverageUnavailable } from './inspection-coverage';
import { detectDocumentKind } from './document-kind';
import { academicContext } from './academic-context';
import { PROFILE_STATUS as PROFILE_STATUS_SRC } from '../profiles/profile-status-loader';
const PROFILE_STATUS: any = PROFILE_STATUS_SRC;
import { SOCIAL_METHOD_REGISTRY } from '../methodology/methodology-loader';
import { APP_VERSION } from '../config/app-version';
/**
 * Razrijesi tema-font u ime fonta na JEDNOJ razini kaskade, prije spajanja.
 *
 * `readRPr` postavlja ILI `font` (izricit `w:rFonts w:ascii`) ILI `fontTheme` (`w:asciiTheme`),
 * nikad oboje. Ako se tema razrjesava TEK nakon `merge`, dogodi se ovo: slabija razina
 * (docDefaults ili stil odlomka) postavi `font`, jaca (run) postavi `fontTheme`, poslije spajanja
 * postoje oba kljuca i `rp.font` je istinit, pa se tema nikad ne primijeni. Pobjedjuje font sa
 * SLABIJE razine, iako izravno oblikovanje runa mora biti jace.
 *
 * Mjereno 2026-08-21: rad pisan u Calibriju preko teme javljao je Times New Roman i punih 8/8 na
 * provjeri koja nosi najvise bodova. Lazni prolaz, ne samo netocan ispis.
 *
 * Razrjesavanjem po razini `merge` usporedjuje istovrsne vrijednosti i kaskada opet vrijedi.
 */
function withThemeFont(rpr: any, themeFontMap: any): any {
  if (!rpr || rpr.font || !rpr.fontTheme || !themeFontMap) return rpr;
  const resolved = /^major/i.test(String(rpr.fontTheme)) ? themeFontMap.major : themeFontMap.minor;
  return resolved ? { ...rpr, font: resolved } : rpr;
}

// Objedini samo istovjetne zapise iste vrijednosti. Različiti dopušteni fontovi
// ostaju različiti. Za prikaz sačuvaj naziv iz dokumenta umjesto internog ključa.
function formattingMode(weights: Map<string, number>, eligible: number, group?: (value: string) => string) {
  let counts = weights;
  if (group && weights.size > 1) {
    const labels = new Map<string, string>();
    counts = new Map();
    for (const [value, weight] of weights) {
      const key = group(value) || value;
      const label = labels.get(key) ?? value;
      labels.set(key, label);
      addWeight(counts, label, weight);
    }
  }
  const mode = modeWeighted(counts);
  // Samo dvije jednako zastupljene vrijednosti daju 50/50. Kod 50/25/25 prva je najčešća.
  if (counts.size === 2 && mode.share === 0.5) mode.tied = true;
  return withCoverage(mode, eligible);
}

/** Koliki dio teksta mora biti izvan tablica da prored i poravnanje predstavljaju tijelo rada. */
const MIN_NON_TABLE_SHARE = 0.2;

const alignmentKey = (value: string) => value === 'distribute' ? 'both' : value;

function stripHeadingForMatch(text: any){return normalize(String(text||'').replace(/^\s*(?:(?:[IVXLCDM]+)|(?:\d+(?:\.\d+)*))\.?\s+/i,'').replace(/\s+\d+\s*$/,''))}
/**
 * Uputa uz dijelove koji nedostaju. Popis stoji u detalju provjere pa se ovdje ne ponavlja. Dodatne
 * recenice drze rijeci po kojima `suggestTool` bira alat (naslovnica, izjava, literatura, navodi).
 */
function uputaZaDijelove(labels: readonly string[]): string {
  const popis = labels.join(' ').toLowerCase();
  const dodaci: [RegExp, string][] = [
    [/naslovnic|naslovna stranica/, 'Naslovnicu usporedi s predloškom svog fakulteta.'],
    [/izjav|izvornost|plagijat/, 'Za izjavu provjeri obrazac svog fakulteta.'],
    [/literatur|bibliografij|popis izvora/, 'Popis literature mora imati vlastiti naslov.'],
    [/citat|navod|referenc|fusnot/, 'Popis referenci mora imati vlastiti naslov.'],
  ];
  return ['Provjeri ima li rad te dijelove i jesu li jasno naslovljeni. Lekta ih ne piše umjesto tebe.',
    ...dodaci.filter(([uzorak]) => uzorak.test(popis)).map(([, recenica]) => recenica)].join(' ');
}
function auditDetailedToc(paragraphs: any,profile: any){/* Podprovjere sadrzaja nose 9 bodova, a do 2026-08-23 su ovisile SAMO o `tocDetailedCheck`. Demotija je gasila `requireToc` (glavna provjera pada na 0/0) dok je ovih devet bodova ostalo zivo, pa se os koju verifikacija drzi nebodovanom i dalje bodovala kroz svoja djeca. Nijedan danasnji profil nije pogodjen (mjereno: 0 od 386), pa je ovo zatvaranje latentne rupe. */const tocScored=!!profile.requireToc;const entries=tocEntryParagraphs(paragraphs);if(!entries.length)return[makeCheck('structure','Detalji automatskog sadržaja','pass',0,0,'TOC polje je možda prisutno, ali spremljene stavke sadržaja nisu dostupne za pouzdanu provjeru')];const badFormat=entries.filter((p: any)=>{const m=runMetrics(p.runs),fontOk=!profile.tocFont?.length||!m.font||profile.tocFont.some((x: any)=>normalize(x)===normalize(m.font)),sizeOk=!profile.tocSize||!m.size||near(m.size,profile.tocSize,.15);return!(fontOk&&sizeOk)}),missingPages=profile.tocRequirePageNumbers?entries.filter((p: any)=>!/(?:\t|\s)\s*\d+\s*$/.test(p.text)):[],entryKeys=entries.map((p: any)=>stripHeadingForMatch(p.text)).filter(Boolean),mainHeadings=paragraphs.filter((p: any)=>p.headingLevel&&!isFrontMatterHeading(p.text)).map((p: any)=>({p,key:stripHeadingForMatch(p.text)})).filter((x: any)=>x.key),missingHeadings=profile.tocCompareHeadings?mainHeadings.filter((x: any)=>!entryKeys.some((k: any)=>k===x.key||k.includes(x.key)||x.key.includes(k))):[];const fmtOk=!badFormat.length,pageOk=!missingPages.length,covOk=!missingHeadings.length;return[makeCheck('structure','Font i veličina sadržaja',fmtOk?'pass':'warn',tocScored?(fmtOk?3:1):0,tocScored?3:0,fmtOk?`${broj(entries.length,['stavka sadržaja odgovara','stavke sadržaja odgovaraju','stavki sadržaja odgovara'])} očekivanom fontu i veličini`:`${broj(badFormat.length,['stavka sadržaja odstupa','stavke sadržaja odstupaju','stavki sadržaja odstupa'])} od profila`,fmtOk?null:atParagraphs(issue('warning','structure','Sadržaj nije oblikovan kao glavni tekst',badFormat.slice(0,6).map((p: any)=>p.text.slice(0,65)).join('; '),'Sadržaj'),badFormat.map((p: any)=>p.index))),makeCheck('structure','Brojevi stranica u sadržaju',pageOk?'pass':'warn',tocScored?(pageOk?3:1):0,tocScored?3:0,pageOk?'Sve prepoznate stavke sadržaja završavaju brojem stranice':`${broj(missingPages.length,['stavka nema','stavke nemaju','stavki nema'])} prepoznat broj stranice`,pageOk?null:atParagraphs(issue('warning','structure','Neke stavke sadržaja nemaju broj stranice',missingPages.slice(0,6).map((p: any)=>p.text.slice(0,65)).join('; '),'Sadržaj'),missingPages.map((p: any)=>p.index))),makeCheck('structure','Naslovi dokumenta ↔ sadržaj',covOk?'pass':'warn',tocScored?(covOk?3:1):0,tocScored?3:0,covOk?'Svi prepoznati Heading naslovi pronađeni su u spremljenom sadržaju':`${broj(missingHeadings.length,['naslov nije pronađen','naslova nisu pronađena','naslova nije pronađeno'])} u sadržaju`,covOk?null:atParagraphs(issue('warning','structure','Sadržaj možda nije ažuriran',missingHeadings.slice(0,7).map((x: any)=>x.p.text.slice(0,70)).join('; '),'Sadržaj'),missingHeadings.map((x: any)=>x.p.index)))]}
function titlePagePositions(front: any,sequence: any=[]){return sequence.map((item: any)=>{let pos=-1;for(let i=0;i<front.length&&pos<0;i++){const n=normalize(front[i].text);if((item.terms||[]).some((t: any)=>n.includes(normalize(t)))&&(!item.requiresYear||/20\d{2}/.test(front[i].text)))pos=i}return{...item,pos}})}
function auditTitleTypography(front: any,mode: any){const content=front.filter((p: any)=>p.text),knownAlign=content.filter((p: any)=>p.pProps.align),notCentered=knownAlign.filter((p: any)=>p.pProps.align!=='center');if(mode==='legal-centered'){const ok=!notCentered.length;return makeCheck('structure','Raspored naslovne stranice',ok?'pass':'warn',ok?3:1,3,knownAlign.length?(ok?'Prepoznati elementi naslovnice poravnani su po sredini':broj(notCentered.length,['element izričito nije centriran','elementa izričito nisu centrirana','elemenata izričito nije centrirano'])):'Poravnanje elemenata naslovnice nije eksplicitno zapisano; provjeri vizualno',ok?null:atParagraphs(issue('warning','structure','Elementi naslovnice nisu centrirani',notCentered.slice(0,5).map((p: any)=>p.text.slice(0,65)).join('; '),'Naslovna stranica'),notCentered.map((p: any)=>p.index)))}if(mode==='social-work'){const rows=content.map((p: any)=>({p,m:runMetrics(p.runs)})),standard=rows.filter((x: any)=>/sveuciliste|pravnifakultet|studijskicentar|zavrsnirad|diplomskirad|zagreb/i.test(normalize(x.p.text))),stdBad=standard.filter((x: any)=>(x.m.font&&normalize(x.m.font)!==normalize('Times New Roman'))||(x.m.size&&!near(x.m.size,14,.2))||x.m.boldShare<.6||(x.p.pProps.align&&x.p.pProps.align!=='center')),excluded=/sveuciliste|pravnifakultet|studijskicentar|zavrsnirad|diplomskirad|zagreb|mentor|student|pristupnik/i,titleCandidates=rows.filter((x: any)=>isUppercaseText(x.p.text)&&!excluded.test(normalize(x.p.text))&&lettersOnly(x.p.text).length>8),title=titleCandidates.sort((a: any,b: any)=>lettersOnly(b.p.text).length-lettersOnly(a.p.text).length)[0],titleOk=!title||((!title.m.size||near(title.m.size,16,.25))&&title.m.boldShare>=.6&&(!title.p.pProps.align||title.p.pProps.align==='center')),ok=!stdBad.length&&titleOk;return makeCheck('structure','Tipografija korica i naslovnice',ok?'pass':'warn',ok?4:2,4,ok?'Prepoznati elementi odgovaraju obrascu Times New Roman 14 bold, uz istaknuti naslov 16':`${broj(stdBad.length,['standardni element odstupa','standardna elementa odstupaju','standardnih elemenata odstupa'])}${title&&!titleOk?' · naslov nije jasno 16 pt bold':''}`,ok?null:atParagraphs(issue('warning','structure','Korice ili naslovnica odstupaju od predloška','Provjeri centriranje, bold, veličinu 14 pt i naslov rada 16 pt.','Naslovna stranica'),[...stdBad,...(titleOk?[]:[title])].map((x: any)=>x.p.index)))}return null}
function findFrontSectionIndex(paragraphs: any,terms: any){const wanted=terms.map(normalize),intro=paragraphs.findIndex((p: any)=>['uvod','introduction'].includes(sectionName(p.text))),candidates: any[]=[];paragraphs.forEach((p: any,i: any)=>{const n=sectionName(p.text);if(wanted.some((t: any)=>n===t||n.startsWith(t)))candidates.push(i)});const front=candidates.filter(i=>intro<0||i<intro);return(front.length?front:candidates).at(-1)??-1}
function frontSectionWords(paragraphs: any,startTerms: any,endTerms: any){const start=findFrontSectionIndex(paragraphs,startTerms);if(start<0)return null;let text='',firstText=paragraphs[start].text||'',colon=firstText.indexOf(':');if(colon>=0)text+=' '+firstText.slice(colon+1);for(let i=start+1;i<Math.min(paragraphs.length,start+15);i++){const n=sectionName(paragraphs[i].text);if(endTerms.map(normalize).some((t: any)=>n===t||n.startsWith(t))||paragraphs[i].headingLevel)break;text+=' '+paragraphs[i].text}return(text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)||[]).length}
/** Broj kljucnih rijeci i odlomak iz kojeg su izbrojene (redak s oznakom ili onaj ispod nje). */

function methodologyHeadingMatch(paragraphs: any,terms: any){const wanted=terms.map(normalize);return paragraphs.some((p: any)=>{const n=sectionName(p.text);return wanted.some((t: any)=>n===t||n.startsWith(t)||n.includes(t))})}
function methodologySignalScore(text: any,profile: any){let score=0,hits=[];for(const[term,w]of profile.signals||[]){if(normalize(text).includes(normalize(term))){score+=w;hits.push(term)}}for(const[term,w]of profile.negativeSignals||[]){if(normalize(text).includes(normalize(term)))score-=w}return{score,hits}}
function auditSocialMethodology(paragraphs: any,selected: any,profiles: any){const headings=paragraphs.filter((p: any)=>p.headingLevel||p.text.length<150).map((p: any)=>p.text).join(' | '),full=paragraphs.map((p: any)=>p.text).join(' '),combined=headings+' '+full.slice(0,80000),scores: any={};for(const[id,p]of Object.entries(profiles)){const s=methodologySignalScore(combined,p);scores[id]=s}const ordered=(Object.entries(scores) as any[]).sort((a: any,b: any)=>b[1].score-a[1].score),detected=ordered[0]?.[1].score>=2?ordered[0][0]:'unknown',runner=ordered[1]?.[1].score??0,confidence=detected==='unknown'?0:clamp(Math.round(55+(ordered[0][1].score-runner)*8),55,96),active=selected&&selected!=='auto'?selected:(detected!=='unknown'?detected:null),profile=active?profiles[active]:null,requirements=(profile?.requirements||[]).map((r: any)=>({...r,found:methodologyHeadingMatch(paragraphs,r.terms||[])})),missing=requirements.filter((r: any)=>!r.found&&!r.advisory),advisoryMissing=requirements.filter((r: any)=>!r.found&&r.advisory);const norm=normalize(full),ethics=['eticka nacela','eticki standardi','eticko povjerenstvo','informirani pristanak','povjerljivost','anonimnost'].some(x=>norm.includes(normalize(x))),empirical=['qualitative','quantitative'].includes(active);return{selected,detected,active,confidence,scores,requirements,missing,advisoryMissing,ethics,empirical,profileLabel:profile?.label||null,note:profile?.note||null}}
function authorAliases(a: any,foldInflection=false){const raw=String(a||'').trim(),out=new Set();if(!raw)return out;const add=(v: any)=>{v=normalize(v);if(v&&v.length>1){out.add(v);out.add(v.replace(/[^a-z0-9čćžšđ]/g,''));if(foldInflection)for(const k of croatianSurnameStems(v))out.add(k)}};add(raw);const slash=raw.split('/')[0].trim();add(slash);const paren=slash.replace(/\s*\([^)]*\).*$/,'').trim();add(paren);const comma=paren.split(',')[0].trim();add(comma);const connector=comma.split(/\s+(?:i|and|&)\s+/i)[0].trim();add(connector);const words=connector.match(/[\p{L}'’\-]+/gu)||[];if(words.length===1)add(words[0]);else if(words.length>1&&words.length<=3&&!/^(?:de|van|von)$/i.test(words[0] ?? ''))add(words[0]);for(const v of dodatniAliasi(raw,foldInflection))add(v);return out}
function yearsCompatible(a: any,b: any){a=String(a||'').toLowerCase();b=String(b||'').toLowerCase();return a===b||(!/[a-z]$/.test(a)&&b.startsWith(a))||(!/[a-z]$/.test(b)&&a.startsWith(b))}
function citationMatchesReference(c: any,r: any){if(!c||!r||!c.year||!r.year||!yearsCompatible(c.year,r.year))return false;const ca=authorAliases(c.author,true),ra=authorAliases(r.author);for(const x of ca)if(ra.has(x))return true;const cn=normalize(c.author),rt=normalize(r.text);if(cn==='narodne novine'&&rt.includes('narodne novine')&&rt.includes(c.year))return true;return false}
function citationKey(a: any,y: any){return`${normalize(a)}|${String(y||'').toLowerCase()}`}
// Sigurnosna granica broja odlomaka prije teskih audita: i uz dekompresijski cap (200MB)
// golem valjan XML moze zamrznuti glavnu nit; 300000 je ~10x iznad najveceg realnog rada.
const MAX_ANALYZE_PARAGRAPHS=300000;
// Gornja granica ukupnog teksta koji se vraca za "Oznaceni pregled" (preview modal). Puni tekst
// ostaje LOKALAN: sanitizeAnalysisResult (src/report/report.ts) izbacuje `preview` iz mrezne kopije,
// pa dokument ne napusta preglednik. Cap stiti od patoloski velikog postMessage prijenosa;
// ~1.5 MB teksta pokriva i najveci realan diplomski ili doktorski rad.
const PREVIEW_MAX_CHARS=1_500_000;
// Minimalni, serijalizabilni run-podaci za "Vjeran prikaz" (faksimil): oblikovanje po runu
// (bold/italic/font/velicina) koje renderer treba da odlomak izgleda kao u Wordu. Cuva SAMO
// oblikovanje i tekst; preview u cijelosti ostaje LOKALAN (sanitizeAnalysisResult ga izbacuje
// iz mrezne kopije). Aditivno uz postojeci `text` pa "Oznaceni pregled" (MVP) ostaje netaknut.
function buildPreviewRuns(runs: any): any[]{
  if(!Array.isArray(runs))return[];
  return runs.map((r: any)=>({text:r&&r.text?String(r.text):'',bold:r&&r.bold===true,italic:r&&r.italic===true,font:r&&r.font?String(r.font):null,size:r&&typeof r.size==='number'?r.size:null,underline:r&&r.underline===true,caps:r&&r.caps===true,smallCaps:r&&r.smallCaps===true,strike:r&&r.strike===true,color:r&&typeof r.color==='string'?r.color:null}));
}

// Mapa: odlomak (w:p cvor) -> pozicija u tablici {tableId,row,col} za faksimil grupiranje u <table>.
// Direktna djeca (ne descendants) po razini, pa ugnjezdena tablica dobiva svoj tableId, a odlomci
// vanjske celije ne skupljaju ugnjezdene retke. Bez tablica vraca praznu mapu (cell ostaje undefined).
function childrenByTag(node: any,tag: string): any[]{
  const out: any[]=[];const kids=node&&node.childNodes?node.childNodes:[];
  for(let i=0;i<kids.length;i++){const k=kids[i];if(k&&(k.nodeName===tag||k.localName===tag.split(':').pop()))out.push(k);}
  return out;
}
/** Odlomci cijim odjeljkom zavrsava stranica: vrstu prijeloma odredjuje SLJEDECI `w:sectPr`. */
function pageSectionEnds(doc: any): Set<any>{
  const live=els(doc,'w:sectPr').filter(isLiveSectPr),out=new Set<any>();
  live.forEach((sct: any,i: number)=>{
    const type=attr(direct(live[i+1],'w:type'),'w:val');
    if(sct.parentNode?.nodeName==='w:pPr'&&type!=='continuous'&&type!=='nextColumn')out.add(sct.parentNode.parentNode);
  });
  return out;
}
/** Zapocinje li odlomak stranicu ili je zavrsava. Prijelom ispred teksta (i Wordov trag u naslovu poglavlja) je pocetak. */
function pageEdges(p: any,hasBreak: boolean,before: boolean,sectionEnd: boolean): {pageStart: boolean;pageEnd: boolean}{
  let pageStart=before,pageEnd=sectionEnd;
  if(hasBreak){
    let seen=false;const breaks: boolean[]=[];
    for(const n of p.getElementsByTagName('*')){
      if(n.nodeName==='w:t'&&String(n.textContent||'').trim())seen=true;
      else if(n.nodeName==='w:lastRenderedPageBreak'||(n.nodeName==='w:br'&&attr(n,'w:type')==='page'))breaks.push(seen);
    }
    for(const afterText of breaks)if(seen&&!afterText)pageStart=true;else pageEnd=true;
  }
  return{pageStart,pageEnd};
}
function buildTableCellMap(doc: any): Map<any,any>{
  const map=new Map();const tbls=els(doc,'w:tbl');
  tbls.forEach((tbl: any,ti: number)=>{
    childrenByTag(tbl,'w:tr').forEach((tr: any,ri: number)=>{
      childrenByTag(tr,'w:tc').forEach((tc: any,ci: number)=>{
        for(const p of childrenByTag(tc,'w:p'))map.set(p,{tableId:ti,row:ri,col:ci});
      });
    });
  });
  return map;
}

// Ugradjene slike (grb/logo) za "Vjeran prikaz" (faksimil). Skupljamo SAMO reference u odlomku
// (r:embed iz w:drawing/a:blip i r:id iz VML w:pict/v:imagedata) s dimenzijama iz wp:extent (EMU).
// Bajtove razrjesava resolvePreviewImages u fazi sastavljanja pregleda (gdje su relMap i zip dostupni),
// pa se citaju samo slike odlomaka koji stvarno udju u pregled. Slika ostaje LOKALNA (data: URI,
// nikad na mrezu; sanitizeAnalysisResult izbacuje cijeli `preview`).
const PREVIEW_IMG_MIME: Record<string,string>={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',bmp:'image/bmp',webp:'image/webp'};
const PREVIEW_IMG_MAX_ONE=4_000_000;    // gornja granica pojedinacne slike (sirovi bajtovi)
const PREVIEW_IMG_MAX_TOTAL=12_000_000; // ukupni proracun ugradjenih slika po dokumentu
const EMU_PER_CM=360000;

function collectImageRefs(p: any): any[]{
  const out: any[]=[];
  for(const d of els(p,'w:drawing')){
    const blip=first(d,'a:blip'),relId=blip?attr(blip,'r:embed'):null;
    if(!relId)continue;
    const ext=first(d,'wp:extent'),cx=ext?Number(attr(ext,'cx')):NaN,cy=ext?Number(attr(ext,'cy')):NaN;
    out.push({relId,wEmu:Number.isFinite(cx)&&cx>0?cx:null,hEmu:Number.isFinite(cy)&&cy>0?cy:null});
  }
  for(const pict of els(p,'w:pict')){
    const im=first(pict,'v:imagedata'),relId=im?attr(im,'r:id'):null;
    if(relId)out.push({relId,wEmu:null,hEmu:null});
  }
  return out;
}

function imagePixelDimensions(bytes: Uint8Array): { widthPx: number; heightPx: number } | null {
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { widthPx: view.getUint32(16), heightPx: view.getUint32(20) };
  }
  if (bytes.length > 10 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let i = 2; i + 9 < bytes.length;) {
      if (bytes[i] !== 0xff) { i += 1; continue; }
      const marker = bytes[i + 1];
      const length = (bytes[i + 2] << 8) | bytes[i + 3];
      if (length < 2 || i + length + 2 > bytes.length) break;
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
        return { heightPx: (bytes[i + 5] << 8) | bytes[i + 6], widthPx: (bytes[i + 7] << 8) | bytes[i + 8] };
      }
      i += length + 2;
    }
  }
  return null;
}

async function rescueMediaInfo(document: Document, relMap: Map<string, string>, zip: any): Promise<Record<string, { widthPx?: number; heightPx?: number; mime?: string }>> {
  const result: Record<string, { widthPx?: number; heightPx?: number; mime?: string }> = {};
  const ids = new Set<string>();
  for (const node of els(document, '*')) {
    const id = attr(node, 'r:embed') || attr(node, 'r:id');
    if (id) ids.add(id);
  }
  for (const id of ids) {
    const target = relMap.get(id);
    if (!target) continue;
    let path = String(target).replace(/^\//, '').replace(/^\.\.\//, '');
    if (!path.startsWith('word/')) path = `word/${path}`;
    try {
      const bytes = await zip.data(path);
      const dimensions = imagePixelDimensions(bytes);
      if (dimensions) result[id] = dimensions;
    } catch { /* nedostupna slika ostaje bez DPI procjene */ }
  }
  return result;
}

function u8ToBase64(bytes: Uint8Array): string{
  let bin='';
  for(let i=0;i<bytes.length;i++)bin+=String.fromCharCode(bytes[i]);
  return btoa(bin);
}

// Razrijesi reference slika u data: URI-je uz sigurnosne ograde: whitelist rasterskih tipova
// (svg/emf/wmf/tiff se preskacu, dio ne moze u <img>, dio je XSS-rizik), cap po slici i ukupni cap.
async function resolvePreviewImages(refs: any[],relMap: Map<string,string>,zip: any,budget: {used:number}): Promise<any[]>{
  const imgs: any[]=[];
  for(const ref of refs){
    const target=relMap.get(ref.relId);if(!target)continue;
    let path=String(target).replace(/^\//,'').replace(/^\.\.\//,'');if(!path.startsWith('word/'))path='word/'+path;
    const ext=(path.split('.').pop()||'').toLowerCase(),mime=PREVIEW_IMG_MIME[ext];if(!mime)continue;
    let bytes: Uint8Array|null=null;try{bytes=await zip.data(path);}catch(e){continue;}
    if(!bytes||bytes.length===0||bytes.length>PREVIEW_IMG_MAX_ONE)continue;
    if(budget.used+bytes.length>PREVIEW_IMG_MAX_TOTAL)continue;
    budget.used+=bytes.length;
    imgs.push({src:`data:${mime};base64,${u8ToBase64(bytes)}`,wCm:ref.wEmu?Number((ref.wEmu/EMU_PER_CM).toFixed(3)):null,hCm:ref.hEmu?Number((ref.hEmu/EMU_PER_CM).toFixed(3)):null});
  }
  return imgs;
}
async function analyzeDocxInternal(file: File,profile: any,settings: any,onProgress: any){
 onProgress(8,'Otvaram Word strukturu');const zip=new ZipReader(await file.arrayBuffer(),settings?.maxDecompressedBytes?{maxDecompressedBytes:settings.maxDecompressedBytes}:{});
 // Sto je s ovim paketom uopce moguce, PRIJE analize: analiza cita lijeno (samo XML dijelove) a
 // popravak mora progutati cijeli paket, pa dokument moze proci analizu i pasti na popravku.
 // Racuna se iz zip central directoryja (bez ijedne dekompresije) da sucelje ne obeca popravak
 // koji ce kasnije vratiti 422 - tek nakon sto je korisnik dao privolu i poslao dokument.
 const _capability=docxCapability({fileBytes:file.size,entryCount:zip.entryCount(),totalDeclaredBytes:zip.declaredUncompressedTotal()});
 const docText=await zip.text('word/document.xml');const _inspectorNames=zip.names().filter((name: string)=>/\.xml$/i.test(name)||/\.rels$/i.test(name)||name==='[Content_Types].xml');const _inspectorParts: Record<string,string>={};for(const _name of _inspectorNames){try{const _value=await zip.text(_name);if(_value)_inspectorParts[_name]=_value}catch(_error){/* ignore unreliable parts */}}const _docFields=scanDocumentFields(_inspectorParts);const _pageFields=_docFields.filter((f)=>f.kind==='page');const finalDocumentInspector=analyzeFinalDocumentInspector({parts:_inspectorParts,names:_inspectorNames});if(!docText)throw new Error('U datoteci nije pronađen glavni Word dokument.');onProgress(18,'Čitam stilove i odlomke');let _preParaCount=0;const _preParaRe=/<w:p[\s/>]/g;while(_preParaRe.exec(docText))if(++_preParaCount>MAX_ANALYZE_PARAGRAPHS)throw new Error('Dokument ima previše odlomaka za sigurnu lokalnu analizu.');const doc=parseXml(docText,'Glavni Word dokument');let _docTitle: any=null,_docAuthor: any=null;try{const _coreText=await zip.text('docProps/core.xml');if(_coreText){const _coreDoc=parseXml(_coreText,'DOCX core');_docTitle=textOf(first(_coreDoc,'dc:title')).trim()||null;_docAuthor=textOf(first(_coreDoc,'dc:creator')).trim()||null}}catch(e){}const stylesText=await zip.text('word/styles.xml');const styleData=stylesText?parseStyles(parseXml(stylesText,'Word stilovi')):{styles:new Map(),resolve:()=>({r:{},p:{},name:''}),defaultR:{},defaultP:{},defaultParagraphStyleId:null};const themeFontMap=parseThemeFonts(await zip.text('word/theme/theme1.xml'));const numberingMap=parseNumbering(await zip.text('word/numbering.xml'));const footnotesText=await zip.text('word/footnotes.xml');const endnotesText=await zip.text('word/endnotes.xml');if(footnotesText){let _fnPreCount=0;const _fnPreRe=/<w:p[\s/>]/g;while(_fnPreRe.exec(footnotesText))if(++_fnPreCount>MAX_ANALYZE_PARAGRAPHS)throw new Error('Dokument ima previše odlomaka za sigurnu lokalnu analizu.');}let footnoteWords=0,_fnRunW=0,_fnParaW=0;const footnotes=[],footnoteFontMap=new Map(),footnoteSizeMap=new Map(),footnoteSpacingMap=new Map(),footnoteAlignMap=new Map();if(footnotesText){const footXml=parseXml(footnotesText,'Word fusnote');for(const fn of els(footXml,'w:footnote')){const id=Number(attr(fn,'w:id'));if(id<1)continue;const noteParagraphs=[];for(const p of els(fn,'w:p')){const t=paragraphText(p).trim();if(!t)continue;const pPr=direct(p,'w:pPr'),directP=readPPr(pPr),style=styleData.resolve(directP.styleId||styleData.defaultParagraphStyleId),pProps=mergeParagraphProperties(styleData.defaultP,style.p,directP);for(const key of ['before','after'] as const)if(directP[key]==null)pProps[key]=style.p[key]??styleData.defaultP[key]??null;if(!directP.num&&(style.p.num||styleData.defaultP.num))pProps.num=true;const npRuns: any[]=[];
 let visibleText = '';
 for(const r of ownRuns(p)){const rt=paragraphText(r);if(!rt)continue;const rStyleId=attr(direct(direct(r,'w:rPr'),'w:rStyle'),'w:val'),rs=styleData.resolve(rStyleId),rp=merge(withThemeFont(styleData.defaultR,themeFontMap),withThemeFont(style.r,themeFontMap),withThemeFont(rs.r,themeFontMap),withThemeFont(readRPr(direct(r,'w:rPr')),themeFontMap)),w=Math.max(1,rt.trim().length);rp.hidden=effectiveHidden({defaults:styleData.defaultR,paragraphStyle:style.r,runStyle:rs.r,direct:readRPr(direct(r,'w:rPr'))});
   if (rp.hidden !== true) visibleText += rt;
   if (!rt.trim()) continue;
   if(rp.hidden!==true){_fnRunW+=w;addWeight(footnoteFontMap,rp.font,w);addWeight(footnoteSizeMap,rp.size,w)}npRuns.push({text:rt,bold:rp.bold===true,italic:rp.italic===true,font:rp.font||null,size:typeof rp.size==='number'?rp.size:null})}
 const visibleWeight = visibleText.trim().length;
 _fnParaW += visibleWeight;
 addWeight(footnoteSpacingMap, pProps.line, visibleWeight);
 addWeight(footnoteAlignMap, pProps.align || 'default', visibleWeight);
 noteParagraphs.push({text:t,pProps,index:`bilješka ${id}`,runs:npRuns})}const text=noteParagraphs.map(x=>x.text).join(' ').trim();footnoteWords+=(text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)||[]).length;footnotes.push({id,text,paragraphs:noteParagraphs})}}let endnoteCount=0;if(endnotesText){try{const endXml=parseXml(endnotesText,'Word endnote');for(const en of els(endXml,'w:endnote')){const id=Number(attr(en,'w:id'));if(id<1)continue;if(els(en,'w:p').some((p: any)=>paragraphText(p).trim()))endnoteCount++}}catch(e){endnoteCount=0}}
 const dominantFootnoteFont = formattingMode(footnoteFontMap, _fnRunW, normalize);
 const dominantFootnoteSize = formattingMode(footnoteSizeMap, _fnRunW);
 const dominantFootnoteSpacing = formattingMode(footnoteSpacingMap, _fnParaW);
 const dominantFootnoteAlign = formattingMode(footnoteAlignMap, _fnParaW, alignmentKey);
 const appText=await zip.text('docProps/app.xml');let storedPages: any=null;if(appText){try{const appXml=parseXml(appText,'Word svojstva dokumenta'),pagesNode=first(appXml,'Pages');storedPages=pagesNode?Number(textOf(pagesNode))||null:null}catch(e){storedPages=null}}
 const paragraphs: any[]=[],paragraphNodeIndex=new Map();const fontMap=new Map(),sizeMap=new Map(),spacingMap=new Map(),alignMap=new Map();let words=0,_bodyRunW=0,_bodyParaW=0;let hasAbsoluteSpacing=false;const _tableParas=new Set(els(doc,'w:tbl').flatMap((tbl: any)=>els(tbl,'w:p'))),_nonTable={weight:0,spacing:new Map(),align:new Map()};
 const _bodyParas=bodyParagraphs(doc);if(_bodyParas.length>MAX_ANALYZE_PARAGRAPHS)throw new Error('Dokument ima previše odlomaka za sigurnu lokalnu analizu.');const _cellMap=buildTableCellMap(doc),sectionEnds=pageSectionEnds(doc);for(const [idx,p] of _bodyParas.entries()){paragraphNodeIndex.set(p,idx+1);const t=paragraphText(p).trim(),pPr=direct(p,'w:pPr'),directP=readPPr(pPr),style=styleData.resolve(directP.styleId||styleData.defaultParagraphStyleId),pProps=mergeParagraphProperties(styleData.defaultP,style.p,directP);for(const key of ['before','after','outline'] as const)if(directP[key]==null)pProps[key]=style.p[key]??styleData.defaultP[key]??null;if(!directP.num&&(style.p.num||styleData.defaultP.num)){pProps.num=true;pProps.numId=style.p.numId??styleData.defaultP.numId??null;pProps.numIlvl=style.p.numIlvl??styleData.defaultP.numIlvl??null}const level=headingLevel(style.name,pProps),pageBreakAfter=els(p,'w:br').some(b=>attr(b,'w:type')==='page')||els(p,'w:lastRenderedPageBreak').length>0,edges=pageEdges(p,pageBreakAfter,pProps.pageBreakBefore===true,sectionEnds.has(p));words+=(t.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)||[]).length;const runs=[];
 let visibleText = '';
 for(const r of ownRuns(p)){const rt=paragraphText(r);if(!rt)continue;const rStyleId=attr(direct(direct(r,'w:rPr'),'w:rStyle'),'w:val'),rs=styleData.resolve(rStyleId),rp=merge(withThemeFont(styleData.defaultR,themeFontMap),withThemeFont(style.r,themeFontMap),withThemeFont(rs.r,themeFontMap),withThemeFont(readRPr(direct(r,'w:rPr')),themeFontMap));rp.hidden=effectiveHidden({defaults:styleData.defaultR,paragraphStyle:style.r,runStyle:rs.r,direct:readRPr(direct(r,'w:rPr'))});
   if (rp.hidden !== true) visibleText += rt;
   if (!rt.trim()) continue;
   runs.push({text:rt,...rp});if(!level&&rp.hidden!==true){const w=Math.max(1,rt.trim().length);_bodyRunW+=w;addWeight(fontMap,rp.font,w);addWeight(sizeMap,rp.size,w)}}
 const visibleWeight = visibleText.trim().length;
 if (!level && visibleWeight) {
   if (pProps.lineRule === 'exact' || pProps.lineRule === 'atLeast') hasAbsoluteSpacing = true;
   _bodyParaW += visibleWeight;
   addWeight(spacingMap, pProps.line, visibleWeight);
   addWeight(alignMap, pProps.align || 'default', visibleWeight);
   if (!_tableParas.has(p)) {
     _nonTable.weight += visibleWeight;
     addWeight(_nonTable.spacing, pProps.line, visibleWeight);
     addWeight(_nonTable.align, pProps.align || 'default', visibleWeight);
   }
 }
 let _fnMarks: any[]|undefined;const _fnRefs=els(p,'w:footnoteReference');if(_fnRefs.length){_fnMarks=[];const _raw=paragraphText(p),_lead=_raw.length-_raw.trimStart().length;let _acc=0;for(const _n of p.getElementsByTagName('*')){const _nn=_n.nodeName,_ln=_n.localName;if(_nn==='w:t'||_ln==='t')_acc+=(_n.textContent||'').length;else if(_nn==='w:tab'||_ln==='tab'||_nn==='w:br'||_ln==='br')_acc+=1;else if(_nn==='w:footnoteReference'||_ln==='footnoteReference'){const _fid=Number(attr(_n,'w:id'));if(_fid>=1)_fnMarks.push({id:_fid,offset:Math.max(0,Math.min(t.length,_acc-_lead))})}}}const _paraSize=runs.find((r: any)=>typeof r.size==='number'&&r.size>0)?.size??null,_imgRefs=collectImageRefs(p);paragraphs.push({index:idx+1,text:t,styleId:directP.styleId,styleName:style.name,pProps,headingLevel:level,runs,pageBreakAfter,...edges,numbered:pProps.numbered===true,fnMarks:_fnMarks,size:_paraSize,imgRefs:_imgRefs,cell:_cellMap.get(p)||null})}
 onProgress(35,'Provjeravam font, prored i margine');const relText=await zip.text('word/_rels/document.xml.rels'),relMap=new Map();if(relText){const relXml=parseXml(relText,'Word veze');for(const r of els(relXml,'Relationship'))relMap.set(attr(r,'Id'),attr(r,'Target'))}const partPageCache=new Map();async function partPageInfo(target: any){if(!target)return{has:false,align:null};let path=String(target).replace(/^\//,'').replace(/^\.\.\//,'');if(!path.startsWith('word/'))path='word/'+path;if(partPageCache.has(path))return partPageCache.get(path);const parts=_pageFields.filter((f)=>f.part===path),has=parts.length>0;let align=null;if(has){const idx=parts.find((f)=>f.paragraphIndex!==undefined)?.paragraphIndex;if(idx!==undefined){try{const x=parseXml(await zip.text(path),'Zaglavlje ili podnožje');const p=els(x,'w:p')[idx];if(p)align=attr(direct(direct(p,'w:pPr'),'w:jc'),'w:val')||null}catch(e){align=null}}}const info={has,align};partPageCache.set(path,info);return info}const sections: any[]=[];const referencedParts=new Set<string>();
 // Svaka vrsta zaglavlja i podnožja zasebno nasljeđuje vezu iz prethodne sekcije.
 const inheritedRefs = new Map<string, Element>();
 for(const sct of els(doc,'w:sectPr').filter(isLiveSectPr)){const m=direct(sct,'w:pgMar'),sz=direct(sct,'w:pgSz'),pn=direct(sct,'w:pgNumType'),pageFields: any={default:false,first:false,even:false},pageAlignments: any={default:null,first:null,even:null};const ownRefs=[...els(sct,'w:footerReference'),...els(sct,'w:headerReference')].filter((ref: any)=>ownsNode(sct,ref,'w:sectPr'));for (const ref of ownRefs) inheritedRefs.set(ref.nodeName + '/' + (attr(ref, 'w:type') || 'default'), ref);
 for (const ref of inheritedRefs.values()) {
   const type = attr(ref, 'w:type') || 'default';
   const target = relMap.get(attr(ref, 'r:id'));
   const info = await partPageInfo(target);
   if (target) {
     let tp = String(target).replace(/^\//, '').replace(/^\.\.\//, '');
     if (!tp.startsWith('word/')) tp = 'word/' + tp;
     referencedParts.add(tp);
   }
   if (info.has) { pageFields[type] = true; pageAlignments[type] = info.align; }
 }
 let parent: any=sct.parentNode;while(parent&&parent.localName!=='p'&&parent.nodeName!=='w:p')parent=parent.parentNode;sections.push({margins:m?{top:attr(m,'w:top')!=null?Number(attr(m,'w:top'))/567:null,right:attr(m,'w:right')!=null?Number(attr(m,'w:right'))/567:null,bottom:attr(m,'w:bottom')!=null?Number(attr(m,'w:bottom'))/567:null,left:attr(m,'w:left')!=null?Number(attr(m,'w:left'))/567:null}:null,page:sz?{w:attr(sz,'w:w')!=null?Number(attr(sz,'w:w'))/567:null,h:attr(sz,'w:h')!=null?Number(attr(sz,'w:h'))/567:null}:null,pageNumbering:pn?{format:attr(pn,'w:fmt')||'decimal',start:readPageStart(pn)}:null,paragraphIndex:parent?paragraphNodeIndex.get(parent)||null:paragraphs.length,titlePageDifferent:!!direct(sct,'w:titlePg'),pageFields,pageAlignments,hasAnyPageField:Object.values(pageFields).some(Boolean)})}
 const dominantFont = formattingMode(fontMap, _bodyRunW, normalize);
 const dominantSize = formattingMode(sizeMap, _bodyRunW);
 // Tablica smije imati jednostruki prored i lijevo poravnanje, pa ih popravak u celijama ne dira. Kad bi se
 // celije ovdje brojale, rad s puno tablica ostao bi neispravan i nakon popravka. Rad slozen gotovo cijeli u
 // tablici nema tijelo izvan nje, pa se mjeri sav tekst.
 const _outsideTables = _nonTable.weight >= _bodyParaW * MIN_NON_TABLE_SHARE && _nonTable.weight > 0;
 const dominantSpacing = _outsideTables ? formattingMode(_nonTable.spacing, _nonTable.weight) : formattingMode(spacingMap, _bodyParaW);
 const dominantAlign = _outsideTables ? formattingMode(_nonTable.align, _nonTable.weight, alignmentKey) : formattingMode(alignMap, _bodyParaW, alignmentKey);
 // Mjesta nalaza su uvijek u osnovi `paragraphs[].index`; mjeraci s drugom osnovom prevode se u issue-paragraphs.ts.
 const noteParagraphs=footnoteReferenceParagraphs(doc,paragraphNodeIndex);
 const footnoteMarkers=withMarkerParagraphs(inspectFootnoteMarkers(doc,styleData),doc,paragraphNodeIndex,noteParagraphs);
 if(hasAbsoluteSpacing&&!dominantSpacing.value)dominantSpacing.hasAbsoluteSpacing=true;
 const checks=[];const issues=[];if(profile.statusKey!=='verified')issues.push(issue('info','structure',(PROFILE_STATUS[profile.statusKey]||PROFILE_STATUS.generic).label,profile.note?reframeStatusNote(profile.note):profile.note,'Odabrani profil'));if(profile.fieldValidation){const fs=profile.fieldValidation.sample||{};issues.push(issue('info','structure','Profil ograničeno terenski testiran',`${fs.docxAudits||0} DOCX, ${broj(fs.publicPdfAudits||0,['javni PDF','javna PDF-a','javnih PDF-ova'])} i ${broj(fs.metadataSpotChecks||0,['metapodatkovna provjera','metapodatkovne provjere','metapodatkovnih provjera'])}. Uzorci služe smanjenju lažnih alarma, ali ne nadjačavaju aktualne službene upute.`,'Terenska verifikacija'))}const strict=settings.strictness==='strict'?0.06:settings.strictness==='lenient'?0.2:0.12;
 // Faza D: opseg po profilu je LOKALNO stanje evaluacije, ne mutacija ulaznog profila.
 // Ranije se pisalo u profile._scopedWords/_scopedChars/_scopeLabel pa analiza nije bila
 // idempotentna nad profilom; cista evaluate funkcija ne smije mutirati ulaz.
 const documentKind = detectDocumentKind(paragraphs, profile);
 const context = {...academicContext(paragraphs,profile,storedPages), documentKind};
 if (documentKind.note) context.notes.push(documentKind.note);
 const scope={scopedWords:null as number|null,scopedChars:null as number|null,scopeLabel:null as string|null};
 // Faza D (sav 1): mjerenje razmaka + CISTA evaluacija oblikovanja. Nekadasnji blok
 // provjera (Dominantni font .. Polozaj i stil oznaka fusnota) preseljen je bajt-identicno
 // u src/scoring/evaluate/formatting.ts (evaluateFormatting); ovdje se grade mjerenja i
 // rezultat preuzima na ISTOJ poziciji (redoslijed checks/issues je ugovor goldena i
 // categoryTotals). Ekvivalenciju i cistocu cuva tests/evaluate-formatting.test.ts.
 const paragraphSpacingM=measureZeroParagraphSpacing(paragraphs),footnoteParagraphSpacingM=measureZeroParagraphSpacing(footnotes.flatMap(f=>f.paragraphs.map(p=>({...p,noteId:f.id}))),(p: any)=>noteParagraphs.get(p.noteId)??[]);
 if(profile.coverMarginsCm){const _end=titlePagesEnd(paragraphs,new Set(sections.map((s: any)=>s.paragraphIndex)));let _from=0;for(const s of sections){if(_from<_end)s.titlePages=s.paragraphIndex!=null&&s.paragraphIndex<=_end?true:'partial';_from=s.paragraphIndex??Infinity}}
 const _formattingMeasurements={body:{font:dominantFont,size:dominantSize,spacing:dominantSpacing,align:dominantAlign},footnotes:{count:footnotes.length,endnoteCount,dominants:{font:dominantFootnoteFont,size:dominantFootnoteSize,spacing:dominantFootnoteSpacing,align:dominantFootnoteAlign},markers:footnoteMarkers},sections,paragraphSpacing:paragraphSpacingM,footnoteParagraphSpacing:footnoteParagraphSpacingM};
 const _fmtOut=evaluateFormatting(_formattingMeasurements,profile,strict);
 for(const c of _fmtOut.checks)checks.push(c);
 for(const i2 of _fmtOut.issues)issues.push(i2);
 // Faza D (sav 2): strukturni otisak BEZ teksta. Tekstualni izvori (odlomak "Uvod",
 // prijelom prve stranice) potroseni su OVDJE i svedeni na indekse/boolove; ciste
 // evaluacije (evaluatePageNumbers/ScopePages/EmptyParagraphs) dalje ne vide odlomke.
 // Heading v2: isjecak naslova (max HEADING_EXCERPT_MAX) je DOKUMENTIRANA iznimka (vec izlazi
 // kroz issue.detail i documentStructure.headings). tooDeep odluka (regex nad tekstom +
 // numberingMap) donosi se OVDJE, nad SVIM odlomcima kao i izvorno; evaluacija trosi popis.
 const _tooDeepFn=(p: any)=>{if(!profile.maxDecimalLevels)return false;const m=p.text.match(/^\s*(\d+(?:\.\d+)+)\.?\s+/);if(m&&m[1].split('.').length>profile.maxDecimalLevels)return true;if(!p.pProps||!p.pProps.num||p.pProps.numIlvl==null||!numberingMap)return false;const nfmt=numberingMap.fmtFor(p.pProps.numId==null?null:String(p.pProps.numId),Number(p.pProps.numIlvl));return !!nfmt&&/^decimal/.test(nfmt)&&Number(p.pProps.numIlvl)+1>profile.maxDecimalLevels};
 const _bodyToc = _docFields.some(isBodyContentsField);
 const blanks=blankBodyParagraphs(_bodyParas).filter(i=>!paragraphs[i-1]?.pageStart && !paragraphs[i-1]?.pageEnd);
 const _nonChapters=hierarchyExclusions(paragraphs);
 const _structureM={headings:paragraphs.filter(p=>p.headingLevel).map(p=>({...(_nonChapters.has(p.index)?{auxiliary:true}:{}),index:p.index,level:p.headingLevel,excerpt:String(p.text||'').slice(0,HEADING_EXCERPT_MAX),tooDeep:_tooDeepFn(p)})),tooDeepParagraphs:profile.maxDecimalLevels?paragraphs.filter(_tooDeepFn).map(p=>({index:p.index,excerpt:String(p.text||'').slice(0,HEADING_EXCERPT_MAX)})):[],pageFieldInBody:_pageFields.some((f)=>f.part==='word/document.xml'||referencedParts.has(f.part)),firstPageEndIndex:firstPageParagraphs(paragraphs).at(-1)?.index||45,introParagraphIndex:(()=>{const _i=paragraphs.find(p=>['uvod','introduction'].includes(sectionName(p.text)));return _i?_i.index:null})(),tocFieldPresent:_bodyToc,manualTocEntryCount:(()=>{if(_bodyToc)return 0;const _mt=manualTocCandidates(paragraphs.map((p: any)=>({index:Number(p.index),text:String(p.text||''),headingLevel:p.headingLevel||null})), 'measurement');return _mt.length?_mt[0].rawText.split('\n').length:0})(),emptyParagraphs:blanks.length,blankParagraphs:paragraphList(blanks)};
 const _structEval={sections,structure:_structureM,counts:{storedPages,paragraphs:paragraphs.length}};
 onProgress(52,'Provjeravam naslove, sadržaj i numeriranje');const headings=paragraphs.filter(p=>p.headingLevel);for(const c of evaluateHeadingHierarchy(_structEval,profile))checks.push(c);if(profile.headingRules)for(const c of auditHeadingRules(headings,profile.headingRules,coverParagraphIndices(paragraphs),uncertainHeadingIndices(paragraphs)))checks.push(c);
 for(const c of evaluateHeadingDepth(_structEval,profile))checks.push(c);
 const _tocEval=evaluateTocPresent(_structEval,profile);for(const c of _tocEval.checks)checks.push(c);if(profile.tocDetailedCheck&&_tocEval.toc)for(const c of auditDetailedToc(paragraphs,profile))checks.push(c);
 for(const c of evaluatePageNumbers(_structEval,profile))checks.push(c);
 if(profile.checkPageNumberScheme){const fmts=sections.map(x=>x.pageNumbering).filter(Boolean),schemeOk=confirmedPageScheme(sections,_structureM.introParagraphIndex);checks.push(makeCheck('structure','Shema numeriranja stranica','pass',0,0,schemeOk?'Prepoznata je rimska i arapska shema s početkom glavnog teksta od 1':fmts.length?'Word sadrži numeriranje, ali nije pouzdano potvrđena cijela FPZG shema':'Format brojeva sekcija nije eksplicitno zapisan',schemeOk?null:issue('info','structure','Provjeri rimsku i arapsku numeraciju','Aktualne FPZG upute traže rimske brojeve na prednjim stranicama i arapske brojeve od prve stranice Uvoda, počevši od 1. U starijem prihvaćenom radu pronađena je arapska numeracija prednjih stranica, ali taj presedan ne mijenja službeno pravilo. Ova provjera je informativna: nema potvrđenog izvora za cijelu shemu pa ne ulazi u ocjenu.','Sekcije dokumenta')))}
 const grids=els(doc,'w:tbl').filter(t=>!bibliographyTable(t));
 const examples=new Set(grids.filter(nonTabularExample));
 const relevantTables=grids.filter(t=>!examples.has(t));
 const drawingNodes=[...els(doc,'w:drawing'),...els(doc,'w:pict').filter(n=>!horizontalRule(n))];
 const { basic: struct, required: requiredProfile } = detectScoredSections(
   paragraphs, settings.language, profile.requiredSections || [], _docFields.some((f)=>f.kind==='toc'&&f.part==='word/document.xml') ? _bodyParas : undefined, _bodyToc,
   {profileId:profile.definitionId,tables:relevantTables.length>0,drawingCount:drawingNodes.length,drawings:drawingNodes.some(n=>!els(n,'c:chart').length),
    charts:drawingNodes.some(n=>els(n,'c:chart').length>0)}
 );
 if(profile.bakSeminarGuide) issues.push(issue('info','formatting',bakGuide.title,bakObservations(dominantSize.value,dominantSpacing.value,sections)));
 for(const section of emptyMainSections(paragraphs, index =>
   ['w:drawing','w:pict','w:object','m:oMath','w:fldSimple'].some(tag=>els(_bodyParas[index-1],tag).length>0))) {
   issues.push(atParagraphs(issue('warning','structure','Poglavlje bez prepoznatog sadržaja',
     `Iza naslova „${section.label}” slijedi drugi naslov iste ili više razine. Provjeri sadržaj poglavlja i stilove naslova.`),[section.index]));
 }
 const missing = struct.required.filter(k => !struct.found[k]).map(k => BASIC_SECTION_LABEL[k]);
 if (documentKind.limited) {
   const observation = missing.length ? ' Nije prepoznato: '+missing.join(', ')+'.' : '';
   checks.push(makeCheck('structure','Osnovni dijelovi rada','informational',0,0,documentKind.note+observation,
     issue('info','structure',documentKind.label,documentKind.note+observation)));
 } else checks.push(makeCheck('structure','Osnovni dijelovi rada',profile.scoreStructure===false?'pass':missing.length?'warn':'pass',profile.scoreStructure===false?0:(missing.length?Math.max(1,6-missing.length*2):6),profile.scoreStructure===false?0:6,missing.length?`Nije prepoznato: ${missing.join(', ')}`:'Uvod, zaključak i literatura su prepoznati',missing.length?issue('warning','structure','Nisu prepoznati svi osnovni dijelovi rada',uputaZaDijelove(missing)):null));
 const manualParts=requiredProfile.filter(x=>'manual' in x && x.manual);
 if(manualParts.length) issues.push(issue('info','structure','Provjeri primjenjuju li se uvjetni dijelovi',
   `U radu nisu prepoznati pripadajući elementi za sljedeće dijelove — ${manualParts.map(x=>x.label).join(', ')}. Provjeri jesu li korišteni materijali koje treba priložiti ili uvrstiti u popis.`));
 const missingProfile = requiredProfile.filter(x => !x.found && x.measurable);
 if(requiredProfile.some(x => x.found || x.measurable))checks.push(makeCheck('structure','Dijelovi verificiranog profila',missingProfile.length?'warn':'pass',missingProfile.length?Math.max(1,7-missingProfile.length):7,7,missingProfile.length?`Nije prepoznato: ${missingProfile.map(x=>x.label).join(', ')}`:'Prepoznati su svi automatizirano provjerljivi dijelovi profila',missingProfile.length?issue('warning','structure','Nedostaju mogući obvezni dijelovi verificiranog profila',uputaZaDijelove(missingProfile.map(x=>x.label)),'Struktura rada'):null));
 let methodologyAudit: any=null;if(profile.socialMethodologyEnabled){methodologyAudit=auditSocialMethodology(paragraphs,profile.methodologySelection,profile.methodologyProfiles||SOCIAL_METHOD_REGISTRY);const sel=profile.methodologySelection,det=methodologyAudit.detected,active=methodologyAudit.active,mismatch=sel&&!['auto','none'].includes(sel)&&det!=='unknown'&&sel!==det;const detectionDetail=det==='unknown'?'Vrstu rada nije moguće pouzdano prepoznati iz naslova i terminologije.':`Prepoznato: ${SOCIAL_METHOD_REGISTRY[det].label} · pouzdanost ${methodologyAudit.confidence}%${sel==='auto'?' · profil je odabran automatski':''}`;checks.push(makeCheck('structure','Metodološka varijanta rada',mismatch?'warn':det==='unknown'?'warn':'pass',mismatch?2:det==='unknown'?2:4,4,mismatch?`Odabrano je ${SOCIAL_METHOD_REGISTRY[sel].label}, a struktura više nalikuje profilu ${SOCIAL_METHOD_REGISTRY[det].label}.`:detectionDetail,mismatch?issue('warning','structure','Odabrana metodološka varijanta možda ne odgovara dokumentu','Provjeri s mentorom koji profil vrijedi za tvoj rad i po potrebi promijeni odabir.','Metodološki profil'):det==='unknown'?issue('info','structure','Metodološku varijantu nije moguće pouzdano prepoznati','Ručno odaberi teorijski, kvalitativni ili kvantitativni profil za precizniju provjeru.','Profil provjere'):null));if(active){const miss=methodologyAudit.missing.length,ok=!miss;checks.push(makeCheck('structure','Struktura metodološkog profila',ok?'pass':'warn',ok?8:Math.max(2,8-miss),8,ok?`Prepoznati su ključni dijelovi profila ${SOCIAL_METHOD_REGISTRY[active].shortLabel}.`:`Nije prepoznato: ${methodologyAudit.missing.map((x: any)=>x.label).join(', ')}`,ok?null:issue('warning','structure','Nedostaju dijelovi odabranog metodološkog profila',uputaZaDijelove(methodologyAudit.missing.map((x: any)=>x.label)),'Struktura diplomskog rada')));if(methodologyAudit.empirical){checks.push(makeCheck('structure','Etički aspekti empirijskog istraživanja',methodologyAudit.ethics?'pass':'warn',methodologyAudit.ethics?3:1,3,methodologyAudit.ethics?'Prepoznat je osvrt na etička načela, suglasnost, povjerljivost ili srodni element.':'Nije prepoznat jasan osvrt na etičke aspekte istraživanja.',methodologyAudit.ethics?null:issue('warning','structure','Nije prepoznat osvrt na etičke aspekte','U Metodi treba opisati primjenu etičkih načela; za ranjive skupine ili osjetljive teme provjeri obvezu odobrenja Etičkog povjerenstva.','Metoda')))}}}

 for(const c of evaluateScopePages(_structEval,profile))checks.push(c);
 if(profile.charMin||profile.charMax){const names=paragraphs.map(p=>sectionName(p.text)),intro=names.findIndex(n=>n==='uvod'||n==='introduction'),refs=names.findIndex((n,i)=>i>intro&&['literatura','izvoriiliteratura','popisliterature','bibliografija','references'].includes(n));const start=intro>=0?intro+1:0,end=refs>start?refs:paragraphs.length,chars=paragraphs.slice(start,end).map(p=>p.text).join(' ').length;scope.scopedChars=chars;const low=profile.charMin&&chars<profile.charMin,high=profile.charMax&&chars>profile.charMax,ok=!low&&!high,detail=`${fmt(chars)} ${oblik(chars,['znak','znaka','znakova'])} s prazninama od Uvoda do Literature; profil: ${rangeLabel(profile.charMin,profile.charMax)} (${rangeLabel(Math.round((profile.charMin||0)/1800),Math.round((profile.charMax||0)/1800))} ${oblik(Math.round((profile.charMax||profile.charMin||0)/1800),['autorska kartica','autorske kartice','autorskih kartica'])}).`;checks.push(makeCheck('structure','Opseg u autorskim karticama',profile.charRangeAdvisory?'pass':ok?'pass':'warn',profile.charRangeAdvisory?0:(ok?4:2),profile.charRangeAdvisory?0:4,detail,ok?null:issue(profile.charRangeAdvisory?'info':'warning','structure',profile.charRangeFromDepartment?'Opseg je izvan katedarskog raspona':'Opseg je izvan propisanog raspona','Usporedi opseg glavnog teksta s uputom svog studija.','Glavni tekst')))}
 if(profile.maxMainChapters){const main=headings.filter(h=>h.headingLevel===1&&!['uvod','zakljucak','literatura','bibliografija','sadrzaj'].includes(sectionName(h.text))),ok=main.length<=profile.maxMainChapters;checks.push(makeCheck('structure','Broj glavnih poglavlja',ok?'pass':'warn',0,0,`${broj(main.length,['glavno poglavlje','glavna poglavlja','glavnih poglavlja'])}; katedarska preporuka: najviše ${profile.maxMainChapters}.`,ok?null:issue('info','structure','Rad ima više glavnih poglavlja od katedarske preporuke','Provjeri s mentorom treba li spojiti srodna poglavlja.','Struktura rada')))}
 if(profile.abstractMaxWords||profile.abstractMaxWordsHr||profile.abstractMaxWordsEn||profile.requireBilingualAbstracts){const hrWords=frontSectionWords(paragraphs,['sažetak'],['ključne riječi']),enWords=frontSectionWords(paragraphs,['abstract','summary'],['keywords','key words']),maxHr=profile.abstractMaxWordsHr??profile.abstractMaxWords??null,maxEn=Object.prototype.hasOwnProperty.call(profile,'abstractMaxWordsEn')?profile.abstractMaxWordsEn:(profile.abstractMaxWords??null),hrOk=hrWords!=null&&(!maxHr||hrWords<=maxHr),enRequired=!!(profile.requireBilingualAbstracts||profile.abstractMaxWordsEn||profile.abstractMaxWords),enOk=enWords==null?!enRequired:!maxEn||enWords<=maxEn,ok=hrOk&&enOk,scored=profile.abstractCheckScored!==false,maxPoints=scored?4:0,detail=`HR: ${hrWords==null?'nije prepoznat':broj(hrWords,['riječ','riječi','riječi'])}${maxHr?' / najviše '+maxHr:''} · EN: ${enWords==null?'nije prepoznat':broj(enWords,['riječ','riječi','riječi'])}${maxEn?' / najviše '+maxEn:enRequired?' / prisutnost':enWords==null?' (profil ga ne traži)':''}`;checks.push(makeCheck('structure','Sažeci u samom radu',ok?'pass':'warn',maxPoints?(ok?4:2):0,maxPoints,detail,ok?null:atParagraphs(issue('warning','structure','Provjeri sažetke u samom radu',abstractAdvice(maxHr,maxEn,enRequired,profile.definitionId),'Prednji listovi'),[...(hrWords!=null&&!hrOk?[['sažetak']]:[]),...(enWords!=null&&!enOk?[['abstract','summary']]:[])].map(t=>paragraphs[findFrontSectionIndex(paragraphs,t)]?.index))))}
 if(profile.keywordMin||profile.keywordMax){const {ok,detail,wrong}=evaluateKeywordLines(terms=>keywordLine(paragraphs,terms),profile,settings.language);checks.push(makeCheck('structure','Ključne riječi u samom radu',ok?'pass':'warn',ok?3:1,3,detail,ok?null:atParagraphs(issue('warning','structure','Provjeri ključne riječi u samom radu',detail + '. ' + keywordAdvice(profile.definitionId),'Prednji listovi'),wrong)))}
 if(profile.wordMin||profile.wordMax){const normNames=paragraphs.map(p=>sectionName(p.text)),introIdx=normNames.findIndex((n,i)=>!!paragraphs[i].headingLevel&&(n==='uvod'||n==='introduction'||n.startsWith('uvod')||n.startsWith('introduction'))),conclIdx=normNames.findIndex((n,i)=>i>introIdx&&!!paragraphs[i].headingLevel&&(n==='zakljucak'||n==='conclusion'||n.startsWith('zakljucak')||n.startsWith('conclusion'))),refIdx=normNames.findIndex((n,i)=>i>(conclIdx>=0?conclIdx:introIdx)&&['literatura','izvoriiliteratura','popisliterature','bibliografija','references'].includes(n));let scopedWords=words,scopeLabel='cijeli dokument (odlomak "Uvod" nije prepoznat kao naslov)';if(introIdx>=0){const nextAfterConcl=conclIdx>=0?headings.filter(h=>h.index-1>conclIdx).sort((a,b)=>a.index-b.index)[0]:null,end=conclIdx>=0?(nextAfterConcl?nextAfterConcl.index-1:(refIdx>conclIdx?refIdx:paragraphs.length)):(refIdx>introIdx?refIdx:paragraphs.length);scopedWords=paragraphs.slice(introIdx+1,end).reduce((sum,p)=>sum+(p.text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)||[]).length,0);scopeLabel=conclIdx>=0?'glavni tekst od Uvoda do Zaključka':refIdx>introIdx?'glavni tekst od Uvoda do Literature':'glavni tekst od Uvoda do kraja dokumenta';if(profile.wordCountMode==='fpzg-main-plus-footnotes'){scopedWords+=footnoteWords;scopeLabel+=` + ${fmt(footnoteWords)} ${oblik(footnoteWords,['riječ','riječi','riječi'])} u fusnotama`}}const low=profile.wordMin&&scopedWords<profile.wordMin*0.9,high=profile.wordMax&&scopedWords>profile.wordMax*1.1,ok=!low&&!high,near=!!((profile.wordMin&&scopedWords<profile.wordMin&&!low)||(profile.wordMax&&scopedWords>profile.wordMax&&!high));// KAZNA SKALIRA S ODSTUPANJEM. Do 2026-08-24 je svaki rad izvan raspona dobivao ravnih 2 od 5,
// pa je rad s 5 posto preko granice tolerancije bio izjednacen s radom upola kracim od trazenog.
// Jedinica NIJE izmisljena: uzima se ista tolerancija od 10 posto koju provjera vec koristi za
// `low`/`high`, pa svakih daljnjih 10 posto odstupanja kosta jedan bod, uz dno na 1 (kao
// `Math.max(1, 6 - jumps.length)` drugdje u ovoj datoteci).
const _bound=low?Number(profile.wordMin):high?Number(profile.wordMax):0,_dev=!_bound?0:Math.abs(scopedWords-_bound)/_bound,_bands=Math.max(1,Math.ceil(_dev/0.1));
checks.push(context.predates ? makeCheck('structure', 'Profilni opseg riječi', 'informational', 0, 0,
  `Izmjereno ${fmt(scopedWords)} riječi. Noviji izvor navodi ${rangeLabel(profile.wordMin,profile.wordMax)}. Provjeri raniji pravilnik.`)
 : makeCheck('structure','Profilni opseg riječi',ok?'pass':'warn',ok?5:Math.max(1,5-_bands),5,`${fmt(scopedWords)} ${oblik(scopedWords,['riječ','riječi','riječi'])} (${scopeLabel}); profil: ${rangeLabel(profile.wordMin,profile.wordMax)}${near?' (unutar uobičajene tolerancije od ±10%)':''}`,ok?null:issue('warning','structure','Broj riječi je izvan raspona odabranog profila (uz ±10% toleranciju)','Broj je izračunat prema pravilima odabranog profila koliko je moguće iz strukture DOCX-a. U Wordu dodatno potvrdi Word Count i granice dijelova rada.','Opseg rada')));scope.scopedWords=scopedWords;scope.scopeLabel=scopeLabel}
 if(profile.checkSectionShares){const names=paragraphs.map(p=>sectionName(p.text)),intro=names.findIndex(n=>n==='uvod'||n==='introduction'),concl=names.findIndex(n=>n==='zakljucak'||n==='conclusion'),refs=names.findIndex((n,i)=>i>concl&&['literatura','izvoriiliteratura','popisliterature','bibliografija','references'].includes(n));const sectionWords=(a: any,b: any)=>a>=0?paragraphs.slice(a+1,b>a?b:paragraphs.length).reduce((z,p)=>z+(p.text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)||[]).length,0):0;const nextAfterIntro=headings.filter(h=>h.index-1>intro).sort((a,b)=>a.index-b.index)[0];const introEnd=nextAfterIntro?nextAfterIntro.index-1:(concl>intro?concl:paragraphs.length);const iw=sectionWords(intro,introEnd),cw=sectionWords(concl,refs);const base=scope.scopedWords||words,ip=base?iw/base*100:0,cp=base?cw/base*100:0;const introOk=intro<0||ip<=10.5,conclOk=concl<0||(cp>=4.5&&cp<=10.5),ok=introOk&&conclOk;checks.push(makeCheck('structure','Omjer Uvoda i Zaključka','pass',0,0,`Uvod približno ${hrNumber(ip,1)}% · Zaključak približno ${hrNumber(cp,1)}% glavnog opsega`,ok?null:issue('info','structure','Omjer Uvoda ili Zaključka odstupa od FPZG smjernice','Uvod je preporučeno ograničiti na približno 10%, a Zaključak na približno 5-10% ukupnog teksta. Automatska procjena ovisi o pravilnim Heading stilovima. Ova provjera je informativna: postotci nisu potvrđeni u službenoj FPZG uputi pa ne ulaze u ocjenu.','Struktura rada')))}
 if(profile.checkTitlePage){const frontPage=firstPageParagraphs(paragraphs),frontParas=frontPage.filter((p: any)=>p.text),front=frontParas.map((p: any)=>normalize(p.text)).join(' '),requirements=profile.titlePageRequirements||[{'label':'Sveučilište u Zagrebu','terms':['sveuciliste u zagrebu']},{'label':'Fakultet političkih znanosti','terms':['fakultet politickih znanosti']},{'label':'Zagreb i godina','terms':['zagreb']}],missingTitle=[];for(const r of requirements){const ok=(r.terms||[]).some((t: any)=>front.includes(normalize(t)));if(!ok)missingTitle.push(r.label)}const yearOk=/20\d{2}/.test(front);if(!yearOk&&!missingTitle.includes('Zagreb i godina'))missingTitle.push('godina');const workOk=!profile.titleWorkTerms?.length||profile.titleWorkTerms.some((t: any)=>front.includes(normalize(t)));if(!workOk)missingTitle.push('vrsta rada');const mentorNeeded=profile.titleMentorRequired??['graduate','specialist','doctoral'].includes(settings.workType),mentorOk=!mentorNeeded||front.includes('mentor')||mentorOnInnerTitlePage(paragraphs);if(!mentorOk)missingTitle.push('mentor');const // KAZNA SKALIRA S BROJEM STAVKI KOJIH NEMA. Do 2026-08-24 je bilo ravnih 2 od 4, pa je rad kojemu
// nedostaje jedna stavka naslovnice bio izjednacen s onim kojemu nedostaju sve. Broj se ionako vec
// racuna (`missingTitle`) i vec se ispisuje korisniku; jedna stavka = jedan bod, dno na 1, isto
// kao `Math.max(1, 6 - jumps.length)` drugdje u ovoj datoteci.
ok=!missingTitle.length;checks.push(makeCheck('structure','Elementi naslovne stranice',ok?'pass':'warn',ok?4:Math.max(1,4-missingTitle.length),4,ok?'Prepoznati su osnovni tekstualni elementi prve stranice':`Mogu nedostajati: ${missingTitle.join(', ')}`,ok?null:issue('warning','structure','Naslovna stranica možda nije potpuna','Usporedi naslovnicu s predloškom svog fakulteta i dopuni što nedostaje. Raspored provjeri ručno.','Prva stranica')));if(profile.titlePageSequence?.length){const positions=titlePagePositions(frontParas,profile.titlePageSequence),found=positions.filter((x: any)=>x.pos>=0),orderOk=found.every((x: any,i: any)=>i===0||x.pos>found[i-1].pos),scored=frontPage.confident;checks.push(makeCheck('structure','Redoslijed elemenata naslovnice',orderOk?'pass':'warn',scored?(orderOk?3:1):0,scored?3:0,scored?(orderOk?'Prepoznati elementi pojavljuju se očekivanim redoslijedom':'Redoslijed prepoznatih elemenata odstupa od predloška'):'Nije pronađen pouzdan prijelom prve stranice; redoslijed treba provjeriti vizualno',orderOk?null:atParagraphs(issue('warning','structure','Redoslijed naslovne stranice nije očekivan',positions.map((x: any)=>`${x.label}: ${x.pos>=0?x.pos+1:'nije pronađeno'}`).join(' · '),'Naslovna stranica'),found.filter((x: any,i: any)=>i>0&&x.pos<=found[i-1].pos).map((x: any)=>frontParas[x.pos].index))))}if(profile.titlePageTypography){const titlePage=titlePageParagraphs(paragraphs),c=titlePage.confident?auditTitleTypography(titlePage.filter((p: any)=>!isProse(p)),profile.titlePageTypography):makeCheck('structure',profile.titlePageTypography==='social-work'?'Tipografija korica i naslovnice':'Raspored naslovne stranice','pass',0,0,'Nije pronađen pouzdan prijelom prve stranice; vizualni raspored nije bodovan');if(c)checks.push(c)}}
 // NEMJERLJIVO, ne 3/3. Do 2026-08-24 je ova provjera davala PUNE bodove upravo zato sto se nesto
 // NE MOZE provjeriti; bodovala je vlastitu nemoc. Isti razred koji je 2026-08-20 vec ocisten za
 // font/prored/margine (`unmeasurable`), samo je ovdje prezivio jer detail ne kaze "nije zapisano"
 // nego "treba rucni pregled". Izmjereno: pogadjalo je 246 od 246 radova korpusa.
 if(profile.manualChecks?.length){checks.push(unmeasurableCheck('structure','Zahtjevi za ručnu završnu provjeru',`${broj(profile.manualChecks.length,['zahtjev','zahtjeva','zahtjeva'])} nije moguće pouzdano provjeriti bez Wordova prijeloma stranica i stručnog pregleda`));issues.push(issue('info','structure','Ručna završna provjera verificiranog profila',profile.manualChecks.join(' • '),'Službene upute'))}
 // T26 i Codex #184: granica izuzeca stavki literature je u manual-heading-candidates.ts.
 const {candidates:plainPossible,refData}=manualHeadingCandidates(paragraphs,settings.language,documentKind.limited ? documentKind.kind : undefined);checks.push(makeCheck('structure','Uporaba Word stilova naslova',profile.scoreStructure===false?'pass':plainPossible.length?'warn':'pass',profile.scoreStructure===false?0:(plainPossible.length?2:4),profile.scoreStructure===false?0:4,plainPossible.length?`${broj(plainPossible.length,['numerirani kratki odlomak','numerirana kratka odlomka','numeriranih kratkih odlomaka'])} bez Heading stila`:'Nisu pronađeni očiti ručno oblikovani naslovi',plainPossible.length?atParagraphs(issue('warning','structure','Neki naslovi možda nisu označeni Word stilom',plainPossible.slice(0,5).map(p=>`odlomak ${p.index}: ${p.text}`).join('; ')),plainPossible.map(p=>p.index)):null));
 onProgress(68,'Uspoređujem citatnice i literaturu');const citationParagraphs=refData.start>0?paragraphs.slice(0,Math.max(0,refData.start-1)):paragraphs,refs=refData.entries,parsedCitations=extractCitations(citationParagraphs,{puniDatumi:true}).filter((c: any)=>!c.datum||refs.some((r: any)=>citationMatchesReference(c,r))),authorYearSupported=profile.citationMode==='author-year',citations=authorYearSupported?contextualCitations(citationParagraphs,refs,parsedCitations):parsedCitations,legalNotesSupported=profile.citationMode==='legal-notes';let legalCitationEngine: any=null,missingRefs: any[]=[],uniqueMissing: any[]=[],uncited: any[]=[],incomplete=legalNotesSupported?refs.filter(r=>r.text.length<25||hasUnfilledTemplateField(r.text)):refs.filter(r=>(isIncompleteReference(r) && !isGazetteStatute(r.text))||hasUnfilledTemplateField(r.text));
 const { applicable, onlyDoi } = accessDateCandidates(refs);
 const noAccess = profile.accessDate ? applicable.filter(r => !hasAccessDate(r.text, profile.definitionId)) : [];
 const numericke=authorYearSupported?numericCoverage(citationParagraphs,paragraphs,refs,citations.length):null;
 if(numericke){missingRefs=numericke.missing;uniqueMissing=[...new Map(missingRefs.map(c=>[c.author,c])).values()];uncited=numericke.uncited;checks.push(...numericke.checks)}
 else if(authorYearSupported){missingRefs=citations.filter(c=>!refs.some(r=>citationMatchesReference(c,r)) &&
   !confirmedShortDative(c,citationParagraphs[c.p-1]?.text || '',citations,refs));uniqueMissing=[...new Map(missingRefs.map(c=>[citationKey(c.author,c.year),c])).values()];uncited=refs.filter(r=>r.author&&r.year&&!citations.some(c=>citationMatchesReference(c,r)));checks.push(makeCheck('citations','Prepoznate citatnice',citations.length?'pass':'warn',citations.length?3:1,3,citations.length?broj(citations.length,['autor-godina zapis','autor-godina zapisa','autor-godina zapisa']):'Nije prepoznata nijedna autor-godina citatnica',citations.length?null:issue('info','citations','Nisu prepoznate autor-godina citatnice','Dokument možda nema citatnica ili zapis odstupa od očekivanog obrasca. Provjeri ručno.')));checks.push(unmeasuredCitedToReferences(citations.length)??makeCheck('citations','Citirano → literatura',uniqueMissing.length?'fail':'pass',uniqueMissing.length?Math.max(0,10-uniqueMissing.length*2):10,10,uniqueMissing.length?`${broj(uniqueMissing.length,['jedinstvena citatnica','jedinstvene citatnice','jedinstvenih citatnica'])} bez podudaranja`:'Sve prepoznate citatnice imaju podudaranje',uniqueMissing.length?atParagraphs(issue('error','citations','Neke citatnice nisu pronađene u literaturi',uniqueMissing.slice(0,10).map(c=>`${c.author} ${c.year}`).join(', ')),missingRefs.map(c=>c.p)):null));checks.push(unmeasuredReferencesToCited(refs.filter(r=>r.author&&r.year).length)??makeCheck('citations','Literatura → citirano',uncited.length?'warn':'pass',uncited.length?Math.max(1,7-uncited.length):7,7,uncited.length?`${broj(uncited.length,['izvor','izvora','izvora'])} bez pronađene citatnice`:'Svi strukturirano prepoznati izvori pojavljuju se u tekstu',uncited.length?atParagraphs(issue('warning','citations','Neki izvori iz literature nisu pronađeni u tekstu',uncited.slice(0,10).map(r=>`${r.author} ${r.year}`).join(', ')),uncited.map(r=>r.p)):null))}
 else if(legalNotesSupported){legalCitationEngine=buildLegalCitationEngine(footnotes,refs,paragraphs,noteParagraphs);for(const c of legalCitationEngine.checks)checks.push(c)}
 let legalFootnoteStructure: any = null;
 if(legalNotesSupported){legalFootnoteStructure=analyzeLegalFootnoteStructure({paragraphs,footnotes,bibliography:refs.map((r: any)=>({id:`bibliography-${r.p}`,text:r.text})),engine:legalCitationEngine,rules:profile.effectiveRules?.legalFootnoteRepairRules||profile.legalFootnoteRepairRules});}
 if (!authorYearSupported && !legalNotesSupported && !numericke) {
   checks.push(unmeasurableCheck('citations','Automatizacija citatnog stila','Citatnice i literaturu za odabrani stil treba dodatno ručno pregledati.'));
 }
 // Z36 krug 4: kad su nepopunjeni predlosci JEDINI razlog nepotpunosti, provjera ih imenuje (`unfilledTemplates`),
 // pa ploca nakon popravka umjesto regresije trazi popunu polja (src/analysis/repair-regression.ts). Status i bodovi isti.
 const _completeness=unmeasuredReferenceCompleteness(refs.length)
  ?? (legalNotesSupported && !incomplete.length ? unmeasuredLegalBibliography(refs) : null)
  ?? makeCheck('citations','Potpunost bibliografskih zapisa',incomplete.length?'warn':'pass',incomplete.length?Math.max(1,5-incomplete.length):5,5,incomplete.length?broj(incomplete.length,['mogući nepotpuni zapis','moguća nepotpuna zapisa','mogućih nepotpunih zapisa']):'Nisu pronađeni očito nepotpuni zapisi',incomplete.length?atParagraphs(issue('warning','citations','Mogući nepotpuni izvori u literaturi',incomplete.slice(0,6).map(r=>!r.author&&/^\s*\((?:18|19|20)\d{2}[a-z]?\)/.test(r.text)?`odlomak ${r.p}: nedostaje autor ili ponovljeni autor bez imena: provjeri: ${r.text.slice(0,70)}`:`odlomak ${r.p}: ${referenceGap(r)} — ${r.text.slice(0,70)}`).join('; ')),incomplete.map(r=>r.p)):null),_unfilled=legalNotesSupported?[]:unfilledTemplateLabels(incomplete);checks.push(_unfilled.length?{..._completeness,unfilledTemplates:_unfilled}:_completeness);
 // `[^)]*` a NE `[^)]+` ispred godine (2026-09-08): uz `+` je zagrada morala imati barem jedan znak
 // prije godine, pa je pripovjedna citatnica `Maric (2023a, str. 47)` bila nevidljiva ovoj provjeri
 // jer godina stoji na pocetku zagrade. Isti razred kao kvar u `extractCitations` (AUD-16), samo na
 // drugom regexu, i zato se popravlja zasebno: ova je provjera informativna (max 0) i ne boduje.
 if(authorYearSupported&&profile.quoteLocatorRequired){const directQuotes=paragraphs.filter(p=>/[„“”\"][^„“”\"]{8,}[„“”\"]/.test(p.text)&&/\([^)]*(?:18|19|20)\d{2}[^)]*\)/.test(p.text));const missingLocator=directQuotes.filter(p=>{const groups=p.text.match(/\([^)]*(?:18|19|20)\d{2}[^)]*\)/g)||[];return !groups.some((g: any)=>/\b(?:str|pp?)\.?\s*\d{1,4}|(?:18|19|20)\d{2}\s*[,:]\s*\d{1,4}/i.test(g))});const ok=!missingLocator.length;checks.push(makeCheck('citations','Lokator uz izravne citate','pass',0,0,directQuotes.length?`${broj(directQuotes.length,['mogući izravni citat','moguća izravna citata','mogućih izravnih citata'])} · ${missingLocator.length} bez prepoznate stranice`:'Nisu prepoznati izravni citati s autor-godina citatnicom',ok?null:atParagraphs(issue('info','citations','Mogući izravni citati bez broja stranice',missingLocator.slice(0,8).map(p=>`odlomak ${p.index}`).join(', ')+' Ova provjera je informativna: zahtjev nema potvrđen izvor u profilu pa ne ulazi u ocjenu.','Citatnice'),missingLocator.map(p=>p.index))))}
 if(authorYearSupported){const oddCitationPunctuation=paragraphs.filter(p=>oddCitationSeparator(p.text));const punctuationOk=!oddCitationPunctuation.length;checks.push(makeCheck('citations','Dosljednost interpunkcije citatnica',punctuationOk?'pass':'warn',punctuationOk?3:2,3,punctuationOk?'Nisu pronađene očite nestandardne kombinacije autora, godine i lokatora':`${broj(oddCitationPunctuation.length,['odlomak','odlomka','odlomaka'])} s mogućom zamjenom zareza, dvotočke ili točke-zareza`,punctuationOk?null:atParagraphs(issue('warning','citations','Citatnice koriste nedosljednu interpunkciju','Ujednači interpunkciju prema odabranom autor-godina profilu.','Citatnice'),oddCitationPunctuation.map(p=>p.index))))}
 if(profile.checkAlphabeticalRefs&&refs.length>=3){const orderBreaks=referenceOrderBreaks(refs,paragraphs),alphabetic=!orderBreaks.length;checks.push(makeCheck('citations','Abecedni poredak literature',alphabetic?'pass':'warn',alphabetic?4:2,4,alphabetic?'Prepoznati autorski zapisi poredani su abecedno':'Redoslijed prepoznatih autora nije potpuno abecedan',alphabetic?null:atParagraphs(issue('warning','citations','Popis literature možda nije abecedno poredan','Provjeri abecedni poredak prema prezimenu prvog autora. Pravne akte i sudsku praksu provjeri u odgovarajućim zasebnim skupinama ako ih uputa zahtijeva.','Literatura'),orderBreaks)))}
 if(authorYearSupported&&profile.checkDuplicateYears){const groups=new Map();for(const r of refs.filter(x=>x.author&&x.year)){const key=normalize(r.author)+'|'+drugiAutor(r.text)+'|'+r.year.slice(0,4);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r)}const bad=[...groups.values()].filter(g=>g.length>1&&g.some((r: any)=>!/[a-z]$/i.test(r.year))),ok=!bad.length;checks.push(makeCheck('citations','Isti autor i godina (a/b/c)',ok?'pass':'warn',ok?3:1,3,ok?'Nisu pronađeni očiti nerazlučeni duplikati autor-godina':`${broj(bad.length,['skupina','skupine','skupina'])} mogućih duplikata bez oznaka a/b/c`,ok?null:atParagraphs(issue('warning','citations','Isti autor i godina možda nisu razlučeni slovima',bad.slice(0,5).map(g=>`${g[0].author} ${g[0].year.slice(0,4)} (${broj(g.length,['zapis','zapisa','zapisa'])})`).join('; '),'Literatura i citatnice'),bad.flat().map((r: any)=>r.p))))}
 if(profile.minReferences){const refsOk=refs.length>=profile.minReferences;checks.push(makeCheck('citations','Minimalan broj izvora profila',refsOk?'pass':'warn',refsOk?5:Math.max(1,5-(profile.minReferences-refs.length)/5),5,`${broj(refs.length,['prepoznat zapis','prepoznata zapisa','prepoznatih zapisa'])}; profil traži najmanje ${profile.minReferences}`,refsOk?null:issue('warning','citations','Moguće premalo izvora prema verificiranom profilu','Provjeri je li popis literature pravilno prepoznat i traži li uputa tvog studija još izvora.','Literatura')))}
 const accessSkip = profile.accessDate && onlyDoi
   ? unmeasurableCheck('citations', 'Datumi pristupa mrežnim izvorima', 'Sve pronađene mrežne poveznice pripadaju zapisima s izuzetim DOI-jem.')
   : accessDateNotScored(!!profile.accessDate, applicable.length);
 const accessOk=!noAccess.length;checks.push(accessSkip??makeCheck('citations','Datumi pristupa mrežnim izvorima',accessOk?'pass':'warn',accessOk?5:Math.max(1,5-noAccess.length),5,profile.accessDate?(noAccess.length?`${broj(noAccess.length,['mrežni izvor','mrežna izvora','mrežnih izvora'])} bez prepoznatog datuma pristupa`:'Datumi pristupa su pronađeni gdje se očekuju'):'Odabrani profil ne zahtijeva datum pristupa za svaki URL',noAccess.length?atParagraphs(issue('warning','citations','Mrežni izvori bez datuma pristupa',noAccess.slice(0,8).map(r=>`odlomak ${r.p}`).join(', ')),noAccess.map(r=>r.p)):null));
 onProgress(83,'Provjeravam tablice, slike i poveznice');const tableGroups=logicalTables(relevantTables),_tableNodes=tableGroups.map(t=>t.first),_imageNodes=drawingNodes,tables=_tableNodes.length,images=_imageNodes.length,_captioned=captionParagraphs(paragraphs),tableCaps=_captioned.filter(p=>TABLE_CAPTION.test(p.text)).length,standardImageCaps=_captioned.filter(p=>IMAGE_CAPTION.test(p.text)).length;
 const imageAt = (node: Element) => paragraphNodeIndex.get(owningParagraph(node));
 const figureDrawings = examples.size ? _imageNodes.filter(n=>
   !els(n,'w:tbl').some(t=>examples.has(t)) || els(n,'a:blip').length || els(n,'v:imagedata').length) : _imageNodes;
 const candidates = imagesNeedingCaption(figureDrawings.map(node => ({ node, at:imageAt(node) })),
   paragraphs, _captioned, coverParagraphIndices(paragraphs));
 const scans = candidates.filter(node => possibleEndScan(node, imageAt(node), paragraphs) || scannedDecision(node, imageAt(node), paragraphs));
 const _figureNodes = candidates.filter(node => !scans.includes(node) && !markedCoverLogo(node, imageAt(node), paragraphs));
 const figures = _figureNodes.length;
 const extraTitles=extraFigureTitles(_figureNodes), imageCaps=standardImageCaps+extraTitles.total;
 const tableKinds=_tableNodes.map(tableContext);
 const sourceGroups=tableGroups.filter((_,i)=>tableKinds[i]!=='survey');
 const sourceRequired=sourceGroups.length+figures;
 const paired = elementSources(sourceGroups, _figureNodes, paragraphNodeIndex, new Set(_captioned.map(p=>p.index)),listedUrls(paragraphs));
 const matchedUrls=paired.links.filter(l=>l.listedUrl).length;
 const splitCount = tableGroups.filter(t=>t.first!==t.last).length;
 const listed = listedFigureSources(paragraphs, _captioned);
 const listNote = listed ? ` U zasebnom popisu pronađene su poveznice za ${broj(listed,['grafički element','grafička elementa','grafičkih elemenata'])}. Provjeri traže li upute izvor i uz sam element.` : '';
 // Ovdje se procjenjuje samo potreba za natpisom. Izvori, popisi i sadržaj dokumenta ostaju zasebne provjere.
 const genericTables=profile.statusKey==='generic' && !profile.verified && !profile.definitionId && !profile.selection?.unitId;
 const contexts=_tableNodes.map((t,i)=>tableKinds[i] ?? (genericTables && appendixTitle(t) && !els(t,'w:tblCaption').length ? 'appendix' : undefined));
 const captionTables=_tableNodes.filter((_,i)=>!contexts[i] || contexts[i]==='seq');
 const captionTableCount=captionTables.length;
 const deferred=contexts.filter(kind=>kind==='seq').length;
 const identifiedTitles=tableCaps+deferred;
 const notes:string[]=[];
 if(deferred) notes.push('Osvježi broj u Wordu. Broj naslova s poljem SEQ bez spremljene vrijednosti je '+deferred+'.');
 if(tables>captionTableCount) notes.push('Broj izuzetih obrazaca, anketnih ljestvica, samostalnih naslovljenih priloga, popisa kratica i okvira za slike je '+(tables-captionTableCount)+'.');
 const tableNote=notes.length ? ' '+notes.join(' ') : '';
 const tableOk=captionTableCount===0||identifiedTitles>=captionTableCount;checks.push(makeCheck('elements','Naslovi tablica',profile.scoreElements===false?'pass':tableOk?'pass':'warn',profile.scoreElements===false?0:(tableOk?5:Math.max(0,5-(captionTableCount-identifiedTitles)*2)),profile.scoreElements===false?0:5,`${broj(captionTableCount,['tablica','tablice','tablica'])} · ${broj(identifiedTitles,['prepoznat naslov','prepoznata naslova','prepoznatih naslova'])}` + tableNote + (splitCount ? `. Broj prepoznatih nastavaka tablica: ${splitCount}.` : ''),tableOk?null:atParagraphs(issue('warning','elements','Neke tablice nemaju prepoznat naslov',`${oblik(captionTableCount,['Pronađena je','Pronađene su','Pronađeno je'])} ${broj(captionTableCount,['tablica','tablice','tablica'])}, ali samo ${broj(identifiedTitles,['odlomak koji počinje','odlomka koji počinju','odlomaka koji počinju'])} oznakom Tablica/Table.`),elementsWithoutCaption(captionTables,paragraphNodeIndex,TABLE_CAPTION,identifiedTitles))));
 const imageOk=figures===0||imageCaps>=figures;
 const scanNote = (scans.length ? ' Mogući skenirani prilog izdvojen je iz broja slika. Provjeri treba li mu naslov.' : '') + (extraTitles.deferred ? ' Osvježi broj u Wordu. Broj natpisa slika s poljem SEQ bez spremljene vrijednosti je '+extraTitles.deferred+'.' : '');
 checks.push(makeCheck('elements','Naslovi slika i grafikona',profile.scoreElements===false?'pass':imageOk?'pass':'warn',profile.scoreElements===false?0:(imageOk?5:Math.max(0,5-(figures-imageCaps)*2)),profile.scoreElements===false?0:5,`${broj(figures,['grafički element','grafička elementa','grafičkih elemenata'])} · ${broj(imageCaps,['prepoznat naslov','prepoznata naslova','prepoznatih naslova'])}` + (scanNote ? '.' + scanNote : ''),imageOk?(scans.length ? atParagraphs(issue('info','elements','Provjeri mogući skenirani prilog',scanNote.trim()),scans.map(imageAt)) : null):atParagraphs(issue('warning','elements','Neki grafički elementi nemaju prepoznat naslov',`${oblik(figures,['Pronađen je','Pronađena su','Pronađeno je'])} ${broj(figures,['element','elementa','elemenata'])}, ali samo ${broj(imageCaps,['odlomak','odlomka','odlomaka'])} s oznakom Slika/Grafikon/Figure.` + scanNote),elementsWithoutCaption(_figureNodes,paragraphNodeIndex,IMAGE_CAPTION,imageCaps))));
 if(profile.requireElementSources&&(sourceRequired)>0){const labels=countSources(paragraphs,_captioned),sourceLines=paired.count,sourceOk=sourceLines===sourceRequired;checks.push(makeCheck('elements','Izvori ispod slika i tablica',sourceOk?'pass':'warn',sourceOk?4:Math.max(1,4-((sourceRequired)-sourceLines)),4,`${broj(sourceLines,['oznaka','oznake','oznaka'])} ${matchedUrls?'izvora':'Izvor/Source'} za ${broj(sourceRequired,['element','elementa','elemenata'])}` + (matchedUrls ? '. Broj poveznica ispod natpisa potvrđenih u popisu slika je '+matchedUrls+'.' : '') + (listNote && matchedUrls<listed ? '.' + listNote : ''),sourceOk?null:atParagraphs(issue('warning','elements','Mogu nedostajati izvori uz grafičke elemente',`Izvor nije povezan sa svakim elementom. Provjeri oznaku uz sliku ili tablicu i njezin natpis.${listNote}`),labels > sourceLines ? [] : paired.missing)))}
 if(profile.requireListsWhenElements){const combined=combinedIllustrationList(paragraphs),listed=illustrationListKinds(paragraphs),names=paragraphs.map(p=>sectionName(p.text)),needFig=figures>0,needTab=tables>0,hasFig=combined||listed.images||names.some(n=>['popisslika','popisgrafikona','listoffigures'].includes(n)),hasTab=combined||listed.tables||names.some(n=>['popistablica','listoftables'].includes(n)),ok=(!needFig||hasFig)&&(!needTab||hasTab);checks.push(makeCheck('elements','Popisi slika i tablica',ok?'pass':'warn',ok?3:1,3,ok?'Potrebni popisi su pronađeni ili nema elemenata':`${needFig&&!hasFig?'Nedostaje popis slika/grafikona. ':''}${needTab&&!hasTab?'Nedostaje popis tablica.':''}`,ok?null:issue('warning','elements','Mogu nedostajati popisi ilustracija','Dodaj popis slika/grafikona i/ili tablica kada ih rad sadrži.')))}
 const malformed=paragraphs.filter(p=>hasMalformedLink(p.text));checks.push(makeCheck('elements','Oblik poveznica',malformed.length?'warn':'pass',profile.scoreElements===false?0:(malformed.length?1:3),profile.scoreElements===false?0:3,malformed.length?broj(malformed.length,['potencijalno problematična poveznica','potencijalno problematične poveznice','potencijalno problematičnih poveznica']):'Nisu pronađene očito neispravne poveznice',malformed.length?atParagraphs(issue('warning','elements','Moguće neispravno zapisane poveznice',malformed.slice(0,5).map(p=>`odlomak ${p.index}`).join(', ')),malformed.map(p=>p.index)):null));
 for(const c of evaluateEmptyParagraphs(_structEval))checks.push(c);
 applyCitationChoice(checks, profile, settings);
 const _wholeWork=wholeWorkDoc(paragraphs);checks.push(...abstractLengthChecks(_wholeWork,profile),...announcementChecks(_wholeWork,settings));
 const _numericConsistency=analyzeNumericConsistency({paragraphs:citationParagraphs});
 const _sourceMode=legalNotesSupported?'legal-notes':numericke||profile.citationMode==='numeric'?'numeric':authorYearSupported?'author-year':null;
 // Zavrsne biljeske citac ne cita po sadrzaju, pa bi izvor naveden samo ondje izgledao kao nov.
 if(_sourceMode&&!endnoteCount)checks.push(...conclusionSourceChecks({doc:_wholeWork,body:citationParagraphs,paragraphs,refs,mode:_sourceMode,citations,matches:citationMatchesReference,footnotes,noteParagraphs,legalNotes:legalCitationEngine?.notes},settings));
 // Rad procitan iz PDF-a: sto PDF ne moze potvrditi, ne boduje se i nije nalaz.
 const _importSource=parseImportSource(await zip.text(IMPORT_SOURCE_PART));applyImportLimits(checks,_importSource);
 // PDF ne cuva pouzdano tablice i slike, pa se ne zna nedostaje li brojka stvarno.
 if(!_importSource)checks.push(...summaryFigureChecks(_wholeWork,{footnotes,conflicts:_numericConsistency.conflicts,nativeChart:/<c:chart\b/.test(docText)},settings));
 if(_importSource?.warnings.length)issues.push(issue('info','structure','Nije moguće utvrditi: rad je učitan kao PDF',_importSource.warnings.join(' '),'Profil provjere'));
 for(const c of checks)if(c.issue)issues.push(c.issue);onProgress(96,'Izračunavam ocjenu usklađenosti');const _typoAll=typoLint(paragraphs.map(p=>p.text),refData.start),_typoReport={summary:typoLintSummary(_typoAll),findings:_typoAll.slice(0,200),truncated:_typoAll.length>200};const _registerAll=registerLint(paragraphs.map(p=>p.text)),_registerReport={summary:registerLintSummary(_registerAll),findings:_registerAll.slice(0,200),truncated:_registerAll.length>200};const _grammarAll=grammarLint(paragraphs.map(p=>p.text)),_grammarReport={summary:grammarLintSummary(_grammarAll),findings:_grammarAll.slice(0,200),truncated:_grammarAll.length>200};const _submissionAll=withElementMentions(submissionLint({paragraphs:paragraphs.map((p: any)=>({index:p.index,text:p.text,headingLevel:p.headingLevel})),citations,references:refs,referencesStart:refData.start,language:settings.language||'hr',currentYear:new Date().getFullYear()}),_wholeWork,footnotes,settings),_submissionReport={summary:submissionLintSummary(_submissionAll),findings:_submissionAll.slice(0,200),truncated:_submissionAll.length>200};const scoredChecks=checks.filter(c=>c.max>0),max=scoredChecks.reduce((s,c)=>s+c.max,0),earned=scoredChecks.reduce((s,c)=>s+c.earned,0),score=max?Math.round(earned/max*100):null;const categories: any=categoryTotals(scoredChecks);const _introParagraphIndex=paragraphs.find((p: any)=>['uvod','introduction'].includes(sectionName(p.text)))?.index??null;
// K7: sidro za umetanje TOC polja = odlomak naslova "Sadrzaj" (isti kriterij kao tocEntryParagraphs);
// hasTocField = postoji li VEC zivo TOC polje (fldSimple/instrText/sdt docPartGallery) u sirovom XML-u
// (docText je cijeli word/document.xml), da repair-items ne nudi umetanje kad polje vec postoji.
// Detekcija je USIDRENA na pocetak instrukcije (instr/instrText MORA poceti s TOC), da "toc" unutar
// argumenta drugog polja (npr. HYPERLINK URL ".../toc") ne suzbije lazno ponudu (adversarial K7).
// Ovo je gate (UX); autoritativni blizanac je documentHasTocField (xml-patch.ts) koji dodatno hvata
// TOC razbijen preko vise instrText runova pa fixer nikad ne duplicira polje.
// Sidro samo na razini tijela, kao `toc-field-fixer`: "Sadrzaj" u tablici, okviru ili kontroli nije mjesto za polje.
const _nestedPara=(n: any)=>{for(let a=n?.parentNode;a;a=a.parentNode)if(['w:tbl','w:txbxContent','w:sdtContent'].includes(a.nodeName))return true;return false};
const _sadrzajParagraphIndex=paragraphs.find((p: any)=>!_nestedPara(_bodyParas[p.index-1])&&['sadrzaj','contents','tableofcontents'].includes(sectionName(p.text)))?.index??null;
const _elementStructure=analyzeElementStructure(doc,paragraphs),_sectionStructure=analyzeSectionStructure({document:doc,documentXml:docText,packageXmlParts:_inspectorParts,paragraphs}),_tableFigurePage=Array.isArray(sections)&&sections.length?sections.find((s: any)=>s&&s.page&&s.margins)||null:null,_tableFigureAvailableWidth=_tableFigurePage&&_tableFigurePage.page&&_tableFigurePage.margins&&Number.isFinite(_tableFigurePage.page.w)&&Number.isFinite(_tableFigurePage.margins.left)&&Number.isFinite(_tableFigurePage.margins.right)?Math.max(0,(_tableFigurePage.page.w-_tableFigurePage.margins.left-_tableFigurePage.margins.right)*360000):null,_tableFigureRescue=analyzeTableFigureRescue({document:doc,elementStructure:_elementStructure,paragraphs,availableWidthEmu:_tableFigureAvailableWidth,minimumDpi:Number(profile.effectiveRules?.tableFigureRescueRules?.figure?.minDpi||150),media:await rescueMediaInfo(doc,relMap,zip)}),_bibliographyStructure=analyzeBibliographyStructure(paragraphs,settings.language),_citationBibliographySync=analyzeCitationBibliographySync(paragraphs,_bibliographyStructure,profile.effectiveRules?.citationSyncRules||profile.citationSyncRules),_fieldIntegrity=analyzeFieldIntegrity({parts:_inspectorParts,names:_inspectorNames,paragraphs:paragraphs.map((p: any)=>({index:Number(p.index),text:String(p.text||''),headingLevel:p.headingLevel||null})),headings:paragraphs.filter((p: any)=>p.headingLevel).map((p: any)=>({index:Number(p.index),text:String(p.text||''),headingLevel:p.headingLevel})),elements:{tables,images}}),_typographyStructure=analyzeTypographyStructure(docText,{rules:profile.effectiveRules?.croatianTypographyRules||profile.croatianTypographyRules,profileRulesVerified:Array.isArray(profile.ruleEntries)&&profile.ruleEntries.some((entry: any)=>entry?.checkId==='croatian-typography-rules'&&entry?.status==='verified'&&entry?.sourceId&&entry?.sourcePage&&entry?.quote)}),_consistencyStructure=analyzeConsistencyStructure({documentXml:docText,packageXmlParts:_inspectorParts,paragraphs:paragraphs.map((p: any)=>({index:Number(p.index),text:String(p.text||''),headingLevel:p.headingLevel||null})),bibliographyStructure:_bibliographyStructure,citationBibliographySync:_citationBibliographySync,elementStructure:_elementStructure,rules:profile.effectiveRules?.consistencyRules||profile.consistencyRules});
// Tipografija broji samo izravnu djecu tijela, pa se njezini redni brojevi prevode u osnovu pregleda.
const _typoPlaces=()=>bodyRangeParagraphs(docText,doc,paragraphNodeIndex,_typographyStructure.occurrences.map(o=>o.paragraphIndex));
if(_typographyStructure.summary.total>0&&Array.isArray(profile.ruleEntries)&&profile.ruleEntries.some((entry: any)=>entry?.checkId==='croatian-typography-rules'&&entry?.status==='verified'&&entry?.sourceId&&entry?.sourcePage&&entry?.quote)){const _typoOk=_typographyStructure.summary.safe===_typographyStructure.summary.total;checks.push(makeCheck('typography','Tehničko-tipografska dosljednost',_typoOk?'pass':'warn',_typoOk?1:0,1,_typographyStructure.summary.text,_typoOk?null:atParagraphs(issue('warning','typography','Pronađene su tehničko-tipografske nedosljednosti','Odaberi kategorije koje želiš popraviti. Akademski sadržaj se ne mijenja.','Tehničko-tipografska dosljednost'),_typoPlaces())))}
const _hasTocField=_docFields.some((f)=>f.kind==='toc'&&f.part==='word/document.xml');let _pvChars=0;const _pvParas: any[]=[];let _pvTrunc=false;const _imgBudget={used:0};for(const _p of paragraphs){const _t=_p.text||'';if(_pvChars+_t.length>PREVIEW_MAX_CHARS){_pvTrunc=true;break}_pvChars+=_t.length;const _pImgs=(_p.imgRefs&&_p.imgRefs.length)?await resolvePreviewImages(_p.imgRefs,relMap,zip,_imgBudget):[];_pvParas.push({index:_p.index,text:_t,headingLevel:_p.headingLevel||null,align:(_p.pProps&&_p.pProps.align)||null,runs:buildPreviewRuns(_p.runs),pageBreakAfter:_p.pageBreakAfter===true,...(_p.pageStart?{pageStart:true}:{}),...(_p.pageEnd!==_p.pageBreakAfter?{pageEnd:_p.pageEnd}:{}),...(_p.numbered?{numbered:true}:{}),...(_p.pProps?.num && Number(_p.pProps.numIlvl ?? 0)===0 && numberingMap?.fmtFor(_p.pProps.numId,0)==='decimal'?{decimalRoot:true,decimalListId:String(_p.pProps.numId),decimalStart:numberingMap.rootStart(_p.pProps.numId)}:{}),markers:(_p.fnMarks&&_p.fnMarks.length)?_p.fnMarks:undefined,size:(typeof _p.size==='number')?_p.size:null,spaceBefore:(_p.pProps&&typeof _p.pProps.before==='number')?_p.pProps.before:null,spaceAfter:(_p.pProps&&typeof _p.pProps.after==='number')?_p.pProps.after:null,lineHeight:(_p.pProps&&typeof _p.pProps.line==='number'&&_p.pProps.line>0)?_p.pProps.line:null,images:_pImgs.length?_pImgs:undefined,cell:_p.cell||undefined})}const _pvFoot: any[]=[];for(const _f of footnotes){const _ft=_f.text||'';if(_pvChars+_ft.length>PREVIEW_MAX_CHARS){_pvTrunc=true;break}_pvChars+=_ft.length;_pvFoot.push({id:_f.id,text:_ft,runs:buildPreviewRuns((_f.paragraphs||[]).flatMap((x: any)=>x.runs||[]))})}const _pvPageSect=Array.isArray(sections)&&sections.length?(sections.find((s: any)=>s&&(s.margins||s.page))||sections[0]):null;const _preview={paragraphs:_pvParas,footnotes:_pvFoot,truncated:_pvTrunc,baseFont:(dominantFont&&dominantFont.value)||null,baseSize:(dominantSize&&typeof dominantSize.value==='number')?dominantSize.value:null,page:_pvPageSect?{margins:_pvPageSect.margins||null,size:_pvPageSect.page||null}:null};
const _existingTypographyCheck=checks.findIndex((check: any)=>check.title==='Tehničko-tipografska dosljednost');if(_existingTypographyCheck<0){const _hasTypographyFindings=_typographyStructure.summary.total>0;const _typographyCheck=makeCheck('typography','Tehničko-tipografska dosljednost',_hasTypographyFindings?'warn':'pass',0,0,_typographyStructure.summary.text,_hasTypographyFindings?atParagraphs(issue('warning','typography','Pronađene su tehničko-tipografske nedosljednosti','Odaberi kategorije koje želiš popraviti. Akademski sadržaj se ne mijenja.','Tehničko-tipografska dosljednost'),_typoPlaces()):null);checks.push(_typographyCheck);if(_typographyCheck.issue)issues.push(_typographyCheck.issue)}
onProgress(100,'Gotovo');const _frontParas=firstPageParagraphs(paragraphs).filter((p: any)=>p&&p.text);const _frontText=_frontParas.map((p: any)=>p.text).join(' ');const _titlePageWorkType=detectTitleWorkTypeMarker(_frontText);const _mentorPresent=/mentor/i.test(_frontText);const _triage=buildTriage({checks,issues,details:{missingReferences:uniqueMissing,uncitedReferences:uncited,incompleteReferences:incomplete,legalCitationEngine}});
// Faza D (cisti sav): aditivan otisak MJERLJIVIH cinjenica dokumenta (bez ijedne rijeci
// teksta) za buduci Academic Core. Zivi u details.measurements, koji NIJE u golden
// normalizaciji i koji sanitizeAnalysisResult ne propusta na mrezu; zato ne mijenja
// nijedan postojeci ugovor. Vrijednosti su iste vec izracunate dominante/sekcije/brojaci.
const _measurements: DocumentMeasurements={measurementsVersion:MEASUREMENTS_VERSION,body:{font:dominantFont,size:dominantSize,spacing:dominantSpacing,align:dominantAlign},footnotes:{count:footnotes.length,endnoteCount,wordCount:footnoteWords,dominants:{font:dominantFootnoteFont,size:dominantFootnoteSize,spacing:dominantFootnoteSpacing,align:dominantFootnoteAlign},markers:footnoteMarkers},sections,paragraphSpacing:paragraphSpacingM,footnoteParagraphSpacing:footnoteParagraphSpacingM,structure:_structureM,counts:{words,characters:paragraphs.map(p=>p.text).join(' ').length,paragraphs:paragraphs.length,headings:headings.length,tables,images,sections:sections.length,storedPages,footnoteMarkers:footnoteMarkers.length,tocEntries:tocEntryParagraphs(paragraphs).length,references:refs.length}};
return{version:'2.2.1-fpzg-full-submission',appVersion:APP_VERSION,generatedAt:new Date().toISOString(),file:{name:file.name,size:file.size},preview:_preview,documentStructure:{title:_docTitle,author:_docAuthor,headings:paragraphs.filter(p=>p.headingLevel).map(p=>({level:p.headingLevel,text:p.text}))},profile:profile.name,profileStatus:profile.statusKey,selection:profile.selection,settings,score,checks,issues,categories,stats:{words,officialWords:scope.scopedWords||null,officialChars:scope.scopedChars||null,characters:paragraphs.map(p=>p.text).join(' ').length,footnoteWords,paragraphs:paragraphs.length,headings:headings.length,references:refs.length,endnotes:endnoteCount,citations:(profile.citationMode==='legal-notes'?footnotes.length:citations.length),footnotes:footnotes.length,footnoteMarkers:footnoteMarkers.length,tocEntries:tocEntryParagraphs(paragraphs).length,storedPages,tables,images,sections:sections.length,dominantFont:dominantFont.value,dominantSize:dominantSize.value,dominantSpacing:dominantSpacing.value,dominantFootnoteFont:dominantFootnoteFont.value,dominantFootnoteSize:dominantFootnoteSize.value,dominantFootnoteSpacing:dominantFootnoteSpacing.value},details:{elementSourceLinks:paired.links,academicContext:context,measurements:_measurements,capability:_capability,importSource:_importSource,triage:_triage,finalDocumentInspector:finalDocumentInspector,fieldIntegrity:_fieldIntegrity,tableLayoutTargets:tableLayoutTargets(doc),elementStructure:_elementStructure,sectionStructure:_sectionStructure,tableFigureRescue:_tableFigureRescue,bibliographyStructure:_bibliographyStructure,citationBibliographySync:_citationBibliographySync,typographyStructure:_typographyStructure,consistencyStructure:_consistencyStructure,missingReferences:uniqueMissing,uncitedReferences:uncited,incompleteReferences:incomplete,sections,introParagraphIndex:_introParagraphIndex,titlePageIndices:confidentTitlePageIndices(paragraphs),sadrzajParagraphIndex:_sadrzajParagraphIndex,hasTocField:_hasTocField,profileDefinitionId:profile.definitionId,sources:profile.sources||[],documentDate:profile.documentDate||null,verifiedAt:profile.verifiedAt||null,sourceHierarchy:profile.sourceHierarchy||[],submissionFacts:profile.submissionFacts||[],submissionMetadata:profile.submissionMetadata||null,ruleAuthority:profile.ruleAuthority||'generic',manualChecks:profile.manualChecks||[],fieldValidation:profile.fieldValidation||null,departmentValidation:profile.departmentValidation||null,coverage:profile.coverage||null,department:profile.department||null,normativeScope:profile.normativeScope||[],advisoryScope:profile.advisoryScope||[],repositoryRole:profile.repositoryRole||'',readiness:profile.readiness||null,profileFingerprint:profile.fingerprint||null,methodologyAudit:methodologyAudit,legalFootnoteSummary:profile.citationMode==='legal-notes'?{count:footnotes.length,wordCount:footnoteWords}:null,legalCitationEngine:legalCitationEngine,legalFootnoteStructure:legalFootnoteStructure,typoLint:_typoReport,registerLint:_registerReport,grammarLint:_grammarReport,submissionLint:_submissionReport,numericConsistency:_numericConsistency,references:refs.map((r: any)=>({raw:r.text,p:r.p,author:r.author||null,year:r.year||null})),titlePageWorkType:_titlePageWorkType,mentorPresent:_mentorPresent}}}

/**
 * Je li `w:sectPr` ZIVA postavka sekcije, a ne povijesna kopija unutar `w:sectPrChange`?
 *
 * `els()` je getElementsByTagName (svi potomci), pa praceni dokument (Track Changes nad
 * postavkama stranice) daje ugnjezdeni `<w:sectPr>` unutar `<w:sectPrChange>`. Bez ovog
 * filtera takva kopija ulazi u `details.sections` kao stvarna sekcija, sto kvari i BODOVANE
 * provjere koje broje sekcije (margine, format stranice, numeriranje) i gasi ponudu popravka
 * koja gejta na `sections.length === 1`.
 */
function isLiveSectPr(node: any): boolean {
  for (let p = node?.parentNode; p; p = p.parentNode) {
    const name = p.localName || p.nodeName;
    if (name === 'sectPrChange' || name === 'w:sectPrChange') return false;
    if (name === 'body' || name === 'w:body') break;
  }
  return true;
}

// BACKLOG (faza D, sav 2+): ovaj omotac PONOVNO otvara zip i gradi requiredSections/linkDoi
// strukture nad preview.paragraphs; kandidat za spajanje u analyzeDocxInternal NAKON sto se
// sav 2 (structure evaluacije) slegne. Ne dirati usput: nije u goldenu, ali jest UI ugovor.
export async function analyzeDocx(file: File, profile: any, settings: any, onProgress: any) {
  const result: any = await analyzeDocxInternal(file, profile, settings, onProgress);
  try {
    const zip = new ZipReader(await file.arrayBuffer(), settings?.maxDecompressedBytes ? { maxDecompressedBytes: settings.maxDecompressedBytes } : {});
    const documentXml = await zip.text('word/document.xml');
    const documentRelsXml = await zip.text('word/_rels/document.xml.rels');
    result.details.requiredSectionsStructure = analyzeRequiredSectionsStructure({
      documentXml,
      paragraphs: Array.isArray(result.preview?.paragraphs) ? result.preview.paragraphs.map((p: any) => ({ index: Number(p.index), text: String(p.text || ''), headingLevel: p.headingLevel || null })) : [],
      profileRequiredSections: profile.effectiveRules?.requiredSections || profile.advisorySections || profile.requiredSections,
      rules: profile.effectiveRules?.requiredSectionRules || profile.requiredSectionRules,
      places: profile.sectionPlaces,
    });
    addMissingPlaceReason(result, profile);
    result.details.linkDoiStructure = analyzeLinkDoiStructure({
      documentXml,
      documentRelsXml,
      paragraphs: Array.isArray(result.preview?.paragraphs) ? result.preview.paragraphs.map((p: any) => ({ index: Number(p.index), text: String(p.text || '') })) : [],
      rules: profile.effectiveRules?.linkRules || profile.linkRules,
    });

    // Census cita tijelo, biljeske, komentare, glossary te zaglavlja i podnozja koja document.xml.rels
    // stvarno povezuje (Codex M1 i M1b na #165); vec procitani document.xml i rels se predaju, da se
    // ne dekomprimiraju dvaput i ne trose agregatni budzet ZipReadera. Rels iz `preloaded` census
    // uzima samo kad taj zapis postoji u paketu, pa prazan niz za nepostojeci rels ne glumi sadrzaj.
    // Kvar citanja ili brojanja daje `unknown`, nikad no-known-limits.
    result.details.inspectionCoverage = await inspectionCoverageFromPackage(zip, result.details, {
      preloaded: { 'word/document.xml': documentXml, 'word/_rels/document.xml.rels': documentRelsXml },
    });
  } catch {
    result.details.requiredSectionsStructure = { version: 1, candidates: [], warnings: ['Nije bilo moguće ponovno analizirati strukturu obveznih dijelova.'], skipped: [], summary: { required: 0, present: 0, missing: 0, high: 0, medium: 0, low: 0, text: 'Analiza nije dostupna.' } };
    result.details.linkDoiStructure = { version: 1, occurrences: [], warnings: ['Nije bilo moguće analizirati poveznice.'], skipped: [], summary: { total: 0, plainUrls: 0, doiCandidates: 0, brokenUrls: 0, trackingUrls: 0, mismatches: 0, redirects: 0, unreachable: 0 } };
    result.details.inspectionCoverage = inspectionCoverageUnavailable();
  }
  return result;
}

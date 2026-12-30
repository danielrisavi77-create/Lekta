/**
 * Ciste strukturne evaluacije BEZ teksta (faza D, sav 2): brojevi stranica, opseg u
 * stranicama, prazni odlomci. Sve troše SAMO mjerenja (sekcije + strukturni otisak +
 * brojaci), nikad odlomke ni tekst rada, pa mogu zivjeti u Deno Edge funkciji.
 *
 * Tijela su PRESELJENA BAJT-IDENTICNO iz src/analysis/analyze-docx.ts (blokovi Brojevi
 * stranica :249, Opseg u stranicama :255, Prazni odlomci :283). Jedine zamjene izraza:
 *   _pageFields.some(...)                          -> m.structure.pageFieldInBody
 *   firstPageParagraphs(paragraphs).at(-1).index   -> m.structure.firstPageEndIndex
 *   paragraphs.find(...sectionName(p.text)...)      -> m.structure.introParagraphIndex
 *   empty / paragraphs.length                       -> m.structure.emptyParagraphs / m.counts.paragraphs
 *   storedPages                                     -> m.counts.storedPages
 * Golden (checks+issues) dokazuje bajt-identicnost; tests/evaluate-structure.test.ts
 * dokazuje ekvivalenciju s pipelineom i cistocu (deep-freeze).
 *
 * REDOSLIJED: svaka funkcija emitira checkove tocno onim redom kojim ih je jezgra
 * pushala; pozivatelj ih ubacuje na ISTOJ poziciji (insertion order je ugovor goldena).
 */
// Eksplicitne .ts ekstenzije: Deno-dijeljen modul (vidi formatting.ts).
import { atParagraphs, makeCheck, issue, unmeasurableCheck } from '../checks.ts';
import type { StructureEvalMeasurements } from './measurements.ts';
import { broj } from '../broj.ts';

/** Blok "Brojevi stranica" + poravnanje + naslovnica bez broja + numeriranje od Uvoda. */
export function evaluatePageNumbers(m: StructureEvalMeasurements, profile: any): any[] {
 const checks: any[]=[];
 const sections=m.sections as any[];
 const pageNums=m.structure.pageFieldInBody;const pageOk=!profile.requirePageNumbers||pageNums;const pnScored=!!profile.requirePageNumbers;checks.push(makeCheck('structure','Brojevi stranica',pageOk?'pass':'fail',profile.requirePageNumbers?(pageOk?4:0):0,profile.requirePageNumbers?4:0,pageNums?'Pronađeno Word PAGE polje':'PAGE polje nije pronađeno',pageOk?null:issue('error','structure','Nisu pronađeni automatski brojevi stranica','Provjeri zaglavlja i podnožja te umetni Word PAGE polje.')));if(profile.pageNumberAlignment&&pageNums){const aligns=sections.flatMap(x=>Object.values(x.pageAlignments||{})).filter(Boolean),detectable=aligns.length>0,bad=aligns.filter((a: any)=>!['right','end'].includes(a)),ok=detectable&&!bad.length;checks.push(!detectable ? unmeasurableCheck('structure','Položaj broja stranice','Poravnanje polja PAGE nije moguće pouzdano očitati. Provjeri položaj broja u Wordu.') : makeCheck('structure','Položaj broja stranice',ok?'pass':'warn',detectable&&pnScored?(ok?3:1):0,detectable&&pnScored?3:0,detectable?(ok?'Prepoznati brojevi stranica poravnani su desno':`Prepoznato poravnanje: ${[...new Set(aligns)].join(', ')}`):'Poravnanje PAGE polja nije moguće pouzdano očitati',ok?null:issue('warning','structure','Broj stranice nije postavljen desno','Profil traži broj stranice u donjem desnom dijelu stranice.','Numeriranje stranica')))}if(profile.checkTitlePageNumberSuppression&&pageNums){const frontEnd=m.structure.firstPageEndIndex,firstSection=sections[0],secondSection=sections[1],detectable=!!(firstSection?.titlePageDifferent||(secondSection&&firstSection?.paragraphIndex<=frontEnd+2)),titleSuppressed=!!(firstSection?.titlePageDifferent&&!firstSection.pageFields.first)||!!(secondSection&&firstSection.paragraphIndex<=frontEnd+2&&!firstSection.hasAnyPageField&&secondSection.hasAnyPageField);checks.push(makeCheck('structure','Naslovnica bez broja stranice',titleSuppressed?'pass':'warn',detectable&&pnScored?(titleSuppressed?3:1):0,detectable&&pnScored?3:0,titleSuppressed?'Word sekcije upućuju na skriven broj na prvoj stranici':detectable?'Nije potvrđeno posebno podnožje ili nenumerirana prva sekcija':'Word ne sprema dovoljno podataka za automatsku potvrdu; provjeri ručno',titleSuppressed?null:issue('warning','structure','Provjeri je li naslovnica bez broja stranice','Broj stranice treba biti automatski umetnut na svim stranicama osim naslovnice.','Numeriranje stranica')))}
 if (profile.checkPageNumberStartAtIntro && pageNums) {
   const title = 'Numeriranje od prve stranice Uvoda';
   // Zadnji prednji odlomak mora biti neposredno prije Uvoda. PAGE na
   // prednjim listovima ne dokazuje ni početak ni broj glavne sekcije.
   const intro = m.structure.introParagraphIndex;
   const boundary = intro == null ? -1 : m.sections.findIndex(s => s.paragraphIndex === intro - 1);
   const main = boundary < 0 ? undefined : m.sections[boundary + 1];
   const detectable = intro != null && main?.paragraphIndex != null && main.paragraphIndex >= intro;
   const start = main?.pageNumbering?.start;
   if (detectable && !Number.isFinite(start)) {
     checks.push(unmeasurableCheck('structure', title,
       'U sekciji Uvoda nije zapisan početni broj stranice. Provjeri ga u Wordu.'));
   } else {
     const startOk = detectable && main.hasAnyPageField && start === 1;
     const scored = detectable && pnScored;
     const detail = !detectable ? 'Word ne sprema dovoljno podataka za automatsku potvrdu; provjeri ručno'
       : !main.hasAnyPageField ? 'U sekciji Uvoda nije pronađeno polje PAGE'
       : startOk ? 'Prepoznata je sekcija s numeriranjem glavnog teksta od 1'
       : `U sekciji Uvoda numeriranje počinje brojem ${start}, a očekuje se 1.`;
     checks.push(makeCheck('structure', title, startOk ? 'pass' : 'warn',
       scored ? (startOk ? 4 : 2) : 0, scored ? 4 : 0, detail,
       startOk ? null : issue('warning', 'structure', 'Provjeri početak numeriranja na Uvodu',
         'Prednji listovi trebaju biti bez vidljive oznake, a prva brojčana oznaka treba biti na prvoj stranici Uvoda.', 'Numeriranje stranica')));
   }
 }
 return checks;
}

// U starijoj shemi i kartice teksta koriste page-count. U klijentu nema
// izvornih citata. tests/text-card-scope.test.ts uspoređuje jedinicu sa
// svakom potvrđenom tvrdnjom. Pragove i dalje čitamo iz složenog profila.
const TEXT_CARD_PROFILES = new Set([
 'adu-kazalisna-rezija-diplomski', 'adu-produkcija-diplomski', 'adu-snimanje-diplomski',
 'alu-doktorski', 'alu-grafika-diplomski', 'alu-kiparstvo-diplomski',
 'alu-novi-mediji-diplomski', 'alu-slikarstvo-diplomski',
]);

// U pravilima triju profila opseg je ostao iz nacrta. Klijent ne preuzima
// privatne statuse tvrdnji pa test provjerava ovaj popis prema aktivnim profilima.
const DRAFT_PAGE_PROFILES = new Set([
 'fer-seminarski', 'pfri-seminarski', 'pravos-radno-pravo-seminarski',
]);

/** Opseg je informativan. Broj fizičkih stranica ne mjeri kartice teksta. */
export function evaluateScopePages(m: StructureEvalMeasurements, profile: any): any[] {
 const { pageMin: min, pageMax: max, pageTarget: target } = profile;
 if (!min && !max && !target) return [];
 if (TEXT_CARD_PROFILES.has(profile.definitionId)) {
  // Postojeća provjera znakova već daje nalaz scope.cards.
  if (profile.charMin || profile.charMax) return [];
  const range = target ? `oko ${target}` : min && max ? `${min}–${max}`
   : min ? `najmanje ${min}` : `najviše ${max}`;
  const model = profile.definitionId === 'alu-doktorski'
   ? ' Za pojedini model doktorata može vrijediti veći minimum.' : '';
  const detail = `Profil navodi ${range} kartica teksta.${model} Provjeri opseg prema uputi za svoj studij. Broj stranica u Wordu ne pokazuje broj kartica.`;
  return [makeCheck('structure', 'Opseg u autorskim karticama', 'informational', 0, 0, detail)];
 }
 if (DRAFT_PAGE_PROFILES.has(profile.definitionId)) {
  return [makeCheck('structure', 'Opseg u stranicama', 'informational', 0, 0,
   'Opseg za ovaj profil nije potvrđen. Provjeri upute kolegija ili mentora.')];
 }
 const { storedPages } = m.counts;
 const pages = storedPages !== null && Number.isSafeInteger(storedPages) && storedPages > 0 ? storedPages : null;
 const range = target ? `oko ${target}` : min && max ? `od ${min} do ${max}`
  : min ? `najmanje ${min}` : `najviše ${max}`;
 const reference = `Profil navodi ${range} stranica.`;
 const detail = pages !== null
  ? `${reference} Spremljeni broj stranica (${pages}) može biti zastario i uključivati naslovnicu ili priloge.`
  : `${reference} Word nije spremio pouzdan broj stranica. Provjeri ga u otvorenom dokumentu.`;
 const outside = pages !== null && !target && ((min && pages < min) || (max && pages > max));
 return [makeCheck('structure', 'Opseg u stranicama', 'informational', 0, 0,
  detail, outside ? issue('info', 'structure', 'Spremljeni broj stranica je izvan profilnog raspona',
   'Provjeri stvarni broj stranica u Wordu i usporedi ga s uputom profila.', 'Svojstva dokumenta') : null)];
}

/**
 * "Hijerarhija naslova" (do 6 bodova): preskakanje razine izmedju uzastopnih naslova.
 * Preseljeno bajt-identicno iz jezgre; `headings[i].text.slice(0,55)` -> `excerpt.slice(0,55)`
 * (excerpt je vec max 70, slice na 55 daje identican niz kao izvorni slice nad tekstom).
 */
export function evaluateHeadingHierarchy(m: StructureEvalMeasurements, profile: any): any[] {
 const headings=m.structure.headings;
 // PRVI naslov nije izuzet: razina prije njega je 0. Do 2026-08-24 je petlja kretala od i=1, pa
 // prvi naslov nije prolazio nikakvu provjeru, a posljedica nije bila teorijska: rad iz stvarnog
 // korpusa sa 14 naslova, SVI razine 3, nije imao nijedan uzastopni skok i dobivao je punih 6
 // bodova za hijerarhiju koje nema. Pravilo se ne mijenja, samo se prestaje preskakati prvi clan.
 let jumps: any[]=[],prevLevel=0;for(const h of headings){if(h.auxiliary)continue;if(h.level>prevLevel+1)jumps.push(h);prevLevel=h.level}const styledHeadingCount=headings.length;
 // BEZ IJEDNOG NASLOVA provjera ne moze nista tvrditi, pa ne smije ni dati bodove: dotad je
 // dokument bez ijednog Heading odlomka dobivao 6/6 za hijerarhiju. Nula od nule je isti oblik
 // koji `auditHeadingRules` vec koristi ("Nema dovoljno Heading/Naslov odlomaka"), i ne kaznjava:
 // vadi provjeru i iz brojnika i iz nazivnika.
 if(!headings.some(h=>!h.auxiliary))return[makeCheck('structure','Hijerarhija naslova','warn',0,0,'Nema odlomaka u stilu Heading/Naslov, pa se hijerarhija ne moze provjeriti')];
 return[makeCheck('structure','Hijerarhija naslova',profile.scoreStructure===false?'pass':jumps.length?'warn':'pass',profile.scoreStructure===false?0:(jumps.length?Math.max(1,6-jumps.length):6),profile.scoreStructure===false?0:6,jumps.length?broj(jumps.length,['moguće preskakanje razine','moguća preskakanja razine','mogućih preskakanja razine']):broj(styledHeadingCount,['naslov prepoznat','naslova prepoznata','naslova prepoznato']),jumps.length?atParagraphs(issue('warning','structure','Naslovi preskaču razinu hijerarhije',jumps.slice(0,5).map(p=>`odlomak ${p.index}: ${p.excerpt.slice(0,55)}`).join('; ')),jumps.map(p=>p.index)):null)];
}

/**
 * "Dubina decimalnog numeriranja" (do 3 boda). Odluka tooDeep (regex nad tekstom +
 * numberingMap) donesena je PRI MJERENJU; ovdje se trosi samo gotov popis.
 */
export function evaluateHeadingDepth(m: StructureEvalMeasurements, profile: any): any[] {
 const checks: any[]=[];
 if(profile.maxDecimalLevels){const tooDeep=m.structure.tooDeepParagraphs;const depthOk=!tooDeep.length;checks.push(makeCheck('structure','Dubina decimalnog numeriranja',profile.scoreStructure===false?'pass':depthOk?'pass':'warn',profile.scoreStructure===false?0:(depthOk?3:1),profile.scoreStructure===false?0:3,depthOk?`Nisu pronađeni naslovi dublji od ${broj(profile.maxDecimalLevels,['razine','razine','razina'])}`:`${broj(tooDeep.length,['naslov ima','naslova imaju','naslova ima'])} više od ${broj(profile.maxDecimalLevels,['razine','razine','razina'])}`,depthOk?null:atParagraphs(issue('warning','structure','Previše razina numeriranja naslova',tooDeep.slice(0,5).map(p=>`odlomak ${p.index}: ${p.excerpt.slice(0,70)}`).join('; '),'Naslovi'),tooDeep.map(p=>p.index))))}
 return checks;
}

/**
 * "Sadrzaj dokumenta" (do 5 bodova): TOC polje ili rucno utipkan sadrzaj. Vraca i
 * `toc` gate jer jezgra nakon njega odlucuje o auditDetailedToc (koji OSTAJE u jezgri:
 * treba runs i tekst stavki, tekst-lokalno zauvijek). Bajt-identicno preseljeno.
 */
export function evaluateTocPresent(m: StructureEvalMeasurements, profile: any): { checks: any[]; toc: boolean } {
 const _tocField=m.structure.tocFieldPresent,_manualTocEntries=m.structure.manualTocEntryCount;
 const toc=_tocField||_manualTocEntries>0;const tocOk=!profile.requireToc||toc;
 const checks=[makeCheck('structure','Sadržaj dokumenta',tocOk?'pass':'fail',profile.requireToc?(tocOk?5:0):0,profile.requireToc?5:0,_tocField?'Pronađeno je Word TOC polje':(_manualTocEntries?`Sadržaj je utipkan ručno (${broj(_manualTocEntries,['stavka','stavke','stavki'])}), bez Word TOC polja: Word ga neće ažurirati pri promjeni stranica`:'Sadržaj nije pronađen'),tocOk?null:issue('error','structure','Nije pronađen sadržaj','Dodaj automatski sadržaj u Wordu i ažuriraj ga prije predaje.'))];
 return{checks,toc};
}

/** "Prazni odlomci" (informativno, 0/0): udio praznih odlomaka. */
export function evaluateEmptyParagraphs(m: StructureEvalMeasurements): any[] {
 const empty=m.structure.emptyParagraphs,paragraphsLen=m.counts.paragraphs;
 const emptyRatio=paragraphsLen?empty/paragraphsLen:0,emptyOk=emptyRatio<.18;
 return[makeCheck('elements','Prazni odlomci','pass',0,0,`${broj(empty,['prazan odlomak','prazna odlomka','praznih odlomaka'])} (${Math.round(emptyRatio*100)}%)`,emptyOk?null:atParagraphs(issue('info','elements','Dokument sadrži mnogo praznih odlomaka','Za razmake koristi postavke odlomka umjesto višestrukog pritiskanja tipke Enter.'),m.structure.blankParagraphs??[]))];
}

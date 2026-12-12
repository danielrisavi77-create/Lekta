/**
 * evaluateFormatting (faza D, sav 1): CISTA evaluacija oblikovanja
 * (measurements, profile, strict) -> { checks, issues }. Bez DOM-a, bez zip-a, bez
 * awaita: sutra moze zivjeti u Deno Edge funkciji uz src/scoring/** i audits/metrics.
 *
 * Tijela grana su PRESELJENA IZ src/analysis/analyze-docx.ts (blok Dominantni font ..
 * Polozaj i stil oznaka fusnota) BAJT-IDENTICNO: template literali se ne prepravljaju,
 * lokalna imena se destrukturiraju na ista imena koja je blok koristio. Jedine zamjene
 * izraza: footnotes.length -> footnoteCount, auditZeroParagraphSpacing(odlomci) ->
 * evaluateZeroParagraphSpacing(mjerenje). Golden (checks+issues+stats) dokazuje
 * bajt-identicnost emitiranog; tests/evaluate-formatting.test.ts dokazuje ekvivalenciju
 * i cistocu (deep-freeze ulaza).
 *
 * REDOSLIJED JE UGOVOR: checks se emitiraju tocno onim redom kojim ih je blok pushao
 * (categoryTotals i golden snapshot ovise o insertion orderu); issues nose samo
 * marginske direktne pushe, na istoj relativnoj poziciji kao prije.
 */
// Eksplicitne .ts ekstenzije: modul se dijeli s Deno Edge okruzenjem (Academic Core),
// a Deno ih u relativnim importima zahtijeva (ista konvencija kao src/report za repair-docx).
import { makeCheck, unmeasurableCheck, issue } from '../checks.ts';
import { evaluateLinesPerPage } from '../lines-per-page.ts';
import { near } from '../../audits/metrics.ts';
import { normalize } from '../../utils/helpers.ts';
import { evaluateZeroParagraphSpacing } from '../../audits/structure.ts';
import type { FormattingMeasurements } from './measurements.ts';
import { dominantGap, dominantGapDetail } from './dominant-coverage.ts';
import { evaluateFootnoteFormat } from './footnote-format.ts';

/**
 * Koliko odlomaka smije obuhvatiti PRVA sekcija da bi se jos smatrala naslovnicom.
 *
 * Provjera margina prolazi kroz SVAKU zivu sekciju i oduzima 1,5 boda po odstupajucoj strani.
 * Naslovnica s vlastitim `w:sectPr` i drugacijim marginama time je obarala cijelu provjeru sa 6/6
 * na 0/6, jer odstupaju sve cetiri strane odjednom (izmjereno, vidi
 * `tests/margins-title-page-section.test.ts`). To nije rubni slucaj: `grf-doktorski`,
 * `fhs-doktorski` i `agr-doktorski` u istoj recenici iz koje je pravilo preuzeto izricito kazu
 * "Naslovnica ima drugacije margine", pa je rad koji tocno slijedi svoju uputu gubio svih 6 bodova.
 * Ucinak nije bio vezan uz profil: pada i `efzg-specijalisticki`, koji o naslovnici ne govori nista.
 *
 * Odstupanje prve sekcije zato je UPOZORENJE (jedna odbitnica), ne pad. Prag postoji da se pod
 * "naslovnicu" ne bi moglo sakriti pola rada: sekcija dulja od ovoga boduje se normalno.
 */
const TITLE_PAGE_MAX_PARAGRAPHS = 5;

export function evaluateFormatting(m: FormattingMeasurements, profile: any, strict: number): { checks: any[]; issues: any[] } {
 const checks: any[]=[];const issues: any[]=[];
 const dominantFont=m.body.font,dominantSize=m.body.size,dominantSpacing=m.body.spacing,dominantAlign=m.body.align;
 const sections=m.sections as any[];
 const footnoteCount=m.footnotes.count,endnoteCount=m.footnotes.endnoteCount,footnoteMarkers=m.footnotes.markers;
 const dominantFootnoteFont=m.footnotes.dominants.font,dominantFootnoteSize=m.footnotes.dominants.size,dominantFootnoteSpacing=m.footnotes.dominants.spacing,dominantFootnoteAlign=m.footnotes.dominants.align;
 const fontOk=profile.checkFont===false||profile.font.some((x: any)=>normalize(x)===normalize(dominantFont.value));const fontGap=profile.checkFont!==false&&dominantFont.value?dominantGap(dominantFont,fontOk):null;checks.push(profile.checkFont!==false&&!dominantFont.value?unmeasurableCheck('formatting','Dominantni font','Word nije zapisao font ni u jednom runu, stilu ni temi, pa dominantni font nije moguće očitati.'):fontGap?unmeasurableCheck('formatting','Dominantni font',dominantGapDetail(fontGap,'font',dominantFont,String(dominantFont.value))):makeCheck('formatting','Dominantni font',profile.checkFont===false?'pass':fontOk?'pass':'fail',profile.checkFont===false?0:(fontOk?8:1),profile.checkFont===false?0:8,profile.checkFont===false?'Informativno: font nije potvrđen kao obvezno pravilo za ovaj profil':`${dominantFont.value} (${Math.round(dominantFont.share*100)}% analiziranog teksta)`,fontOk?null:issue('error','formatting','Dominantni font ne odgovara profilu',`Pronađen je ${dominantFont.value}, a profil očekuje ${profile.font.join(' ili ')}.`)));
 let sizeOk=profile.checkSize===false||profile.size.some((x: any)=>near(Number(dominantSize.value),x,.1));const sizeGap=profile.checkSize!==false&&dominantSize.value?dominantGap(dominantSize,sizeOk):null;checks.push(profile.checkSize!==false&&!dominantSize.value?unmeasurableCheck('formatting','Veličina osnovnog teksta','Word nije zapisao veličinu ni u jednom runu, stilu ni temi.'):sizeGap?unmeasurableCheck('formatting','Veličina osnovnog teksta',dominantGapDetail(sizeGap,'veličina',dominantSize,`${dominantSize.value} pt`)):makeCheck('formatting','Veličina osnovnog teksta',profile.checkSize===false?'pass':sizeOk?'pass':'fail',profile.checkSize===false?0:(sizeOk?6:1),profile.checkSize===false?0:6,profile.checkSize===false?'Informativno: veličina nije potvrđena kao obvezno pravilo za ovaj profil':`${dominantSize.value} pt`,sizeOk?null:issue('error','formatting','Veličina osnovnog teksta odstupa',`Dominantna veličina je ${dominantSize.value} pt; očekivano: ${profile.size.join(' ili ')} pt.`)));
 const spVal=Number(dominantSpacing.value),spOk=profile.checkSpacing===false||near(spVal,profile.spacing,strict);const spGap=profile.checkSpacing!==false&&dominantSpacing.value?dominantGap(dominantSpacing,spOk):null;checks.push(profile.checkSpacing!==false&&!dominantSpacing.value?unmeasurableCheck('formatting','Prored osnovnog teksta',dominantSpacing.hasAbsoluteSpacing?'Prored je zadan u točkama pa ga nije moguće usporediti s propisanim višekratnikom.':'Word ne zapisuje prored kad je ostavljen na zadanoj vrijednosti, pa ga nije moguće izmjeriti.'):spGap?unmeasurableCheck('formatting','Prored osnovnog teksta',dominantGapDetail(spGap,'prored',dominantSpacing,spVal.toFixed(2))):makeCheck('formatting','Prored osnovnog teksta',profile.checkSpacing===false?'pass':spOk?'pass':'fail',profile.checkSpacing===false?0:(spOk?6:1),profile.checkSpacing===false?0:6,profile.checkSpacing===false?'Informativno: prored nije potvrđen kao obvezno pravilo za ovaj profil':`${spVal.toFixed(2)}`,spOk?null:issue('error','formatting','Prored nije usklađen s profilom',`Dominantni prored je ${spVal.toFixed(2)}, a očekuje se ${profile.spacing}.`)));
 const linesCheck = evaluateLinesPerPage({ size: dominantSize.value, spacing: dominantSpacing.value, font: dominantFont.value, sections }, profile.linesPerPage);
 if (linesCheck) checks.push(linesCheck);
 const _marginMeasured=(sections as any[]).filter((s: any)=>s&&s.margins).length;let marginEarn=6,marginDetail=profile.checkMargins===false?'Službena uputa ne navodi brojčane margine ? bez bodovnog kažnjavanja':'Margine nisu pronađene';if(profile.checkMargins!==false&&sections.length){const bad: any[]=[],coverBad: any[]=[];/* Izvor koji trazi "rubovi moraju biti siroki NAJMANJE 2,5 cm" ne kaznjava sira polja. Bez ovoga je rad s 3 cm sa svih strana, dakle uskladjen, padao na 0/6 jer je near() trazio TOCNU vrijednost uz toleranciju 0,36 cm. Izmjereno na forenzika-diplomski. */const _marginAtLeast=profile.marginsMinimum===true,_marginOk=(got: any,want: any)=>_marginAtLeast?Number(got)>=Number(want)-strict*3:near(got,want,strict*3);const _coverLenient=sections.length>1&&sections[0]&&sections[0].margins&&(sections[0].paragraphIndex==null||sections[0].paragraphIndex<=TITLE_PAGE_MAX_PARAGRAPHS);sections.forEach((s,i)=>{if(!s.margins)return;for(const side of ['top','right','bottom','left'])if(s.margins[side]!=null&&!_marginOk(s.margins[side],profile.margins[side]))(i===0&&_coverLenient?coverBad:bad).push(`${i+1}. sekcija: ${side} ${s.margins[side].toFixed(2)} cm`)});marginEarn=bad.length?Math.max(0,6-bad.length*1.5):(coverBad.length?5:6);marginDetail=bad.length?bad.slice(0,4).join(' · '):(coverBad.length?`Naslovnica (1. sekcija) ima druge margine: ${coverBad.slice(0,4).join(' · ')}. Tijelo rada odgovara profilu.`:`Sve izmjerene sekcije (${_marginMeasured}) ${_marginAtLeast?'nisu manje od profilom propisanog najmanjeg ruba':'približno odgovaraju profilu'}`);if(bad.length)issues.push(issue('warning','formatting',(_marginAtLeast?'Margine su uže od najmanjih dopuštenih':'Margine nisu jednake očekivanim postavkama'),bad.slice(0,8).join('; '),'Postavke stranice'));else if(coverBad.length)issues.push(issue('warning','formatting','Naslovnica ima druge margine od tijela rada',coverBad.slice(0,8).join('; ')+' · mnoge upute naslovnicu izuzimaju, pa ovo nije pad nego napomena','Postavke stranice'))}checks.push(profile.checkMargins!==false&&!_marginMeasured?unmeasurableCheck('formatting','Margine dokumenta','Nijedna sekcija dokumenta nema zapisane margine (w:pgMar), pa ih nije moguće usporediti s profilom.'):makeCheck('formatting','Margine dokumenta',profile.checkMargins===false?'pass':marginEarn===6?'pass':marginEarn>=3?'warn':'fail',profile.checkMargins===false?0:marginEarn,profile.checkMargins===false?0:6,profile.checkMargins===false?'Informativno: brojčane margine nisu potvrđene kao obvezno pravilo za ovaj profil':marginDetail));
 const requiresJustify = profile.checkJustify !== false && profile.justify === true;
 const alignTitle = 'Poravnanje osnovnog teksta';
 if (!requiresJustify) {
   checks.push(makeCheck('formatting', alignTitle, 'informational', 0, 0, 'Poravnanje nije potvrđeno kao obvezno pravilo za ovaj profil.'));
 } else if (!dominantAlign.value) {
   checks.push(unmeasurableCheck('formatting', alignTitle, 'Word nije zapisao poravnanje ni u jednom odlomku ni stilu, pa ga nije moguće izmjeriti.'));
 } else {
   const justified = dominantAlign.value === 'both' || dominantAlign.value === 'distribute';
   checks.push(makeCheck('formatting', alignTitle, justified ? 'pass' : 'warn', justified ? 4 : 2, 4,
     String(dominantAlign.value), justified ? null : issue('warning', 'formatting',
       'Osnovni tekst nije dominantno obostrano poravnat', 'Odabrani profil očekuje obostrano poravnanje odlomaka.')));
 }
 if(profile.paperSizes&&profile.paperSizes.length){const PS: any={A4:[21,29.7],A3:[29.7,42],A2:[42,59.4],A1:[59.4,84.1],A0:[84.1,118.8]};const allow=profile.paperSizes.map((n: any)=>PS[n]).filter(Boolean);const psMeasured=sections.filter(s=>s.page&&s.page.w!=null&&s.page.h!=null);const psBad=psMeasured.filter(s=>!allow.some(([w,h]: any)=>(near(s.page.w,w,.6)&&near(s.page.h,h,.8))||(near(s.page.h,w,.6)&&near(s.page.w,h,.8))));const psOk=!psBad.length;const psLbl=profile.paperSizes.join('/');checks.push(!psMeasured.length?unmeasurableCheck('formatting',`Format stranice (${psLbl})`,'Nijedna sekcija nema zapisanu veličinu stranice (w:pgSz).'):makeCheck('formatting',`Format stranice (${psLbl})`,psOk?'pass':'warn',psOk?3:1,3,psOk?`Sve izmjerene sekcije (${psMeasured.length}) koriste ${profile.paperSizes.join(' ili ')}`:`${psBad.length} sekcija odstupa od formata ${psLbl}`,psOk?null:issue('warning','formatting','Format stranice ne odgovara profilu',`Profil očekuje ${profile.paperSizes.join(' ili ')}.`)))}else if(profile.requireA4){const a4Measured=sections.filter(s=>s.page&&s.page.w!=null&&s.page.h!=null);const badSize=a4Measured.filter(s=>!((near(s.page.w,21,.35)&&near(s.page.h,29.7,.35))||(near(s.page.h,21,.35)&&near(s.page.w,29.7,.35))));const a4Ok=!badSize.length;checks.push(!a4Measured.length?unmeasurableCheck('formatting','Format stranice A4','Nijedna sekcija nema zapisanu veličinu stranice (w:pgSz).'):makeCheck('formatting','Format stranice A4',a4Ok?'pass':'warn',a4Ok?3:1,3,a4Ok?`Sve izmjerene sekcije (${a4Measured.length}) koriste A4`:`${badSize.length} sekcija odstupa od A4`,a4Ok?null:issue('warning','formatting','Format stranice možda nije A4','Provjeri Page Size / Veličina papira u Wordu.')))}else if(profile.advisoryDimensions&&profile.advisoryDimensions.includes('paper-size')){checks.push(makeCheck('formatting','Format stranice A4','pass',0,0,'Format A4 je preporuka odabranog profila',null))}
 if(profile.legalFootnoteProfile){const hasNotes=footnoteCount>0;checks.push(makeCheck('formatting','Automatske fusnote',hasNotes?'pass':'fail',hasNotes?4:0,4,hasNotes?`${footnoteCount} Word fusnota`:(endnoteCount?`Pronađeno je ${endnoteCount} endnota (bilježaka na kraju dokumenta), a profil traži fusnote na dnu stranice`:'Nije pronađena nijedna Word fusnota'),hasNotes?null:issue('error','citations',endnoteCount?'Bilješke su na kraju dokumenta, a ne u fusnotama':'Nisu pronađene automatske fusnote',endnoteCount?`Rad koristi ${endnoteCount} endnota. Pravni profil očekuje iste izvore u numeriranim Word fusnotama na dnu stranice (Reference, Umetni fusnotu).`:'Pravni profil očekuje bibliografske i pravne izvore u numeriranim Word fusnotama.','Fusnote')))}
 const footnoteFormat=evaluateFootnoteFormat({font:dominantFootnoteFont,size:dominantFootnoteSize,spacing:dominantFootnoteSpacing,align:dominantFootnoteAlign},footnoteCount,profile);if(footnoteFormat)checks.push(footnoteFormat);
 if(profile.checkParagraphSpacingZero)checks.push(evaluateZeroParagraphSpacing(m.paragraphSpacing,'Razmak prije i poslije odlomka'));
 if(profile.checkFootnoteParagraphSpacingZero)checks.push(evaluateZeroParagraphSpacing(m.footnoteParagraphSpacing,'Razmak prije i poslije fusnota'));
 if(profile.checkFootnoteMarkerPosition){const italic=footnoteMarkers.filter(x=>x.italic),misplaced=footnoteMarkers.filter(x=>x.before===','||x.after==='.');const ok=!italic.length&&!misplaced.length;checks.push(makeCheck('formatting','Položaj i stil oznaka fusnota',ok?'pass':'warn',ok?4:Math.max(1,4-italic.length-misplaced.length),4,`${footnoteMarkers.length} oznaka · ${italic.length} ukošenih · ${misplaced.length} uz pogrešnu stranu zareza/točke`,ok?null:issue('warning','formatting','Oznake fusnota nisu pravilno postavljene',[...italic.map(x=>`bilj. ${x.id} je ukošena`),...misplaced.map(x=>`bilj. ${x.id} uz ${x.before||'∅'}|${x.after||'∅'}`)].slice(0,10).join('; '),'Oznake fusnota')))}
 return{checks,issues};
}

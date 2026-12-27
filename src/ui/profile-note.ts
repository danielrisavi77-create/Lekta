/**
 * KARTICA PROFILA u odabiru: status, izvori, pokrivenost i garancija za odabrani profil. Samo slaze
 * HTML iz vec slozenog profila; odabir, dohvat pravila i stanje potvrde ostaju u `app.ts`.
 */
import { bakGuide } from '../profiles/bak-seminar';
import { escapeHtml, reframeStatusNote, safeHref } from '../utils/helpers';
import { PROFILE_AUTHORITY, PROFILE_STATUS } from '../profiles/profile-registry';
import { guaranteeAppliesToStatus, guaranteeStatusNote } from '../report/guarantee';
import { HOME } from '../catalog/svijet-catalog';
import { displayName } from '../catalog/display-names.mjs';
import { imaSluzbenaPravila, natpisStatusa } from './official-score';
import { claimBadgeHtml } from './profile-claim';
import { fieldValidationText } from './profile-validation-view';
import { datumIzvora, isoDatumHr } from './trust-sources';
import { academicYearFromDate } from '../profiles/academic-year';

// citation: svaki KONKRETAN, sluzbeno propisan i verificiran citatni stil (autor-godina, pravne
// fusnote, brojcane/Chicago fusnote, autor-stranica, numericki) nosi punu spremnost jer ga engine
// jednako pouzdano provjerava. Samo 'custom' (prema uputama mentora, bez definiranog stila) ostaje 45.
export function profileReadiness(profile: any){const exact=profile.definitionId&&imaSluzbenaPravila(profile.definitionId)?100:35,citation=(profile.citationMode&&profile.citationMode!=='custom')?100:45,format=(profile.checkFont||profile.checkSpacing||profile.checkTitlePage)?100:55;const s=profile.fieldValidation?.sample||{},real=(s.docxAudits||0)+(s.publicPdfAudits||0),synthetic=s.syntheticDocxAudits||0,validation=real>=3?100:real?75:synthetic?50:25;const overall=Math.round(exact*.32+citation*.24+format*.22+validation*.22);return{overall,exact,citation,format,validation,label:overall>=85?'Visoka spremnost':overall>=65?'Dobra spremnost':overall>=45?'Ograničena spremnost':'Eksperimentalni profil'}}

/** Pravila fakulteta izvan Hrvatske: iz dokumenata ih je procitao agent, pa kartica to ne smije zvati rucnom provjerom. */
const worldRules=(p: any): boolean=>!!p.selection?.country&&p.selection.country!==HOME.countryName;
export function lektaPravilnikNote(p: any): string {
 if(!worldRules(p))return '';
 return `Lekta Pravilnik · ${p.selection.country}: ${p.definitionId||p.department?'pravila su pročitana iz dokumenata fakulteta ili ustanove. Uputa mentora ima prednost.':'za ovaj odabir još nemamo provjerena pravila, pa slijedi opća provjera bez ocjene prema fakultetu.'}`;
}

export function profileNoteHtml(p: any, workTypeLabel: (id: any) => string): string {
 const sel=p.selection,sm=(PROFILE_STATUS as any)[p.statusKey]||PROFILE_STATUS.generic,am=p.authority||PROFILE_AUTHORITY.generic;
 const sourceHtml=p.sources?.length?`<div class="source-stack">${p.sources.map((s: any)=>`<div class="source-line">Službeni izvor: <a href="${escapeHtml(safeHref(s.url))}" target="_blank" rel="noopener">${escapeHtml(s.title)}</a></div>`).join('')}${p.verifiedAt?`<div class="source-line">${worldRules(p)?'Provjerio AI agent, ne čovjek':'Ručno provjereno'}: ${escapeHtml(new Date(p.verifiedAt+'T12:00:00').toLocaleDateString('hr-HR'))}${p.documentDate?' · Dokument: '+escapeHtml(p.documentDate):''}${academicYearFromDate(p.verifiedAt)?' · ak. godina verifikacije: '+escapeHtml(academicYearFromDate(p.verifiedAt)):''}</div>`:''}</div>`:`<div class="source-line">Posebna pravila još nisu povezana s provjerenim službenim izvorom. Primjenjuje se generička provjera.</div>`;
 const facts=p.facts?.length?`<div class="rule-facts">${p.facts.map((f: any)=>`<span class="rule-fact">${escapeHtml(f)}</span>`).join('')}</div>`:'';
 const variant=sel.workVariant?` · ${escapeHtml(displayName(sel.workVariant))}`:'',methodVariant=sel.methodology?` · ${escapeHtml(sel.methodology)}`:'';
 const hierarchy=p.sourceHierarchy?.length?`<div class="source-line"><strong>Hijerarhija pravila:</strong> ${p.sourceHierarchy.map(escapeHtml).join(' → ')}</div>`:'';
 const submission=p.submissionFacts?.length?`<div class="source-line"><strong>Predajna checklista:</strong> ${p.submissionFacts.length} izvanbodovne stavke prikazat će se zasebno u rezultatu analize.</div>`:'';
 const scoredBlock=`<div class="scored-block"><div class="scored-row yes"><span class="mk">✓</span><div><strong>Bodujemo:</strong> <span class="lst">${p.normativeScope?.length?p.normativeScope.map(escapeHtml).join(' · '):imaSluzbenaPravila(p.definitionId)?'pravila povezana sa službenim izvorom':'ništa, jer profil nema pravila iz službenog izvora'}</span></div></div>${p.advisoryScope?.length?`<div class="scored-row info"><span class="mk">○</span><div><strong>Informativno:</strong> <span class="lst">${p.advisoryScope.map(escapeHtml).join(' · ')}</span></div></div>`:''}</div>`;
 const readiness=p.readiness||profileReadiness(p);
 const _cs=p.fieldValidation?.sample||{},_vr=(_cs.docxAudits||0)+(_cs.publicPdfAudits||0);
 const _citTxt=readiness.citation>=80?'Autor-godina / pravne fusnote':p.citationMode==='numeric'?'Numeričko (IEEE/Vancouver)':p.citationMode==='notes'?'Bilješke (Chicago)':p.citationMode==='author-page'?'Autor-stranica (MLA)':'Prema uputama mentora';
 const _fmtTxt=readiness.format>=80?'Prema propisanoj tipografiji':'Fakultet ne propisuje font službeno';
 const _valTxt=_vr>=3?`${_vr} stvarna javna rada`:_vr?`${_vr} stvarni uzorak`:'sintetički predložak';
 const _srcTxt=p.sources?.length?`Provjereno prema: ${escapeHtml(p.sources[0].title)}${datumIzvora(p.documentDate,p.verifiedAt)?' ('+escapeHtml(datumIzvora(p.documentDate,p.verifiedAt))+')':''}`:'';
 const preflight=`<div class="preflight-box"><div class="preflight-head"><strong>Pokrivenost profila</strong><span class="preflight-score">${escapeHtml(readiness.label)} · ${readiness.overall}%</span></div>${_srcTxt?`<div class="source-line" style="margin:2px 0 6px">${_srcTxt}</div>`:''}<div class="preflight-grid"><div class="preflight-item ${readiness.exact>=80?'ok':'warn'}"><span>Normativni profil</span><b>${readiness.exact>=80?'Točno podudaranje':'Generički sloj'}</b></div><div class="preflight-item ${readiness.citation>=80?'ok':'warn'}"><span>Citatni stil</span><b>${escapeHtml(_citTxt)}</b></div><div class="preflight-item ${readiness.format>=80?'ok':'warn'}"><span>Oblikovanje</span><b>${escapeHtml(_fmtTxt)}</b></div><div class="preflight-item ${readiness.validation>=70?'ok':'warn'}"><span>Validacija</span><b>${escapeHtml(_valTxt)}</b></div></div><div class="readiness-meter"><i style="width:${readiness.overall}%"></i></div></div>`;
 const fv=p.fieldValidation,dfv=p.departmentValidation,coverage=p.coverage,fieldValidation=(fv||dfv||coverage)?`<div class="source-stack" style="border-left:3px solid var(--ok);padding-left:10px">${coverage?`<div class="source-line"><strong>${escapeHtml(coverage.label)}:</strong> ${escapeHtml(coverage.note)}</div>`:''}${fv?`<div class="source-line"><strong>Provjera na stvarnim radovima:</strong> ${escapeHtml(fieldValidationText(fv))}</div>`:''}${dfv?`<div class="source-line"><strong>Pravila katedre:</strong> ${escapeHtml(fieldValidationText(dfv))}</div>`:''}</div>`:'';
 // Vrijedi li garancija IZVODI se iz statusa profila (guarantee.ts), umjesto da korisnik sam
 // povezuje "T2/T3" iz cjenika s "Potvrđeni profil" iz badgea. Recenica se prikazuje za SVAKI
 // status, i kad garancija vrijedi i kad ne vrijedi: sutnja je prije citana kao "vrijedi".
 const guaranteeApplies=guaranteeAppliesToStatus(p.statusKey);
 const guaranteeLine=`<div class="source-line"><strong>Garancija:</strong> ${escapeHtml(guaranteeStatusNote(p.statusKey))}</div>`;
 const guaranteeHtml=`<div class="source-stack profile-guarantee" style="border-left:3px solid var(--${guaranteeApplies?'ok':'warn'});padding-left:10px;margin-top:7px">${(p.statusKey!=='verified'&&sm.guarantee)?`<div class="source-line"><strong>Što je pokriveno:</strong> ${escapeHtml(sm.guarantee)}</div>`:''}${guaranteeLine}${p.statusKey!=='verified'?`<div class="source-line"><a href="${safeHref('#pricing')}" class="guarantee-cta">Pogledaj pakete provjere →</a></div>`:''}</div>`;
 const detailsBody=`${reframeStatusNote(p.note)?`<div class="source-line" style="color:var(--text)">${escapeHtml(reframeStatusNote(p.note))}</div>`:''}${facts}<div class="source-line"><strong>Autoritet pravila:</strong> ${escapeHtml(am.note)}</div>${hierarchy}<div class="source-line"><strong>Uloga repozitorija:</strong> ${escapeHtml(p.repositoryRole)}</div>${submission}${fieldValidation}${p.bakSeminarGuide ? `<div class="source-stack"><a href="${escapeHtml(safeHref(bakGuide.url))}" target="_blank" rel="noopener">${escapeHtml(bakGuide.title)}</a> · ${escapeHtml(bakGuide.note)}</div>` : ''}${sourceHtml}<div class="source-line" style="opacity:.7">Pokrivenost mjeri koliko su pravila ovog studija provjerena prema službenom izvoru, nije jamstvo ocjene.</div><span class="profile-fingerprint">Otisak profila: ${escapeHtml(p.fingerprint)}</span>`;
 /* Kartica profila = ISHOD odabira, ne ponavljanje odabranog: put (grad/ustanova/studij) vec stoji u
    selectima iznad i u sazetku koraka 3, pa ga ovdje ne dupliciramo. Oba nekadasnja "more" bloka
    (pokrivenost + izvor/metoda) spojena su u jedan, da korak 2 ostane kratak. */
 return `<div class="pcard-label">Tvoj profil</div><div class="chips"><span class="profile-status ${escapeHtml(p.statusKey)}">${p.statusKey==='verified'?'✓':'●'} ${escapeHtml(natpisStatusa(sm.label,p.statusKey,p.definitionId))}</span>${claimBadgeHtml(p.claimEvidence,escapeHtml)}<span class="authority-status ${escapeHtml(am.className)}">⚖ ${escapeHtml(am.label)}</span></div><div class="pcard-path"><strong>${escapeHtml(displayName(sel.unit))}</strong>${sel.program?`<span>${escapeHtml(displayName(sel.program))}</span>`:''}</div><div class="pcard-work"><strong>${escapeHtml(workTypeLabel(sel.workType))}${variant}${methodVariant} · ${escapeHtml(sel.citationStyle)}</strong></div>${p.statusKey==='verified'&&isoDatumHr(p.verifiedAt)?`<div class="pcard-date">Pravila provjerena ${escapeHtml(isoDatumHr(p.verifiedAt))}</div>`:''}${lektaPravilnikNote(p)?`<div class="source-line pcard-pravilnik">${escapeHtml(lektaPravilnikNote(p))}</div>`:''}<button type="button" class="btn btn-ghost btn-sm pcard-change" data-profile-change>Promijeni profil</button><details class="more"><summary><span class="chev">▸</span> Izvori, metoda i pokrivenost</summary><div class="more-body">${preflight}${scoredBlock}${guaranteeHtml}${detailsBody}</div></details>`;
}

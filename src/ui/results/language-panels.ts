/**
 * JEZIK I IZVORI U DETALJIMA REZULTATA: tipografija, pravopis, registar, gramatika, ceste greske pri
 * predaji, pravni citati i provjera postoje li izvori. Nista odavde ne ulazi u ocjenu.
 *
 * Zivi u lijenom dijelu (`result-parts.ts`). Stanje pokrenutih provjera i verdikti izvora ostaju u
 * zatvorenju; `app.ts` predaje samo ono sto ovisi o sesiji (naplata, dokument, dogadjaji).
 */
import { escapeHtml, fmt } from '../../utils/helpers';
import { KIND_LABELS_HR, KIND_DOCUMENT_WIDE } from '../../tools/typo-lint';
import { SUBMISSION_LABELS_HR } from '../../audits/submission-lint';
import { GRAMMAR_KIND_LABELS } from '../../audits/grammar-hr-labels';
import { NUMERIC_CONSISTENCY_TITLE, describeNumericConflict } from '../../audits/numeric-consistency-labels';
import { VERDICT_BADGE, existenceCellHtml, existenceEventProps, summarizeVerification, restoreVerificationFocus } from '../../citations/verify-badges';

interface LanguagePanelDeps {
  $: (selector: string) => any;
  trackEvent: (name: string, props?: any) => unknown;
  recipeUnlocked: () => boolean;
  paywallGateActive: () => boolean;
  paywallLockHtml: (what: string) => string;
  wireLockCtas: () => void;
  currentResult: () => any;
  contactEmail: () => string | undefined;
}

const LEGAL_SOURCE_LABELS: any={book:'Knjige',article:'Članci u časopisima',chapter:'Poglavlja / zbornici',commentary:'Komentari zakona',web:'Mrežni izvori',law:'Hrvatski propisi',euAct:'Pravni akti EU',international:'Međunarodni dokumenti',domesticCase:'Hrvatska sudska praksa',echrCase:'ESLJP',cjeuCase:'Sud EU',secondary:'Posredno citiranje',opcit:'op. cit.',ibid:'Ibid.',other:'Ostalo'};

export function createLanguagePanels({ $, trackEvent, recipeUnlocked, paywallGateActive, paywallLockHtml, wireLockCtas, currentResult, contactEmail }: LanguagePanelDeps) {
// Tipografska provjera (typo-lint): deterministicka mehanicka provjera, NE ulazi u ocjenu
// i nije zamjena za ljudsku lekturu. Vizualno dijeli legal-engine klase (bez novog CSS-a).
function renderTypoLint(r: any){const el=$('#typoLintSummary'),tl=r.details?.typoLint;if(!el)return;if(!tl||!tl.summary){el.classList.add('hidden');el.innerHTML='';return}el.classList.remove('hidden');const chips=Object.entries(tl.summary.byKind||{}).sort((a: any,b: any)=>b[1]-a[1]).map(([k,n]: any)=>`<span class="legal-type-chip"><strong>${escapeHtml((KIND_LABELS_HR as any)[k]||k)}</strong> · ${KIND_DOCUMENT_WIDE.has(k)?'otkriveno u dokumentu':n}</span>`).join('');const shown=(tl.findings||[]).slice(0,50),rows=shown.map((f: any)=>`<div class="legal-problem"><strong>Odlomak ${f.paragraphIndex+1} · ${escapeHtml((KIND_LABELS_HR as any)[f.kind]||f.kind)}</strong>${recipeUnlocked()?`${escapeHtml(f.suggestion)}${f.excerpt?`<br><small>…${escapeHtml(f.excerpt)}…</small>`:''}`:''}</div>`).join(''),more=(tl.findings||[]).length>shown.length||tl.truncated?`<div class="legal-engine-note">Prikazano prvih ${shown.length} nalaza${tl.truncated?' (popis je skraćen pri analizi)':''}.</div>`:'';const gated=paywallGateActive(),body=tl.summary.total?(gated?`<div class="legal-type-list">${chips}</div>${paywallLockHtml('Pojedinačni tipografski nalazi s mjestom i prijedlogom ispravka')}`:`<div class="legal-type-list">${chips}</div><div class="legal-problem-list">${rows}</div>${more}`):'<div class="legal-engine-note">Nisu pronađena tipografska odstupanja.</div>';el.innerHTML=`<section class="legal-engine"><div class="legal-engine-head"><div><h3>Tipografska provjera</h3><p>Mehanička provjera razmaka, interpunkcije, crtica, navodnika i brojeva. Ne ulazi u bodovnu ocjenu i nije zamjena za ljudsku lekturu.</p></div><span class="legal-engine-badge">${tl.summary.total} ${tl.summary.total===1?'nalaz':'nalaza'}</span></div>${body}</section>`;if(gated)wireLockCtas()}
// Hrvatski PRAVOPIS (opt-in, savjetodavno): PRAVI Hunspell (WASM) + hrvatski rjecnik, 100% lokalno.
// Cita tekst iz r.preview.paragraphs (lokalno; analiza .docx ovo NE zove pa golden i renderNetworkProof
// ostaju netaknuti). Rjecnik: Denis Lackovic (LGPL/SISSL), lijeno ucitan tek na klik (zaseban chunk).
// Nije zamjena za lekturu; rjecnik nije potpun pa je izlaz savjetodavan ("provjeri"), nikad presuda.
let _spellcheckRunning=false;
function renderSpellcheckHr(r: any){
 const el=$('#spellcheckSummary');if(!el)return;
 const paras=(r.preview?.paragraphs||[]).filter((p: any)=>p&&typeof p.text==='string'&&p.text.trim()).map((p: any)=>({index:p.index,text:p.text}));
 if(!paras.length){el.classList.add('hidden');el.innerHTML='';return}
 el.classList.remove('hidden');
 const truncNote=r.preview?.truncated?' Dokument je velik pa je provjeren prikazani dio.':'';
 el.innerHTML=`<section class="legal-engine"><div class="legal-engine-head"><div><h3>Pravopis (hrvatski)</h3><p>Neobavezna provjera pravopisa hrvatskim rječnikom, potpuno u tvom pregledniku: rječnik i mehanizam učitavaju se lokalno, tekst rada se <strong>ne šalje nikamo</strong>. Savjetodavno je i ne ulazi u ocjenu; rječnik nije potpun pa vlastita imena te strane i stručne riječi mogu biti lažno označene.${escapeHtml(truncNote)}</p></div><span class="legal-engine-badge">${paras.length} ${paras.length===1?'odlomak':'odlomaka'}</span></div><div style="margin:10px 0"><button class="btn btn-secondary btn-sm" id="runSpellcheck" type="button"${_spellcheckRunning?' disabled':''}>Provjeri pravopis (hrvatski)</button></div><div class="sr-only" id="spellcheckStatus" role="status" aria-live="polite"></div><div id="spellcheckList"></div><div class="legal-engine-note">Rječnik: hrvatski Hunspell, Denis Lacković (LGPL/SISSL). Provjera je savjetodavna i ne zamjenjuje ljudsku lekturu.</div></section>`;
 const btn=$('#runSpellcheck');if(btn)btn.onclick=()=>{void runSpellcheckHrUi(paras,r)};
}
async function runSpellcheckHrUi(paras: any[],r: any){
 if(_spellcheckRunning)return;if(!$('#runSpellcheck'))return;_spellcheckRunning=true;
 const orig='Provjeri pravopis (hrvatski)';
 const setBtn=(t: string,dis?: boolean)=>{const b=$('#runSpellcheck');if(b){b.textContent=t;if(dis!==undefined)b.disabled=dis}};
 const announce=(m: string)=>{const s=$('#spellcheckStatus');if(s)s.textContent=m};
 setBtn('Učitavam rječnik…',true);announce('Učitavam hrvatski rječnik…');
 try{
  const {runHrSpellcheck}=await import('../../audits/spellcheck-runner');
  setBtn('Provjeravam…',true);announce('Provjeravam pravopis…');
  const res=await runHrSpellcheck(paras);
  // Provjera traje, a korisnik smije u medjuvremenu otvoriti drugi rad: nalazi ne idu u tudji izvjestaj.
  if(currentResult()&&currentResult()!==r)return;
  const list=$('#spellcheckList');
  if(list){
   if(!res.findings.length){list.innerHTML='<div class="legal-engine-note">Nisu pronađene sumnjive riječi. Ishod je okviran, ne zamjenjuje lekturu.</div>'}
   else{
    const rows=res.findings.map((f: any)=>{const sug=(f.suggestions||[]).length?` <small>→ ${f.suggestions.map((s: string)=>escapeHtml(s)).join(', ')}</small>`:'';const cnt=f.count>1?` <small>(${f.count}×)</small>`:'';return`<div class="legal-problem"><strong style="color:var(--warn,#c9821f)">${escapeHtml(f.word)}</strong>${cnt}${sug} <small>· odlomak ${f.paragraphIndex}</small></div>`}).join('');
    const more=res.summary.truncated?`<div class="legal-engine-note">Prikazano prvih ${res.findings.length} od ${res.summary.flaggedDistinct} različitih sumnjivih riječi.</div>`:'';
    list.innerHTML=`<div class="legal-problem-list">${rows}</div>${more}`;
   }
  }
  announce(`Provjera pravopisa gotova: ${res.summary.flaggedDistinct} ${res.summary.flaggedDistinct===1?'sumnjiva riječ':'sumnjivih riječi'}${res.summary.truncated?` (prikazano ${res.findings.length})`:''}. Ishod je okviran; provjeri ručno.`);
  void trackEvent('spellcheck_hr_run',{flagged:res.summary.flaggedDistinct,checked:res.summary.checkedDistinct});
 }catch(e: any){console.error('Spellcheck:',e);announce('Provjera pravopisa nije uspjela (učitavanje rječnika). Pokušaj ponovno.')}
 finally{_spellcheckRunning=false;setBtn(orig,false)}
}
// Registar i jasnoca (Faza 3, odluka B): read-only, ne-generativne zastavice. INFORMATIVNO,
// ne ulazi u bodovnu ocjenu i ne prepisuje tekst. Vizualno dijeli legal-engine klase (bez CSS-a).
const REGISTER_KIND_LABELS: any={'duga-recenica':'Duge rečenice','od-strane':'Konstrukcija „od strane“','kolokvijalizam':'Kolokvijalizmi','prvo-lice':'Prvo lice jednine'};
function renderSubmissionLint(r: any){const el=$('#submissionLintSummary'),sl=r.details?.submissionLint;if(!el)return;if(!sl||!sl.summary||!sl.summary.total){el.classList.add('hidden');el.innerHTML='';return}el.classList.remove('hidden');const chips=Object.entries(sl.summary.byKind||{}).sort((a: any,b: any)=>b[1]-a[1]).map(([k,n]: any)=>`<span class="legal-type-chip"><strong>${escapeHtml((SUBMISSION_LABELS_HR as any)[k]||k)}</strong> · ${n}</span>`).join('');const shown=(sl.findings||[]).slice(0,50),rows=shown.map((f: any)=>`<div class="legal-problem"><strong>${f.paragraphIndex>0?`Odlomak ${f.paragraphIndex} · `:''}${escapeHtml((SUBMISSION_LABELS_HR as any)[f.kind]||f.kind)}</strong>${recipeUnlocked()?`${escapeHtml(f.message||'')}${f.excerpt?`<br><small>…${escapeHtml(f.excerpt)}…</small>`:''}`:''}</div>`).join(''),more=(sl.findings||[]).length>shown.length||sl.truncated?`<div class="legal-engine-note">Prikazano prvih ${shown.length} nalaza.</div>`:'';const gated=paywallGateActive(),listBody=gated?paywallLockHtml('Pojedinačni nalazi predaje s mjestom i uputom'):`<div class="legal-problem-list">${rows}</div>${more}`;el.innerHTML=`<section class="legal-engine"><div class="legal-engine-head"><div><h3>Česte greške pri predaji (informativno)</h3><p>Read-only savjeti: naslov s točkom, izravni citat bez stranice, gole poveznice u tekstu, nesklad autor-godina, nevaljan ISBN/DOI i slično. Ne ulaze u ocjenu.</p></div><span class="legal-engine-badge">${sl.summary.total} ${sl.summary.total===1?'nalaz':'nalaza'}</span></div><div class="legal-type-list">${chips}</div>${listBody}</section>`;if(gated)wireLockCtas()}
function renderRegisterLint(r: any){const el=$('#registerLintSummary'),rl=r.details?.registerLint;if(!el)return;if(!rl||!rl.summary){el.classList.add('hidden');el.innerHTML='';return}el.classList.remove('hidden');const chips=Object.entries(rl.summary.byKind||{}).sort((a: any,b: any)=>b[1]-a[1]).map(([k,n]: any)=>`<span class="legal-type-chip"><strong>${escapeHtml(REGISTER_KIND_LABELS[k]||k)}</strong> · ${n}</span>`).join('');const shown=(rl.findings||[]).slice(0,50),rows=shown.map((f: any)=>`<div class="legal-problem"><strong>Odlomak ${f.paragraphIndex+1} · ${escapeHtml(REGISTER_KIND_LABELS[f.kind]||f.kind)}</strong>${recipeUnlocked()?`${escapeHtml(f.suggestion)}${f.excerpt?`<br><small>…${escapeHtml(f.excerpt)}…</small>`:''}`:''}</div>`).join(''),more=(rl.findings||[]).length>shown.length||rl.truncated?`<div class="legal-engine-note">Prikazano prvih ${shown.length} nalaza${rl.truncated?' (popis je skraćen pri analizi)':''}.</div>`:'';const gated=paywallGateActive(),body=rl.summary.total?(gated?`<div class="legal-type-list">${chips}</div>${paywallLockHtml('Pojedinačni prijedlozi registra i jasnoće s mjestom u tekstu')}`:`<div class="legal-type-list">${chips}</div><div class="legal-problem-list">${rows}</div>${more}`):'<div class="legal-engine-note">Nema zapažanja o registru i jasnoći.</div>';el.innerHTML=`<section class="legal-engine"><div class="legal-engine-head"><div><h3>Registar i jasnoća (informativno)</h3><p>Read-only prijedlozi za akademski ton i čitljivost (duge rečenice, „od strane“, kolokvijalizmi, prvo lice). Forma izraza, ne sadržaj. Ne ulazi u ocjenu, ne prepisujemo tekst i ne ocjenjujemo argument.</p></div><span class="legal-engine-badge">${rl.summary.total} ${rl.summary.total===1?'nalaz':'nalaza'}</span></div>${body}</section>`;if(gated)wireLockCtas()}
// Gramatika i stil (informativno): savjetodavne provjere cestih hr pogresaka (grammar-hr.ts). Kao
// registerLint - read-only, ne ulazi u ocjenu, ne prepisuje tekst. BESPLATNO (akvizicija), bez paywalla.
function renderGrammarHr(r: any){const el=$('#grammarLintSummary'),gl=r.details?.grammarLint;if(!el)return;if(!gl||!gl.summary||!gl.summary.total){el.classList.add('hidden');el.innerHTML='';return}el.classList.remove('hidden');const chips=Object.entries(gl.summary.byKind||{}).sort((a: any,b: any)=>b[1]-a[1]).map(([k,n]: any)=>`<span class="legal-type-chip"><strong>${escapeHtml(GRAMMAR_KIND_LABELS[k]||k)}</strong> · ${n}</span>`).join('');const shown=(gl.findings||[]).slice(0,60),rows=shown.map((f: any)=>`<div class="legal-problem"><strong>Odlomak ${f.paragraphIndex+1} · ${escapeHtml(GRAMMAR_KIND_LABELS[f.kind]||f.kind)}</strong> ${escapeHtml(f.suggestion)}${f.excerpt?`<br><small>…${escapeHtml(f.excerpt)}…</small>`:''}</div>`).join(''),more=(gl.findings||[]).length>shown.length||gl.truncated?`<div class="legal-engine-note">Prikazano prvih ${shown.length} nalaza${gl.truncated?' (popis je skraćen pri analizi)':''}.</div>`:'';el.innerHTML=`<section class="legal-engine"><div class="legal-engine-head"><div><h3>Gramatika i stil (informativno)</h3><p>Savjetodavne provjere čestih hrvatskih pogrešaka (nijek „ne”, kondicional, ije/je, zarez ispred „ali”, „s obzirom”, „je li”, s/sa, nestandardni oblici, pleonazmi, administrativizmi i anglizmi). Potpuno lokalno, ne ulazi u ocjenu i ne prepisuje tekst; provjeri prijedloge jer neki mogu biti okvirni.</p></div><span class="legal-engine-badge">${gl.summary.total} ${gl.summary.total===1?'nalaz':'nalaza'}</span></div><div class="legal-type-list">${chips}</div><div class="legal-problem-list">${rows}</div>${more}</section>`}
function renderLegalCitationSummary(r: any){const el=$('#legalCitationSummary'),engine=r.details?.legalCitationEngine;if(!engine){el.classList.add('hidden');el.innerHTML='';return}el.classList.remove('hidden');const labels=LEGAL_SOURCE_LABELS;const chips=Object.entries(engine.typeCounts||{}).filter(([,n]: any)=>n>0).sort((a: any,b: any)=>b[1]-a[1]).map(([k,n]: any)=>`<span class="legal-type-chip"><strong>${escapeHtml(labels[k]||k)}</strong> · ${n}</span>`).join('');const _lcGated=paywallGateActive();const problems=_lcGated?((engine.problems||[]).length?paywallLockHtml(`${(engine.problems||[]).length} citatnih mjesta za ručni pregled s obrazloženjem`):''):(engine.problems||[]).slice(0,6).map((p: any)=>`<div class="legal-problem"><strong>Bilješka ${escapeHtml(p.note)}</strong>${recipeUnlocked()?escapeHtml(p.message):''}</div>`).join('');const coverage=Math.round((engine.coverage||0)*100);el.innerHTML=`<section class="legal-engine"><div class="legal-engine-head"><div><h3>Provjera pravnih citata</h3><p>Heuristički povezuje prva i ponovljena navođenja, propise, sudsku praksu i bibliografiju. Rezultat treba potvrditi u kontekstu rada.</p></div><span class="legal-engine-badge">${coverage}% klasificirano</span></div><div class="legal-engine-grid"><div class="legal-engine-card"><span>Fusnote</span><b>${fmt(engine.summary?.footnotes||0)}</b></div><div class="legal-engine-card"><span>op. cit. / Ibid. / id.</span><b>${fmt((engine.summary?.opCit||0)+(engine.summary?.ibid||0)+(engine.summary?.id||0))}</b></div><div class="legal-engine-card"><span>Pravni akti</span><b>${fmt(engine.summary?.legalActs||0)}</b></div><div class="legal-engine-card"><span>Sudske odluke</span><b>${fmt(engine.summary?.cases||0)}</b></div></div><div class="legal-type-list">${chips||'<span class="legal-type-chip">Nema klasificiranih izvora</span>'}</div>${problems?`<div class="legal-problem-list">${problems}</div>`:''}<div class="legal-engine-note">Povezivanje je konzervativno: nepoznat ili složen navod označava se za ručni pregled umjesto da se automatski proglasi pogrešnim.</div></section>`}
// Opt-in ONLINE provjera POSTOJANJA navedenih izvora (protiv izmisljenih/haluciniranih referenci).
// Analiza ostaje 100% lokalna; ovo je ZASEBAN, post-analiza, eksplicitni klik s vidljivom disclosure.
// Salje SAMO strukturiranu referencu (autor/naslov/DOI/godina) CrossRef-u; tijelo rada NIKAD. Besplatno,
// savjetodavno (ne ulazi u ocjenu). VERDICT_BADGE + verifyReferences dijeljeni s citat alatom. Nikad "izmisljeno".
let _existCheckRunning=false;
// Verdikti zadnje OPT-IN provjere postojanja, vezani uz konkretan rezultat. Zive SAMO ovdje (lokalno
// stanje UI-ja), nikad u result.details -> ne idu na mrezu (sanitizeAnalysisResult) ni u golden.
// Preview ih sidri na odlomke literature preko .p (collectExistenceFlags).
let _existenceVerdicts: { result: any; verdicts: Array<{ p: number; verdict: string }> } | null = null;
function renderReferencesExistence(r: any){const el=$('#referencesExistence');if(!el)return;if(_existenceVerdicts&&_existenceVerdicts.result!==r)_existenceVerdicts=null;const refs=(r.details?.references||[]).filter((x: any)=>x&&x.raw&&String(x.raw).trim());if(!refs.length){el.classList.add('hidden');el.innerHTML='';return}el.classList.remove('hidden');const list=refs.map((x: any,i: number)=>`<li class="legal-problem" data-exist="${i}"><span class="exist-badge" style="font-weight:700"></span> <small>${escapeHtml(String(x.raw).slice(0,180))}${String(x.raw).length>180?'…':''}</small></li>`).join('');el.innerHTML=`<section class="legal-engine"><div class="legal-engine-head"><div><h3>Postoje li navedeni izvori (online)</h3><p>Neobavezna provjera protiv baze CrossRef, protiv izmišljenih (haluciniranih) referenci. Šalje samo autore, naslove, DOI i godinu tvojih referenci; naslov rada i tijelo teksta se ne šalju. Ishod je okvirni: za domaće izvore (Hrčak, Dabar) CrossRef često nema zapis pa „nije pronađeno” ne znači da izvor ne postoji.</p></div><span class="legal-engine-badge">${refs.length} ${refs.length===1?'referenca':'referenci'}</span></div><div style="margin:10px 0"><button class="btn btn-secondary btn-sm" id="verifyExistence" type="button"${_existCheckRunning?' disabled':''}>Provjeri postoje li izvori (online)</button></div><div class="sr-only" id="existenceStatus" role="status" aria-live="polite"></div><ol class="legal-problem-list" id="existenceList">${list}</ol><div class="legal-engine-note">Provjera postojanja ne ulazi u ocjenu; služi kao znak za ručni pregled sumnjivih navoda.</div></section>`;const btn=$('#verifyExistence');if(btn)btn.onclick=()=>{void runExistenceCheck(refs,r)}}
async function runExistenceCheck(refs: any[],resultRef?: any){if(_existCheckRunning)return;if(!$('#verifyExistence'))return;const focusButton=$('#verifyExistence');const wasFocused=document.activeElement===focusButton;_existCheckRunning=true;const orig='Provjeri postoje li izvori (online)';const setBtn=(t: string,dis?: boolean)=>{const b=$('#verifyExistence');if(b){b.textContent=t;if(dis!==undefined)b.disabled=dis}};const announce=(m: string)=>{const s=$('#existenceStatus');if(s)s.textContent=m};setBtn('Provjeravam…',true);announce('Provjeravam postojanje izvora…');try{const [{parseReference},{verifyReferences}]=await Promise.all([import('../../citations/parse-reference'),import('../../citations/verify-existence')]);const inputs=refs.map((x: any)=>parseReference(x.raw,'auto').fields);const mailto=contactEmail()||undefined;const results=await verifyReferences(inputs,{mailto,onProgress:(done: number,total: number)=>setBtn(`Provjeravam… ${done}/${total}`)});if(resultRef&&currentResult()&&currentResult()!==resultRef)return;results.forEach((res: any,i: number)=>{const meta=(VERDICT_BADGE as any)[res.verdict]||VERDICT_BADGE.unchecked;const cell=document.querySelector(`#existenceList li[data-exist="${i}"] .exist-badge`) as any;if(cell){cell.style.color=meta.color;cell.innerHTML=existenceCellHtml(res,escapeHtml)}});_existenceVerdicts={result:resultRef||currentResult(),verdicts:refs.map((x: any,i: number)=>({p:Number(x&&x.p),verdict:String((results[i]&&results[i].verdict)||'unchecked')})).filter((v: any)=>Number.isInteger(v.p)&&v.p>=1)};announce(summarizeVerification(results));void trackEvent('references_existence_checked',existenceEventProps(results))}catch(e: any){announce('Provjera nije uspjela (mreža). Pokušaj ponovno.')}finally{_existCheckRunning=false;setBtn(orig,false);restoreVerificationFocus(focusButton,wasFocused)}}
/** Verdikti vrijede samo za rezultat nad kojim su dobiveni; za svaki drugi je `null`. */
function existenceVerdictsFor(r: any){return _existenceVerdicts&&_existenceVerdicts.result===r?_existenceVerdicts.verdicts:null}
// Brojke koje se ne slazu (uzorak, intervjui, razdoblje, udio, zbroj). Bez nalaza nema bloka.
function renderNumericConsistency(r: any){
  const anchor=$('#submissionLintSummary');if(!anchor)return;
  let el=$('#numericConsistencySummary');
  const items=(r.details?.numericConsistency?.conflicts||[]).map(describeNumericConflict).filter(Boolean);
  if(!items.length){if(el){el.classList.add('hidden');el.innerHTML=''}return}
  if(!el){el=document.createElement('div');el.id='numericConsistencySummary';anchor.after(el)}
  el.classList.remove('hidden');
  const rows=items.slice(0,20).map((t: any)=>`<div class="legal-problem"><strong>Odlomak ${t.paragraphIndexes.join(', ')} · ${escapeHtml(t.title)}</strong>${recipeUnlocked()?escapeHtml(t.message):''}</div>`).join('');
  const gated=paywallGateActive(),body=gated?paywallLockHtml('Pojedinačne brojke koje se ne slažu, s vrijednostima i mjestom'):`<div class="legal-problem-list">${rows}</div>`;
  el.innerHTML=`<section class="legal-engine"><div class="legal-engine-head"><div><h3>${NUMERIC_CONSISTENCY_TITLE}</h3><p>Uspoređujemo brojeve o istraživanju na različitim mjestima u radu. Razlika može biti opravdana, zato je provjerite. Ne ulazi u ocjenu.</p></div><span class="legal-engine-badge">${items.length} ${items.length===1?'nalaz':'nalaza'}</span></div>${body}</section>`;
  if(gated)wireLockCtas();
}
function renderFormattingPanels(r: any){renderTypoLint(r);renderSpellcheckHr(r);renderRegisterLint(r);renderGrammarHr(r);renderSubmissionLint(r);renderNumericConsistency(r)}
function renderCitationPanels(r: any){renderLegalCitationSummary(r);renderReferencesExistence(r)}
return { renderFormattingPanels, renderCitationPanels, existenceVerdictsFor };
}

import { headingCaseSuggestions } from '../repair/heading-case';
import { escapeHtml } from '../utils/helpers';

/* Sekcija "zahvati u tekst rada": stavke koje mijenjaju AUTOROV TEKST. Namjerno izvan "Popravi
   sve" i s dvije ravnopravne opcije, jer je odluka o sadrzaju korisnikova, ne nasa:
     1. "Primijeni" (kvacica, po zadanom ISKLJUCENA) -> stavka ide uz popravak,
     2. "Pokazi prijedlog" -> tocan popis sto bi se promijenilo, BEZ ijedne izmjene dokumenta.
   Prijedlog se racuna lokalno iz vec analizirane strukture, pa ne treba ni server ni upload. */
export function renderTextItemsSection(
 host: HTMLElement,
 r: { documentStructure?: { headings?: Array<{ level: number; text: string }> } },
 textItems: Array<{ ruleId: string; label: string; confirmationText?: string; params?: { levels?: number[] } }>,
 trackEvent: (name: string, detail: Record<string, unknown>) => unknown,
){
 if(!textItems.length)return;
 const box=document.createElement('div');box.className='lekta-repair-text';
 box.innerHTML=`<p><strong>Zahvati u tekst rada.</strong> Ovo mijenja sadržaj, ne samo oblikovanje, pa se ne radi automatski. Možeš ga primijeniti ili samo vidjeti prijedlog i odlučiti sam.</p>`;
 for(const it of textItems){
  const row=document.createElement('div');row.className='lekta-repair-text__row';row.dataset.ruleId=it.ruleId;
  row.innerHTML=`<label><input type="checkbox" data-text-apply value="${escapeHtml(it.ruleId)}"><span><strong>${escapeHtml(it.label)}</strong> ${escapeHtml(it.confirmationText||'')}</span></label><button type="button" class="btn btn-ghost btn-sm" data-text-preview>Pokaži prijedlog</button><div class="lekta-repair-text__preview" hidden></div>`;
  const prev=row.querySelector<HTMLElement>('.lekta-repair-text__preview')!;
  row.querySelector('[data-text-preview]')?.addEventListener('click',()=>{
   if(!prev.hidden){prev.hidden=true;return}
   const headings=(r.documentStructure?.headings||[]).map((h)=>({level:h.level,text:h.text}));
   const levels=(it.params?.levels||[]) as number[];
   const sug=headingCaseSuggestions(headings,levels);
   prev.innerHTML=sug.length
    ? `<p>Promijenilo bi se ${sug.length} ${sug.length===1?'naslov':'naslova'}:</p><ul>${sug.map((s)=>`<li><span class="muted">${escapeHtml(s.from)}</span> → <strong>${escapeHtml(s.to)}</strong></li>`).join('')}</ul>`
    : '<p>Nijedan naslov ne bi se promijenio: svi su već napisani velikim slovima.</p>';
   prev.hidden=false;
   void trackEvent('repair_text_preview',{ruleId:it.ruleId,changes:sug.length});
  });
  box.appendChild(row);
 }
 host.appendChild(box);
}

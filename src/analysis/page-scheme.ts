interface PageSection {
  paragraphIndex?:number|null;
  hasAnyPageField?:boolean;
  pageNumbering?:{format?:string;start?:number|null}|null;
}

// A restart in an appendix or a Roman title page must not satisfy the main text.
export function confirmedPageScheme(sections:PageSection[],intro:number|null) {
  if (!intro || intro<2) return false;
  const boundary=sections.findIndex(s=>s.paragraphIndex===intro-1);
  const main=sections[boundary+1];
  if (boundary<0 || !main?.hasAnyPageField || (main.paragraphIndex??0)<intro ||
      main.pageNumbering?.start!==1 || main.pageNumbering.format!=='decimal') return false;
  const numbered=sections.slice(0,boundary+1).filter(s=>s.hasAnyPageField);
  return numbered.length>0 && numbered.every(s=>/^(?:upper|lower)Roman$/.test(s.pageNumbering?.format??''));
}

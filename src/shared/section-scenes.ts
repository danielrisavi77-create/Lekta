// Sekcijske scene na /saznaj-vise/ (Kako radi / Sto ti lektor podcrta / Privatnost): klik samo
// postavlja data-atribut na kontejner i aria-pressed na gumbe; sav prikaz vodi CSS. Bez JS-a je
// vidljiva prva scena, pa je sve progresivno.
//
// Zivjelo je u `src/ui/korektorski.ts`, koji ucitava samo naslovnica, a markup scena postoji samo
// na /saznaj-vise/. Gumbi su zato na jedinoj stranici koja ih ima bili mrtvi.
function bindScenes(doc: Document, rootSel: string, btnSel: string, attr: string): void {
  const root = doc.querySelector<HTMLElement>(rootSel);
  if (!root) return;
  const btns = [...root.querySelectorAll<HTMLElement>(btnSel)];
  btns.forEach((btn) => {
    btn.addEventListener('click', () => {
      root.setAttribute(attr, btn.dataset.k || '0');
      btns.forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
    });
  });
}

export function bindSectionScenes(doc: Document = document): void {
  bindScenes(doc, '.ks-kako', '.ks-step', 'data-scene');
  bindScenes(doc, '.ks-doc-grid', '.ks-di', 'data-issue');
  bindScenes(doc, '.ks-priv', '.ks-priv-btn', 'data-mode');
}

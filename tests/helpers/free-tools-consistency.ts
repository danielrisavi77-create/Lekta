/**
 * Besplatni alati: dosljednost, kanon i istinite tvrdnje (revizija UX, C-01, C-02, C-03, C-09,
 * C-11, C-14, C-16, C-19, D-03). Vraca popis problema nad izvorom stranica (prazan je cisto), da
 * ga mutacije u `tests/gate-mutations-free-tools.test.ts` mogu izvrsiti nad pokvarenom kopijom.
 */
export type Reader = (rel: string) => string;

export const ALATI = ['citat.html', 'literatura.html', 'naslovnica.html', 'izjava.html', 'kartice.html'] as const;

function jsonLd(html: string, type: string): any {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  return blocks.find((b) => b['@type'] === type);
}

export function freeToolsProblems(read: Reader): string[] {
  const p: string[] = [];
  const css = read('src/shared/tool-page.css');
  const hub = read('alati.html');

  for (const page of ALATI) {
    const m = read(page).match(/<a class="backlink" href="([^"]*)">([^<]*)<\/a>/);
    if (!m || m[1] !== '/alati.html' || !m[2].includes('Svi alati')) p.push('C-01 backlink ' + page);
  }
  if (!hub.includes('<a class="backlink" href="/#top">&larr; Natrag na Lektu</a>')) p.push('C-01 hub backlink');

  const grid = hub.indexOf('class="tools-grid"');
  if (grid < 0 || grid > hub.indexOf('class="premium-tool-index"')) p.push('C-02 mreza alata nije prva');

  const cards = [...hub.matchAll(/<a class="tool-card" href="([^"]+)"/g)].map((m) => m[1]);
  const items = jsonLd(hub, 'CollectionPage').mainEntity.itemListElement.map((i: any) => i.url.split('/').pop());
  if (cards.length !== 5 || JSON.stringify(items) !== JSON.stringify(cards)) p.push('C-03 broj alata');
  if (hub.includes('05 lokalnih') || !hub.includes('Pet brzih alata')) p.push('C-03 tvrdnja o broju');
  if (hub.includes('Koji alat kada') || hub.includes('pick-list')) p.push('C-03 drugi popis alata');
  if ((hub.match(/Treba ti kad:/g) || []).length !== cards.length) p.push('C-03 Treba ti kad');
  const hubLead = hub.match(/<p class="lead">([^<]*)<\/p>/)?.[1] ?? '';
  if (!hubLead.includes('Crossref') || !hub.includes('Bez uploadanja dokumenta.')) p.push('C-03 Crossref iznimka u uvodu');

  if (!hub.includes('Automatska provjera je lokalna, u tvom pregledniku') || hub.includes('>Provjera je lokalna, u tvom pregledniku')) p.push('D-03 podnozje');

  const noteRule = css.match(/(^|\n)\.note\{([^}]*)\}/)?.[2] ?? '';
  if (!noteRule.includes('border-top:1px solid') || noteRule.includes('border-left')) p.push('C-09 .note u tool-page.css');
  for (const page of ['alati.html', ...ALATI]) {
    const html = read(page);
    if (/\.note\s*\{[^}]*border-left/.test(html) || /\.note[^{]*\{[^}]*border-left-color/.test(html)) p.push('C-09 lokalni border-left ' + page);
  }
  for (const page of ALATI) {
    const html = read(page);
    if (html.includes('<b>Napomena:</b>') || !html.includes('class="note-label">Napomena</b>')) p.push('C-09 oznaka napomene ' + page);
  }

  const tp = read('naslovnica.html');
  const tpLead = tp.match(/<p class="lead">([\s\S]*?)<\/p>/)?.[1] ?? '';
  if (/\d{2,}/.test(tpLead) || tpLead.includes('Prepoznaje službeni raspored') || !tpLead.includes('izveden iz službenih uputa ili javnih radova') || !tpLead.includes('id="tp-coverage-count"')) p.push('C-11 uvod naslovnice');
  if (!/new Set\(TITLE_PAGE_TEMPLATES\.map/.test(read('src/tools/naslovnica-page.ts'))) p.push('C-11 broj iz podataka');

  if (!/\.backlink\{[^}]*min-height:44px/.test(css)) p.push('C-14 backlink 44px');
  if (!css.includes('@media(max-width:640px){.hero .sibling a{display:inline-block;padding:12px 6px}}')) p.push('C-14 sibling mete');

  const ct = read('citat.html');
  const ctLead = ct.match(/<p class="lead">([^<]*)<\/p>/)?.[1] ?? '';
  if (ctLead.includes('Crossref') || (ctLead.match(/\./g) || []).length !== 1 || !/id="f-doi-note">[^<]*Crossref/.test(ct)) p.push('C-16 uvod i DOI napomena');
  if (!/\.field select\{[^}]*text-overflow:ellipsis/.test(css)) p.push('C-16 select elipsa');

  const kc = read('kartice.html');
  const faq = jsonLd(kc, 'FAQPage').mainEntity.find((q: any) => /rečenica/.test(q.name));
  if (!faq || !faq.name.includes('Koliko je točan broj rečenica') || !faq.acceptedAnswer.text.includes('procjena') || /^Da\./.test(faq.acceptedAnswer.text) || !kc.includes(faq.acceptedAnswer.text)) p.push('C-19 FAQ procjena');
  if (!kc.includes('prazan unos pokazuje 0')) p.push('C-19 prazan unos');
  return p;
}

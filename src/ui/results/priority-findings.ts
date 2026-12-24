import { anchorLabel, type FindingScope } from '../finding-view-model';
import type { VisualFindingModel } from './visual-result-model';
import { escapeHtml } from '../../utils/helpers';
import { razinaNalaza } from './finding-level';

function categoryLabel(category: string): string {
  return ({ formatting: 'Oblikovanje', structure: 'Struktura', citations: 'Citiranje', elements: 'Elementi', submission: 'Predaja', scope: 'Opseg' } as Record<string, string>)[category] ?? 'Provjera';
}
function scopeLabel(scope: FindingScope): string {
  if (scope.kind === 'anchor') return anchorLabel(scope).replace(/^./, (z) => z.toUpperCase()) + (scope.outside ? ', izvan prikaza dokumenta' : '');
  if (scope.kind === 'document') return 'Cijeli dokument';
  // `region` je izmedju sidra i neznanja: znamo PODRUCJE, ne odlomak. Veliko pocetno slovo jer je
  // ovo oznaka u kartici, a ne recenica.
  if (scope.kind === 'region') return scope.label.charAt(0).toUpperCase() + scope.label.slice(1);
  return scope.reason;
}
/**
 * Što napraviti. Dijeli je i stol Z34, da obje kartice daju istu uputu za isti nalaz.
 * `zahvat` zna samo stol: `odluka` traži potvrdu i ne dopisuje sadržaj, `izvan` nije u planu.
 */
export function recommendation(finding: VisualFindingModel, repairAvailable: boolean, zahvat: 'siguran' | 'odluka' | 'izvan' = 'siguran'): string {
  if (repairAvailable && finding.capabilities.repair) {
    if (zahvat === 'odluka') return 'Provjeri i dopuni ovaj dio sam. Lekta uz tvoju potvrdu može urediti samo oblik, ne i dopisati sadržaj.';
    if (zahvat === 'izvan') return 'Ispravi ovo u Wordu ili potraži zahvat pod „Prilagodi popravke”, pa ponovno provjeri dokument.';
    return 'Pokreni automatski popravak, zatim ponovno provjeri dokument.';
  }
  if (finding.capabilities.preview) return 'Otvori ozna\u010Deno mjesto i provjeri ga prema uputama.';
  return 'Provjeri ovaj dio rada prema uputama svog studija ili mentora.';
}
function findingAction(finding: VisualFindingModel, repairAvailable: boolean): { kind: string; label: string } {
  if (repairAvailable && finding.capabilities.repair) return { kind: 'repair', label: 'Popravi automatski' };
  if (finding.capabilities.preview) return { kind: 'preview', label: 'Otvori mjesto' };
  return { kind: 'advanced', label: 'Prika\u017Ei detalje' };
}
/** Redak "Gdje:" iz opsega nalaza (sidro je gumb prema pregledu). Dijeli ga i stol Z34. */
export function locationHtml(finding: VisualFindingModel): string {
  if (finding.scope.kind === 'anchor' && !finding.scope.outside) return '<button type="button" class="cockpit-finding__location" data-finding-jump>Gdje: ' + escapeHtml(scopeLabel(finding.scope)) + ' <span aria-hidden="true">&#8594;</span></button>';
  return '<p class="cockpit-finding__location">Gdje: ' + escapeHtml(scopeLabel(finding.scope)) + '</p>';
}
/** Odluka nad nalazom (rucna potvrda, zanemarivanje uz razlog, povratak). Dijeli je i stol Z34. */
export function decisionHtml(finding: VisualFindingModel): string {
  if (finding.status === 'open') return [
    '<button type="button" class="button button-quiet" data-finding-confirm>Ozna\u010Di kao provjereno</button>',
    '<button type="button" class="button button-quiet" data-finding-ignore>Zanemari uz razlog</button>',
    '<div class="cockpit-ignore-form" data-finding-ignore-form hidden><label>Za\u0161to zanemaruje\u0161 ovaj nalaz?<input type="text" maxlength="240" data-finding-ignore-reason></label>',
    '<button type="button" class="button button-secondary" data-finding-ignore-save>Spremi razlog</button><button type="button" class="button button-quiet" data-finding-ignore-cancel>Odustani</button></div>',
  ].join('');
  if (finding.status === 'confirmed') return '<button type="button" class="button button-quiet" data-finding-reopen>Poni\u0161ti ru\u010Dnu potvrdu</button>';
  return '<button type="button" class="button button-quiet" data-finding-reopen>Vrati u otvorene nalaze</button>';
}
/**
 * Verificiran citat pravila i poveznica izvora, samo kad je dokaz prihvacen (`acceptedEvidence`).
 * Dijeli ga i stol Z34: dvije izvedbe istog dokaza bi se s vremenom razisle.
 */
export function evidenceHtml(finding: VisualFindingModel): string {
  const evidence = finding.exactEvidence ? '<details class="cockpit-finding__evidence"><summary>Dokaz iz izvora</summary><p>' + escapeHtml(finding.exactEvidence.quote) + '</p><small>' + escapeHtml(finding.exactEvidence.title) + (finding.exactEvidence.pageLabel ? ', ' + finding.exactEvidence.pageLabel : finding.exactEvidence.page != null ? ', str. ' + finding.exactEvidence.page : '') + '</small></details>' : '';
  const source = finding.source?.exact && finding.exactEvidence ? '<a class="cockpit-finding__source" href="' + escapeHtml(finding.exactEvidence.url) + '" target="_blank" rel="noopener">Otvori izvor</a>' : '';
  return evidence + source;
}
/**
 * `ordinal` je REDOSLIJED U POPISU (1, 2, 3), ne `finding.priorityRank`. Rank je interna ljestvica
 * 0 do 4 pa je uz preskocene razine na ekranu ispisivao "02, 04, 04", sto se cita kao broj nalaza.
 */
export function priorityFindingHtml(finding: VisualFindingModel, repairAvailable: boolean, ordinal = 1, autoritativno = true): string {
  const action = findingAction(finding, repairAvailable);
  const measured = finding.measured ? '<div class="cockpit-finding__answer"><strong>Izmjereno</strong><p>' + escapeHtml(finding.measured) + '</p></div>' : '';
  const expected = finding.expected ? '<div class="cockpit-finding__answer"><strong>O\u010Dekivano</strong><p>' + escapeHtml(finding.expected) + '</p></div>' : '';
  return [
    '<article class="cockpit-finding cockpit-finding--', escapeHtml(finding.severity), ' cockpit-finding--', escapeHtml(finding.status), '" data-cockpit-finding data-cockpit-priority-card data-finding-id="', escapeHtml(finding.id), '">',
    '<div class="cockpit-finding__index">', String(ordinal).padStart(2, '0'), '</div><div class="cockpit-finding__body">',
    '<div class="cockpit-finding__meta"><span>', razinaNalaza(finding.severity, autoritativno).kratko, '</span><span>', categoryLabel(finding.category), '</span></div><h3>', escapeHtml(finding.title), '</h3>',
    '<div class="cockpit-finding__answer"><strong>Za\u0161to</strong><p>', escapeHtml(finding.explanation), '</p></div>',
    '<div class="cockpit-finding__answer"><strong>\u0160to napraviti</strong><p>', recommendation(finding, repairAvailable), '</p></div>',
    measured, expected, locationHtml(finding), evidenceHtml(finding),
    '<div class="cockpit-finding__actions"><button type="button" class="button button-secondary" data-finding-action="', action.kind, '" data-finding-id="', escapeHtml(finding.id), '">', action.label, '</button>',
    decisionHtml(finding), '</div></div></article>',
  ].join('');
}
export function priorityFindingsHtml(findings: readonly VisualFindingModel[], repairAvailable: boolean, autoritativno = true): string {
  if (!findings.length) return '<div class="cockpit-empty">Nema otvorenih nalaza za prikaz.</div>';
  // Kartice idu u VLASTITI omotac, ne izravno u sekciju: bez njega su one 2., 3. i 4. dijete
  // sekcije (prvo je naslov), pa nijedan `:nth-child(1..3)` selektor ne pogodi nista, a razmak
  // medju karticama nema na cemu zivjeti.
  return '<div class="cockpit-priority__list">'
    + findings.slice(0, 3).map((finding, index) => priorityFindingHtml(finding, repairAvailable, index + 1, autoritativno)).join('')
    + '</div>';
}

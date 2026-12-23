import type { VisualFindingModel } from './visual-result-model';
import { escapeHtml } from '../../utils/helpers';
import { razinaNalaza } from './finding-level';

/**
 * ZANEMARENI NALAZI. Stol i prioriteti ih s pravom izbacuju, ali nalaz koji netragom nestane cita se
 * kao rijesen. Popis cuva razlog i jedini je put natrag iz kokpita. Zatvoren je po zadanom: nije posao.
 */
export function ignoredFindingsHtml(nalazi: readonly VisualFindingModel[], autoritativno: boolean, otvoren: boolean): string {
  const z = nalazi.filter((f) => f.status === 'ignored');
  if (!z.length) return '';
  return `<details class="cockpit-ignored" data-cockpit-ignored${otvoren ? ' open' : ''}><summary>Zanemareni nalazi (${z.length})</summary>`
    + '<p>Zanemaren nalaz nije riješen. Ne ulazi u brojeve otvorenih nalaza, a njegov popravak nije unaprijed odabran.</p><ul>'
    + z.map((f) => `<li data-finding-id="${escapeHtml(f.id)}"><strong>${escapeHtml(f.title)}</strong>`
      + `<small>${escapeHtml(razinaNalaza(f.severity, autoritativno).natpis)}${f.ignoredReason ? ' · Razlog: ' + escapeHtml(f.ignoredReason) : ''}</small>`
      + '<button type="button" class="button button-quiet" data-finding-reopen>Vrati u otvorene nalaze</button></li>').join('')
    + '</ul></details>';
}

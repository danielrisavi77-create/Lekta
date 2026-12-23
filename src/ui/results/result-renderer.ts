/**
 * Koji prikaz rezultata vrijedi za dokument. Zaseban modul jer ga pita i ekran analize
 * (`progress-scan.ts`), koji zivi u pocetnom paketu rute `/rad/`; kokpit je u lijenom dijelu.
 */
type ResultsRenderer = 'cockpit' | 'legacy';

export function resultRendererFor(doc: Document): ResultsRenderer {
  const search = doc.defaultView?.location.search ?? '';
  const requested = new URLSearchParams(search).get('resultRenderer');
  if (requested === 'legacy') return 'legacy';
  const root = doc.documentElement.dataset.resultRenderer ?? doc.body?.dataset.resultRenderer;
  if (root === 'cockpit' || root === 'v1') return 'cockpit';
  return root === 'legacy' ? 'legacy' : 'cockpit';
}

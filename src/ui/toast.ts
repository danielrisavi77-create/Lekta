/**
 * Kratka poruka na dnu zaslona. TON odredjuje tocku (boju i oblik u page-app.css) i trajanje.
 *
 * Greska ide kao `role="alert"` ravno u omotac, a sve ostalo u `.toast-list` (`role="status"`).
 * Zive regije su tako susjedne, ne ugnijezdene, pa citac zaslona istu poruku ne cita dvaput.
 * Boja nije jedini znak: greska i upozorenje nose i rijec za citac zaslona.
 */
export type ToastTone = 'info' | 'ok' | 'warn' | 'error';

const TRAJANJE_MS = 3500;
/** Gresku treba stici procitati. */
const TRAJANJE_GRESKE_MS = 8000;
const OZNAKA: Partial<Record<ToastTone, string>> = { warn: 'Upozorenje', error: 'Greška' };

export function showToast(wrap: Element, doc: Document, message: unknown, tone: ToastTone = 'info'): HTMLElement {
  const node = doc.createElement('div');
  node.className = 'toast';
  node.dataset.tone = tone;
  const text = String(message);
  const word = OZNAKA[tone];
  if (word && !text.startsWith(word)) {
    const label = doc.createElement('span');
    label.className = 'sr-only';
    label.textContent = `${word}: `;
    node.append(label);
  }
  node.append(text);
  if (tone === 'error') {
    node.setAttribute('role', 'alert');
    wrap.append(node);
  } else {
    (wrap.querySelector('.toast-list') ?? wrap).append(node);
  }
  setTimeout(() => node.remove(), tone === 'error' ? TRAJANJE_GRESKE_MS : TRAJANJE_MS);
  return node;
}

/**
 * L2 (DAN-1628): cetiri Lektina mjesta koja zovu mrezu idu iskljucivo kroz registar prijenosa
 * (src/config/network.ts). Izravan `fetch(` ili `globalThis.fetch` u tim modulima zaobilazi ulaz preko kojeg
 * ugradbeni potrosac (Ductura) iskljucuje ili preusmjerava mrezu, pa bi on opet trebao zakrpu nad Lektom.
 * Tko u `src` mora uvesti network-browser otkriva tests/helpers/entry-discovery.ts.
 * Baseline i mutacije su u tests/l2-network-transport.test.ts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const NETWORK_MODULES: Record<string, string> = {
  'src/citations/verify-existence.ts': 'crossref-existence',
  'src/citations/bibliography-enrichment.ts': 'crossref-enrichment',
  'src/tools/tool-analytics.ts': 'tool-analytics',
};

/** Komentari se izbacuju prije pretrage, da napomena u komentaru ne obori gard. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

export function networkTransportProblems(sources: Record<string, string>): string[] {
  const out: string[] = [];
  for (const [path, kind] of Object.entries(NETWORK_MODULES)) {
    const text = sources[path];
    if (text === undefined) { out.push(`${path} ne postoji`); continue; }
    const c = code(text);
    if (/\bglobalThis\.fetch\b/.test(c)) out.push(`${path}: globalThis.fetch mimo registra prijenosa`);
    if (/(?<![\w.])fetch\s*\(/.test(c)) out.push(`${path}: izravan fetch( mimo registra prijenosa`);
    if (!c.includes(`getNetworkTransport('${kind}')`)) out.push(`${path}: ne cita prijenos '${kind}'`);
  }
  const enrichment = sources['src/citations/bibliography-enrichment.ts'] ?? '';
  if (!code(enrichment).includes("getNetworkTransport('domestic-corpus')")) out.push("src/citations/bibliography-enrichment.ts: ne cita prijenos 'domestic-corpus'");
  return out;
}

export function realNetworkSources(root: string = process.cwd()): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of Object.keys(NETWORK_MODULES)) out[p] = readFileSync(join(root, p), 'utf8').replace(/\r\n?/g, '\n');
  return out;
}

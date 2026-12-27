/**
 * Sto je krug procitao i kako je presudio, za javni artefakt: bez naziva i poveznica, a odbijene stranice bez adrese.
 *   node discovery/svijet-provjera/pregledano.mjs < stranice.jsonl > pregledano.jsonl
 */
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { otisak } from './usporedi.mjs';

const ODBIJENO = ['ne', 'necitljivo'];

export function zapis({ ustanova, url, vrsta, presuda }) {
  return { ustanova, ...(ODBIJENO.includes(presuda) || !presuda ? { otisak: otisak(url) } : { url }), vrsta, presuda };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  for await (const redak of createInterface({ input: process.stdin })) if (redak) process.stdout.write(`${JSON.stringify(zapis(JSON.parse(redak)))}\n`);
}

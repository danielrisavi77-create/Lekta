/** Radna dretva za tudje dokumente: citanje i svi regularni izrazi nad njima. Vidi `reader.mjs`. */
import { parentPort } from 'node:worker_threads';
import { pageKind } from './core.mjs';
import { mentionedYears, proposeDeadlines } from './extract.mjs';
import { readDocument, scannedDocument } from './read.mjs';

parentPort.on('message', async ({ id, input, kindYears, today, docYears, blokovi }) => {
  try {
    const doc = input.pages ? scannedDocument(input.pages) : await readDocument(input);
    if (!doc) { parentPort.postMessage({ id, value: null }); return; }
    const { blocks, tables, ...value } = doc;
    if (blokovi) value.blocks = blocks;
    if (kindYears) value.kind = pageKind(doc, input.url, kindYears);
    // docYears null: godina nije u nazivu, pa je daje pocetak teksta.
    if (today) value.found = proposeDeadlines(doc, { todayIso: today, docYears: docYears ?? mentionedYears(doc.text.slice(0, 600)) });
    parentPort.postMessage({ id, value });
  } catch { parentPort.postMessage({ id, value: null }); }
});

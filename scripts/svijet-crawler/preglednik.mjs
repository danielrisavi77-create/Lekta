#!/usr/bin/env node
/**
 * Pomocnik crawlera: red `{"id":1,"url":"..."}` na ulazu, red `{"id":1,"stranica":{...}|null}` na izlazu.
 * Crawler ga zove samo za stranicu koja bez JavaScripta nema poveznica; ritam, robots.txt i ocjena ostaju u crawleru.
 */
import { createInterface } from 'node:readline';
import { createPreglednik } from '../../discovery/svijet/preglednik.mjs';

const preglednik = createPreglednik({ istodobno: Number(process.argv[2]) || 6 });
const posao = async (red) => {
  const { id, url } = JSON.parse(red);
  process.stdout.write(`${JSON.stringify({ id, stranica: await preglednik.read(url) })}\n`);
};
for await (const red of createInterface({ input: process.stdin })) posao(red).catch((e) => process.stderr.write(`${e.message}\n`));
await preglednik.close();
process.exit(0);

/**
 * Citanje dokumenata u zasebnoj dretvi s rokom i granicom memorije: mala datoteka moze se raspakirati u
 * gigabajte ili zavrtjeti regularni izraz, a to ne smije srusiti ni zaustaviti cijeli krug.
 */
import { Worker } from 'node:worker_threads';

const TOO_HEAVY = 'dokument se ne može obraditi u zadanom vremenu ili memoriji';
const RECYCLE_AFTER = 200;

export function createReader({ timeoutMs = 20_000, maxGrowthMb = 700 } = {}) {
  let worker = null;
  let used = 0;
  let chain = Promise.resolve();
  let nextId = 0;
  const stop = () => { const old = worker; worker = null; return old?.terminate(); };

  const run = (job) => new Promise((resolve) => {
    if (used >= RECYCLE_AFTER) stop();
    if (!worker) {
      worker = new Worker(new URL('./reader-worker.mjs', import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 512 } });
      worker.unref();
      // Prekinuta dretva i dalje smije javiti gresku; bez stalnog slusatelja bi srusila proces.
      worker.on('error', () => {});
      used = 0;
    }
    used += 1;
    const current = worker;
    const id = nextId += 1;
    const base = process.memoryUsage.rss();
    let timer = null;
    let deadline = null;
    const finish = (outcome) => {
      clearInterval(timer);
      clearTimeout(deadline);
      // Samo vlastiti slusatelji: Worker ima i unutarnje, bez kojih vise ne bi primao poruke.
      current.off('message', answer).off('error', abort).off('exit', abort);
      resolve(outcome);
    };
    const abort = () => { stop(); finish({ value: null, reason: TOO_HEAVY }); };
    const answer = (m) => { if (m.id === id) finish({ value: m.value, reason: m.value ? null : 'sadržaj se ne može pročitati' }); };
    current.on('message', answer).on('error', abort).on('exit', abort);
    timer = setInterval(() => { if (process.memoryUsage.rss() - base > maxGrowthMb * 1024 * 1024) abort(); }, 50);
    deadline = setTimeout(abort, timeoutMs);
    current.postMessage({ id, ...job });
  });

  return {
    /** { value, reason }: `value` je null kad se dokument ne moze procitati, a `reason` kaze zasto. */
    read(job) { const next = chain.then(() => run(job)); chain = next.catch(() => {}); return next; },
    close: () => stop(),
  };
}

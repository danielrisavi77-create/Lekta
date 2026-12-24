// @vitest-environment node
/**
 * PODACI KOJE POCETNI GRAF `/rad/` CEKA NA VRHU MODULA IMAJU PRELOAD.
 *
 * Bez njega ih preglednik otkrije tek kad skine i pokrene cijeli `rad`, pa gumb kasni jos jedan krug
 * mreze (izmjereno 2026-12-22: oko 300 ms na 1,6 Mbit/s). Popis imena je rucni, pa ga gard usporeduje
 * sa svakim `await import(...)` na vrhu modula u stvarnom grafu.
 */
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AWAITED_CHUNKS, awaitedChunkPreloads } from '../src/build/awaited-chunks';
import { collectStaticGraph } from './helpers/module-graph';

const naVrhu = (izvor: string): string[] => Array.from(izvor.matchAll(/^(?:const|let)\b[^\n]*=\s*await import\('([^']+)'\)/gm), (m) => basename(m[1], '.json'));

describe('preload komada koje graf ceka', () => {
  it('popis je tocno skup await uvoza na vrhu modula u grafu ulaza rad', () => {
    const graf = [...collectStaticGraph(resolve(__dirname, '../src/routes/workspace/main.ts'))].filter((p) => p.endsWith('.ts'));
    const nadjeno = graf.flatMap((p) => naVrhu(readFileSync(p, 'utf8').replace(/\r\n?/g, '\n')));
    expect(nadjeno.sort()).toEqual([...AWAITED_CHUNKS].sort());
    // NEGATIVNA KONTROLA citaca: nov cekani uvoz se vidi, a uvoz unutar funkcije ne.
    expect(naVrhu("const { default: x } = await import('../data/novo.json');\nasync function f(){\n  const y = await import('./lijeno');\n}")).toEqual(['novo']);
  });

  it('prelaze se samo komadi iz grafa te stranice, a obican lijeni dio nikad', () => {
    const c = (name: string, extra = {}) => ({ type: 'chunk', name, code: '', ...extra });
    const bundle = {
      'rad.js': c('rad', { isEntry: true, imports: ['dijeljen.js'], dynamicImports: ['result-parts.js'] }),
      'dijeljen.js': c('dijeljen', { dynamicImports: ['advisory-map-1.js'] }),
      'index.js': c('index', { isEntry: true, imports: [] }),
      'advisory-map-1.js': c('advisory-map'), 'result-parts.js': c('result-parts'),
    };
    expect(awaitedChunkPreloads(bundle, 'rad.js')).toEqual(['advisory-map-1.js']);
    expect(awaitedChunkPreloads(bundle, 'index.js')).toEqual([]);
    expect(awaitedChunkPreloads(bundle, 'nema.js')).toEqual([]);
  });
});

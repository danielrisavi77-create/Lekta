// @vitest-environment node
/**
 * Mutacije gardova besplatnih alata (tests/helpers/free-tools-consistency.ts). Svaka mutacija
 * vraca IZVOR stranice ili stila u stanje prije popravka (u memoriji, nikad u repozitoriju) i
 * trazi tocno jedan problem.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { freeToolsProblems, type Reader } from './helpers/free-tools-consistency';

const base: Reader = (f) => readFileSync(path.join(process.cwd(), f), 'utf8').replace(/\r\n/g, '\n');

function mutiraj(file: string, from: string | RegExp, to: string): Reader {
  const src = base(file);
  const out = typeof from === 'string' ? src.replace(from, () => to) : src.replace(from, to);
  if (out === src) throw new Error('mutacija nije nasla izvor: ' + String(from) + ' u ' + file);
  return (f) => (f === file ? out : base(f));
}

describe('mutacije: besplatni alati', () => {
  it('baseline: izvor je cist', () => {
    expect(freeToolsProblems(base)).toEqual([]);
  });

  const CASES: [string, Reader, string[]][] = [
    ['C-01 backlink vodi na pocetnu', mutiraj('citat.html', '<a class="backlink" href="/alati.html">&larr; Svi alati</a>', '<a class="backlink" href="/#top">&larr; Natrag na Lektu</a>'), ['C-01 backlink citat.html']],
    ['C-02 mreza alata iza uvoda', mutiraj('alati.html', '<div class="tools-grid">', '<div class="premium-tool-index"></div><div class="tools-grid">'), ['C-02 mreza alata nije prva']],
    ['C-03 vraca se popis "Koji alat kada?"', mutiraj('alati.html', '<div class="tools-grid">', '<h2>Koji alat kada?</h2><div class="tools-grid">'), ['C-03 drugi popis alata']],
    ['C-03 Crossref iznimka izbrisana iz uvoda', mutiraj('alati.html', /(<p class="lead">[^<]*)Crossref/, '$1Servis'), ['C-03 Crossref iznimka u uvodu']],
    ['C-09 .note opet ima bocni akcent', mutiraj('src/shared/tool-page.css', /(\n\.note\{)/, '$1border-left:3px solid var(--red);'), ['C-09 .note u tool-page.css']],
    ['C-09 lokalni override u kartice.html', mutiraj('kartice.html', '</style>', '.card .note{border-left:3px solid var(--red)}</style>'), ['C-09 lokalni border-left kartice.html']],
    ['C-11 naslovnica opet tvrdi rucni broj', mutiraj('naslovnica.html', /(<p class="lead">)/, '$1Prepoznaje službeni raspored za 109 ustanova. '), ['C-11 uvod naslovnice']],
    ['C-14 backlink ispod 44 px', mutiraj('src/shared/tool-page.css', 'min-height:44px', 'min-height:20px'), ['C-14 backlink 44px']],
    ['C-16 select se opet reze', mutiraj('src/shared/tool-page.css', 'text-overflow:ellipsis', 'text-overflow:clip'), ['C-16 select elipsa']],
    ['C-19 prazan unos bez objasnjenja', mutiraj('kartice.html', 'prazan unos pokazuje 0', 'prazan unos je nevazan'), ['C-19 prazan unos']],
    ['D-03 podnozje opet bez "Automatska"', mutiraj('alati.html', 'Automatska provjera je lokalna', 'Provjera je lokalna'), ['D-03 podnozje']],
  ];

  it.each(CASES)('%s', (_naziv, reader, ocekivano) => {
    expect(freeToolsProblems(reader)).toEqual(ocekivano);
  });
});

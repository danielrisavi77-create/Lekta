/**
 * POVIJEST PREGLEDNIKA ZA RADNU POVRSINU: priprema (0), rezultat (1), plan popravka (2).
 *
 * Do 2026-12-22 je `/rad/` imao jedan zapis u povijesti, pa je "Natrag" iz rezultata ili plana
 * izbacivao na naslovnicu i rezultat je bio izgubljen.
 *
 * PRAVILO: JEDAN ZAPIS PO RAZINI. Ulaz u visu razinu dodaje zapis; povratak kroz sucelje ("Natrag
 * na nalaze", "Nova provjera") ide kroz `history.go`, ne kroz novi zapis, pa se zapisi ne gomilaju
 * i "Natrag" nikad ne prolazi isti ekran dvaput. Svaki zapis pamti polozaj nizih razina (`at`), jer
 * sidro na stranici doda zapis koji nije nas.
 *
 * USKLADJIVANJE, NE NAREDBE. `history.go` je asinkron, a prikaz se u medjuvremenu moze opet
 * promijeniti (prikaz izvjestaja popravljenog rada prodje kroz pripremu u rezultat). Zato `sync`
 * uvijek usporedi prikazanu razinu s razinom zapisa i, dok jedan skok traje, samo ceka.
 *
 * BEZ ZAMKE. Osvjezena stranica krece od pripreme, pa se odmah vraca na zapis pripreme i "Natrag"
 * iz nje izlazi iz prve. Zapis ciji sadrzaj vise ne postoji ne moze se prikazati, pa se takav skok
 * ponisti i korisnik ostaje gdje je bio.
 */
export type ViewLevel = 0 | 1 | 2;

export interface ViewHistoryHost {
  /** Moze li se razina prikazati sada (rezultat postoji i pripada odabranom dokumentu). */
  available(level: ViewLevel): boolean;
  /** Prikazi razinu; poziva se samo kad je `available`. */
  show(level: ViewLevel): void;
}

interface Entry { level: ViewLevel; n: number; at: number[] }

const KLJUC = 'lektaView';

function readEntry(state: unknown): Entry | null {
  const e = (state as Record<string, unknown> | null)?.[KLJUC] as Partial<Entry> | undefined;
  if (!e || ![0, 1, 2].includes(e.level as number) || !Number.isInteger(e.n) || !Array.isArray(e.at)) return null;
  return { level: e.level as ViewLevel, n: e.n as number, at: e.at.map(Number) };
}

export interface ViewHistory {
  /** Prikaz se promijenio (`null`: prijelazno stanje, analiza traje). */
  viewChanged(level: ViewLevel | null): void;
  /** Zamjenjuje adresu (zapis sesije) bez novog koraka; vrijedi i za ranije zapise kad se na njih vrati. */
  replaceUrl(url: string): void;
  dispose(): void;
}

export function createViewHistory(win: Window, host: ViewHistoryHost): ViewHistory {
  const { history, location } = win;
  let url = location.pathname + location.search + location.hash;
  let shown: ViewLevel | null = 0;
  let pending = false;
  let showing = false;
  let entry: Entry = readEntry(history.state) ?? { level: 0, n: 0, at: [0] };

  const withEntry = (e: Entry): Record<string, unknown> => ({ ...(history.state as object | null), [KLJUC]: e });
  const write = (): void => { history.replaceState(withEntry(entry), '', url); };
  const go = (delta: number): void => { if (delta) { pending = true; history.go(delta); } };

  function sync(): void {
    if (pending || showing || shown === null || shown === entry.level) return;
    if (shown > entry.level) {
      const n = entry.n + 1;
      const at = entry.at.slice(0, entry.level + 1);
      for (let i = at.length; i <= shown; i += 1) at.push(n);
      entry = { level: shown, n, at };
      history.pushState(withEntry(entry), '', url);
      return;
    }
    const cilj = entry.at[shown];
    if (cilj !== undefined) go(cilj - entry.n);
  }

  function onPop(event: PopStateEvent): void {
    const prije = entry;
    const e = readEntry(event.state);
    if (!e) {
      // Sidro na stranici: novi zapis istog prikaza, bez promjene ekrana. Adresa sesije ostaje, da
      // osvjezavanje ne izgubi dokument; poveznica s vlastitim podacima (`#session=`) se postuje.
      if (location.hash.includes('=')) url = location.pathname + location.search + location.hash;
      entry = { ...prije, n: prije.n + 1 };
      write();
      return;
    }
    entry = e;
    write(); // raniji zapis nosi adresu od prije zapisa sesije
    if (pending) { pending = false; sync(); return; }
    if (shown === null) { if (e.n > prije.n) go(prije.n - e.n); return; }
    if (e.level === shown) return;
    if (!host.available(e.level)) { go(prije.n - e.n); return; }
    // Skok kroz vise razina crta i medjurazinu; dok traje, promjene se samo biljeze.
    showing = true;
    try { host.show(e.level); } finally { showing = false; }
    sync();
  }

  write();
  win.addEventListener('popstate', onPop);
  sync();
  return {
    viewChanged(level) { shown = level; sync(); },
    replaceUrl(next) { url = next; history.replaceState(history.state, '', next); },
    dispose() { win.removeEventListener('popstate', onPop); },
  };
}

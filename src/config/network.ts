/**
 * L2 (DAN-1628): mrezni pozivi kao ulaz u API umjesto zakrpe.
 *
 * Lekta iz preglednika zove mrezu na cetiri mjesta (provjera postojanja reference i obogacivanje literature
 * preko Crossrefa, domaci korpus i analitika alata). Ovaj modul sam ne poznaje nijedan mrezni poziv: zadano je
 * ZATVORENO, za sve vrste, i one dodane kasnije (DAN-1660). Prijenos se bira ovim redom:
 *
 *   1. `setNetworkTransport(vrsta, prijenos | 'disabled')`: izricit izbor za vrstu;
 *   2. `setNetworkDefault(prijenos | 'disabled')`: potrosacevo zadano stanje za sve vrste;
 *   3. `registerPlatformNetwork(...)`: prijenos okoline, koji registriraju Lektini ulazi (network-browser.ts,
 *      preglednikov `fetch` u trenutku poziva);
 *   4. inace null.
 *
 * `null` kao vrijednost uklanja izbor na toj razini. Bez prijenosa svaki pozivatelj radi kao Lekta bez mreze
 * (provjera postojanja 'unchecked', obogacivanje prazan popis, analitika ne salje i ne pita za privolu).
 * Eksplicitni `fetchImpl` u opcijama pojedine funkcije i dalje ima prednost pred registrom.
 */

/** Mjesta u Lekti koja salju mrezni zahtjev, svako sa svojim prijenosom. */
export type NetworkTransportKind = 'crossref-existence' | 'crossref-enrichment' | 'domestic-corpus' | 'tool-analytics';

/** Prijenos u obliku `fetch`; pozivatelj cita samo ono sto mu treba (ok, status, json). */
export type NetworkTransport = (url: string, init?: RequestInit) => Promise<Response>;

const overrides = new Map<NetworkTransportKind, NetworkTransport | 'disabled'>();

let consumerDefault: NetworkTransport | 'disabled' | null = null;
let platformNetwork: (() => NetworkTransport | null) | null = null;

/** Postavi prijenos za vrstu; `'disabled'` iskljucuje mrezu, `null` vraca zadano stanje. */
export function setNetworkTransport(kind: NetworkTransportKind, transport: NetworkTransport | 'disabled' | null): void {
  if (transport === null) overrides.delete(kind);
  else overrides.set(kind, transport);
}

/** Zadano stanje za sve vrste bez vlastitog izbora; `'disabled'` ga zatvara i nakon Lektine registracije. */
export function setNetworkDefault(transport: NetworkTransport | 'disabled' | null): void {
  consumerDefault = transport;
}

/** Prijenos okoline (Lektini ulazi); nikad ne nadjacava `setNetworkTransport` ni `setNetworkDefault`. */
export function registerPlatformNetwork(resolve: () => NetworkTransport | null): void {
  platformNetwork = resolve;
}

/** Prijenos za vrstu ili null kad je mreza iskljucena ili ga nitko nije dao. */
export function getNetworkTransport(kind: NetworkTransportKind): NetworkTransport | null {
  const choice = overrides.get(kind) ?? consumerDefault;
  if (choice === 'disabled') return null;
  return choice ?? platformNetwork?.() ?? null;
}

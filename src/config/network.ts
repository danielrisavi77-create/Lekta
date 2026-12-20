/**
 * L2 (DAN-1628): mrezni pozivi kao ulaz u API umjesto zakrpe.
 *
 * Lekta iz preglednika zove mrezu na cetiri mjesta (provjera postojanja reference i obogacivanje literature
 * preko Crossrefa, domaci korpus i analitika alata). Ugradbeni potrosac (Ductura) ne smije ih zvati izravno:
 * prije je to radio zakrpom nad Lektinim izvorom (PRILAGODBE.patch). Ovaj registar to cini javnim ulazom:
 *
 *   - zadano (nista postavljeno): `globalThis.fetch` u trenutku poziva, tocno kao do sada u Lekti;
 *   - `setNetworkTransport(vrsta, prijenos)`: poziv ide kroz zadani prijenos (npr. Ductura API sloj);
 *   - `setNetworkTransport(vrsta, 'disabled')`: bez mreze; svaki pozivatelj tada radi kao Lekta bez mreze
 *     (provjera postojanja 'unchecked', obogacivanje prazan popis, analitika ne salje i ne pita za privolu);
 *   - `setNetworkTransport(vrsta, null)`: povratak na zadano.
 *
 * Eksplicitni `fetchImpl` u opcijama pojedine funkcije i dalje ima prednost pred registrom.
 */

/** Mjesta u Lekti koja salju mrezni zahtjev, svako sa svojim prijenosom. */
export type NetworkTransportKind = 'crossref-existence' | 'crossref-enrichment' | 'domestic-corpus' | 'tool-analytics';

/** Prijenos u obliku `fetch`; pozivatelj cita samo ono sto mu treba (ok, status, json). */
export type NetworkTransport = (url: string, init?: RequestInit) => Promise<Response>;

const overrides = new Map<NetworkTransportKind, NetworkTransport | 'disabled'>();

/** Postavi prijenos za vrstu; `'disabled'` iskljucuje mrezu, `null` vraca zadani `globalThis.fetch`. */
export function setNetworkTransport(kind: NetworkTransportKind, transport: NetworkTransport | 'disabled' | null): void {
  if (transport === null) overrides.delete(kind);
  else overrides.set(kind, transport);
}

/** Prijenos za vrstu ili null kad je mreza iskljucena ili `fetch` ne postoji u okolini. */
export function getNetworkTransport(kind: NetworkTransportKind): NetworkTransport | null {
  const override = overrides.get(kind);
  if (override === 'disabled') return null;
  if (override) return override;
  return typeof globalThis.fetch === 'function' ? globalThis.fetch : null;
}

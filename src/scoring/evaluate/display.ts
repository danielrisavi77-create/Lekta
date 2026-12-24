/**
 * Zapis izmjerenih vrijednosti za korisnika: hrvatski decimalni zarez, nazivi poravnanja i rubova.
 * Samo prikaz; usporedba i bodovanje rade nad sirovom vrijednoscu. Bez importa (Deno Edge).
 */

/** Decimalni zarez; `decimals` zadaje stalan broj decimala, inace broj ostaje kakav jest. */
export function hrNumber(value: unknown, decimals?: number): string {
  const n = Number(value);
  const text = decimals === undefined || !Number.isFinite(n) ? String(value) : n.toFixed(decimals);
  return text.replace('.', ',');
}

/** Vrijednosti `w:jc`; `default` je nasa oznaka za odlomak kojemu poravnanje nije nigdje zapisano. */
const ALIGNMENT: Record<string, string> = {
  both: 'obostrano',
  distribute: 'obostrano',
  left: 'lijevo',
  start: 'lijevo',
  right: 'desno',
  end: 'desno',
  center: 'centrirano',
  default: 'nije zadano (Word tada poravnava lijevo)',
};

export function alignmentLabel(value: unknown): string {
  return ALIGNMENT[String(value)] ?? String(value);
}

export const MARGIN_SIDE_LABEL = { top: 'gore', right: 'desno', bottom: 'dolje', left: 'lijevo' } as const;

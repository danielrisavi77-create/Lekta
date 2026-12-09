/**
 * Vrijedi li mentorova iznimka za dimenziju popravka.
 *
 * `composeAnalysisProfile` (src/profiles/compose-profile.ts) upisuje mentorove vrijednosti (font,
 * velicina, prored, margine) u slozeni profil, a odabir u sucelju nosi
 * `selection.mentorOverride === true` (src/ui/app.ts). Zaseban modul, da mutacija u
 * `tests/gate-mutations-repair-tipografija.test.ts` moze vratiti stari kvar bez kopiranja
 * cijelog `repair-items.ts`.
 */
export const MENTOR_OVERRIDE_CHECKS: ReadonlySet<string> = new Set(['font', 'font-size', 'line-spacing', 'margins']);

export function mentorOverrideApplies(checkId: string, profile: unknown): boolean {
  const selection = (profile as { selection?: { mentorOverride?: unknown } } | null | undefined)?.selection;
  return selection?.mentorOverride === true && MENTOR_OVERRIDE_CHECKS.has(checkId);
}

/**
 * Lektin prijenos okoline (DAN-1660): preglednikov `fetch` u trenutku poziva. Uvoze ga samo Lektini ulazi koji
 * zovu mrezu (stranice alata i paneli rezultata), PRIJE modula `tool-analytics` koji mrezu pita vec pri uvozu.
 * Ugradbeni potrosac ga ne uvozi pa mu je mreza zatvorena dok sam ne postavi prijenos.
 */
import { registerPlatformNetwork } from './network';

registerPlatformNetwork(() => (typeof globalThis.fetch === 'function' ? globalThis.fetch : null));

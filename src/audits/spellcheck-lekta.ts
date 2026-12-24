/**
 * Lektin ulaz za hrvatsku pravopisnu provjeru (DAN-1658): runner plus registracija Lektinog zadanog pogona
 * (hunspell-asm i vendorani rjecnik), koji se i dalje ucitava dinamicki tek na prvi poziv. Samo ovaj modul
 * povezuje runner s pogonom, pa ga ugradbeni potrosac koji zeli vlastiti ili nikakav pravopis ne uvozi.
 */
import { registerDefaultHrChecker } from './spellcheck-runner';

registerDefaultHrChecker(async () => (await import('./spellcheck-default-loader')).buildDefaultHrChecker());

export { runHrSpellcheck } from './spellcheck-runner';

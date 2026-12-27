// Jedinice izvan Hrvatske. Javne SEO stranice, pokrivenost i generator citata grade se nad hrvatskim
// katalogom i padaju na nepoznatoj jedinici, pa profile drugih zemalja izricito izostavljaju.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const catalog = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../data/catalog/svijet-catalog.json'), 'utf8'));
const worldUnits = new Set(catalog.flatMap((i) => i.units.map((u) => u.id)));

/** Profili domaceg kataloga; nepoznata jedinica ostaje, da je postojeci tvrdi gate i dalje uhvati. */
export const homeProfiles = (profiles) => profiles.filter((p) => !worldUnits.has(p.unitId));

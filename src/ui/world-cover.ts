/**
 * NASLOVNICA RADA IZVAN HRVATSKE: ustanova, fakultet, vrsta rada i predmet ili odsjek. Cisto, bez
 * DOM-a. `unit-detect.ts` (hrvatske naslovnice) se ne mijenja; ovo se pita tek kad on nije siguran.
 *
 * Nalaz trazi oboje: redak koji pocinje imenom ustanove i redak (ili nastavak istog retka) koji
 * pocinje imenom njezina fakulteta. Ime usred recenice je tema rada, a ne pripadnost. Bilo koje
 * hrvatsko sveuciliste na naslovnici ponistava nalaz.
 */
import type { WorldInstitution } from '../catalog/svijet-catalog';
import { toLatin } from '../utils/cyrillic';
import { detectWords, phraseAt } from './detect-words';
import type { DetectedContext } from './profile-detect';

/** Koliko redaka od pocetka jos moze biti naslovnica. */
const COVER_LINES = 40;
const COVER_END = /^(sadrzaj|sazetak|uvod|abstract|summary|rezime|apstrakt|kljucne rijeci|literatura|popis)\b/;
const NOT_AFFILIATION = /\b(mentor|komisij|povjerenstv|clan(ovi)?\b|predsjedni)/;
const CROATIAN = /\b(sveucilist|veleucilist)\w* (u |sjever)?(zagreb|split|rijec|osijek|zadr|zadar|pul|dubrovni|slavonsk|sjever|varazdin|karlov|sibenik|pozeg)/;

/** Rijeci retka; sveuciliste, univerzitet i university su ista rijec, a prijedlog ne razlikuje ime. */
const normal = (line: string): string[] => detectWords(line)
  .map((w) => (/^(sveucilist|univerzitet|university)/.test(w) ? 'univerzitet' : w))
  .filter((w) => w !== 'u' && w !== 'of');

interface Hit<T> { value: T; end: number }

/** Najduze ime koje pocinje na `at`; dva razlicita jednako duga imena nisu odluka. */
function longestAt<T>(words: string[], at: number, names: ReadonlyArray<{ value: T; words: string[] }>): Hit<T> | null {
  let best: Hit<T> | null = null;
  let tied = false;
  for (const n of names) {
    if (!phraseAt(words, n.words, at)) continue;
    const end = at + n.words.length;
    if (best && end === best.end && best.value !== n.value) tied = true;
    if (!best || end > best.end) { best = { value: n.value, end }; tied = false; }
  }
  return tied ? null : best;
}

export function worldWorkType(latin: string, marker: string | null): string | null {
  const t = detectWords(latin).join(' ');
  if (marker === 'doctoral' || marker === 'seminar') return marker;
  if (/\b(magist(ar|er)sk\w*|master)( \w+)? (rad|teza)/.test(t)) return 'graduate';
  // Zavrsni rad drugog ciklusa je magistarski, iako se zove isto kao zavrsni rad prvog.
  if (marker === 'final' && /\b(ii|drug\w+) ciklus/.test(t)) return 'graduate';
  return marker;
}

export function detectWorldCover(
  institutions: readonly WorldInstitution[],
  rawText: string,
  markerOf: (latin: string) => string | null,
): DetectedContext | null {
  const lines: string[] = [];
  for (const line of toLatin(rawText).split('\n')) {
    const flat = detectWords(line).join(' ');
    if (!flat) continue;
    if (COVER_END.test(flat) || lines.length === COVER_LINES) break;
    if (CROATIAN.test(flat)) return null;
    if (!NOT_AFFILIATION.test(flat)) lines.push(line);
  }
  const rows = lines.map(normal);

  const places = institutions.flatMap((i) => [i.name, ...(i.aliases ?? [])].map((n) => ({ value: i, words: normal(n) })));
  const found = rows.map((r) => longestAt(r, 0, places)).filter((h) => h !== null);
  const institution = found[0]?.value;
  if (!institution || found.some((h) => h.value !== institution)) return null;

  const names = institution.units.map((u) => ({ value: u, words: normal(u.name) }));
  const units = new Set(rows.flatMap((r) => {
    const own = longestAt(r, 0, places);
    return [longestAt(r, 0, names), own ? longestAt(r, own.end, names) : null].filter((h) => h !== null).map((h) => h.value);
  }));
  // Ustanova moze i sama biti jedinica ("Univerzitet u Sarajevu"); njezino ime ne kaze koji je fakultet.
  if (institution.units.length > 1) for (const u of units) if (places.some((p) => p.words.join() === normal(u.name).join())) units.delete(u);
  const unit = units.size === 1 ? [...units][0] : units.size === 0 && institution.units.length === 1 ? institution.units[0] : null;
  if (!unit) return null;

  const cover = lines.join('\n');
  return {
    institutionId: institution.id,
    institutionName: institution.name,
    unitId: unit.id,
    unitName: unit.name,
    program: null,
    workType: worldWorkType(cover, markerOf(cover)),
  };
}

/**
 * Odsjek ili predmet ciji naziv ili oznaka doslovno stoji na naslovnici. Dva razlicita pogotka ili
 * nijedan znace da se nista ne odabire: uze pravilo se nikad ne pogadja.
 */
export function detectDepartment(departments: ReadonlyArray<{ id: string; prepoznaj?: string[] }>, rawText: string): string | null {
  const rows = toLatin(rawText).split('\n').slice(0, COVER_LINES).map(detectWords)
    .filter((r) => !NOT_AFFILIATION.test(r.join(' ')));
  const hits = departments.filter((d) => (d.prepoznaj ?? []).some((name) => {
    const words = detectWords(name);
    return rows.some((r) => r.some((_, at) => phraseAt(r, words, at)));
  }));
  return hits.length === 1 ? hits[0].id : null;
}

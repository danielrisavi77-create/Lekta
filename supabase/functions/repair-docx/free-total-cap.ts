// supabase/functions/repair-docx/free-total-cap.ts
//
// UKUPNA dnevna granica besplatnog popravka (REPAIR_FREE_TOTAL_DAILY_CAP), jedna za sve korisnike u
// kliznom prozoru od 24 sata. Granice po korisniku i po IP-u ne omedjuju trosak vlasnika: novi anonimni
// racun je jedan poziv, a IP se mijenja. Vrijedi SAMO u FREE_MODE; placeni popravak ovo nikad ne cita.
//
// STO SE BROJI: svaki pokusaj koji je krenuo u skupi rad, tocno jednom:
//  - `report_generations` sa statusom 'free' ili 'repair_failed';
//  - svi redci u `repair_attempt_log`: u tijeku ili prekinuti ('pending'), 'no_change', 'integrity_failed'.
// Pokusaj je u jednoj ili drugoj tablici, jer upis u report_generations brise rezervaciju. Blokirani
// pokusaji se ne broje: 'rate_limited' se ne trazi, a rezervacija odbijenog zahtjeva se brise.
//
// REDOSLIJED CITANJA JE BITAN: prvo dnevnik, pa report_generations. Pokusaj izmedju dva citanja moze
// prijeci samo u tom smjeru, pa je u najgorem slucaju vidjen dvaput (stroze), a nikad propusten.
//
// ISTODOBNOST BEZ MIGRACIJE: pozivatelj prvo upise SVOJU rezervaciju, a tek onda broji. Od propustenih
// zahtjeva onaj koji je zadnji rezervirao vidi sve ostale, pa ih ne moze biti vise od granice, neovisno o
// broju instanci i slotova. Cijena: istodobni zahtjevi na samoj granici mogu odbiti jedan drugoga.
//
// Citanje je FAIL-CLOSED: greska ili nepoznat broj nije "ispod granice".
//
// deno-lint-ignore-file no-explicit-any

const DAY_MS = 24 * 3600 * 1000;

/** Statusi report_generations koji znace besplatan popravak u koji je ulozen rad. */
const FREE_COUNTED_STATUSES = ['free', 'repair_failed'];

export type FreeTotalStatus = 'ok' | 'over' | 'error';

/** Poziva se NAKON uspjesne rezervacije, pa broj ukljucuje i ovaj zahtjev. */
export async function freeTotalStatus(admin: any, cap: number, now: number = Date.now()): Promise<FreeTotalStatus> {
  const since = new Date(now - DAY_MS).toISOString();
  try {
    const attempts = await admin.from('repair_attempt_log')
      .select('id', { count: 'exact', head: true })
      .gt('created_at', since);
    const repairs = await admin.from('report_generations')
      .select('id', { count: 'exact', head: true })
      .in('status', FREE_COUNTED_STATUSES)
      .gt('created_at', since);
    if (attempts.error || repairs.error || typeof attempts.count !== 'number' || typeof repairs.count !== 'number') {
      console.error('[repair-docx] ukupna granica besplatnih popravaka necitljiva, odbijam', attempts.error?.message ?? repairs.error?.message ?? 'count null');
      return 'error';
    }
    if (attempts.count + repairs.count <= cap) return 'ok';
    // Jedini trag vlasniku; bez korisnika, IP-a i dokumenta.
    console.warn(`[repair-docx] UKUPNA DNEVNA GRANICA BESPLATNIH POPRAVAKA DOSEGNUTA (REPAIR_FREE_TOTAL_DAILY_CAP=${cap}), zahtjev odbijen`);
    return 'over';
  } catch (e) {
    console.error('[repair-docx] ukupna granica besplatnih popravaka necitljiva, odbijam', e);
    return 'error';
  }
}

export type FreePersonalStatus = 'ok' | 'free_user' | 'free_ip';

/**
 * Granice po korisniku i po IP-u, provjerene prije citanja tijela. Po korisniku NIJE dovoljno otkad su
 * anonimne prijave ukljucene (novi racun je jedan poziv), pa uz nju ide i granica po IP-u s visim pragom,
 * da legitimni dijeljeni izlaz (faks, dom, knjiznica) ne padne.
 *
 * FAIL-OPEN na gresci upita, namjerno: ovo je zastita od farmanja, a trosak i tada omedjuje ukupna
 * granica, koja je fail-closed. Broje se samo popravci ovog proizvoda: 'rate_limited' bi blokiranom
 * korisniku produzivao blokadu, a statusi izvjestaja pripadaju generate-reportu koji pise u istu tablicu.
 */
export async function freePersonalStatus(
  admin: any, userId: string, ipKey: string, caps: { user: number; ip: number }, now: number = Date.now(),
): Promise<FreePersonalStatus> {
  const since = new Date(now - DAY_MS).toISOString();
  const count = (column: string, value: string) => admin.from('report_generations')
    .select('id', { count: 'exact', head: true })
    .eq(column, value).in('status', FREE_COUNTED_STATUSES).gt('created_at', since);
  const [byUser, byIp] = await Promise.all([count('user_id', userId), count('ip_hash', ipKey)]);
  if ((byUser.count ?? 0) >= caps.user) return 'free_user';
  if ((byIp.count ?? 0) >= caps.ip) return 'free_ip';
  return 'ok';
}

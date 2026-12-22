/**
 * Gardovi Monetizacije V1 (M2 i M3), u obliku koji tests/gate-mutations.test.ts moze mutirati.
 *
 * Dva ponasajna garda nad cistim funkcijama (snapshot prava pri kupnji, izracun nadogradnje) i
 * jedan staticki nad izvorom dviju Edge funkcija (da se odluka stvarno koristi tamo gdje se naplacuje
 * i knjizi). Izvrseni handleri se mjere u tests/create-checkout-handler.test.ts i
 * tests/webhook-mor-handler.test.ts; ovo je jeftin sloj za mutacije.
 */
import type { buildEntitlementInsert } from '../../src/report/webhook';
import type { quoteUpgrade, readBoundSlotIntact, UpgradeSource, UpgradeTarget } from '../../src/report/upgrade';
import type { billableMismatch } from '../../src/report/billable-work-type';
import type { checkoutMismatch } from '../../src/report/checkout';
import type { entitlementRowFromDb, readAccessRows } from '../../src/report/entitlement-access';
import { decideReportAccess } from '../../src/report/slot-logic';
import type { ReferrerRewardDb, runReferrerRewardObligation } from '../../supabase/functions/process-bonus-outbox/referrer-reward';
import type { referrerRewardSettlement, tryGrantReferrerReward } from '../../supabase/functions/_shared/grant-referrer-reward';
import { argOf, fakeAdmin, writeOp, type FakeCall } from './fake-supabase';
import { seededProducts } from './product-seeds';
import { WORK_TYPE_ORDER, WORK_TYPE_TIERS } from '../../src/report/pricing';
import { isReportWorkType } from '../../src/report/work-types';
import { toReportWorkType } from '../../src/report/report-work-type';
import { profileToReportWorkType } from '../../src/report/work-type-estimate';
import { slotProductForWorkType } from '../../src/report/rulebook';
import workTypeScope from '../../data/work-type-scope.json';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { stripTypes } from './reference-parser-guard';

type BuildFn = typeof buildEntitlementInsert;
type QuoteFn = typeof quoteUpgrade;

/**
 * SNAPSHOT PRAVA PRI KUPNJI (MONETIZACIJA_V1.md odjeljak 13 i 29): entitlement nosi offer_code i
 * prava ponude kakva su bila u trenutku kupnje, kao KOPIJU, i stvarno naplaceni iznos.
 */
export function entitlementSnapshotProblems(build: BuildFn): string[] {
  const problems: string[] = [];
  const katalog = ['full_report', 'repair', 'repair_diff', 'recheck'];
  const row = build(
    { id: 'slot_diplomski', workType: 'diplomski', slotsTotal: 1, purchaseWindowDays: 90, slotWindowDays: 14, offerCode: 'repair_v1', capabilities: katalog },
    { userId: 'u1', orderId: 'pi_1', amountReceivedCents: 999 },
    'stripe',
    0,
  ) as unknown as Record<string, unknown>;
  if (row.offer_code !== 'repair_v1') problems.push('entitlement ne snapshotira offer_code pri kupnji');
  const caps = row.capabilities;
  if (!Array.isArray(caps) || caps.join(',') !== katalog.join(',')) {
    problems.push('entitlement ne snapshotira prava ponude pri kupnji');
  }
  // Promjena kataloga NAKON kupnje ne smije promijeniti kupljeno.
  katalog.push('buduce_pravo');
  if (Array.isArray(caps) && caps.includes('buduce_pravo')) {
    problems.push('snapshot prava dijeli niz s katalogom (promjena kataloga mijenja vec kupljeno pravo)');
  }
  if (row.slot_window_days !== 14) {
    problems.push('entitlement ne snapshotira prozor slota pri kupnji (prozor bi se citao iz zivog kataloga)');
  }
  if (row.paid_amount_cents !== 999) problems.push('entitlement ne biljezi stvarno naplaceni iznos (nadogradnja ga ne bi mogla priznati)');
  return problems;
}

const NOW = Date.UTC(2026, 8, 27);
const LATER = new Date(NOW + 30 * 86_400_000).toISOString();

function target(over: Partial<UpgradeTarget> = {}): UpgradeTarget {
  return { id: 'pass_diplomski', kind: 'pass', active: true, workType: 'diplomski', offerCode: 'final_pass_v1', priceEur: 19.99, ...over };
}

function source(over: Partial<UpgradeSource> = {}): UpgradeSource {
  return {
    id: 'ent-1', userId: 'u1', workType: 'diplomski', status: 'active', provider: 'stripe', slotsTotal: 1,
    offerCode: 'repair_v1', paidAmountCents: 999, purchaseExpiresAt: LATER, upgradeOrderId: null,
    slotsUsed: 1, boundSlotIntact: true, ...over,
  };
}

/**
 * IZRACUN NADOGRADNJE (odjeljak 14): razlika, nikad puna cijena ponovno; jednom; ista vrsta rada;
 * samo stvarno placeno; tudje pravo ne postoji.
 */
export function upgradeQuoteProblems(quote: QuoteFn): string[] {
  const problems: string[] = [];
  const ok = quote(target(), source(), 'u1', NOW);
  if (!ok.ok) {
    problems.push('valjana nadogradnja (diplomski 9,99 -> 19,99) je odbijena');
  } else {
    if (ok.amountCents === 1999) problems.push('nadogradnja naplacuje punu cijenu Final Passa (vec placeni Repair nije odbijen)');
    else if (ok.amountCents !== 1000) problems.push(`nadogradnja diplomski daje ${ok.amountCents} centi umjesto 1000`);
  }
  const spec = quote(target({ workType: 'specijalisticki', priceEur: 29.99 }), source({ workType: 'specijalisticki', paidAmountCents: 1699 }), 'u1', NOW);
  if (!spec.ok || spec.amountCents !== 1300) problems.push('nadogradnja specijalisticki nije 1300 centi');
  if (quote(target(), source({ upgradeOrderId: 'pi_prije' }), 'u1', NOW).ok) {
    problems.push('vec nadogradjeno pravo se moze nadograditi ponovno (nije jednom)');
  }
  if (quote(target({ workType: 'doktorski', priceEur: 39.99 }), source(), 'u1', NOW).ok) {
    problems.push('nadogradnja prelazi na drugu vrstu rada');
  }
  if (quote(target(), source({ provider: 'internal' }), 'u1', NOW).ok) {
    problems.push('interna nagrada (neplaceno) umanjuje cijenu nadogradnje');
  }
  if (quote(target(), source({ paidAmountCents: null }), 'u1', NOW).ok) {
    problems.push('nepoznat placeni iznos se pogadja umjesto da se nadogradnja odbije');
  }
  if (quote(target(), source(), 'u2', NOW).ok) problems.push('tudje pravo se moze nadograditi');
  // Rok potrosnje je rok VEZIVANJA: vrijedi za nevezan Repair, a vezanom nije granica (krug 4).
  if (quote(target(), source({ slotsUsed: 0, boundSlotIntact: undefined, purchaseExpiresAt: new Date(NOW - 1).toISOString() }), 'u1', NOW).ok) {
    problems.push('isteklo pravo se moze nadograditi (rok)');
  }
  // slot_diplomski kupljen dan 0 (kupovni prozor 90), vezan dan 85, slot ziv do dana 99; provjera dan 92.
  const vezanIzvanRoka = quote(target(), source({ slotsUsed: 1, boundSlotIntact: true, purchaseExpiresAt: new Date(NOW - 2 * 86_400_000).toISOString() }), 'u1', NOW);
  if (!vezanIzvanRoka.ok || vezanIzvanRoka.amountCents !== 1000) {
    problems.push('vezan Repair s netaknutim otiskom odbijen jer je istekao rok potrosnje (Repair kupac kaznjen, granica je anonimizacija)');
  }
  // Vezani rad mora biti prepoznatljiv (krug 3 i 4): anonimiziran otisak (purge_document_slots, 0016)
  // bi dao placen Final Pass koji ne prepoznaje nijednu verziju rada. Istek prozora nije granica.
  if (quote(target(), source({ boundSlotIntact: false }), 'u1', NOW).ok) {
    problems.push('pravo s anonimiziranim vezanim slotom se moze nadograditi (Final Pass bez upotrebljivog otiska)');
  }
  if (quote(target(), source({ boundSlotIntact: undefined }), 'u1', NOW).ok) {
    problems.push('neprocitano stanje vezanog slota se tumaci kao netaknut otisak (nije fail-closed)');
  }
  const nevezano = quote(target(), source({ slotsUsed: 0, boundSlotIntact: undefined }), 'u1', NOW);
  if (!nevezano.ok || nevezano.amountCents !== 1000) {
    problems.push('nevezan Repair (slots_used 0) se ne moze nadograditi');
  }
  return problems;
}

type BoundSlotReadFn = typeof readBoundSlotIntact;

/** Lazan klijent za readBoundSlotIntact: vraca zadane retke slota i biljezi filtre. */
function boundSlotDb(data: unknown) {
  const filtri: string[] = [];
  const q = {
    eq(c: string, _v: string) { filtri.push(`eq:${c}`); return q; },
    gt(c: string, _v: string) { filtri.push(`gt:${c}`); return q; },
    lt(c: string, _v: string) { filtri.push(`lt:${c}`); return q; },
    limit(_n: number) { return q; },
    // oxlint-disable-next-line unicorn/no-thenable
    then<A = Odgovor, B = never>(ok?: ((v: Odgovor) => A | PromiseLike<A>) | null, fail?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
      return Promise.resolve({ data, error: null }).then(ok, fail);
    },
  };
  return { db: { from: (_t: 'document_slots') => ({ select: (_c: string) => q }) }, filtri };
}

/**
 * KREDIT ZA POPRAVAK (krug 4, odjeljak 14: korisnik koji je prvo kupio Repair ne smije biti
 * kaznjen). Citanje vezanog slota za nadogradnju: slot_zavrsni istekao prije 5 dana, otisak
 * netaknut -> nadogradnja 12,99 - 5,99 prolazi; purgan otisak (0016) -> odbijeno. Granica je
 * anonimizacija, ne istek prozora.
 */
export async function boundSlotReadProblems(read: BoundSlotReadFn, quote: QuoteFn): Promise<string[]> {
  const problems: string[] = [];
  const otisak = { titleNorm: 'rad', authorNorm: 'autor', headings: ['uvod'], sectionCount: 1 };
  const istekao = new Date(NOW - 5 * 86_400_000).toISOString();
  const zavrsni = target({ id: 'pass_zavrsni', workType: 'zavrsni', priceEur: 12.99 });
  const repair = (intact: boolean) => source({ workType: 'zavrsni', paidAmountCents: 599, boundSlotIntact: intact });

  const ziv = boundSlotDb([{ id: 's1', fingerprint: otisak, slot_expires_at: istekao }]);
  const r1 = await read(ziv.db as never, 'ent-1');
  const q1 = quote(zavrsni, repair(r1.ok && r1.intact), 'u1', NOW);
  if (!q1.ok || q1.amountCents !== 700) {
    problems.push('slot istekao prije 5 dana s netaknutim otiskom odbija nadogradnju 12,99 - 5,99 (Repair kupac kaznjen)');
  }
  if (ziv.filtri.some((f) => f.includes('slot_expires_at'))) {
    problems.push('citanje vezanog slota za nadogradnju filtrira po isteku prozora (granica je anonimizacija)');
  }
  const purgan = boundSlotDb([{ id: 's1', fingerprint: { sectionCount: 1 }, slot_expires_at: new Date(NOW - 40 * 86_400_000).toISOString() }]);
  const r2 = await read(purgan.db as never, 'ent-1');
  if (!r2.ok || r2.intact || quote(zavrsni, repair(r2.ok && r2.intact), 'u1', NOW).ok) {
    problems.push('anonimiziran vezani slot (purge 0016) se moze nadograditi (Final Pass bez otiska)');
  }
  return problems;
}

/**
 * OZICENJE: odluka se stvarno koristi gdje se naplacuje (create-checkout) i gdje se knjizi
 * (webhook-mor), a webhook snapshot cita iz istog upita kao cijenu.
 */
export function upgradeWiringProblems(checkoutSrc: string, webhookSrc: string): string[] {
  const c = checkoutSrc.replace(/\r\n/g, '\n');
  const w = webhookSrc.replace(/\r\n/g, '\n');
  const problems: string[] = [];
  if (!/const quote = quoteUpgrade\(product, source, user\.id, nowMs\);/.test(c)) {
    problems.push('create-checkout ne racuna nadogradnju kroz quoteUpgrade za prijavljenog korisnika');
  }
  if (!/amountCents = quote\.amountCents;/.test(c)) {
    problems.push('create-checkout iznos nadogradnje ne uzima iz quoteUpgrade (klijentski ili puni iznos)');
  }
  if (!/\.eq\('id', upgradeFrom\)\s*\.eq\('user_id', user\.id\)/.test(c)) {
    problems.push('create-checkout cita pravo za nadogradnju bez filtra na prijavljenog korisnika');
  }
  if (/body\.(amount|amountCents|priceEur|alreadyPaid)/.test(c)) {
    problems.push('create-checkout cita iznos iz tijela zahtjeva');
  }
  if (!w.includes(".select('*, offer_codes(capabilities)')")) {
    problems.push('webhook ne cita prava ponude u istom upitu kao cijenu (snapshot ne bi odgovarao kupnji)');
  }
  if (!w.includes('buildEntitlementInsert({ ...product, ...snapshot }')) {
    problems.push('webhook ne upisuje snapshot prava uz entitlement');
  }
  if (!/chargedAmountVerdict\(ev, quote\.amountCents\)/.test(w)) {
    problems.push('webhook naplatu nadogradnje ne usporedjuje s razlikom iz quoteUpgrade');
  }
  if (!w.includes("admin.rpc('apply_entitlement_upgrade'")) {
    problems.push('webhook nadogradnju ne pretvara atomski (apply_entitlement_upgrade)');
  }
  const grana = w.indexOf('if (ev.upgradeFromEntitlementId) {');
  const puna = w.indexOf('const ocekivanoCenti = stripeAmountCents(');
  if (grana < 0 || puna < 0 || !(grana < puna)) {
    problems.push('uplata nadogradnje prolazi usporedbu s punom cijenom prije svoje grane');
  }
  return problems;
}

/**
 * F21 stavka 1, strana radnika (process-bonus-outbox): nagrada preporucitelju se izvrsava samo kroz
 * runReferrerRewardObligation, koja oznaku povrata cita PRIJE i POSLIJE dodjele, a zavrsni status
 * retka pise samo dok je redak jos `pending` (webhook ga je mozda otkazao). Izvrsen modul mjeri
 * tests/process-bonus-outbox.test.ts; ovo je jeftin staticki sloj za mutacije.
 */
export function bonusOutboxWorkerProblems(moduleSrc: string, indexSrc: string): string[] {
  const m = moduleSrc.replace(/\r\n/g, '\n');
  const i = indexSrc.replace(/\r\n/g, '\n');
  const problems: string[] = [];
  const fnStart = m.indexOf('export async function runReferrerRewardObligation(');
  const fnEnd = fnStart >= 0 ? m.indexOf('\n}\n', fnStart) : -1;
  const fn = fnStart >= 0 && fnEnd > fnStart ? m.slice(fnStart, fnEnd) : '';
  const grant = fn.indexOf('await grant(');
  const checks = [...fn.matchAll(/if \(await orderFullyRefunded\(admin, row\.order_id\)\)/g)].map((x) => x.index ?? -1);
  if (grant < 0 || !checks.some((c) => c < grant)) {
    problems.push('radnik izvrsava nagradu preporucitelju bez citanja oznake povrata prije dodjele');
  }
  if (grant < 0 || !checks.some((c) => c > grant) || !/pullReferralSignupReward\(admin, row\.order_id\)/.test(fn.slice(grant))) {
    problems.push('radnik nakon dodjele ne cita povrat ponovno i ne povlaci nagradu (povrat u prozoru ostaje isplacen)');
  }
  if (!/\.in\('outcome_detail', REFUND_MARKERS\)/.test(m)) {
    problems.push('radnik ne cita oznaku punog povrata iz REFUND_MARKERS');
  }
  if (/tryGrantReferrerReward\(admin/.test(i) || !i.includes('runReferrerRewardObligation(')) {
    problems.push('process-bonus-outbox dodjeljuje nagradu mimo runReferrerRewardObligation (bez provjere povrata)');
  }
  const done = i.indexOf("status: 'done'");
  if (done < 0 || !/\.eq\('status', 'pending'\)/.test(i.slice(done, i.indexOf(';', done)))) {
    problems.push('radnik oznacava obvezu izvrsenom i kad ju je povrat vec otkazao (done bez uvjeta pending)');
  }
  return problems;
}

/**
 * ODLUKA O PRISTUPU CITA SNAPSHOT (odjeljci 13 i 29, "promjena buduceg kataloga ne oduzima staro
 * pravo"). Mjeri se na mjestu koje pravo stvarno provodi: mapiranje retka iz baze u EntitlementRow i
 * odluka decideReportAccess nad njim, s kupljenim prozorom 180 i danasnjim katalogom 90.
 */
export function entitlementAccessProblems(fromDb: typeof entitlementRowFromDb, select: string): string[] {
  const problems: string[] = [];
  const now = '2026-09-27T12:00:00.000Z';
  const base = { id: 'ent-1', status: 'active', slots_used: 0, slots_total: 1, purchase_expires_at: '2027-09-27T12:00:00.000Z' };
  const kupljeno = fromDb({ ...base, work_type: 'diplomski', slot_window_days: 180, products: { slot_window_days: 90 } });
  if (!kupljeno || kupljeno.slotWindowDays !== 180) {
    problems.push('odluka o pristupu cita prozor iz zivog kataloga umjesto snapshota prava (promjena kataloga mijenja kupljeno)');
  } else {
    const fp = { titleNorm: 'rad', authorNorm: 'autor', headings: ['uvod'], sectionCount: 1 };
    const d = decideReportAccess({ now, workType: 'diplomski', fingerprint: fp, activeSlots: [], entitlements: [kupljeno], recentGenerationCount: 0 });
    const ocekivano = new Date(Date.parse(now) + 180 * 86_400_000).toISOString();
    if (d.decision !== 'new_slot' || d.newSlot.slotExpiresAt !== ocekivano) {
      problems.push('vezani slot ne dobiva kupljeni prozor (180 dana) nego drugi');
    }
  }
  const stari = fromDb({ ...base, work_type: 'diplomski', slot_window_days: null, products: { slot_window_days: 120 } });
  if (!stari || stari.slotWindowDays !== 120) {
    problems.push('stariji redak bez snapshota gubi prozor svog proizvoda');
  }
  const spec = fromDb({ ...base, work_type: 'specijalisticki', slot_window_days: 21, products: null });
  if (!spec || spec.workType !== 'specijalisticki') {
    problems.push('pravo za specijalisticki se ispusta ili prepisuje u drugu vrstu rada pri citanju');
  }
  if (!/(^|,\s*)slot_window_days\s*(,|$)/.test(select)) {
    problems.push('upit prava ne cita snapshot prozora (entitlements.slot_window_days)');
  }
  if (/(^|[\s,])products\(/.test(select) || !select.includes('products!product_id(')) {
    problems.push('ugradnja products nema eksplicitan hint veze (drugi FK prema products bi dao PGRST201)');
  }
  return problems;
}

/**
 * OZICENJE POTROSNJE PRAVA: generate-report i repair-docx prihvacaju svaku prodajnu vrstu rada
 * (specijalisticki iz 0207), citaju slotove i pravo ZAJEDNICKIM citanjem (readAccessRows, izvrsno
 * testirano u accessRowsProblems), i neuspjelo citanje NE tumace kao "nema prava" (to bi placenom
 * korisniku vratilo 402).
 */
export function entitlementConsumerProblems(sources: Record<string, string>): string[] {
  const problems: string[] = [];
  for (const [ime, raw] of Object.entries(sources)) {
    const src = raw.replace(/\r\n/g, '\n');
    if (/isReportWorkType\(/.test(src) || !/isBillableWorkType\((body|meta)\.workType\)/.test(src)) {
      problems.push(`${ime}: vrsta rada se provjerava klijentskim popisom (specijalisticki pravo nije moguce potrositi)`);
    }
    const citanje = src.indexOf('readAccessRows(admin as unknown as AccessDb, user.id, workType, now');
    if (citanje < 0 || src.includes(".from('entitlements')") || src.includes('.select(ENTITLEMENT_ACCESS_SELECT)')) {
      problems.push(`${ime}: pravo se ne cita zajednickim citanjem readAccessRows (snapshot prozora, provjera greske)`);
    }
    // Popravak ne priznaje nagradu bez uplate; izvrseno u helpers/repair-billing-handler.ts.
    if (ime === 'repair-docx' && !src.includes('workType, now, { excludeRewards: true })')) {
      problems.push(`${ime}: nagrada bez uplate otkljucava popravak`);
    }
    if (/products\(slot_window_days\)/.test(src)) {
      problems.push(`${ime}: ugradnja products(...) bez hinta veze`);
    }
    const err = citanje < 0 ? -1 : src.indexOf('if (!access.ok)', citanje);
    const odluka = citanje < 0 ? -1 : src.indexOf('decideReportAccess(', citanje);
    if (err < 0 || odluka < 0 || err > odluka) {
      problems.push(`${ime}: greska upita prava se guta prije odluke (PGRST201 postaje 402 za placenog korisnika)`);
    }
    if (!src.includes('entitlements: access.entitlements') || !src.includes('activeSlots: access.activeSlots')) {
      problems.push(`${ime}: odluka o pristupu ne dobiva slotove i prava iz zajednickog citanja`);
    }
  }
  return problems;
}

type ReadAccessFn = typeof readAccessRows;
type Odgovor = { data: unknown; error: unknown };

/** Lazan klijent za readAccessRows: svaka tablica vraca zadani odgovor, filtri se biljeze. */
function accessDb(odgovori: Record<'document_slots' | 'entitlements', Odgovor>) {
  const filtri: Record<string, Array<[string, string, string]>> = { document_slots: [], entitlements: [] };
  const db = {
    from(table: 'document_slots' | 'entitlements') {
      return {
        select(_columns: string) {
          const q = {
            eq(c: string, v: string) {
              filtri[table].push(['eq', c, v]);
              return q;
            },
            gt(c: string, v: string) {
              filtri[table].push(['gt', c, v]);
              return q;
            },
            // oxlint-disable-next-line unicorn/no-thenable
            then<A = Odgovor, B = never>(
              ok?: ((v: Odgovor) => A | PromiseLike<A>) | null,
              fail?: ((e: unknown) => B | PromiseLike<B>) | null,
            ): PromiseLike<A | B> {
              return Promise.resolve(odgovori[table]).then(ok, fail);
            },
          };
          return q;
        },
      };
    },
  };
  return { db, filtri };
}

/**
 * ZAJEDNICKO CITANJE PRISTUPA (readAccessRows), izvrseno: pad bilo kojeg upita je `ok: false`
 * (nikad prazan popis prava), upiti su suzeni na korisnika, vrstu rada, aktivan status i zivi slot,
 * a pravo nosi snapshot prozora.
 */
export async function accessRowsProblems(read: ReadAccessFn): Promise<string[]> {
  const problems: string[] = [];
  const now = '2026-09-27T12:00:00.000Z';
  const pravo = {
    id: 'ent-1', work_type: 'specijalisticki', status: 'active', slots_used: 0, slots_total: 1,
    purchase_expires_at: '2027-01-01T00:00:00.000Z', slot_window_days: 21, products: { slot_window_days: 90 },
  };
  const slot = {
    id: 'slot-1', entitlement_id: 'ent-1', work_type: 'specijalisticki', slot_expires_at: '2026-10-10T00:00:00.000Z',
    fingerprint: { titleNorm: 'rad', authorNorm: 'autor', headings: ['uvod'], sectionCount: 1 },
  };

  const dobro = accessDb({ document_slots: { data: [slot], error: null }, entitlements: { data: [pravo], error: null } });
  const ok = await read(dobro.db, 'u1', 'specijalisticki', now);
  if (!ok.ok) {
    problems.push('ispravno citanje pristupa vraca gresku');
  } else {
    if (ok.entitlements.length !== 1 || ok.entitlements[0].slotWindowDays !== 21) {
      problems.push('citanje pristupa gubi pravo ili njegov snapshot prozora');
    }
    if (ok.activeSlots.length !== 1 || ok.activeSlots[0].id !== 'slot-1') problems.push('citanje pristupa gubi aktivni slot');
  }
  const f = dobro.filtri;
  const ima = (t: string, op: string, c: string, v: string) => f[t].some(([o, cc, vv]) => o === op && cc === c && vv === v);
  if (!ima('entitlements', 'eq', 'user_id', 'u1') || !ima('document_slots', 'eq', 'user_id', 'u1')) {
    problems.push('citanje pristupa nije suzeno na korisnika (tudje pravo)');
  }
  if (!ima('entitlements', 'eq', 'work_type', 'specijalisticki') || !ima('document_slots', 'eq', 'work_type', 'specijalisticki')) {
    problems.push('citanje pristupa nije suzeno na vrstu rada');
  }
  if (!ima('entitlements', 'eq', 'status', 'active')) problems.push('citanje pristupa uzima i vraceno ili ponisteno pravo');
  if (!ima('document_slots', 'gt', 'slot_expires_at', now)) problems.push('citanje pristupa uzima istekao slot');

  const padPrava = await read(
    accessDb({ document_slots: { data: [slot], error: null }, entitlements: { data: null, error: { message: 'PGRST201' } } }).db,
    'u1', 'specijalisticki', now,
  );
  if (padPrava.ok) problems.push('pad upita prava se cita kao "nema prava" (placeni korisnik dobiva 402)');
  const padSlota = await read(
    accessDb({ document_slots: { data: null, error: { message: 'timeout' } }, entitlements: { data: [pravo], error: null } }).db,
    'u1', 'specijalisticki', now,
  );
  if (padSlota.ok) problems.push('pad upita slotova se cita kao "nema slota" (recheck bi potrosio novo pravo)');

  // KRUG 4, POVRAT NADOGRADNJE: nadogradnja je slot produljila na prozor Final Passa (dan 240),
  // puni povrat je pravo ugasio. Dan 60, isti rad: re-check NE smije biti besplatan. Dva oblika
  // odgovora: upit prava filtrira status (prazno) ili vrati i vraceni redak.
  const dan = (d: number) => new Date(Date.parse(now) + d * 86_400_000).toISOString();
  const produljen = { ...slot, slot_expires_at: dan(240) };
  const vraceno = { ...pravo, status: 'refunded', slots_used: 1 };
  for (const [opis, prava] of [['upit filtrira status', []], ['upit vrati vraceni redak', [vraceno]]] as const) {
    const r = await read(accessDb({ document_slots: { data: [produljen], error: null }, entitlements: { data: prava, error: null } }).db, 'u1', 'specijalisticki', dan(60));
    if (!r.ok) {
      problems.push(`povrat nadogradnje (${opis}): citanje pristupa vraca gresku`);
      continue;
    }
    const d = decideReportAccess({ now: dan(60), workType: 'specijalisticki', fingerprint: slot.fingerprint, activeSlots: r.activeSlots, entitlements: r.entitlements, recentGenerationCount: 0 });
    if (d.decision !== 'payment_required') {
      problems.push(`povrat nadogradnje (${opis}): dan 60 daje ${d.decision} umjesto 402 (vraceno pravo i dalje otvara vezani slot)`);
    }
  }
  // Regresijski par: isto, ali pravo aktivno (nije vraceno) -> besplatan re-check ostaje.
  const aktivno = await read(accessDb({ document_slots: { data: [produljen], error: null }, entitlements: { data: [{ ...pravo, slots_used: 1 }], error: null } }).db, 'u1', 'specijalisticki', dan(60));
  const dAktivno = aktivno.ok
    ? decideReportAccess({ now: dan(60), workType: 'specijalisticki', fingerprint: slot.fingerprint, activeSlots: aktivno.activeSlots, entitlements: aktivno.entitlements, recentGenerationCount: 0 })
    : null;
  if (dAktivno?.decision !== 'recheck') {
    problems.push('aktivno nadogradjeno pravo vise ne daje besplatan re-check vezanog slota (regresija)');
  }
  return problems;
}

/**
 * JEDAN STRANI KLJUC entitlements -> products kroz sve migracije. Drugi (npr.
 * upgraded_from_product_id references products) cini ugradnju products(...) dvosmislenom.
 * Parsira naredbe koje stvaraju ili mijenjaju entitlements i broji `references products`.
 */
export function entitlementProductFkCount(migrations: readonly { name: string; sql: string }[]): { count: number; where: string[] } {
  const where: string[] = [];
  let count = 0;
  for (const m of migrations) {
    const sql = m.sql.replace(/\r\n/g, '\n').replace(/--[^\n]*/g, '');
    for (const stmt of sql.split(';')) {
      if (!/\b(create\s+table(\s+if\s+not\s+exists)?|alter\s+table(\s+if\s+exists)?(\s+only)?)\s+(public\.)?entitlements\b/i.test(stmt)) continue;
      const n = [...stmt.matchAll(/references\s+(public\.)?products\s*\(/gi)].length;
      if (n > 0) { count += n; where.push(`${m.name} (${n})`); }
    }
  }
  return { count, where };
}

/**
 * BEZ FALLBACKA specijalisticki -> diplomski (odjeljak 18), na serverskoj strani: naslovnica
 * specijalistickog rada blokira kupnju (create-checkout) i potrosnju (repair-docx) svake nize vrste
 * rada i predlaze specijalisticki. Bez toga slot_specijalisticki (16,99) zaobilazi diplomski slot (9,99).
 */
export function specialistFallbackProblems(billable: typeof billableMismatch, checkout: typeof checkoutMismatch): string[] {
  const problems: string[] = [];
  // Namjerno pogresan prijedlog: pravilo specijalisticke naslovnice ne smije ovisiti o ubacenoj procjeni.
  const suggest = () => 'diplomski' as const;
  for (const nize of ['seminarski', 'zavrsni', 'diplomski'] as const) {
    const d = billable(nize, { words: 20_000, titleMarker: 'specialist' }, suggest);
    if (!d.block || d.suggestedWorkType !== 'specijalisticki') {
      problems.push(`repair-docx: specijalisticka naslovnica trosi ${nize} slot (fallback specijalisticki -> nize)`);
    }
  }
  if (billable('specijalisticki', { words: 20_000, titleMarker: 'specialist' }, suggest).block) {
    problems.push('specijalisticki rad na specijalistickom pravu je blokiran');
  }
  if (billable('doktorski', { words: 20_000, titleMarker: 'specialist' }, suggest).block) {
    problems.push('visa vrsta rada (doktorski) je blokirana za specijalisticku naslovnicu');
  }
  const kupnja = checkout('diplomski', { words: 20_000, titleMarker: 'specialist' }, false);
  if (!kupnja.block || kupnja.suggestedWorkType !== 'specijalisticki') {
    problems.push('create-checkout: specijalisticka naslovnica kupuje diplomski slot (fallback specijalisticki -> diplomski)');
  }
  if (checkout('diplomski', { words: 20_000, titleMarker: 'specialist' }, true).block) {
    problems.push('create-checkout: svjesna potvrda nize vrste vise ne prolazi');
  }
  if (checkout('specijalisticki', { words: 20_000, titleMarker: 'specialist' }, false).block) {
    problems.push('create-checkout: specijalisticki proizvod za specijalisticki rad je blokiran');
  }
  const specKupnja = checkout('specijalisticki', { words: 40_000, titleMarker: 'doctoral' }, false);
  if (!specKupnja.block || specKupnja.suggestedWorkType !== 'doktorski') {
    problems.push('create-checkout: doktorska naslovnica kupuje specijalisticki proizvod');
  }
  return problems;
}

/** Ulaz garda M3: klijentski cjenik i mapiranja kakva ih izvoze produkcijski moduli. */
interface SpecialistTierInput {
  order: readonly string[];
  tiers: Record<string, { workType: string; priceEur: number; windowDays: number } | undefined>;
  /** `toReportWorkType` iz src/report/report-work-type.ts (klijentsko mapiranje profila). */
  toReport: (workType: string) => string;
  /** `profileToReportWorkType` iz src/report/work-type-estimate.ts (procjena na serveru). */
  estimateMap: (workType: string) => string;
  /** `reportWorkTypeMap` i `billingTiers` iz data/work-type-scope.json. */
  scopeMap: Record<string, string>;
  scopeTiers: readonly string[];
  /** `slotProductForWorkType` iz src/report/rulebook.ts (proizvod za klijentski checkout). */
  slotProductFor: (workType: string) => string | null;
  /** Proizvodi kako ih siju migracije (tests/helpers/product-seeds). */
  seeds: readonly { row: Record<string, unknown> }[];
}

/** Tocne vrijednosti iz supabase/migrations/0207_monetizacija_v1.sql (slot_specijalisticki). */
const SPECIJALISTICKI_SLOT = { id: 'slot_specijalisticki', priceEur: 16.99, windowDays: 21 } as const;

/** Stvarni ulaz garda M3: produkcijski moduli, generirani scope i katalog iz migracija. */
export function specialistTierLiveInput(): SpecialistTierInput {
  return {
    order: WORK_TYPE_ORDER,
    tiers: WORK_TYPE_TIERS,
    toReport: toReportWorkType,
    estimateMap: profileToReportWorkType,
    scopeMap: workTypeScope.reportWorkTypeMap as Record<string, string>,
    scopeTiers: workTypeScope.billingTiers,
    slotProductFor: slotProductForWorkType,
    seeds: seededProducts(),
  };
}

/**
 * Izvrsi STVARNI izvor modula iz src/report, po zelji mutiran u memoriji, pa mutacija mijenja izvor,
 * a ne rezultat. Uvozi se zamjenjuju predanim `deps` (ime -> vrijednost); vraca izvezene vrijednosti.
 */
function loadReportModule(file: string, mutate: (src: string) => string, deps: Record<string, unknown> = {}): Record<string, unknown> {
  const original = readFileSync(resolve(process.cwd(), 'src', 'report', file), 'utf8').replace(/\r\n/g, '\n');
  const src = mutate(original);
  if (src === original) throw new Error(`mutacija nije promijenila src/report/${file}`);
  // Uvijek esbuild (strip null): isti put na Node 20 i 24. esbuild izvoze skuplja u zavrsni `export { ... };`.
  const js = stripTypes(src, null).replace(/^import [^;]*;$/gm, '');
  const lista = /^export \{([^}]*)\};?\s*$/m.exec(js);
  const exported = lista
    ? lista[1].split(',').map((x) => x.trim()).filter(Boolean)
    : [...js.matchAll(/^export (?:const|function) ([A-Za-z_]\w*)/gm)].map((m) => m[1]);
  const tijelo = lista ? js.replace(lista[0], '') : js;
  const body = `${tijelo.replace(/^export /gm, '')}\nreturn { ${exported.join(', ')} };`;
  return new Function(...Object.keys(deps), body)(...Object.values(deps)) as Record<string, unknown>;
}

/** Ulaz garda M3 u kojem je jedan produkcijski modul (pricing, report-work-type ili rulebook) mutiran. */
export function specialistTierMutatedInput(file: 'pricing.ts' | 'report-work-type.ts' | 'rulebook.ts', mutate: (src: string) => string): SpecialistTierInput {
  const ziv = specialistTierLiveInput();
  if (file === 'pricing.ts') {
    // pricing.ts ponovno izvozi isReportWorkType iz work-types.ts (L2); uvoz se zamjenjuje stvarnom funkcijom.
    const m = loadReportModule(file, mutate, { isReportWorkType });
    return { ...ziv, order: m.WORK_TYPE_ORDER as SpecialistTierInput['order'], tiers: m.WORK_TYPE_TIERS as SpecialistTierInput['tiers'] };
  }
  if (file === 'report-work-type.ts') {
    const m = loadReportModule(file, mutate, { isReportWorkType: (v: unknown) => typeof v === 'string' && v in WORK_TYPE_TIERS });
    return { ...ziv, toReport: m.toReportWorkType as SpecialistTierInput['toReport'] };
  }
  const m = loadReportModule(file, mutate);
  return { ...ziv, slotProductFor: m.slotProductForWorkType as SpecialistTierInput['slotProductFor'] };
}

/**
 * M3 (odluka vlasnika 2026-12-09): specijalisticki je zasebna NAPLACENA razina i u klijentu. Klijent i
 * baza moraju se slagati u cijeni i prozoru, svako mapiranje profila `specialist` vodi na
 * `specijalisticki` (nikad na diplomski), a checkout iz klijenta nalazi slot_specijalisticki.
 */
export function specialistTierProblems(input: SpecialistTierInput): string[] {
  const problems: string[] = [];
  const iDipl = input.order.indexOf('diplomski');
  const iSpec = input.order.indexOf('specijalisticki');
  const iDok = input.order.indexOf('doktorski');
  if (iSpec < 0) problems.push('klijentski izbornik (WORK_TYPE_ORDER) ne nudi specijalisticki');
  else if (!(iDipl < iSpec && iSpec < iDok)) problems.push('specijalisticki nije izmedju diplomskog i doktorskog u WORK_TYPE_ORDER');

  const tier = input.tiers.specijalisticki;
  const seed = input.seeds.find((s) => s.row.id === SPECIJALISTICKI_SLOT.id)?.row;
  if (!seed) problems.push(`${SPECIJALISTICKI_SLOT.id} nije sijan ni u jednoj migraciji`);
  if (!tier) {
    problems.push('WORK_TYPE_TIERS nema specijalisticki (nema cijene ni prozora u klijentu)');
  } else {
    if (tier.workType !== 'specijalisticki') problems.push(`WORK_TYPE_TIERS.specijalisticki.workType je ${tier.workType}`);
    if (tier.priceEur !== SPECIJALISTICKI_SLOT.priceEur) problems.push(`klijentska cijena specijalistickog ${tier.priceEur} nije ${SPECIJALISTICKI_SLOT.priceEur}`);
    if (tier.windowDays !== SPECIJALISTICKI_SLOT.windowDays) problems.push(`klijentski prozor specijalistickog ${tier.windowDays} nije ${SPECIJALISTICKI_SLOT.windowDays} dana`);
    if (seed && tier.priceEur !== seed.price_eur) problems.push(`klijentska cijena ${tier.priceEur} razlikuje se od baze ${String(seed.price_eur)}`);
    if (seed && tier.windowDays !== seed.slot_window_days) problems.push(`klijentski prozor ${tier.windowDays} razlikuje se od baze ${String(seed.slot_window_days)}`);
  }
  if (seed && seed.work_type !== 'specijalisticki') problems.push(`${SPECIJALISTICKI_SLOT.id} u bazi nosi work_type ${String(seed.work_type)}`);

  const kanali: [string, string][] = [
    ['toReportWorkType (klijent)', input.toReport('specialist')],
    ['profileToReportWorkType (procjena)', input.estimateMap('specialist')],
    ['data/work-type-scope.json reportWorkTypeMap', input.scopeMap.specialist],
  ];
  for (const [ime, v] of kanali) {
    if (v !== 'specijalisticki') problems.push(`${ime}: specialist -> ${String(v)} (fallback umjesto naplate specijalistickog)`);
  }
  if (!input.scopeTiers.includes('specijalisticki')) problems.push('data/work-type-scope.json billingTiers nema specijalisticki');
  if (input.slotProductFor('specijalisticki') !== SPECIJALISTICKI_SLOT.id) {
    problems.push('klijentski checkout nema proizvod za specijalisticki (slotProductForWorkType)');
  }
  return problems;
}

interface StripeSyncOpts {
  apply: boolean;
  live: boolean;
  from: string;
  fromExplicit: boolean;
  json: boolean;
}
type StripeSyncParse = (argv: string[]) => StripeSyncOpts;
type StripeSyncGuard = (opts: StripeSyncOpts, env: Record<string, string | undefined>) => string | null;

function throwsWith(fn: () => unknown, re: RegExp): boolean {
  try {
    fn();
    return false;
  } catch (e) {
    return re.test(e instanceof Error ? e.message : String(e));
  }
}

/**
 * ZASTITE scripts/stripe-sync-products.mjs (krug 4): zadano je dry-run bez mreze; `--apply` bez
 * STRIPE_SECRET_KEY, `sk_live_` bez `--live` i `--apply` bez eksplicitnog `--from` se odbijaju; a
 * `main` provjeru radi PRIJE citanja kataloga iz baze (mreza). Izvrseno nad parseArgs i applyGuard,
 * a redoslijed u `main` nad izvorom skripte. Behavior main-a mjeri tests/stripe-sync-products.test.ts.
 */
export function stripeSyncSafetyProblems(parse: StripeSyncParse, guard: StripeSyncGuard, scriptSrc: string): string[] {
  const problems: string[] = [];
  const test = ['sk', 'test', 'gard'].join('_');
  const live = ['sk', 'live', 'gard'].join('_');
  const zadano = parse([]);
  if (zadano.apply !== false) problems.push('stripe-sync: zadano nije dry-run (bez argumenata salje zahtjeve Stripeu)');
  try {
    if (guard(zadano, { STRIPE_SECRET_KEY: live }) !== null) problems.push('stripe-sync: dry-run trazi ili vraca kljuc');
  } catch {
    problems.push('stripe-sync: pokretanje bez argumenata prolazi zastite za --apply (nije dry-run)');
  }
  if (!throwsWith(() => guard(parse(['--apply', '--from=db']), {}), /STRIPE_SECRET_KEY/)) {
    problems.push('stripe-sync: --apply bez STRIPE_SECRET_KEY se ne odbija');
  }
  if (!throwsWith(() => guard(parse(['--apply', '--from=db']), { STRIPE_SECRET_KEY: live }), /--live/)) {
    problems.push('stripe-sync: sk_live_ kljuc prolazi bez --live');
  }
  if (!throwsWith(() => guard(parse(['--apply']), { STRIPE_SECRET_KEY: test }), /--from=db/)) {
    problems.push('stripe-sync: --apply bez eksplicitnog --from zrcali sjeme cijena iz migracija');
  }
  if (!throwsWith(() => guard(parse(['--apply', '--from=migrations']), { STRIPE_SECRET_KEY: test }), /--from=db/)) {
    problems.push('stripe-sync: --apply --from=migrations zrcali sjeme cijena iz migracija umjesto zivog kataloga');
  }
  try {
    if (guard(parse(['--apply', '--from=db', '--live']), { STRIPE_SECRET_KEY: live }) !== live) {
      problems.push('stripe-sync: ispravan --apply --from=db --live ne vraca kljuc');
    }
  } catch {
    problems.push('stripe-sync: ispravan --apply --from=db --live se odbija');
  }
  const src = scriptSrc.replace(/\r\n/g, '\n');
  const start = src.indexOf('export async function main(');
  const end = start >= 0 ? src.indexOf('\n}\n', start) : -1;
  const body = start >= 0 && end > start ? src.slice(start, end) : '';
  const g = body.indexOf('applyGuard(opts, env)');
  const net = body.search(/catalogFromDb\(|readStripeState\(|applyStripePlan\(/);
  if (!body.includes('parseArgs(argv)') || g < 0 || net < 0 || g > net) {
    problems.push('stripe-sync: main cita katalog ili Stripe prije provjere zastita (odbijen --apply ipak ide na mrezu)');
  }
  return problems;
}

/**
 * POVRAT KOJI DIRA NADOGRADNJU OSTAVLJA TRAJAN TRAG (nalaz pregleda kruga 3, odjeljak 29 "refund
 * zatvara entitlement i sve vezane posljedice"). Puni povrat izvorne Repair uplate nadogradjenog
 * prava gasi Final Pass, a uplata nadogradnje ostaje naplacena; povrat uplate nadogradnje ostavlja
 * placeni Repair bez prava. Oba slucaja moraju u inbox kao `needs_manual_review` uz biljesku, a ne
 * samo kao redak u logu koji istekne. Izvrseno se mjeri u tests/webhook-mor-handler.test.ts.
 */
export function upgradeRefundTraceProblems(webhookSrc: string): string[] {
  const w = webhookSrc.replace(/\r\n/g, '\n');
  const problems: string[] = [];
  if (!w.includes('rucniPregled = `refund_of_upgraded_entitlement: ')) {
    problems.push('povrat izvorne uplate nadogradjenog prava ne sastavlja biljesku za rucni pregled');
  }
  if (!w.includes('rucniPregled = `upgrade_refunded: ')) {
    problems.push('povrat uplate nadogradnje ne sastavlja biljesku za rucni pregled (placeni Repair bez prava samo u logu)');
  }
  // Krug 4 (nalaz pregleda): povrat SAMO uplate nadogradnje vraca pravo na zapamceni Repair
  // (revert_entitlement_upgrade), i u grani povrata i u grani uplate kad povrat stigne istodobno.
  // Gasenje u refunded smije biti samo pricuva za pravo bez zapamcenog stanja (no_snapshot).
  const poziv = "admin.rpc('revert_entitlement_upgrade', {";
  const granaPovrata = w.indexOf('  if (decision.kind === \'refund\') {');
  const krajPovrata = granaPovrata < 0 ? -1 : w.indexOf("console.error('webhook-mor refund_without_entitlement'", granaPovrata);
  const povrat = granaPovrata >= 0 && krajPovrata > granaPovrata ? w.slice(granaPovrata, krajPovrata) : '';
  const vracanjeUPovratu = povrat.indexOf(poziv);
  const gasenjeNadogradnje = povrat.indexOf(".eq('upgrade_order_id', ev.orderId)\n        .in('id', upgradeIds)");
  if (vracanjeUPovratu < 0 || (gasenjeNadogradnje >= 0 && gasenjeNadogradnje < vracanjeUPovratu)
    || !povrat.includes('if (upgradeIds.length > 0 && !nadogradnjaVracena) {')) {
    problems.push('povrat uplate nadogradnje gasi pravo umjesto da ga vrati na placeni Repair (odjeljak 14)');
  }
  const uplata = w.slice(Math.max(0, w.indexOf('async function bookUpgradePayment(')));
  const vracanjeUUplati = uplata.indexOf(poziv);
  const gasenjeUUplati = uplata.indexOf(".update({ status: 'refunded' })");
  if (vracanjeUUplati < 0 || gasenjeUUplati < 0 || gasenjeUUplati < vracanjeUUplati) {
    problems.push('istodobni povrat uplate nadogradnje gasi pretvoreno pravo umjesto da ga vrati na placeni Repair');
  }
  const pregled = w.indexOf("await settle('needs_manual_review', 'refunded', rucniPregled);");
  const obicno = w.indexOf("await settle('processed', 'refunded');");
  if (pregled < 0 || obicno < 0 || pregled > obicno || !w.slice(Math.max(0, pregled - 200), pregled).includes('if (rucniPregled !== null) {')) {
    problems.push('povrat koji dira nadogradnju zavrsava kao obican processed/refunded, bez trajnog traga u inboxu');
  }
  return problems;
}

/**
 * Codex pregled PR #217, M2: obveza `referrer_reward` cita ishod dodjele. Prolazan pad (`grant_failed`,
 * `error`) mora ostaviti obvezu za ponovni pokusaj (modul baca, radnik redak ostavlja `pending`), a
 * trajna odluka (prijevara po IP-u) zatvara obvezu kao `done` s razlogom i ne ponavlja se. Mjeri se
 * izvrsen modul nad laznom bazom bez povrata.
 */
export async function referrerRewardRetryProblems(run: typeof runReferrerRewardObligation): Promise<string[]> {
  const problems: string[] = [];
  const row = { id: 'ob-1', user_id: 'buyer-1', order_id: 'pi_1', payload: { workType: 'diplomski' } };
  const svijet = () => fakeAdmin((c) => (writeOp(c) === 'select' ? { data: [] } : undefined));
  const outboxPisanja = (calls: FakeCall[]) => calls.filter((c) => c.table === 'bonus_outbox' && writeOp(c) !== 'select');

  for (const reason of ['grant_failed', 'error']) {
    const db = svijet();
    let ishod = 'bacilo';
    try {
      ishod = await run(db.admin as unknown as ReferrerRewardDb, row, async () => ({ granted: false, reason }));
    } catch {
      // ocekivano: obveza ostaje pending za ponovni pokusaj
    }
    if (ishod !== 'bacilo' || outboxPisanja(db.calls).length > 0) {
      problems.push(`${reason}: obveza zavrsi kao ${ishod} umjesto ponovnog pokusaja (nagrada se vise ne pokusava)`);
    }
  }

  const db = svijet();
  let trajno = 'bacilo';
  try {
    trajno = await run(db.admin as unknown as ReferrerRewardDb, row, async () => ({ granted: false, reason: 'ip_match_fraud' }));
  } catch {
    // trajna odluka ne smije bacati
  }
  const zatvoreno = outboxPisanja(db.calls).find((c) => (argOf(c, 'update') as Record<string, unknown> | undefined)?.status === 'done');
  if (trajno !== 'declined' || !zatvoreno || (argOf(zatvoreno, 'update') as Record<string, unknown>).done_reason !== 'ip_match_fraud') {
    problems.push(`trajna odluka ip_match_fraud se ponavlja ili se zatvara bez razloga (${trajno})`);
  }
  return problems;
}

type ReferrerGrantModule = {
  tryGrantReferrerReward: typeof tryGrantReferrerReward;
  referrerRewardSettlement: typeof referrerRewardSettlement;
};

interface NagradniSvijet {
  anon?: boolean;
  signup?: Record<string, unknown> | null;
  ip?: Array<{ user_id: string; ip_hash: string }>;
  /** Retci signupa koje vidi upit brojanja mjesecnog stropa (filtri se primjenjuju nad njima). */
  mjesec?: Array<Record<string, unknown>>;
}

/**
 * Lazna baza za tryGrantReferrerReward: odgovor po tablici i operaciji, biljezi svako pisanje. `eq`
 * filtri se STVARNO primjenjuju na signup i na IP retke (Codex pregled delte, G-1), pa uklonjen filtar
 * statusa ili preporucitelja u produkcijskom upitu mijenja odgovor i obara gard.
 */
function nagradniSvijet(s: NagradniSvijet) {
  const pisanja: Array<{ tablica: string; op: string; vrijednost: unknown }> = [];
  const from = (tablica: string) => {
    let op = 'select';
    let brojanje = false;
    let vrijednost: unknown;
    const filtri: Array<(red: Record<string, unknown>) => boolean> = [];
    const prolazi = (red: Record<string, unknown>) => filtri.every((f) => f(red));
    const b: Record<string, unknown> = {};
    for (const m of ['not', 'is', 'maybeSingle', 'single']) b[m] = () => b;
    b.eq = (stupac: string, v: unknown) => {
      filtri.push((red) => red[stupac] === v);
      return b;
    };
    b.gte = (stupac: string, v: unknown) => {
      filtri.push((red) => typeof red[stupac] === 'string' && typeof v === 'string' && red[stupac] >= v);
      return b;
    };
    b.select = (_stupci: unknown, opcije?: { count?: string }) => {
      if (opcije?.count) brojanje = true;
      return b;
    };
    for (const m of ['insert', 'update']) {
      b[m] = (v: unknown) => {
        op = m;
        vrijednost = v;
        return b;
      };
    }
    const odgovor = (): { data: unknown; error: null; count: number | null } => {
      if (op !== 'select') pisanja.push({ tablica, op, vrijednost });
      if (tablica === 'referral_signups' && op === 'select') {
        if (brojanje) return { data: null, error: null, count: (s.mjesec ?? []).filter((red) => prolazi(red)).length };
        return { data: s.signup && prolazi(s.signup) ? s.signup : null, error: null, count: null };
      }
      if (tablica === 'report_generations') return { data: (s.ip ?? []).filter((red) => prolazi(red)), error: null, count: null };
      if (tablica === 'referral_signups') return { data: { id: 'signup-1' }, error: null, count: null };
      if (tablica === 'entitlements' && op === 'insert') return { data: { id: 'ent-nagrada' }, error: null, count: null };
      return { data: null, error: null, count: null };
    };
    // oxlint-disable-next-line unicorn/no-thenable
    b.then = (ok: (v: unknown) => unknown, fail?: (e: unknown) => unknown) => Promise.resolve(odgovor()).then(ok, fail);
    return b;
  };
  const admin = {
    from,
    auth: { admin: { getUserById: async () => ({ data: { user: { is_anonymous: s.anon === true } }, error: null }) } },
  };
  return { admin, nagrade: () => pisanja.filter((p) => p.tablica === 'entitlements' && p.op === 'insert') };
}

/**
 * Codex pregled PR #217 runda 2, M2b: zajednicka odluka o nagradi preporucitelju (jedina za webhook
 * i radnika) sama provodi svaki uvjet podobnosti koji vidi, a svako odbijanje zatvara obvezu trajno;
 * prolazan pad je ostavlja za ponovni pokusaj. Mjeri se IZVRSEN modul, pa mutacija teksta
 * produkcijskog izvora (tests/gate-mutations.test.ts) mora oboriti ovaj gard.
 */
/** Nagradjeni retci signupa za brojanje stropa; `rewarded_at` je svjez, pa prolazi prozor od 30 dana. */
function mjesecRetci(referrer: string, n: number, status = 'rewarded', rewardedAt = new Date().toISOString()): Array<Record<string, unknown>> {
  return Array.from({ length: n }, (_, i) => ({ id: `${referrer}-${status}-${i}`, referrer_user_id: referrer, status, rewarded_at: rewardedAt }));
}

export async function referrerRewardDecisionProblems(mod: ReferrerGrantModule): Promise<string[]> {
  const problems: string[] = [];
  const tudji = { id: 'signup-1', referrer_user_id: 'ref-1', referred_user_id: 'buyer-1', status: 'friend_rewarded', referred_ip_hash: 'h-kupac', converted_order_id: null };
  const slucajevi: Array<{ ime: string; svijet: NagradniSvijet; razlog: string }> = [
    { ime: 'anonimni kupac', svijet: { anon: true, signup: tudji }, razlog: 'ineligible_buyer' },
    { ime: 'kupac bez preporuke', svijet: { signup: null }, razlog: 'no_pending_referral' },
    { ime: 'signup vec nagradjen', svijet: { signup: { ...tudji, status: 'rewarded' } }, razlog: 'no_pending_referral' },
    { ime: 'samopreporuka', svijet: { signup: { ...tudji, referrer_user_id: 'buyer-1' } }, razlog: 'self_referral' },
    { ime: 'signup preuzeo drugi order', svijet: { signup: { ...tudji, converted_order_id: 'pi_drugi' } }, razlog: 'no_pending_referral' },
    { ime: 'IP preporucitelja se poklapa', svijet: { signup: tudji, ip: [{ user_id: 'ref-1', ip_hash: 'h-kupac' }] }, razlog: 'ip_match_fraud' },
    { ime: 'mjesecni strop', svijet: { signup: tudji, mjesec: mjesecRetci('ref-1', 10) }, razlog: 'monthly_cap_reached' },
  ];
  for (const s of slucajevi) {
    const w = nagradniSvijet(s.svijet);
    const r = await mod.tryGrantReferrerReward(w.admin as never, 'buyer-1', 'diplomski', 'pi_1');
    if (w.nagrade().length > 0 || r.granted !== false || r.reason !== s.razlog) {
      problems.push(`${s.ime}: dodjela ${JSON.stringify(r)}, upisa nagrade ${w.nagrade().length} (ocekivano ${s.razlog} bez upisa)`);
    }
    if (!mod.referrerRewardSettlement({ granted: false, reason: s.razlog }).settled) {
      problems.push(`${s.ime}: odbijanje ${s.razlog} ne zatvara obvezu trajno (ponavlja se)`);
    }
  }
  const w = nagradniSvijet({ signup: tudji });
  const r = await mod.tryGrantReferrerReward(w.admin as never, 'buyer-1', 'diplomski', 'pi_1');
  if (r.granted !== true || w.nagrade().length !== 1 || (w.nagrade()[0].vrijednost as Record<string, unknown>).user_id !== 'ref-1') {
    problems.push(`podoban kupac ne nagradjuje preporucitelja (${JSON.stringify(r)})`);
  }
  // Brojanje stropa mora citati samo nagradjene retke OVOG preporucitelja unutar prozora: 9 njegovih
  // nagradjenih je ispod stropa, a tudji nagradjeni, njegovi nenagradjeni i njegovi stari retci ne smiju se zbrajati.
  const ispod = nagradniSvijet({
    signup: tudji,
    mjesec: [
      ...mjesecRetci('ref-1', 9),
      ...mjesecRetci('netko-treci', 5),
      ...mjesecRetci('ref-1', 5, 'converted'),
      ...mjesecRetci('ref-1', 5, 'rewarded', new Date(Date.now() - 60 * 86_400_000).toISOString()),
    ],
  });
  const rIspod = await mod.tryGrantReferrerReward(ispod.admin as never, 'buyer-1', 'diplomski', 'pi_1');
  if (rIspod.granted !== true || ispod.nagrade().length !== 1) {
    problems.push(`brojanje stropa: zbraja tudje, nenagradjene ili stare retke (${JSON.stringify(rIspod)})`);
  }
  // Isti IP hash kod TRECE osobe nije prijevara preporucitelja: provjera mora citati samo njegove retke.
  const treci = nagradniSvijet({ signup: tudji, ip: [{ user_id: 'netko-treci', ip_hash: 'h-kupac' }] });
  const rTreci = await mod.tryGrantReferrerReward(treci.admin as never, 'buyer-1', 'diplomski', 'pi_1');
  if (rTreci.granted !== true || treci.nagrade().length !== 1) {
    problems.push(`IP trece osobe: blokira nagradu preporucitelju (${JSON.stringify(rTreci)})`);
  }
  for (const prolazno of [{ granted: false, reason: 'grant_failed' }, { granted: false, reason: 'error' }, undefined]) {
    if (mod.referrerRewardSettlement(prolazno).settled) problems.push(`prolazan ishod ${JSON.stringify(prolazno)} zatvara obvezu (nagrada se vise ne pokusava)`);
  }
  return problems;
}

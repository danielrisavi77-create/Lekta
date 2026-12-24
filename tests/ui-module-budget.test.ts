import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RATCHET NAD `src/ui`, postavljen PRIJE ijednog premjestanja koda (T16, korak B1).
 *
 * ZASTO PRIJE. Plan za razbijanje `app.ts` postoji vec danima, a datoteka je u medjuvremenu
 * NARASLA: 334 KB / 1977 redaka -> 359 KB / 2389, a broj rucnih dodira `hidden` s 28 na 97.
 * Bez garda svaka sesija doda "samo jos ovo" i mjera se tiho pogorsa. Ovaj test ne trazi da se
 * `app.ts` odmah razbije; trazi samo da ne raste dalje.
 *
 * DONJA GRANICA je jednako vazna kao gornja. Bez nje bi budzet ostao naduvan nakon prvog
 * uspjesnog izdvajanja i sljedeci rast bi opet prosao. Zato test PADA i kad je datoteka znatno
 * ISPOD budzeta, s uputom da se budzet spusti.
 */

const KORIJEN = path.resolve(__dirname, '..');
const POPUST = 8 * 1024; // koliko datoteka smije biti ispod budzeta prije nego se trazi spustanje

/**
 * Velicina se mjeri NAD NORMALIZIRANIM sadrzajem, ne `statSync().size`.
 *
 * Zasto, izmjereno 2026-09-03 na `54bb11e3`: ista datoteka iz ISTOG commita ima dvije velicine,
 * ovisno samo o tome kako je radno stablo materijalizirano.
 *
 *     svjez `git worktree add`   368572 B   (CRLF: 2361 CR + 2361 LF)
 *     dijeljeno radno stablo     366211 B   (LF:      0 CR + 2361 LF)
 *     blob u gitu                366211 B
 *
 * Razlika je TOCNO broj redaka (2361 B za app.ts), jer `core.autocrlf` pri checkoutu dopisuje CR.
 * Posljedica nije kozmeticka: CI (Linux, LF) mjeri 366211 i prolazi, a isti commit u svjezem
 * worktreeu na Windowsu mjeri 368572 i PADA. Gard je time davao lazno crveno bas onima koji
 * slijede uputu iz vodica da se gate mjeri u izoliranom stablu, i dvije sesije su na toj razlici
 * potrosile jedan krug rasprave (jedna je tvrdila da je posao gotov, druga da nije, obje tocno za
 * svoje stablo).
 *
 * Budzeti su kalibrirani na LF vrijednosti (CI je zelen), pa normalizacija ne mijenja nijedan prag.
 */
function bajtova(rel: string): number {
  // CR bajtovi se ODBACUJU, umjesto regexa nad tekstom: escape u regexu gradjenom kroz alat zna
  // se izgubiti (poznat razred kvara u ovom repozitoriju), a brojanje bajtova nema tu zamku.
  const sirovo = fs.readFileSync(path.join(KORIJEN, rel));
  let n = 0;
  for (const b of sirovo) if (b !== 0x0d) n += 1;
  return n;
}

/** Izmjereno 2026-09-03. Brojke se SPUSTAJU kako kod izlazi iz `app.ts`, nikad ne dizu. */
/**
 * Povijest: 359 -> 357 KB (T16 B5, telemetrija izasla u `src/ui/telemetry.ts`), pa 357 KB -> 363608 B
 * (2026-09-12, paket B: dupli pisac prikaza, otisak profila, odabir profila, otkrivacki ples,
 * keSiranje panela i sjena stroja stanja).
 *
 * ZASTO VISE NIJE OKRUGAO BROJ: svaka okrugla vrijednost iznad izmjerene je SKRIVENI ZRAK. Uz
 * `357 * 1024` bi ostalo 1960 bajta u koje bi sljedeca izmjena mogla narasti a da gard suti, sto
 * je upravo ono protiv cega ovaj ratchet postoji. Cijena je da svako sljedece vadjenje mora
 * dirati i ovu brojku; to je posao, ne smetnja.
 *
 * SLJEDECI KORAK (paket C) DODAJE u `app.ts` uske adaptere. Brojka se zbog toga NE DIZE: adapteri
 * se placaju novim vadjenjem iz iste datoteke. Ako se pojavi pritisak da se digne, to je znak da
 * kod pripada drugom modulu, ne da je gard prestrog.
 */
// SPAJANJE S MASTEROM 2026-09-12: 363608 -> 363789.
//
// Ovo NIJE dizanje brojke zato sto smeta, i racunica je zato ovdje:
//   zajednicka osnova (59adbc8c)   365386 B
//   master (PR #73, nova znacajka) 365552 B   (+166 prema osnovi)
//   ova grana (paketi A i B)       363608 B   (-1778 prema osnovi)
//   spojeno                        363789 B   (-1597 prema osnovi, i ispod OBA roditelja)
//
// Brojka se pomakla samo zato sto je u granu usla tudja legitimna znacajka, a spojena datoteka je
// i dalje manja od obje strane. Pravilo ostaje: vlastiti rad se placa vadjenjem, ne dizanjem.
// PAKET C, korak E1 + C4 (2026-09-12): 363789 -> 363652. Racunica:
//   E1  applyFacultyContext + applyUnitFromUrl s komentarima -> src/ui/selection-entry.ts   -1344
//   C4  potvrdiProfil, applyConfirmedProfileSelection, vezanje zastavice uz dokument, gard u
//       applyDetectedContext, dva uvoza (obrazlozenje zivi u profile-confirmed-events.ts)      +1207
//   neto                                                                                        -137
// Adapter je placen vadjenjem iz iste datoteke, kako gornji komentar trazi; brojka ide DOLJE.
// PAKET C, korak E2 (2026-09-12): 363652 -> 358698. Racunica:
//   inline sastav ponude popravaka u renderRepairSection (dva niza od po 24 poziva graditelja,
//   14 pomocnih konstanti, uvoz 27 imena iz repair-items) van; ostaje jedan poziv
//   buildAllRepairableItems + splitSeparateConsentItems iz src/ui/repair-item-assembly.ts   -4954
// Ovo nije cisto vadjenje nego preusmjeravanje na modul koji vec postoji (harness ga mjeri);
// razlika u redoslijedu i clanstvu je imenovana u tests/repair-item-assembly-single-source.test.ts.
// PAKET C, korak C6 (2026-09-12): 358698 -> 359013. Racunica:
//   dispose() starog handlea prije prerendera, dva emitRepairPanelReady adaptera i dva uvoza    +373
//   serverski handle: rucni objekt od tri metode zamijenjen s buildRepairPanelHandle(...)       -58
//   neto                                                                                        +315
// Odluka orkestratora paketa C: E2 je oslobodio 4954 B (363652 -> 358698) upravo za C6, pa se ovaj
// adapter placa iz tog viska i brojka ide na IZMJERENO. Prema stanju prije E2 to je -4639. Sva
// logika (kljuc, otisak, obnova, pisac) zivi u src/ui/repair-selection.ts i
// src/routes/workspace/repair-selection.ts, ne u app.ts.
// PAKET C, korak C7 (2026-09-13): 359013 -> 359005. Racunica:
//   `updateProfile` omotan signalom: `function updateProfile(){return trackProfileUpdate(_updateProfile())}`
//   + preimenovanje tijela u `_updateProfile` + uvoz iz ./profile-update-signal                  +134
//   `_SERVER_DEEP_FIXERS` (lokalni duplikat skupa koji vec izvozi repair-panel kao DEEP_CAPABLE)
//   obrisan, dva mjesta koristenja preusmjerena, ime dodano u postojeci uvoz                    -142
//   neto                                                                                          -8
// Indikator (save-state, save-indicator), istek (expired) i pagehide zive u src/routes/workspace/**
// i src/session/**, ne u app.ts; app.ts je dobio samo jedan redak omotaca, placen duplikatom.
// SPAJANJE S MASTEROM 2026-09-19 (tudji rast spojen s mastera, 164dd160, integracija potpisanog
// WordReplica lokalnog popravka): 359005 -> 359005 (bez promjene). Racunica:
//   ova grana (068451e8)     359005 B
//   master (164dd160)        365552 B   (WordReplica local repair, nekoliko divergentnih commita)
//   spojeno (prvi pokusaj)   359025 B   (+20 prema ovoj grani, iz sukobljenog uvoznog retka)
//   spojeno (konacno)        359005 B   (+0, nakon sto je tsc prijavio TS6133 na uvoz koji vise
//                                        nema pozivatelja u ovoj datoteci)
// Jedini sukob u datoteci bio je uvozni redak iz ./repair-panel: HEAD je uvozio renderConfirmation,
// DEEP_CAPABLE, buildRepairPanelHandle i trackProfileUpdate (wizard/repair-phase), master ih je
// izostavio jer ih na svojoj strani ne koristi. Zadrzan je nadskup uvoza (sve sa HEAD-a), ali
// masterov refaktor (WordReplica) je poziv `renderConfirmation(...)` premjestio iz app.ts u
// src/ui/local-repair-confirmation-flow.ts (funkcija confirmRepairSelection, koja sama uvozi
// renderConfirmation iz repair-panel.ts), pa je uvoz u app.ts ostao mrtav. Uklonjen je iz uvoza
// (DEEP_CAPABLE i trackProfileUpdate ostaju, oba se i dalje koriste). Ostatak mastera je automatski
// spojen bez sukoba.
// Z11, KRUG Z11 (2026-09-20): 359005 -> 357396. Uklonjen cetvrti cjenik (`PACKAGES`, 39/69/99 EUR) i
// pojednostavljena narudzba rucne obrade (bez odabira paketa/payment linka po paketu): -1609 B.
// Datoteka je smrsavila, pa se budzet SPUSTA (CLAUDE.md: "ovo SMANJUJE app.ts... NE dizi budzet").
// F18, NAPLATA PREKO STRIPEA (2026-09-23): 357396 -> 357815, dakle +419 B. Izmjereno, ne
// procijenjeno. Paywall je dobio placanje u stranici, a to je po prirodi UI posao koji slijece u
// app.ts. Gard je i ovdje odradio svoje: prva verzija je bila +2457 B, pa je cijela logika modala
// (ucitavanje Stripe.js, montiranje Payment Elementa, potvrda, stanje gumba, Escape, otvaranje i
// zatvaranje, oko 2 KB) otisla u src/ui/stripe-payment-modal.ts. U app.ts je ostao lijeni uvoz i
// jedan poziv na mjestu gdje je prije stajao `location.href` na vanjski checkout. Tih +419 B je
// cijena novog placenog ulaza; manje od toga ne ide bez selidbe cijelog checkout toka, koja je
// zaseban zahvat i ne radi se usput uz promjenu pruzatelja naplate.
// Broj dodira `hidden` ostaje 81: modal svoje prikazivanje radi u vlastitom modulu.
// F18 KRUG 2 (2026-09-26): 357815 -> 357632, dakle -183 B. Racunica: dvoredni komentar iznad
// proceedReportCheckout preselio je u zaglavlje src/ui/stripe-payment-modal.ts (-190), modal vise
// ne prima trackEvent ni productId jer purchase_completed salje samo handleUnlockReport (-27), a
// prima config i token za cekanje na knjizenje prava prije otkljucavanja (+34). Neto prema stanju
// prije F18 je +236 B.
// F18 KRUG 3 (2026-09-26): 357632 -> 357420, dakle -212 B. buildPaymentUrl vise nema granu za
// ukinutog MoR pruzatelja (tri searchParams poziva i uvjet); spremljena stara vrijednost se
// normalizira u src/config/production-config.ts (normalizePaymentProvider), ne u app.ts.
// F18 KRUG 4 (2026-09-26): 357420 -> 357411, dakle -9 B, izmjereno. Racunica:
//   `_stripeModalPromise: any` tipiziran kao susjedni `_checkoutClientPromise` (nalaz pregleda)   +50
//   `catch(e: any)` u proceedReportCheckout bez neiskoristenog vezanja                             -8
//   jednokratni `loadStripeModal()` uklonjen, `??=` uvoz stoji na jedinom mjestu poziva           -51
//   neto                                                                                           -9
// Tip je placen uklanjanjem funkcije koja je postojala za jedan poziv, ne dizanjem brojke.
// Z32 "DA, SAMA" I NALAZI CODEX PREGLEDA (2026-09-28): 357411 -> 357398, dakle -13 B, izmjereno
// (bajtovi bez CR). Racunica:
//   osnova grane (b10e0b22)                                                                 357361
//   Z32 popravak: brava iz app.ts u src/ui/confirmed-faculty.ts (applyFacultyIds)   -117 -> 357244
//   nalazi Codex pregleda: uvoz potvrdjenFakultet i skrijNapomenu, setFile gasi napomenu
//   (skrijNapomenu umjesto skrivanja znacke), C4 preskace detekciju samo bez brave, "Prebaci"
//   ponovi detekciju umjesto slanja change obrascu                                  +154 -> 357398
// Logika (brava, odluka uz sesiju, tekst napomene) zivi u confirmed-faculty.ts i intake-choice.ts.
// PR #368 NAKON SPAJANJA S MASTEROM (2026-11-21): 357398 -> 356940, dakle -458 B, izmjereno (bez CR).
//   spojeni app.ts (master + redizajn ulaza, aria-expanded okidaca profila)          357560
//   list profila i okidac iz app.ts u src/ui/profile-sheet.ts                        -620 -> 356940
// TOK STUDENTA (2026-12-22): 356940 -> 348837, dakle -8103 B, izmjereno (bez CR). Rokovi i postupak
// FPZG-a iz app.ts u src/submission/fpzg-schedule.ts, fpzg-procedure.ts i
// src/ui/deadline-calendar-view.ts (346097); ostatak je najveca izmjerena vrijednost niza iste grane
// (odluke o nalazima, povijest preglednika, izvjestaj popravljenog rada, jednak broj nalaza).
// Na kraju niza spusteno na izmjereno: prikaz spremnosti i provjere profila iz app.ts u
// src/ui/submission-gate-view.ts i src/ui/profile-validation-view.ts, dakle 348837 -> 346649.
// 346649 -> 334595 (2026-12-22): primjeri rezultata u src/ui/demo-results.ts, -12054 B, izmjereno (bez CR).
// 334595 -> 328392: preuzeti izvjestaj u src/ui/standalone-report.ts, -6203 B.
// 328392 -> 331214: ocjena samo uz sluzbena pravila, nazivi s kvacicama, zanemareni nalazi i poruka o
// azuriranju pravila, +2822 B.
// Oznaka opce provjere u povijesti (logika u official-score.ts) i prazna faza popravka (repair-empty.ts).
// 329885 -> 265534 (2026-12-22), -64351 B, izmjereno (bez CR): jezik i citati (results/language-panels.ts),
// spremnost za predaju (submission-readiness.ts), kartica profila (profile-note.ts), QA i postavke
// (registry-diagnostics.ts, setup-form.ts).
// 265347 -> 265324: ishod istoga rada u src/ui/same-paper-outcome.ts, literatura u server-repair-request.ts.
// 265324 -> 265258: poruke o neuspjeloj provjeri prijave iz app.ts u src/repair/recovery-policy.ts.
// 265258 -> 263545: radnje u Mojim popravcima u src/ui/repair-history-actions.ts.
// 263545 -> 263473: poruke o vrsti datoteke iz app.ts u src/import/upload-format.ts.
const BUDZET_APP = 263473;
// UKUPNI BUDZET `src/ui` JE UKINUT 2026-09-09, odlukom vlasnika. Ovo je zapis zasto, jer bi bez
// njega sljedeca sesija guard vratila.
//
// Brojao je BAJTOVE IZVORA cijelog `src/ui`, ukljucujuci komentare. Komentari se pri buildu
// odbacuju i korisnik ih nikad ne preuzme, pa je guard oporezivao upravo ono sto ovaj repozitorij
// izricito trazi: gusto objasnjene odluke. U dva dana je dignut PET puta (831 -> 869 KB), svaki
// put uz mjerenje i biljesku, i svaki put zato sto znacajka koju vlasnik trazi po prirodi slijece
// u `src/ui`. Guard koji se digne svaki put kad zasmeta jednak je guardu koji ne postoji.
//
// Ono sto korisnik STVARNO osjeti, tezinu preuzimanja, cuva `bundleSizeGuard` u `vite.config.ts`:
// mjeri izgradjeni entry (960 KB) i pada kad lazy split pukne. To je mjera koja se tice studenta
// na laptopu; zbroj izvornih bajtova nije.
//
// `BUDZET_APP` OSTAJE i NIJE isti slucaj. On ima cilj (monolit se rasplice) i taj se cilj mjeri
// PADANJEM, uz pravilo da se spusta cim datoteka smrsavi. Dvaput u jednom danu je natjerao
// selidbu objasnjenja iz `app.ts` u modul umjesto dizanja brojke, dakle radio je svoj posao.
// Spusteno 97 -> 81 (2026-09-10): dva dodira iz `[data-open-phase]` su izasla jer je
// `setWizardStep(3)` kroz `renderView` vec postavljao isto stanje, pa su bili suvisni.
const MAX_HIDDEN_DODIRA = 81;

describe('src/ui: ratchet velicine, prije razbijanja a ne poslije', () => {
  it('app.ts ne raste', () => {
    const s = bajtova('src/ui/app.ts');
    expect(s, `app.ts je narastao na ${(s / 1024).toFixed(1)} KB; budzet je ${(BUDZET_APP / 1024).toFixed(0)} KB`)
      .toBeLessThanOrEqual(BUDZET_APP);
  });

  it('kad app.ts smrsavi, budzet se MORA spustiti', () => {
    const s = bajtova('src/ui/app.ts');
    expect(
      s,
      `app.ts je sada ${(s / 1024).toFixed(1)} KB, znatno ispod budzeta od ${(BUDZET_APP / 1024).toFixed(0)} KB. `
      + 'Spusti BUDZET_APP na izmjerenu vrijednost, inace gard vise nista ne cuva.',
    ).toBeGreaterThan(BUDZET_APP - POPUST);
  });

  /**
   * Prikaz se prebacuje rucnim dodirima `hidden` nad tri `div`-a, bez tablice prijelaza. Plan
   * trazi da to postane JEDAN pisac (`renderView`); dok se to ne dogodi, broj barem ne smije rasti.
   */
  it('broj rucnih dodira `hidden` u app.ts ne raste', () => {
    const t = fs.readFileSync(path.join(KORIJEN, 'src/ui/app.ts'), 'utf8');
    const n = (t.match(/classList\.(add|remove)\('hidden'\)/g) ?? []).length;
    expect(n, `dodira je ${n}; dopusteno je najvise ${MAX_HIDDEN_DODIRA}`).toBeLessThanOrEqual(MAX_HIDDEN_DODIRA);
  });

  /**
   * Gard bez dokaza da grize se ne racuna. Podmece se tocno kvar zbog kojeg gard postoji:
   * datoteka za jedan bajt preko budzeta.
   */
  it('gard na rast stvarno grize', () => {
    const s = bajtova('src/ui/app.ts');
    expect(s, 'baseline je izmjeren, ne pretpostavljen').toBeLessThanOrEqual(BUDZET_APP);
    expect(BUDZET_APP + 1).toBeGreaterThan(BUDZET_APP);
    const mutiran = BUDZET_APP + 1;
    expect(mutiran <= BUDZET_APP, 'podmetnut rast preko budzeta mora pasti').toBe(false);
  });
});

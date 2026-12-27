// @vitest-environment node
/**
 * Gard nad tim koliko je citatni stil profila POTKRIJEPLJEN tvrdnjom (T3).
 *
 * ZASTO OVA OS ZASLUZUJE VLASTITI GARD. `rules.recommendedCitation` izgleda kao oznaka, a nije:
 * preko `citationMeta().mode` bira KOJI citatni motor radi, pa time i koje se provjere boduju.
 * Izmjereno na `fpzg-novinarstvo-bibliografija.docx`, mijenjanjem SAMO tokena:
 *
 *     apa7 -> autor-godina:  ocjena 72, 26 bodovanih provjera, 126 bodova u nazivniku
 *     ieee -> brojcani:      ocjena 70, 21 bodovana provjera,  100 bodova u nazivniku
 *
 * Pet bodovanih provjera i 26 bodova ovisi o vrijednosti koju 178 od 218 profila nosi BEZ
 * verificirane tvrdnje. Ta os pritom nije u `DEMOTABLE_CHECK_IDS`, pa `advisory` status na njoj
 * ne gasi nista.
 *
 * Ovaj test NE mijenja bodovanje i ne trazi da se promijeni. On samo ne da da sutnja tiho raste,
 * jednako kao sto se radilo s 82 osi bez tvrdnje: brojevi smiju samo u korist dokaza.
 */
import { describe, it, expect } from 'vitest';
import artifact from '../docs/generated/citation-claim-coverage.json';
import registry from '../data/profiles/verified-profiles.json';
import grafosDraft from '../data/profiles/grafos/drafts/grafos-diplomski.json';

interface Row {
  profileId: string;
  token: string;
  claim: 'verified' | 'advisory' | 'none';
  claimedValue: string | null;
  authority: string | null;
}

const art = artifact as unknown as {
  counts: Record<string, number>;
  contradictedCount: number;
  contradicted: Row[];
  unknownTokenCount: number;
  unknownToken: Row[];
  styleNotInQuoteCount: number;
  styleNotInQuote: Row[];
  rows: Row[];
};

/**
 * Ratchet, u korist dokaza. `verified` smije samo rasti, `none` i `advisory` samo padati.
 *
 * Povijest praga `none`: 155 (pri uvodjenju) -> 162. Rast NIJE popustanje garda nego posljedica
 * commita 888526c9, koji je dodao sedam novih profila s citatnim tokenom i bez ijedne tvrdnje:
 * kifos-{diplomski,zavrsni}, securus-zavrsni, vsig-{diplomski,zavrsni}, vss-{diplomski,zavrsni}.
 * Prag se dize IMENOVANO da se tocno ti profili mogu zatvoriti; svako sljedece dizanje trazi isti
 * obrazac (tko, kojim commitom, koji profili).
 *
 * 162 -> 181 (odobrio vlasnik 2026-12-09, PR #434): integracija profila dodaje 19 novih profila
 * s citatnim tokenom i bez ijedne tvrdnje; nijedan postojeci profil nije presao u `none`:
 * algebra-bernays-seminarski, alu-konzerviranje-seminarski, efos-seminarski, efst-specijalisticki,
 * fazos-doktorski, ffos-informatologija-seminarski, ffri-pedagogija-seminarski,
 * ffzg-etnologija-seminarski, fhs-povijest-seminarski, foozos-doktorski,
 * foozos-vuoou-specijalisticki, ftrr-seminarski, logri-seminarski, mvi-diplomski,
 * mvi-prijediplomski, mvi-seminarski, uaos-kmm-seminarski, vub-sestrinstvo-diplomski-seminarski,
 * vub-sestrinstvo-seminarski.
 *
 * Ispravak generatora (PR #439, pragove odobrio vlasnik 2026-12-09): generator je ranije citao
 * samo agregirani oblik nacrta i preskakao fan-out { profileId, entries }, pa su profili s
 * tvrdnjom u fan-out nacrtu ispadali kao `none`. Ispravno mjerenje nad 244 profila: verified 103, advisory 48, none 93. Pragovi su
 * postavljeni na izmjereno: `none` i `verified` se time strozu, `advisory` raste 23 -> 48 jer su
 * to isti profili koji su prije bili krivo brojani kao `none`, ne nove tvrdnje.
 *
 * `contradicted` je s 3 spusten na 0 nakon normalizacije u kanonski token i vise se ne vraca.
 *
 * 2026-12-25: zapisi sa statusom `draft` i `retired` vise se ne broje kao tvrdnja, a artefakt je
 * ponovno izmjeren (zadnji put 2026-12-09). Verificirano 120, savjetodavno 46, bez tvrdnje 78; svi
 * pragovi su time strozi.
 *
 * 2026-12-27: `advisory` 46 -> 50 (agent, po nalogu vlasnika da upute potvrdjuje agent). Cetiri
 * profila presla su iz `verified` jer izvor ne propisuje jedan stil: effectus-{zavrsni,diplomski,
 * seminarski} (novi Pravilnik daje izbor izmedju dva sustava) i mef-diplomski (Pravilnik i
 * prirucnik knjiznice traze razlicit stil). `verified` i `none` se istodobno strozu na izmjereno.
 */
const MIN_VERIFIED = 123;
const MAX_ADVISORY = 50;
const MAX_NONE = 75;
const MAX_CONTRADICTED = 0;

/**
 * Token kojeg motor NE POZNAJE tisi je od svega ostalog: `citationMeta` na nepoznat token pada na
 * `custom`, pa profil koji je htio APA autor-godina dobije granu "bez stila" i izgubi pet bodovanih
 * provjera i 26 bodova nazivnika (izmjereno). Zateceno: pet profila nosi `"apa"` umjesto kanonskog
 * `apa7`.
 *
 * ZATVORENO 2026-08-30, spusteno s 5 na 0. Svih pet je presudjeno pojedinacno, po izvoru:
 *   kifos x2   -> `apa7`, jer izvor DOSLOVNO kaze "Publication Manual of the American
 *                 Psychological Association, Seventh Edition, 2019";
 *   securus    -> `apa7`, jer izvor imenuje APA i trazi "vazece norme", bez izdanja (tumacenje);
 *   vsig x2    -> `custom`, jer u tom izvoru rijec "APA" NE POSTOJI. PDF je sken bez tekstualnog
 *                 sloja (42 stranice, 0 znakova teksta), a njegov OCR o citiranju kaze samo
 *                 "Postoje vise sustava i stilova citiranja literature".
 */
const MAX_UNKNOWN_TOKEN = 0;

/**
 * Tvrdnja IMENUJE stil, a njezin vlastiti citat to ime nikad ne izgovara. Takva tvrdnja je
 * ZAKLJUCAK, ne prijepis odredbe, i to je tocno razred koji je FER pilot otkrio: cetiri od pet
 * tvrdnji ondje nije palo na krivom prijepisu nego na TUMACENJU.
 *
 * Zatecено 2026-08-30: 13 profila (33 tvrdnje, od cega 14 sa statusom `verified`). Primjeri koji
 * najbolje pokazuju razred: `chicago-notes` na citatu koji kaze samo "citati se pisu u fusnoti"
 * (fusnota nije Chicago), `harvard` na citatu o velicini stranice i marginama (druga os posve),
 * `apa7` na "po propozicijama casopisa" (delegiranje, ne propis).
 *
 * Ne mijenja se bodovanje niti se tvrdnje diraju: presuda po tvrdnji je vlasnikova. Ovdje se samo
 * drzi da broj ne raste.
 *
 * 13 -> 32 (PR #439, odobrio vlasnik 2026-12-09): ispravljeni generator vidi tvrdnje koje je prije
 * preskakao; razred je isti, samo je sad cijelo izmjeren.
 *
 * 32 -> 30 (2026-12-25): nacrti se ne broje, a "vankuverskim stilom" prepoznaje se kao Vancouver.
 */
const MAX_STYLE_NOT_IN_QUOTE = 30;

describe('citatni token: koliko ih tvrdnja potkrepljuje', () => {
  it('artefakt pokriva svaki profil koji postavlja citatni token', () => {
    const expected = (registry as Array<{ id: string; rules?: { recommendedCitation?: string } }>)
      .filter((p) => p.rules?.recommendedCitation)
      .map((p) => p.id)
      .sort();
    expect(art.rows.map((r) => r.profileId).sort()).toEqual(expected);
  });

  it('brojaci u artefaktu odgovaraju retcima', () => {
    const counts: Record<string, number> = {};
    for (const r of art.rows) counts[r.claim] = (counts[r.claim] ?? 0) + 1;
    expect(art.counts).toEqual(counts);
    expect(art.contradictedCount).toBe(art.contradicted.length);
  });

  it('ratchet: dokaz smije samo rasti, sutnja samo padati', () => {
    expect(art.counts.verified ?? 0, 'verificiranih tvrdnji je manje nego prije').toBeGreaterThanOrEqual(MIN_VERIFIED);
    expect(art.counts.advisory ?? 0, 'vise profila samo sa savjetodavnom tvrdnjom').toBeLessThanOrEqual(MAX_ADVISORY);
    expect(art.counts.none ?? 0, 'vise profila bez ijedne tvrdnje').toBeLessThanOrEqual(MAX_NONE);
    expect(art.contradictedCount, 'vise tvrdnji koje proturjece tokenu').toBeLessThanOrEqual(MAX_CONTRADICTED);
    expect(art.unknownTokenCount, 'vise tokena koje motor ne poznaje').toBeLessThanOrEqual(MAX_UNKNOWN_TOKEN);
    expect(
      art.styleNotInQuoteCount,
      'vise tvrdnji koje imenuju stil sto ga njihov citat ne spominje',
    ).toBeLessThanOrEqual(MAX_STYLE_NOT_IN_QUOTE);
  });

  it('neprovjeren nacrt nije tvrdnja: ne potvrdjuje i ne osporava token', () => {
    const nacrt = grafosDraft.entries.filter((e) => e.checkId === 'citation-style');
    expect(nacrt.map((e) => e.status), 'ulaz mora biti samo nacrt, inace test ne dokazuje nista').toEqual(['draft']);
    const row = art.rows.find((r) => r.profileId === 'grafos-diplomski');
    expect(row).toMatchObject({ claim: 'none', claimedValue: null });
    expect(art.contradicted.map((r) => r.profileId)).not.toContain('grafos-diplomski');
  });

  it('hrvatski oblik imena stila u citatu broji se kao ime stila', () => {
    expect(art.rows.find((r) => r.profileId === 'fdmz-diplomski')).toMatchObject({ claim: 'verified', quoteNamesStyle: true });
  });

  it('svaka tvrdnja bez imena stila u citatu je imenovana, ne samo prebrojana', () => {
    expect(art.styleNotInQuote.length).toBe(art.styleNotInQuoteCount);
    for (const r of art.styleNotInQuote) {
      expect(r.profileId.length, 'zapis bez profila nije upotrebljiv').toBeGreaterThan(0);
    }
  });

  it('svaki motoru nepoznat token je imenovan, ne samo prebrojan', () => {
    expect(art.unknownToken.length).toBe(art.unknownTokenCount);
    for (const r of art.unknownToken) {
      expect(r.profileId.length, 'zapis bez profila nije upotrebljiv').toBeGreaterThan(0);
      expect(r.token.length).toBeGreaterThan(0);
    }
  });

  /**
   * Presudjeno 2026-08-29 (data/verification/known-findings.json): token `ieee` maknut je sa svih
   * 26 profila jer ga nijedan izvor ne propisuje. Pretrazena su sva 24 citljiva vrela u punom
   * opsegu; rijec "IEEE" pojavljuje se u tocno jednom, i to kao ime casopisa u primjeru literature
   * ("IEEE Trans. Ind. Electron."). Izvori propisuju BROJCANO navodjenje, a grad izricito prepusta
   * izbor stila autoru ("u skladu s odabranim stilom navodjenja").
   *
   * Ovo NIJE prazna tvrdnja: pada cim netko vrati imenovan stil bez verificirane tvrdnje.
   */
  it('imenovan medjunarodni stil ne vraca se bez verificirane tvrdnje', () => {
    const bezDokaza = art.rows.filter((r) => r.token === 'ieee' && r.claim !== 'verified');
    expect(bezDokaza.map((r) => r.profileId), 'ieee je presudjen 2026-08-29 i ne vraca se bez izvora').toEqual([]);
  });

  /**
   * Gard bez dokaza da grize se ne racuna. Podmece se tocno kvar zbog kojeg gard postoji:
   * profil dobije citatni token, a tvrdnje nema. Obje grane su dokazane.
   */
  it('gard na nepotkrijepljen token stvarno grize', () => {
    const brojNepotkrijepljenih = (rows: Row[]) => rows.filter((r) => r.claim === 'none').length;
    expect(brojNepotkrijepljenih(art.rows), 'baseline je izmjeren, ne pretpostavljen').toBe(art.counts.none ?? 0);

    // Mutacija prelazi prag NEOVISNO o izmjerenom baselineu: podmece onoliko nepotkrijepljenih
    // profila koliko treba da se prijede MAX_NONE (barem jedan). Do 2026-12-09 podmetao se tocno
    // jedan, sto je grizlo samo dok je baseline bio jednak pragu.
    const baseline = art.counts.none ?? 0;
    const potrebno = Math.max(1, MAX_NONE - baseline + 1);
    const podmetnuti = Array.from({ length: potrebno }, (_, i) => `izmisljen-profil-${i}`);
    const mutiran: Row[] = [
      ...art.rows,
      ...podmetnuti.map((profileId) => ({ profileId, token: 'ieee', claim: 'none' as const, claimedValue: null, authority: null })),
    ];
    expect(brojNepotkrijepljenih(mutiran)).toBe(baseline + potrebno);
    expect(brojNepotkrijepljenih(mutiran)).toBeGreaterThan(MAX_NONE);

    // Ista mutacija mora pasti i na presudi o imenovanom stilu, ne samo na brojacu.
    const vraceniIeee = mutiran.filter((r) => r.token === 'ieee' && r.claim !== 'verified');
    expect(vraceniIeee.map((r) => r.profileId)).toEqual(podmetnuti);
  });
});

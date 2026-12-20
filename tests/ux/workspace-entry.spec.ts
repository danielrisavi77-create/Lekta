import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { potvrdiProfil } from './confirm-profile';
import { cekajApp, cekajKorak } from './app-ready';
import { klikniBezSkrolUtrke } from './stabilan-skrol';

const FIXTURE = path.resolve('tests/fixtures/docx/fer-diplomski-prazni-odlomci.docx');

/**
 * UX SPECOVI RADNOG PROSTORA `/rad/`. Zaseban od `intake-entry`, jer gard u
 * `tests/intake-entry-boundary.test.ts` brani `goto('/')` svakoj datoteci koja spominje
 * analizatorske selektore, a mjeri po DATOTECI (po testu ne moze bez parsiranja). Tvrdnje o ulazu
 * i tvrdnje o radnom prostoru zato ne smiju dijeliti datoteku.
 */

/**
 * NALAZ C (2026-09-13): ova datoteka NIKAD nije odbijala traku privole analitike
 * (`#consentBanner`), za razliku od `repair-entry-visible.spec.ts` i
 * `repair-cta-opens-panel.spec.ts`, koje je odbijaju prije prvog klika. Na mobile-webkit
 * (uzak viewport) traka na dnu ekrana zna preklopiti gumb `[data-confirm-profile]` i
 * `[data-change-profile]`, pa Playwright ulazi u petlju "subtree intercepts pointer events" i
 * ponovno racuna tocku klika dok se traka ne makne s puta.
 *
 * IZMJERENO trace-om (`tests/ux/workspace-entry.spec.ts:368`, test "sazetak", mobile-webkit,
 * reproducirano 2 od 3 ponovljena prolaza): klik na `[data-confirm-profile]` pokusan je PET puta
 * (41285->52124 ms, ~10,8 s), cetiri puta presrela ga je `#consentBanner` podstablo, dok se tocka
 * klika pomicala s (130, 554) na (130, 323) jer se stranica u medjuvremenu pomicala. Deseterosekundni
 * gubitak je sam po sebi bezopasan, ali trosi budzet `expect(...).toBeVisible({timeout:90_000})` koji
 * slijedi: na opterecenom stroju analiza katkad potrosi preostalih ~80 s, pa test udari u zadani rok
 * izvrsavanja (120 s) prije nego stigne vlastiti 90 s rok tvrdnje. Isti potpis (klik odbijen zbog
 * trake, gumb ostaje neklinut) objasnjava i ranije padove `#profileSheet` (korak Pravila,
 * `[data-change-profile]`) i `#progressView` (ekran provjere) u istoj datoteci.
 *
 * POPRAVAK je u TESTU, ne u aplikaciji: traka postoji da bi svaki UX spec mogao provjeriti privolu,
 * pa se NE brise iz app.ts; ovaj helper je samo prijevod istog idioma koji vec koriste dva spec-a
 * iznad, tako da svaki test koji dolazi do dna ekrana prvo raščisti traku.
 */
async function odbijAnalitiku(page: Page): Promise<void> {
  // Bez isVisible() (ux-tok-gard gleda cijeli spec, vidi document-revisions.spec.ts i
  // workspace-a11y.spec.ts): traka je opcionalna, pa se odbija klikom s kratkim rokom umjesto
  // ocitavanjem stanja prije klika, sto je bila utrka.
  await page.locator('#analyticsDecline').click({ timeout: 3_000 }).catch(() => {});
}

test('/rad/: radni prostor je vidljiv ODMAH, bez ijednog klika', async ({ page }) => {
  /**
   * Na `/rad/` korisnik dolazi S DOKUMENTOM, pa nema sto otkljucavati. Do reza je ondje stajao
   * marketinski hero (naslov, demo papir, post-it, ocjena, "Ucitaj rad"), a carobnjak je bio
   * `display:none` iza `.lek-col-form:not(.lek-engaged) .analyzer-wrap`, gdje `.lek-engaged`
   * postavlja ISKLJUCIVO JS na klik tog papira.
   *
   * ZASTO OVA TVRDNJA POSTOJI: cetiri postojeca UX speca (`desktop-flow`, `a11y-states`,
   * `parser-parity`, `repair-panel`) kliknu cover PRIJE nego bilo sto provjere, pa bi svi ostali
   * zeleni i da je carobnjak nevidljiv. Mjere put starog korisnika, ne stanje ekrana.
   */
  await page.goto('/rad/');
  await expect(page.locator('#wizardView')).toBeVisible();
  await expect(page.locator('#dropzone')).toBeVisible();
});

test('/rad/ korak Pravila: potvrda je ekran, kontrole cekaju iza Promijeni', async ({ page }) => {
  /**
   * `UX_PRINCIPLES.md` odjeljak 2 trazi: "jedan redak s popunjenim defaultom, primarna akcija
   * Potvrdi, promjena sekundarna i skrivena iza promijeni, cilj nula do jedan tap". Do
   * 2026-09-07 je bilo obrnuto: devet selectova kao glavni sadrzaj, kartica profila ispod njih,
   * a pokretanje provjere tek na SLJEDECEM koraku.
   *
   * Koraci 2 i 3 su spojeni: potvrda JEST pokretanje, pa `lek-stepnav-2` ("Nastavi na provjeru")
   * vise ne postoji kao treci gumb za istu radnju.
   *
   * PISE SE KAO TEST, NE KAO RUCNO MJERENJE, i to je nauceno danas: rucno uzorkovanje preko
   * `waitForTimeout` dalo je pet razlicitih ocitanja istog stanja, ovisno o tome je li `app.ts`
   * stigao zavrsiti boot. `expect(locator)` ponavlja dok ne istekne, pa mjeri stanje a ne trenutak.
   */
  await page.goto('/rad/');
  await cekajApp(page);
  await odbijAnalitiku(page); // vidi NALAZ C: klik na data-change-profile zna zavrsiti iza trake
  await page.locator('#fileInput').setInputFiles(FIXTURE);
  // Korak 2 dolazi SAM kad je detekcija pouzdana (`isConfidentDetection`), bez klika na
  // "Nastavi na profil". To je i smisao "nula do jedan tap": kad je studij prepoznat iz
  // dokumenta, korisniku preostaje samo potvrda.
  await cekajKorak(page, '2');

  // Kartica je ekran: vidi se profil i obje akcije.
  // Duzi rok NIJE skrivanje sporosti: kartica se crta u `updateProfile`, koji CEKA pravila
  // profila (`ensureProfileRules`, mrezni dohvat). Na hladnom posluzitelju to premasi zadanih
  // 5 s, pa bi kraci rok mjerio brzinu prvog prevodjenja modula, a ne postojanje kartice.
  await expect(page.locator('#analyzeProfile .ap-kartica')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-confirm-profile]')).toHaveCount(0);
  await expect(page.locator('#analyzeBtn')).toBeVisible();
  await expect(page.locator('[data-change-profile]')).toBeVisible();
  // Provjera se pokrece s OVOG koraka: spajanje 2 i 3.
  await expect(page.locator('#analyzeBtn')).toBeVisible();

  // Kontrole nisu na ekranu: od 2026-09-07 uopce nisu u `#wizardView`, nego u listu izvan
  // `<main>`. Tvrdnja gleda VIDLJIVOST, ne postojanje, pa vrijedi i za jedno i za drugo.
  await expect(page.locator('.wizard-col-profile .form-grid:visible')).toHaveCount(0);
  // Klik ide kroz `klikniBezSkrolUtrke`; vidi tu datoteku za mjerenje.
  await klikniBezSkrolUtrke(page, page.locator('[data-change-profile]'));
  await expect(page.locator('#profileSheet')).toBeVisible();
  const vidljivi = await page.locator('#profileSheet .form-grid:visible').count();
  expect(vidljivi, 'list mora otvoriti SVE obrasce profila').toBeGreaterThan(1);
});

test('/rad/ zaglavlje: identitet, ucitani dokument i gdje se obraduje, bez marketinga', async ({ page }) => {
  /**
   * Brif vlasnika: "Marketing je zavrsio onog trenutka kada je student ubacio svoj diplomski."
   * Do 2026-09-07 je zaglavlje radne povrsine nosilo 12 marketinskih poveznica i CTA "Provjeri
   * rad" koji vodi na stranicu na kojoj korisnik vec jest.
   *
   * ZASTO SE MJERI VIDLJIVOST, A NE POSTOJANJE U HTML-u: stara navigacija se na uskom zaslonu
   * krila CSS-om (`.nav-links{display:none}`) i selila u `#mobileNav`. Tvrdnja "nema ih u
   * izvoru" bi zato bila zelena i da su samo premjestene, sto je upravo ono sto se ne zeli.
   */
  await page.goto('/rad/');
  const zaglavlje = page.locator('header.topbar');
  await expect(zaglavlje.getByRole('link', { name: 'Lekta' })).toBeVisible();
  await expect(zaglavlje.locator('a[href*="landing_benchmark"], a[href*="landing_usporedba"], a[href*="#pricing"], a[href*="#faq"]')).toHaveCount(0);
  await expect(zaglavlje.getByRole('link', { name: 'Provjeri rad' })).toHaveCount(0);

  // Bez dokumenta traka NE tvrdi nista: prazno ime uz znacku "Lokalno" bi izgledalo kao da je
  // nesto ucitano. Ovo je stanje korisnika koji dodje izravno na `/rad/`.
  await expect(page.locator('#radDocBar')).toBeHidden();

  await cekajApp(page);
  await page.locator('#fileInput').setInputFiles(FIXTURE);
  // Korak 2 nastupa prije asinkronog prihvata DOCX-a. Traka se prikazuje tek nakon
  // document-settled dogadjaja, pa joj dajemo isti rok kao obnovi prihvacene sesije.
  await cekajKorak(page, '2');
  await expect(page.locator('#radDocBar')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#radDocName')).toHaveText(path.basename(FIXTURE));
  // ZNACKA "Lokalno" je od Z15 KRUGA POPRAVKA preselila iz pilule trake (`.site-chrome__doc`) u
  // `#radDocMeta`, redak u tijelu ispod trake (izmjereno: pilula se na 1180px lomila u cetiri
  // retka dok je znacku, spremanje i gumb nove verzije nosila zajedno s tockom i imenom). Znacka
  // vise ne dijeli visinu zaglavlja sa stepperom, pa vise nema razloga da je siri zaslon skriva;
  // ostaje vidljiva na svakoj sirini, dok postoji dokument.
  await expect(page.locator('#radDocMeta .local-badge')).toBeVisible();

  // Traka ostaje kroz KORAKE, jer je zaglavlje, a ne dio jednog prikaza. Postojeci
  // `#stepFileName` i `#resultFileName` zive svaki u svom pogledu; da traka bila cetvrti takav
  // pisac, razisla bi se s njima cim se koji pogled preskoci.
  await cekajKorak(page, '2');
  await expect(page.locator('#radDocName')).toHaveText(path.basename(FIXTURE));
});

test('/rad/ zaglavlje: dugo ime datoteke se skracuje, a ne gura kontrole s ekrana', async ({ page }) => {
  /**
   * STVARAN RIZIK, IZMJEREN: `.site-chrome__doc` je flex stavka, a flex stavka se po zadanome NE SMIJE
   * stisnuti ispod sirine svog sadrzaja (`min-width:auto`). Bez `min-width:0` dugo ime gurne
   * lampu i prijavu izvan zaslona umjesto da se skrati.
   *
   * SIRINA SE POSTAVLJA OVDJE, i to je popravak vlastite greske od danas. Prva verzija je mjerila
   * na zadanih 1280 px i imala `test.skip` za sve osim chromiuma. Ondje traka ima 890 px a ime
   * treba 516, dakle pritiska nema i `min-width:0` se nikad ne aktivira: obje mutacije (bez
   * roditeljskog, bez djetetovog, bez oba) PROSLE su zeleno. Isti razred kao gard nad
   * `scroll-margin` ranije danas: tvrdnja postavljena ondje gdje ne moze pasti.
   *
   * Izmjereno na 390 px, s istim dugim imenom:
   *     s `min-width:0`   ime 93 px (skraceno), desni rub lampe 378   <= 390  ispravno
   *     bez               ime 516 px,           desni rub lampe 801   >  390  kvar
   */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/rad/');
  await cekajApp(page);
  await page.locator('#fileInput').setInputFiles({
    name: 'Diplomski rad - konacna verzija - nakon mentora - ispravljeno - za predaju.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: (await import('node:fs')).readFileSync(FIXTURE),
  });
  await expect(page.locator('#radDocBar')).toBeVisible({ timeout: 20_000 });

  const lampa = await page.locator('#themeBtn').boundingBox();
  expect(lampa, 'lampa mora imati mjerljiv polozaj').toBeTruthy();
  expect(lampa!.x + lampa!.width, 'lampa je izgurana izvan zaslona dugim imenom').toBeLessThanOrEqual(390);

  // Ime se mora STVARNO skratiti, a ne samo stati slucajno: bez ove tvrdnje bi prosla i izvedba
  // koja ime prelomi u vise redaka ili ga sakrije, sto nije isto sto i skracivanje.
  const skraceno = await page.locator('#radDocName').evaluate((e) => e.scrollWidth > e.clientWidth + 1);
  expect(skraceno, 'ime mora biti skraceno s trotockom, a ne stati u cijelosti').toBe(true);
});

test('/rad/ zaglavlje: preziviljava obnovu sesije, jer se pretplacuje prije nje', async ({ page }) => {
  /**
   * OVO JE TVRDNJA KOJU KOMENTAR U `workspace/main.ts` DAJE, pa mora biti mjerena, ne vjerovana.
   *
   * `wireDocumentBar()` mora stajati prije nego `restoreDocument` pozove `loadAnalyzerDocument`.
   * `emitAnalyzerDocumentSettled` obavjescuje nad KOPIJOM skupa pretplatnika, izricito zato da
   * pretplatnik dodan TIJEKOM obavijesti ne dobije taj isti dogadjaj; posljedica u drugom smjeru
   * je da pretplatnik dodan POSLIJE propusta prijem obnovljenog dokumenta, pa zaglavlje ostaje
   * prazno iznad uredno ucitanog rada, sto je gore od nepostojece trake.
   *
   * Mutacijom izmjereno gdje je granica STVARNO, jer ju je prvi opis promasio: pomak tik prije
   * `openWorkspace` test NE obara (taj je poziv await-an, pa je ucitavanje i dalje iza njega),
   * a pomak iza `restoreDocument` ga obara. Tvrdnja bez te druge mutacije bila bi vakuumska.
   */
  await page.goto('/rad/');
  await cekajApp(page);
  await page.locator('#fileInput').setInputFiles(FIXTURE);
  await cekajKorak(page, '2');
  // Korak profila nastaje prije async prijema DOCX-a. Fragment potvrduje prihvacanje i zapis
  // sesije; tek tada provjeravamo zaglavlje i ponovno ucitavamo stvarnu spremljenu sesiju.
  await expect(page).toHaveURL(/#session=/, { timeout: 20_000 });
  await expect(page.locator('#radDocBar')).toBeVisible();

  await page.reload();
  await expect(page.locator('#radDocBar')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#radDocName')).toHaveText(path.basename(FIXTURE));
});

test('/rad/ list profila: zamka fokusa, izlaz tipkovnicom i povratak fokusa', async ({ page }) => {
  /**
   * OVO JE UGOVOR KOJI PRIJE NIJE POSTOJAO. Do 2026-09-07 su se kontrole otkrivale na mjestu
   * (klasa `lek-izmjena`), pa nije bilo ni zamke fokusa ni izlaza tipkovnicom: Tab je iz zadnjeg
   * izbornika nastavljao u sadrzaj IZA panela, koji je vizualno izgledao kao pozadina.
   *
   * List je zato obican modal (`.modal-backdrop` + `trapModal`), a ne nov sustav. Zamka fokusa,
   * `inert` pozadina, Escape i povratak fokusa dolaze iz `modal-utils.ts`, isto kao za ostalih 12
   * dijaloga na ovoj stranici.
   *
   * ZASTO JE POLOZAJ U DOM-u DIO UGOVORA: `setBackgroundInert` postavlja `inert` na `header.topbar`,
   * `main` i `footer`. List ostavljen unutar `#wizardView` (koji je u `<main>`) postao bi inertan
   * ZAJEDNO s pozadinom, dakle nedostupan tipkovnicom. Svih 12 postojecih modala zato stoji izvan
   * `<main>`, i tvrdnja to mjeri izravno.
   */
  await page.goto('/rad/');
  await cekajApp(page);
  await page.locator('#fileInput').setInputFiles(FIXTURE);
  await expect(page.locator('#analyzeProfile .ap-kartica')).toBeVisible({ timeout: 20_000 });

  const izvanMaina = await page.locator('#profileSheet').evaluate((el) => !el.closest('main'));
  expect(izvanMaina, 'list unutar <main> bio bi inertan zajedno s pozadinom').toBe(true);

  // Klik ide kroz `klikniBezSkrolUtrke`, jer ga u WebKitu inace pregazi glatki skrol koji
  // Playwright pokrene dovodeci metu u vidno polje: `mousedown` padne na gumb, `mouseup` na
  // element 217 px nize, `click` nastane nad njihovim zajednickim pretkom i rukovatelj se ne
  // pozove, pa `#profileSheet` ostane `hidden` (`browser-matrix`, PR #110, run 35814568813).
  await klikniBezSkrolUtrke(page, page.locator('[data-change-profile]'));
  await expect(page.locator('#profileSheet')).toBeVisible();

  // Fokus je USAO u list. Ne tvrdi se KOJI je element, jer `trapModal` bira gumb zatvaranja, a to
  // je odluka dijeljenog helpera; ugovor je da fokus nije ostao iza panela.
  await expect(page.locator('#profileSheet')).toContainText('Profil fakulteta');
  // trapModal prenosi fokus odgođeno. Vidljivost lista može prethoditi tom prijenosu.
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('#profileSheet')), {
    message: 'fokus je ostao izvan lista, pa zamka ne drzi',
    timeout: 1_000,
  }).toBe(true);

  // Pozadina je stvarno inertna, ne samo vizualno prekrivena.
  await expect(page.locator('main')).toHaveAttribute('inert', '');

  // Izlaz tipkovnicom. Ovo je ono cega prije nije bilo.
  await page.keyboard.press('Escape');
  await expect(page.locator('#profileSheet')).toBeHidden();
  await expect(page.locator('main')).not.toHaveAttribute('inert', '');

  // Fokus se vraca na okidac, inace korisnik nakon zatvaranja pada na vrh dokumenta.
  const vracen = await page.evaluate(() =>
    !!document.activeElement?.closest('[data-change-profile]'));
  expect(vracen, 'fokus se nije vratio na "Promijeni"').toBe(true);
});

test('/rad/ traka koraka: na mobitelu postoji, u jednom retku, s natpisom samo na aktivnom', async ({ page }) => {
  /**
   * Do 2026-09-07 je traka ispod 720 px bila `display:none`, i razlog je bio stvaran: cetiri
   * natpisa se na 390 px lome u TRI retka i uzimaju 108 px pregiba (izmjereno). Posljedica je
   * ipak bila da mobilni korisnik nema NIKAKAV pokazatelj polozaja u toku, dok ga desktop ima.
   *
   * Od 2026-09-10 koraka su TRI, ne cetiri, i nose korisnicke faze umjesto koraka carobnjaka.
   *
   * Rjesenje nije bilo sakriti traku nego natpise. Brojevi nose redoslijed, natpis se cuva samo
   * na aktivnom koraku, i cijela informacija stane u jedan redak (40 px umjesto 108).
   *
   * MJERI SE ISCRTANO, NE `textContent`: prvo mjerenje je citalo tekst cvora i javilo sva cetiri
   * natpisa kao vidljiva, iako su tri bila `display:none`. Isti razred kao citanje popisa testova
   * umjesto rezultata: pogled tocan za ono sto mjeri, krivo procitan.
   */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/rad/');
  const traka = page.locator('.wizard-rail');
  await expect(traka).toBeVisible();

  const m = await traka.evaluate((r) => {
    const koraci = [...r.querySelectorAll('.rail-step')].map((s) => {
      const lbl = s.querySelector('.rail-lbl');
      return {
        y: s.getBoundingClientRect().y,
        natpisVidljiv: !!lbl && getComputedStyle(lbl).display !== 'none',
      };
    });
    return {
      visina: r.getBoundingClientRect().height,
      raspony: Math.max(...koraci.map((k) => k.y)) - Math.min(...koraci.map((k) => k.y)),
      snatpisom: koraci.filter((k) => k.natpisVidljiv).length,
      ukupno: koraci.length,
      prelijeva: r.scrollWidth > r.clientWidth + 1,
      aktivnih: r.querySelectorAll('[aria-current="step"]').length,
      skriveniOdCitaca: r.getAttribute('aria-hidden') === 'true',
    };
  });

  expect(m.ukupno, 'traka mora imati sve tri faze').toBe(3);
  // Traka je od 2026-09-10 IZLOZENA citacu ekrana (prije je bila `aria-hidden`), pa se to i
  // mjeri: tocno jedan korak nosi `aria-current`, inace bi dva "trenutacno" zvucala tocno.
  expect(m.aktivnih, 'tocno jedan korak smije biti oznacen kao trenutacni').toBe(1);
  expect(m.skriveniOdCitaca, 'traka vise ne smije biti aria-hidden').toBe(false);
  // Jedan redak: razlika u `y` je poravnanje osnovice, ne prelom. Prag od 8 px je iznad te
  // razlike (izmjereno 0,9 px) a daleko ispod visine retka (~22 px), pa razlikuje to dvoje.
  expect(m.raspony, 'koraci su se prelomili u vise redaka').toBeLessThan(8);
  expect(m.visina, 'traka je narasla preko jednog retka').toBeLessThan(56);
  expect(m.prelijeva, 'traka se vodoravno prelijeva').toBe(false);
  // Tocno JEDAN natpis: nula bi znacila da se ne zna gdje si, vise od jednog da se opet lome.
  expect(m.snatpisom, 'natpis mora nositi tocno aktivni korak').toBe(1);
});

test('/rad/ faza carobnjaka: kroz cijeli tok je vidljiv TOCNO jedan prikaz', async ({ page }) => {
  /**
   * `wizard-view.ts` se predstavlja kao JEDINI PISAC PRIKAZA, ali do 2026-09-07 su ga dva mjesta
   * zaobilazila: `setWizardStep` je upisivao `dataset.step` izravno (bez jamstva da je carobnjak
   * uopce vidljiv), a `backToWizardFromResult` je rucno gasio `#resultView` i palio `#wizardView`.
   * Ta dva `classList` poziva bila su tocno ona "disciplina pozivatelja" koju uvod tog modula
   * navodi kao razlog svog postojanja.
   *
   * Invarijanta se mjeri NA SVAKOM KORAKU toka, ne jednom na kraju: kvar dva istovremeno vidljiva
   * prikaza je prolazan i tek ga hod kroz stanja moze uhvatiti.
   */
  const jedan = async (gdje: string) => {
    const vidljivi = await page.evaluate(() =>
      ['wizardView', 'progressView', 'resultView', 'repairView']
        .filter((id) => { const el = document.getElementById(id); return el && !el.classList.contains('hidden'); }));
    expect(vidljivi, `${gdje}: vidljivo ${vidljivi.length} prikaza umjesto jednog (${vidljivi.join(',')})`)
      .toHaveLength(1);
    return vidljivi[0];
  };

  await page.goto('/rad/');
  expect(await jedan('na dolasku')).toBe('wizardView');

  await cekajApp(page);
  await odbijAnalitiku(page); // vidi NALAZ C: potvrda profila zna zavrsiti iza trake privole
  await page.locator('#fileInput').setInputFiles(FIXTURE);
  await cekajKorak(page, '2');
  expect(await jedan('poslije uploada')).toBe('wizardView');

  // Pokretanje: analiza pa nalaz. Potvrda je primarna akcija od spajanja koraka 2 i 3.
  await expect(page.locator('#analyzeProfile .ap-kartica')).toBeVisible({ timeout: 20_000 });
  await jedan('s karticom potvrde');
  await potvrdiProfil(page);
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 90_000 });
  expect(await jedan('na nalazu')).toBe('resultView');

  // POVRATAK JE ONO STO JE PUKLO: stari put je rucno gasio jedan prikaz i palio drugi, pa je
  // propust jednog poziva ostavljao dva vidljiva. Sada ide kroz `renderView`.
  const natrag = page.locator('#resultBackProfile');
  if (await natrag.count()) {
    // `renderResult` zove `scrollIntoView({behavior:'smooth'})`, pa je u WebKitu stranica jos u
    // glatkom skrolu kad nalaz postane vidljiv; obicni `click()` zavrsi nad drugim elementom i
    // rukovatelj se ne pozove (`#wizardView` ostaje `hidden`). Vidi `stabilan-skrol.ts`.
    await klikniBezSkrolUtrke(page, natrag);
    await expect(page.locator('#wizardView')).toBeVisible();
    expect(await jedan('poslije povratka s nalaza')).toBe('wizardView');
  }
});

test('/rad/?resultRenderer=legacy ekran provjere: faze i ime dokumenta, bez postotka i bez spinnera', async ({ page }) => {
  /**
   * Brif vlasnika: manje osjecaja loading screena, vise osjecaja stvarnog pregleda rada. Do
   * 2026-09-07 su ovdje bili spinner, "Analiziram dokument...", traka napretka, "0%" i snop od
   * 12 listova s ravninom skena.
   *
   * POSTOTAK JE ONO STO SE NE SMIJE VRATITI. Motor ga daje kao PRAG faze, ne kao mjeru preostalog
   * vremena; ispisan broj bi tvrdio preciznost koju nema. Tvrdnja gleda cijeli vidljivi tekst
   * prikaza, ne pojedini element, jer bi provjera po ID-u prosla cim se broj preseli drugamo.
   */
  /**
   * UZROK (izmjereno na CI-ju, webkit, 2026-09-13): `startSpeculativeAnalysis` (app.ts, retci
   * 1000-1011) krece 450 ms nakon promjene u `#wizardView`, dakle odmah nakon odabira datoteke,
   * dok korisnik jos potvrdjuje profil. Fixture je sitan, worker tipicno gotov za 0,3-0,8 s
   * (vidi komentar u analyze-docx-client.ts), pa na brzom CI stroju spekulacija zna zavrsiti
   * PRIJE klika na potvrdu. `runAnalysis` (app.ts oko retka 1019, `_specHit`) tada posvoji vec
   * GOTOV `_spec.promise`, pa `renderView('analiza')` postavi `#progressView` vidljivim i odmah
   * ga skine u ISTOJ mikrozadaci: prvo Playwright ocitanje vec zatekne `resultView`. Prvi pokusaj
   * je zato vidio 30 ocitanja "hidden" kroz punih 15 s (retry na ISTOM commitu prolazi, jer je
   * drugi stroj/trenutak sporiji; lokalno na Windowsu isto prolazi).
   *
   * POPRAVAK ostaje deterministican bez slabljenja tvrdnje: MREZNI zahtjev za skriptu workera
   * (jedini mrezni trag analize; sama provjera dokumenta je lokalna) STOJI dok test ne izmjeri
   * ekran provjere, pa spekulacija sigurno jos traje kad klik na potvrdu stigne. Fiksno kasnjenje
   * od 2,5 s pucalo bi cim potvrda profila potraje dulje (isti kvar kao Codex Z33-08), pa je
   * zamijenjeno cekanjem na stanje.
   */
  let pustiWorker: () => void = () => {};
  const pusten = new Promise<void>((r) => { pustiWorker = r; });
  await page.route('**/analyze-docx.worker*', async (route) => {
    await pusten;
    await route.continue();
  });

  // Z33 (analiza uzivo) je ZAMIJENILA ovaj popis faza na zadanom prikazu; njegov tok mjeri
  // `analysis-live.spec.ts`. Stari zaslon ostaje dostupan iza `?resultRenderer=legacy`, kao i stari
  // ekran rezultata, pa ovaj test i dalje cuva njegova obecanja (faze, proslo vrijeme, bez postotka).
  await page.goto('/rad/?resultRenderer=legacy');
  await cekajApp(page);
  await odbijAnalitiku(page); // vidi NALAZ C: potvrda profila zna zavrsiti iza trake privole
  await page.locator('#fileInput').setInputFiles(FIXTURE);
  await expect(page.locator('#analyzeProfile .ap-kartica')).toBeVisible({ timeout: 20_000 });
  await potvrdiProfil(page);

  const pv = page.locator('#progressView');
  await expect(pv.locator('.z33')).toHaveCount(0);
  await expect(pv).toBeVisible({ timeout: 15_000 });

  await expect(pv.locator('.pv-file')).toHaveText(path.basename(FIXTURE));
  await expect(pv.locator('h3')).toHaveText('Provjeravam rad');
  await expect(pv.locator('.pv-local')).toContainText('ne napušta uređaj');
  await expect(pv.locator('#cancelAnalysisBtn')).toHaveText('Prekini provjeru');

  const stanje = await pv.evaluate((v) => {
    const faze = [...v.querySelectorAll('.pscan__phase')];
    return {
      ukupno: faze.length,
      aktivnih: faze.filter((li) => (li as HTMLElement).dataset.state === 'active').length,
      // Gotova faza mora pokazivati PROSLO vrijeme, dakle drugi tekst od onoga koji motor salje.
      gotoviProslo: faze
        .filter((li) => (li as HTMLElement).dataset.state === 'done')
        .every((li) => {
          const sad = li.querySelector('.pscan__sad') as HTMLElement | null;
          const bilo = li.querySelector('.pscan__bilo') as HTMLElement | null;
          return !!sad && !!bilo && getComputedStyle(sad).display === 'none'
            && getComputedStyle(bilo).display !== 'none';
        }),
      tekst: (v as HTMLElement).innerText,
      spinnera: v.querySelectorAll('.spinner, .progress-track, #progressBar, #progressPercent').length,
    };
  });

  expect(stanje.ukupno, 'popis mora nositi sve faze motora').toBe(7);
  expect(stanje.aktivnih, 'najvise jedna faza smije biti aktivna').toBeLessThanOrEqual(1);
  expect(stanje.gotoviProslo, 'gotova faza mora biti u proslom vremenu').toBe(true);
  expect(stanje.spinnera, 'spinner, traka ili postotak su se vratili').toBe(0);
  expect(stanje.tekst, `postotak je ponovno na ekranu: ${stanje.tekst}`).not.toMatch(/\d+\s*%/);
  pustiWorker();
});

test('/rad/ nalaz: sazetak nadjacava ocjenu, i to se mjeri omjerom a ne dojmom', async ({ page }) => {
  /**
   * Brif vlasnika: "Lekta nije Grammarly score dashboard. Najveca vrijednost nije 'Tvoj rad ima
   * 71/100' nego 'Nasao sam sest stvari. Tri mogu popraviti automatski.'" Do 2026-09-07 je ocjena
   * bila tamni uredaj 321x353 px s halo prstenom, a nalazi su pocinjali na y=690, ispod pregiba.
   *
   * MJERI SE OMJER VELICINE FONTA, i to je nauceno na ovoj izmjeni. Prva izvedba je IZGLEDALA
   * ispravno: sazetak lijevo velik, ocjena desno mala. Mjerenje je pokazalo obrnuto, 30,4 naspram
   * 38,4 px, jer je naslov dug redak a ocjena jedna brojka. Oko je vidjelo hijerarhiju koje nije
   * bilo. Tvrdnja o "izgleda sporedno" bez brojke ne vrijedi nista.
   */
  await page.goto('/rad/');
  await cekajApp(page);
  await odbijAnalitiku(page); // vidi NALAZ C: potvrda profila zna zavrsiti iza trake privole
  await page.locator('#fileInput').setInputFiles(FIXTURE);
  await expect(page.locator('#analyzeProfile .ap-kartica')).toBeVisible({ timeout: 20_000 });
  await potvrdiProfil(page);
  await expect(page.locator('#resultView')).toBeVisible({ timeout: 90_000 });

  const sazetak = page.locator('[data-finding-summary]');
  await expect(sazetak).toBeVisible();

  /**
   * Z8 JE PREMJESTIO OCJENU, pa je i mjera morala za njom.
   *
   * Do Z8 je ocjena stajala u samom sazetku (`.fsum-ocjena b`) i mjerio se omjer velicine fonta
   * prema naslovu sazetka. Od Z8 sazetak ocjenu ne crta (`findingSummaryHtml(..., {ocjena:false})`),
   * nego je crta prsten presude desno na listu. Stara izvedba te mjere je zato mjerila NEPOSTOJEC
   * element: pomocna funkcija je za promasen selektor vracala `0`, pa je `naslovPx > 0` bilo
   * trivijalno istinito, a `naslovPx / 0` je `Infinity`, sto je zadovoljavalo svaki prag. Gard je
   * javljao zeleno a nije mjerio nista (isti razred kvara kao `docs/incidents`, gard koji tiho
   * ugasi ono sto stiti).
   *
   * `px()` zato vise NE progutava promasaj: nepostojec element ruši tvrdnju umjesto da je ucini
   * vakuumskom. Sama tvrdnja o hijerarhiji se seli s velicine fonta na ono sto Z8 jamci i sto se
   * da provjeriti bez piksela: ocjena postoji TOCNO JEDNOM na ekranu, u prstenu, a sazetak i
   * presuda stoje PRIJE nje u toku citanja. Omjer velicina se namjerno vise ne tvrdi: prsten je
   * po predlosku fiksnih 132 px sa `3.1rem` brojkom, dakle na uskim sirinama veci od naslova
   * sazetka, pa bi stari prag ovdje bio tvrdnja protiv same odluke Z8.
   */
  const m = await page.evaluate(() => {
    const px = (s: string) => {
      const e = document.querySelector(s);
      if (!e) throw new Error(`nema elementa za mjerenje: ${s}`);
      return parseFloat(getComputedStyle(e).fontSize);
    };
    const razine = [...document.querySelectorAll('.fsum-razina b')].map((b) => Number(b.textContent));
    const naslov = document.querySelector('.fsum-naslov')?.textContent ?? '';
    const redoslijed = (a: string, b: string) => {
      const prvi = document.querySelector(a);
      const drugi = document.querySelector(b);
      if (!prvi || !drugi) return false;
      return (prvi.compareDocumentPosition(drugi) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    };
    return {
      naslovPx: px('.fsum-naslov'),
      // Ocjena zivi u prstenu presude; tvrdnja pada ako se vrati i u sazetak, jer bi ekran tada
      // nosio DVA mjeraca iste stvari.
      ocjenaUSazetku: document.querySelectorAll('.fsum-ocjena').length,
      ocjenaMjesta: document.querySelectorAll('#resultView [data-cockpit-score]').length,
      sazetakPrijeOcjene: redoslijed('[data-finding-summary]', '.cockpit-ring__core'),
      presudaPrijeOcjene: redoslijed('[data-cockpit-verdict-title]', '.cockpit-ring__core'),
      zbrojRazina: razine.reduce((a, b) => a + b, 0),
      naslovBroj: Number(naslov.match(/^\d+/)?.[0] ?? NaN),
      // Tamni uredaj s halom je ono sto je zamijenjeno; njegov povratak je regresija.
      halo: document.querySelectorAll('#resultView [class*="halo"]').length,
    };
  });

  expect(m.naslovPx, 'naslov sazetka mora biti stvarno iscrtan').toBeGreaterThan(0);
  expect(m.ocjenaUSazetku, 'ocjena se vratila u sazetak, pa ekran ima dva mjeraca iste stvari').toBe(0);
  expect(m.ocjenaMjesta, 'ocjena mora postojati tocno jednom na ekranu').toBe(1);
  expect(m.presudaPrijeOcjene, 'presuda mora doci PRIJE ocjene u toku citanja').toBe(true);
  expect(m.sazetakPrijeOcjene, 'sazetak mora doci PRIJE ocjene u toku citanja').toBe(true);

  // REDOSLIJED SE MJERI NA VISE SIRINA, i to je nauceno kad je CI (mobile-chromium) oborio prvu
  // izvedbu ovog testa: prag je vrijedio samo na zatecenoj sirini projekta. Ispod 780 px se list
  // presude slaze u JEDAN stupac (`result-visuals.css`), pa je bas ondje najlakse da prsten
  // zavrsi iznad sazetka. Iznad tog praga je prsten SUSJEDNI STUPAC, pa okomiti odnos ondje nista
  // ne znaci i namjerno se ne tvrdi.
  for (const w of [390, 700]) {
    await page.setViewportSize({ width: w, height: 900 });
    const redom = await page.evaluate(() => {
      const sazetak = document.querySelector('[data-finding-summary]');
      const prsten = document.querySelector('.cockpit-ring__core');
      if (!sazetak || !prsten) throw new Error('nema sazetka ili prstena na ekranu');
      return sazetak.getBoundingClientRect().top <= prsten.getBoundingClientRect().top;
    });
    expect(redom, `na ${w} px ocjena stoji iznad sazetka`).toBe(true);
  }
  expect(m.halo, 'tamni mjerac s halom se vratio').toBe(0);
  // Razine su particija po ozbiljnosti: moraju se zbrojiti u broj iz naslova. Ako se ikad u taj
  // stupac uvuce redak s druge osi (npr. automatski popravci), ova tvrdnja pada.
  expect(m.zbrojRazina, 'razine se ne zbrajaju u naslov, pa je u stupac usla druga os').toBe(m.naslovBroj);
});

/**
 * Z7: ULAZNI EKRAN `/` PO PREDLOSKU (design/handoff/ALIGNMENT.md, odjeljak Z7).
 *
 * Papir je preslozen u OBRAZAC: zaglavlje s brojem lista, pecat stanja, veci naslov, tri koraka
 * postupka, sitni otisak u podnozju, gumb po mjeri predloska i jedan redak ispod papira. Preuzet
 * je samo RASPORED predloska; glasove je odlukom vlasnika 2026-09-26 (Z7 opcija a)
 * zamijenio CIJELI proizvod, pa ih ulaz ne bira sam.
 *
 * ODLUKA O MONOU JE OBRNUTA, i to je izmjena a ne ispravak. Paket 1 je mete koje `design/README.md`
 * drzi podatkovnima (broj lista, oznake, pecat, brojevi koraka) crtao glasom sucelja, jer bi
 * `var(--mono)` tada dovukao jos jedan webfont na PRVU stranicu proizvoda. Paket 2 tu pretpostavku
 * ukida: ulaz ucitava iste dvije obitelji kao svaka druga ruta, pa mono ovdje nije nov font nego
 * onaj koji je ionako u paketu. Tvrdnja da list ne referencira `var(--mono)` uklonjena je zajedno
 * sa svojim razlogom. Gard nad lancem ostaje `tests/entry-fonts.test.ts`.
 *
 * TRI RAZINE, ODVOJENO:
 *   1. MARKUP: postoji li svaki od sedam elemenata i nosi li DOSLOVAN tekst, s dijakritikom, te
 *      ima li papir kao gumb IZRECENO pristupacno ime. Tekst se cita iz stvarnog `index.html`
 *      kroz happy-dom, ne regexom, jer je predmet tvrdnje ono sto korisnik vidi.
 *   2. CSS: nijedna nova obitelj (samo dva tokena), nijedan lijevi rub deblji od hairlinea, pecat
 *      bez animacije i U TOKU. Mutacije: podmetnut `Instrument Serif` mora pasti u OBA zapisa
 *      (`font-family:` i kratica `font:`), a deblji rub i pod imenima `-width` i `inline-start`.
 *   3. BROJ LISTA: mjeri se IZVODJENJEM nad pohranom, u tri stanja, uz zasebnu tvrdnju o tome
 *      CIJI je to broj. Jedan sretan slucaj ne bi razlikovao ispravan izracun od konstante.
 *
 * Citanje s diska normalizira CR: repo ima `core.autocrlf` (CLAUDE.md), pa ista datoteka iz istog
 * commita ima dvije velicine ovisno o tome kako je stablo materijalizirano.
 *
 * Z32 (ALIGNMENT, varijanta B) ZAMJENJUJE RASPORED Z7, a copy lista (naslov, podnaslov, podnozje)
 * ostavlja. Tvrdnje koje je Z32 legitimno promijenio nose biljesku "Z32:" s razlogom; nova
 * ponasanja (pribor, vrata, pecati, tragovi) mjeri `tests/intake-live.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ulazniListBroj, prikaziUlazniListBroj } from '../src/routes/intake/list-number';
import { STORAGE_KEYS } from '../src/shared/browser-storage';

const ROOT = resolve(__dirname, '..');
const read = (f: string): string => readFileSync(resolve(ROOT, f), 'utf8').replace(/\r/g, '');

const HTML = read('index.html');
const CSS = read('src/routes/intake/intake.css');

it('upload prethodi neobaveznom roku u DOM i tipkovnickom slijedu, izvan klikabilnog papira', () => {
  const doc = ulaz();
  const rok = doc.querySelector('#intakeRok')!;
  const upload = doc.querySelector('.intake-paper__gumb')!;
  expect(upload.compareDocumentPosition(rok) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(rok.closest('#intakeDropzone')).toBeNull();
  expect(doc.querySelectorAll('#intakeRok')).toHaveLength(1);
});

/**
 * KOMENTARI NISU KOD, i to je u ovom repozitoriju vec izmjereno (gard nad UX specovima prijavljivao
 * je FANTOM zbog biljeske koja opisuje samo pravilo; isto za graf modula, gdje su uvozi u
 * komentarima davali 17 ciklusa kojih je stvarnih bilo nula). Tvrdnje o ODSUTNOSTI stare oznake
 * zato gledaju markup i stil BEZ komentara: obrazlozenje smije imenovati ono sto je uklonjeno.
 */
const bezHtmlKomentara = (html: string): string => html.replace(/<!--[\s\S]*?-->/g, ' ');
const bezCssKomentara = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, ' ');

/** Stvarni markup ulaza u happy-dom-u, bez `<script>` oznaka (module loader ih odbija). */
function ulaz(): Document {
  const tijelo = HTML.slice(HTML.indexOf('<body'), HTML.lastIndexOf('</body>'));
  const markup = tijelo.slice(tijelo.indexOf('>') + 1).replace(/<script[\s\S]*?<\/script>/g, '');
  const doc = document.implementation.createHTMLDocument('ulaz');
  doc.body.innerHTML = markup;
  return doc;
}

/** Vidljivi tekst elementa, s razmacima svedenim na jedan: prijelomi retka nisu ugovor. */
const tekst = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('Z7 papir ulaza: sedam elemenata predloska', () => {
  const doc = ulaz();

  it('zaglavlje obrasca nosi knjigu lijevo, broj i stanje desno', () => {
    const zaglavlje = doc.querySelector('.intake-zaglavlje');
    expect(zaglavlje, 'nema zaglavlja obrasca').not.toBeNull();
    const polja = [...zaglavlje!.children].map((el) => tekst(el));
    expect(polja).toEqual(['Lekta · Ulazni list', 'Nº 0001 · Nepregledano']);
    // Pocetna vrijednost je u HTML-u, pa stranica bez JS-a nije prazna niti trzne redak.
    expect(tekst(doc.querySelector('[data-intake-list-broj]'))).toBe('0001');
  });

  it('pecat je DEKORATIVAN: aria-hidden, bez uloge i bez fokusa', () => {
    const pecat = doc.querySelector('.intake-pecat');
    expect(pecat, 'nema pecata').not.toBeNull();
    expect(tekst(pecat)).toBe('Čeka provjeru');
    // Tekst je u markupu pisan malim slovima, a velika slova radi CSS (`text-transform`), kao u
    // predlosku. Gard mjeri oboje, da se ne izgubi ni tekst ni njegov izgled.
    expect(CSS).toMatch(/\.intake-pecat\{[^}]*text-transform:uppercase/);
    expect(pecat!.getAttribute('aria-hidden')).toBe('true');
    expect(pecat!.hasAttribute('role')).toBe(false);
    expect(pecat!.hasAttribute('tabindex')).toBe(false);
    // Znacenje "jos nije pregledano" vec nosi zaglavlje, pa citac ekrana koji pecat s pravom
    // preskoci ne gubi nista. To vrijedi TEK od pregleda Z7 nize (do njega je zaglavlje bilo
    // potomak gumba, dakle jednako nedostupno kao pecat); vidi describe "zaglavlje, kicker,
    // naslov i uvod nisu u gumbu" nize.
    expect(tekst(doc.querySelector('.intake-zaglavlje'))).toContain('Nepregledano');
  });

  it('naslov je i dalje jedan H1, s lokalnim Z7 predefiniranjem velicine', () => {
    const naslovi = [...doc.querySelectorAll('h1')];
    expect(naslovi).toHaveLength(1);
    expect(tekst(naslovi[0])).toBe('Lekta: ubaci rad.');
    expect(tekst(naslovi[0])).toContain('Lekta');
    expect(naslovi[0].id).toBe('intakeTitle');
    expect(CSS).toMatch(/\.intake-title\{[^}]*font-size:clamp\(40px,7vw,120px\)/);
    expect(CSS).toMatch(/\.intake-title\{[^}]*line-height:\.92/);
    expect(CSS).toMatch(/\.intake-title\{[^}]*letter-spacing:-\.02em/);
    // Z5 token se NE dira: mijenjao bi svaku drugu rutu.
    expect(CSS, 'ljestvica se ne smije redefinirati u pilot listu').not.toMatch(/--fs-display\s*:/);
  });

  it('Z32: tri koraka Z7 su UKLONJENA, a obecanje o uredjaju ostaje na listu PRIJE klika', () => {
    // Z32 mijenja ovu tvrdnju, ne kvar: predlozak B (`design/templates/intake-live/IntakeLive.dc.html`)
    // tri koraka nema, a nalog Z32 od copyja Z7 izricito cuva samo naslov, podnaslov i podnozje.
    // Razlog zbog kojeg su koraci bili NA papiru (obecanje se cita prije klika) i dalje vrijedi, pa
    // se mjeri na onome sto ga sada nosi: podnozje lista, koje je unutar poziva, iznad svakog klika.
    expect(bezHtmlKomentara(HTML), 'koraci Z7 su se vratili na list').not.toContain('intake-koraci');
    expect(bezCssKomentara(CSS), 'stil koraka Z7 je ostao bez markupa').not.toContain('.intake-koraci');
    const foot = doc.querySelector('.intake-poziv [data-intake-foot]');
    expect(foot, 'obecanje o uredjaju je ispalo s lista').not.toBeNull();
    expect(tekst(foot)).toContain('Dokument ostaje na uređaju');
    // KONTROLA: gard bi koracima nasao ime da ga ima; tvrdnja o odsutnosti bez ovoga ne dokazuje nista.
    expect(`${HTML}<ol class="intake-koraci"></ol>`).toContain('intake-koraci');
  });

  it('podnozje papira ZAMJENJUJE bravu, s obje polovice obecanja', () => {
    const foot = doc.querySelector('[data-intake-foot]');
    expect(foot, 'nema podnozja papira').not.toBeNull();
    expect([...foot!.children].map((el) => tekst(el)))
      .toEqual(['Dokument ostaje na uređaju', 'Provjeravamo formu, ne sadržaj']);
    // Stari oblik mora NESTATI iz CIJELE datoteke, komentare ukljucujuci (pregled Z7, 2026-09-20).
    // Do sada je gard prikivao komentar koji ime spominje, pa bi njegovo uredjivanje rusilo test
    // koji o markupu nista ne tvrdi. Obrazlozenje uklanjanja pripada poruci commita, ne markupu.
    expect(HTML, '.intake-brava je ostala u markupu').not.toContain('intake-brava');
    expect(bezCssKomentara(CSS), '.intake-brava je ostala u stilu').not.toContain('.intake-brava');
    // KONTROLA: gard bi ime pronasao da ga ima; tvrdnja o odsutnosti bez ovoga ne dokazuje nista.
    expect(`${HTML}<span class="intake-brava"></span>`, 'gard ne vidi ni podmetnuto ime')
      .toContain('intake-brava');
  });

  it('CTA nosi MJERU predloska (14px, .02em), ali postojeci glas', () => {
    const cta = doc.querySelector('.intake-cta');
    expect(cta, 'nema CTA-a').not.toBeNull();
    expect(tekst(cta)).toBe('Odaberi .docx');
    // Od 2026-10-06 rok je neobavezan kontekst: staticki markup je vec spreman za upload,
    // a JS samo potvrduje isto pravilo. Time nema prvog kadra koji lazno trazi rok.
    expect(tekst(doc.querySelector('.intake-hint'))).toBe('ili ispusti dokument ovdje');
    expect(doc.querySelector('.intake-paper__gumb')!.getAttribute('aria-disabled')).toBe('false');
    // Isti redak: oboje su ista radnja izvedena na dva nacina.
    const akcija = doc.querySelector('.intake-akcija');
    expect(akcija, 'nema retka radnje').not.toBeNull();
    expect(akcija!.querySelector('.intake-cta')).not.toBeNull();
    expect(akcija!.querySelector('.intake-hint')).not.toBeNull();
    // GLAS JE MONO, kako predlozak i trazi: gumb je pecat, ne recenica. Do paketa 2 je ovdje
    // stajala obrnuta tvrdnja, jer ulaz mono tada nije ucitavao pa bi token pao na sustavni
    // `ui-monospace`. Mjera predloska (14px, .02em) vrijedi i dalje, uz pismo.
    expect(CSS).toMatch(/\.intake-cta\{[^}]*font-family:var\(--mono\)/);
    expect(CSS).toMatch(/\.intake-cta\{[^}]*font-size:14px/);
    expect(CSS).toMatch(/\.intake-cta\{[^}]*letter-spacing:\.02em/);
    expect(CSS).toMatch(/\.intake-cta\{[^}]*border-radius:var\(--radius-btn-lg\)/);
  });

  it('ispod papira stoji JEDAN redak, s granicom uploada i s "Kako radi?"', () => {
    const meta = doc.getElementById('intakeMeta');
    expect(meta, 'nema retka ispod papira').not.toBeNull();
    expect(tekst(meta)).toBe('.docx · do dopuštene veličine · bez prijave · Kako radi?');
    // Granica uploada OSTAJE (predlozak je nije imao jer ne zna za uredajno ovisan iznos).
    expect(meta!.querySelector('[data-upload-limit]')).not.toBeNull();
    expect(meta!.querySelector('a[href="/saznaj-vise/#how"]')).not.toBeNull();
    // Dva odvojena retka spojena su u jedan: stari `.intake-links` vise ne postoji.
    expect(bezHtmlKomentara(HTML)).not.toContain('intake-links');
    expect(bezCssKomentara(CSS)).not.toContain('.intake-links');
    expect(CSS).toMatch(/\.intake-meta\{[^}]*font-family:var\(--ui\)/);
  });

  it('papir kao gumb ima IZRECENO ime, ne skupljeno iz sadrzaja', () => {
    // `role="button"` po accname racuna ime iz potomaka. Z7 je na papir dodao zaglavlje, tri pune
    // recenice koraka i podnozje, pa bi citac ekrana pri svakom fokusu izgovorio ~55 rijeci kao
    // IME JEDNOG GUMBA. `aria-label` prekida to racunanje.
    // Od pregleda Z7 ulogu nosi UNUTARNJI omotac, a papir je ostao ploha koja hvata klik i
    // ispustanje; vidi describe "koraci i podnozje nisu u gumbu" nize. Ime se zato mjeri ondje
    // gdje uloga stvarno stoji, inace bi gard cuvao ime elementa koji vise nije gumb.
    const papir = doc.getElementById('intakeDropzone');
    expect(papir, 'nema papira').not.toBeNull();
    expect(papir!.getAttribute('role'), 'papir opet nosi ulogu gumba, pa su mu koraci prezentacijski')
      .toBeNull();
    const dz = doc.querySelector('.intake-paper__gumb');
    expect(dz, 'nema gumba na papiru').not.toBeNull();
    expect(dz!.getAttribute('role')).toBe('button');
    const ime = dz!.getAttribute('aria-label') ?? '';
    expect(ime, 'papir kao gumb nema izreceno ime').not.toBe('');
    // JEDNA RADNJA, JEDNO IME: gornja granica je mjera, ne ukus. Sadrzaj papira je ~55 rijeci, pa
    // bilo koja vrijednost ispod dvadesetak rijeci dokazuje da ime NIJE skupljeno iz njega.
    expect(ime.split(/\s+/).length, `ime gumba je predugo: "${ime}"`).toBeLessThanOrEqual(12);
    // Tekst koraka i podnozja NE smije biti dio imena.
    for (const dio of ['Ne treba prijava', 'Dokument ne odlazi', 'Provjeravamo formu']) {
      expect(ime, `ime gumba je pokupilo sadrzaj papira: ${dio}`).not.toContain(dio);
    }
    // Ime mora govoriti o radnji koja se izvodi klikom, inace je krace ali netocno.
    expect(ime.toLowerCase()).toContain('.docx');
    // KONTROLA: sadrzaj papira i dalje STOJI, samo vise nije natpis gumba. Z32: koraka vise nema,
    // pa kontrolu nosi podnozje lista.
    expect(tekst(doc.querySelector('[data-intake-foot]'))).toContain('Provjeravamo formu');
  });
});

/**
 * TIPOGRAFIJA I OBLIK: gard nad ODSUTNOSCU.
 *
 * Odluka vlasnika za Z7 je opcija (b): predlozak se preuzima kao raspored, pisma ostaju. Novo ime
 * obitelji je tiho (CSS ne prijavljuje ni nepostojeci token ni obitelj bez `@font-face`), pa se
 * mjeri popis SVIH `font-family` vrijednosti u listu, a ne prisutnost jednog imena.
 */
describe('Z7 intake.css: nijedna nova obitelj, nijedan obojeni rub', () => {
  /**
   * Tokeni vrijednosti, razdvojeni razmakom IZVAN zagrada.
   *
   * Rucni obilazak, ne regex: `var(--fs-kicker)/1.3` i `color-mix(in srgb, a 10%, b)` nose i
   * razmake i kose crte unutar zagrada, a ovaj repozitorij ima izmjeren razred kvara u kojem se
   * escape izgubi pri gradnji regexa kroz alat (CLAUDE.md, gard nad `git commit`). Brojanje
   * dubine tu zamku nema.
   */
  function tokeni(vrijednost: string): string[] {
    const out: string[] = [];
    let buf = ''; let dubina = 0;
    for (const ch of vrijednost.trim()) {
      if (ch === '(') dubina += 1;
      else if (ch === ')') dubina -= 1;
      if (dubina === 0 && /\s/.test(ch)) { if (buf) { out.push(buf); buf = ''; } continue; }
      buf += ch;
    }
    if (buf) out.push(buf);
    return out;
  }

  /** Vrijednosti koje ne imenuju nijedno pismo: CSS kljucne rijeci nisu obitelj. */
  const KLJUCNE = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);

  /**
   * Obitelj iz KRATICE `font:`, po OBLIKU a ne po poziciji.
   *
   * Kratica je `font: [stil] [tezina] <velicina>[/<visina>] <obitelj>`, pa je obitelj sve iza
   * zadnjeg tokena koji nosi velicinu. Token velicine se prepoznaje po tome sto sadrzi kosu crtu
   * (`19px/1`, `var(--fs-kicker)/1.3`) ili je duljina, postotak, odnosno izracun.
   */
  function obiteljIzKratice(vrijednost: string): string | null {
    const t = tokeni(vrijednost);
    const jeVelicina = (x: string): boolean =>
      x.includes('/') || /^[+-]?[0-9.]+(px|rem|em|%|vw|vh|pt|ch|ex)?$/i.test(x)
      || /^(clamp|calc|min|max)\(/i.test(x);
    let zadnja = -1;
    for (let i = 0; i < t.length; i += 1) if (jeVelicina(t[i])) zadnja = i;
    const rep = t.slice(zadnja + 1).join(' ').trim();
    return rep || null;
  }

  /**
   * Svaka obitelj koju list imenuje, kroz OBA oblika zapisa.
   *
   * DO PREGLEDA Z7 JE OVDJE STAJALO SAMO `font-family:`, uz biljesku da list kraticu ne koristi.
   * Biljeska je bila netocna: `intake.css` kraticu koristi cetiri puta, a dvije od tih uporaba
   * postavljaju obitelj (`.intake-kicker`, `.intake-karta-znak`). Izmjereno podmetanjem:
   * `font:italic 500 var(--fs-kicker)/1.3 'Instrument Serif',serif` NIJE mijenjao izlaz, pa je
   * tvrdnja ostajala zelena nad listom koji uvodi odbijeno pismo. Mutacija ispod pokriva oba
   * oblika; bez nje gard cuva samo zapis koji datoteka rjedje koristi.
   */
  function obitelji(css: string): string[] {
    const cist = bezCssKomentara(css);
    const nalazi: string[] = [];
    for (const m of cist.matchAll(/(?:^|[;{\s])font-family\s*:\s*([^;}]+)/g)) nalazi.push(m[1].trim());
    for (const m of cist.matchAll(/(?:^|[;{\s])font\s*:\s*([^;}]+)/g)) {
      const obitelj = obiteljIzKratice(m[1]);
      if (obitelj) nalazi.push(obitelj);
    }
    return [...new Set(nalazi.filter((v) => !KLJUCNE.has(v.toLowerCase())))].sort();
  }

  /**
   * Lijevi rubovi koji NISU hairline od 1px (design/README.md, tvrdo pravilo boje 3).
   *
   * Cetiri zapisa, ne jedan: `border-left`, `border-left-width` i logicki `border-inline-start`
   * (uz njegovu `-width` inacicu) daju isti obojeni stupac uz karticu. Pregled Z7 je pokazao da je
   * gard hvatao samo prvi, pa bi ista zabrana pala cim se napise drugim imenom.
   */
  function debeliLijeviRubovi(css: string): string[] {
    return [...bezCssKomentara(css).matchAll(/border-(?:left|inline-start)(?:-width)?\s*:\s*([^;}]+)/g)]
      .map((m) => m[1].trim())
      .filter((v) => !/^1px\b/.test(v));
  }

  it('sve obitelji dolaze iz TOKENA, nijedna nije upisana imenom', () => {
    // Tri tokena, i sva tri su alias-lanci nad ISTE DVIJE obitelji: `--display-serif` je serif,
    // `--mono` je mono, a `--ui` je od Z7 (paket 2) alias na `--mono`. Ime obitelji se u ovom
    // listu ne smije pojaviti ni u jednom od tri zapisa; koja je obitelj iza tokena, mjeri
    // `tests/entry-fonts.test.ts`.
    expect(obitelji(CSS)).toEqual(['var(--display-serif)', 'var(--mono)', 'var(--ui)']);
  });

  it('mete obrasca crtaju se MONOOM, a recenice ne', () => {
    // OVO JE IZMJENA ODLUKE IZ PAKETA 1, NE ISPRAVAK KVARA. Tada je ovdje stajala obrnuta tvrdnja
    // (list ne smije referencirati `var(--mono)`), jer ulaz mono nije ucitavao pa bi token pao na
    // sustavni `ui-monospace`. Sada ga ucitava, pa mete idu na mono kako predlozak i trazi.
    // Z32: `.intake-korak-br` je otisao s koracima; `.intake-rok-pecat` je nova meta iste vrste.
    const MONO = ['.intake-zaglavlje', '.intake-pecat', '.intake-foot', '.intake-cta'];
    for (const selektor of MONO) {
      expect(blokZa(CSS, selektor), selektor).toContain('var(--mono)');
    }
    // RECENICA NIJE OZNAKA: `design/README.md` mono za recenice izricito zabranjuje. Ovo je druga
    // polovica iste odluke; do Z32 ju je nosio tekst koraka, koji je otisao, pa je nosi uvod lista.
    expect(blokZa(CSS, '.intake-lead'), 'uvod je recenica, ne oznaka').toContain('var(--display-serif)');
    expect(blokZa(CSS, '.intake-lead')).not.toContain('var(--mono)');
    // MUTACIJA: mono vracen na glas sucelja gard mora VIDJETI. Bez ovoga bi tvrdnja prosla i da
    // `blokZa` gleda krivu datoteku ili krivi selektor.
    const bezMonoa = CSS.replace('font-family:var(--mono);font-weight:600;font-size:var(--fs-mono-label);\n  letter-spacing:.08em;text-align:left;',
      'font-family:var(--ui);font-weight:600;font-size:var(--fs-mono-label);\n  letter-spacing:.08em;text-align:left;');
    expect(bezMonoa, 'podmetanje se nije primilo; provjeri oznaku').not.toBe(CSS);
    expect(blokZa(bezMonoa, '.intake-zaglavlje'), 'gard ne vidi vracanje na glas sucelja')
      .not.toContain('var(--mono)');
    // KONTROLA SMJERA: spomen u KOMENTARU nije deklaracija (list `--mono` spominje u obrazlozenju).
    expect(blokZa('/* var(--mono) */.intake-lead{font-family:var(--display-serif)}', '.intake-lead'))
      .not.toContain('var(--mono)');
  });

  it('MUTACIJA: `Instrument Serif` pada u OBA zapisa, i kao kratica `font:`', () => {
    // BASELINE: nemutiran list je cist, inace bi "prolazio" i gard koji vristi na sve.
    expect(obitelji('.a{font-family:var(--ui)}'), 'baseline mora biti cist').toEqual(['var(--ui)']);
    const podmetnut = CSS.replace('font-family:var(--display-serif)', "font-family:'Instrument Serif',serif");
    expect(podmetnut, 'podmetanje se nije primilo; provjeri oznaku').not.toBe(CSS);
    expect(obitelji(podmetnut)).toContain("'Instrument Serif',serif");
    expect(obitelji(podmetnut)).not.toEqual(['var(--display-serif)', 'var(--ui)']);
    // KRATICA `font:` JE DRUGI ZAPIS ISTE STVARI, i do pregleda Z7 je bila rupa: gard je citao
    // samo longhand, a `.intake-kicker` obitelj postavlja bas kraticom. Podmetanje ide na STVARAN
    // redak datoteke, ne na sintetski niz, pa mutacija pada cim taj redak nestane.
    const kraticom = CSS.replace(
      'font:italic 400 var(--fs-kicker)/1.3 var(--display-serif)',
      "font:italic 400 var(--fs-kicker)/1.3 'Instrument Serif',serif",
    );
    expect(kraticom, 'podmetanje u kraticu se nije primilo; provjeri oznaku').not.toBe(CSS);
    expect(obitelji(kraticom), 'kratica `font:` prolazi neopazeno').toContain("'Instrument Serif',serif");
    // Isto vrijedi za drugu polovicu predloska (`Geist Mono`), da gard ne cuva samo jedno ime.
    // IME SE ZABRANJUJE I KAD JE OBITELJ UCITANA: ovaj list govori tokenima, pa je upisano ime
    // zaobilazenje dizajn-sustava i onda kad se slucajno poklapa s odlucenom obitelji.
    expect(obitelji(CSS.replace('font-family:var(--mono)', "font-family:'Geist Mono',monospace")))
      .toContain("'Geist Mono',monospace");
    // KONTROLA SMJERA: zamjena JEDNOG tokena DRUGIM tokenom nije nalaz, pa gard ne zabranjuje
    // legitimno preslagivanje glasova; ni visina retka u kratici nije obitelj.
    expect(obitelji('.a{font-family:var(--display-serif)}.b{font-family:var(--ui)}'))
      .toEqual(['var(--display-serif)', 'var(--ui)']);
    expect(obitelji('.a{font:700 19px/1 var(--ui)}'), 'visina retka nije obitelj').toEqual(['var(--ui)']);
    expect(obitelji('.a{font:inherit;font-weight:650}'), 'kljucna rijec nije obitelj').toEqual([]);
  });

  it('nijedan lijevi rub osim hairlinea od 1px, ni pod drugim imenom', () => {
    expect(debeliLijeviRubovi(CSS)).toEqual([]);
    // MUTACIJA: obojeni rub po tonu je tocno ono sto design/README.md zabranjuje.
    expect(debeliLijeviRubovi('.a{border-left:3px solid var(--red)}'))
      .toEqual(['3px solid var(--red)']);
    // ISTA ZABRANA, DRUGA IMENA. Do pregleda Z7 je gard citao samo `border-left`, pa su oblik
    // `-width` i logicko svojstvo prolazili, iako u pregledniku crtaju isti stupac.
    expect(debeliLijeviRubovi('.a{border-left-width:3px}'), 'oblik `-width` prolazi').toEqual(['3px']);
    expect(debeliLijeviRubovi('.a{border-inline-start:3px solid var(--red)}'), 'logicko svojstvo prolazi')
      .toEqual(['3px solid var(--red)']);
    expect(debeliLijeviRubovi('.a{border-inline-start-width:2px}')).toEqual(['2px']);
    // BASELINE: hairline ostaje dopusten, u svakom od tih zapisa.
    expect(debeliLijeviRubovi('.a{border-left:1px solid var(--paper-line)}')).toEqual([]);
    expect(debeliLijeviRubovi('.a{border-inline-start:1px solid var(--paper-line)}')).toEqual([]);
    // KONTROLA: gard ne smije hvatati rubove koje list stvarno koristi (hairline gore i dolje).
    expect(debeliLijeviRubovi('.a{border-bottom:1px solid x;border-top:2px solid y}')).toEqual([]);
  });

  /**
   * SVI blokovi koji stiliziraju pecat, ukljucujuci one unutar `@media`.
   *
   * Do pregleda Z7 je gard citao samo PRVI `.intake-pecat{...}` nalaz, a list ima jos jedan (uski
   * ekran). Zabrana koja vrijedi za jedan blok, a ne i za ostale, nije zabrana: vracanje apsolutnog
   * sidrenja u medijski upit proslo bi neopazeno, a bas ondje je papir najuzi.
   *
   * Blokovi se broje obilaskom parova "selektor { tijelo }". Prelude `@media`-a se zalijepi na
   * selektor prvog UNUTARNJEG pravila, sto ovdje ne smeta: filtrira se po tome sadrzi li selektor
   * `.intake-pecat`, a ne po tome je li jednak njemu.
   */
  function pecatBlokovi(css: string): string[] {
    return [...bezCssKomentara(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => m[1].includes('.intake-pecat'))
      .map((m) => m[2]);
  }

  it('pecat je STATICAN i U TOKU, u SVAKOM bloku koji ga stilizira', () => {
    const blokovi = pecatBlokovi(CSS);
    // Osnovni blok i blok za uski ekran; ako ih je manje, nesto je ispalo iz lista.
    expect(blokovi.length, 'nema svih pravila za pecat').toBeGreaterThanOrEqual(2);
    for (const blok of blokovi) {
      expect(blok, 'pecat je dobio pokret').not.toMatch(/animation|transition/);
      // PECAT JE U TOKU, NE IZNAD SADRZAJA. Pregled Z7 je izracunao da apsolutno sidrenje
      // (`top:44px;right:0`) na sirokim ekranima pada preko desnog kraja naslova: na 1440px naslov
      // zauzima x 50..488 od ~538px sadrzaja papira, a pecat x 402..538. Obje mjere su elasticne i
      // rastu jedna prema drugoj, pa se sudar ne da popraviti pomakom; u toku ga raspored ucini
      // nemogucim, jer pecat dobiva vlastiti redak. Rotacija ne ulazi u raspored pa ostaje.
      expect(blok, 'pecat je opet izvan toka, sudar s naslovom je moguc').not.toContain('position:absolute');
    }
    const glavni = blokovi[0];
    expect(glavni).toContain('pointer-events:none');
    expect(glavni).toContain('transform:rotate(-9deg)');
    expect(glavni).toContain('justify-self:end');
    expect(glavni).toContain('border:2.5px solid var(--red)');
    expect(glavni).toContain('border-radius:2px');
    // Tekst pecata ide na tamniji par (kontrast >= 4,5), okvir smije ostati na brand crvenoj.
    expect(glavni).toContain('color:var(--red-on-soft)');
  });

  it('MUTACIJA: apsolutno sidrenje podmetnuto u DRUGI blok (unutar @media) mora pasti', () => {
    // BASELINE: nemutiran list je cist u svim blokovima.
    expect(pecatBlokovi(CSS).some((b) => b.includes('position:absolute'))).toBe(false);
    const mutiran = CSS.replace(
      '.intake-pecat{margin:12px 0 18px}',
      '.intake-pecat{margin:12px 0 18px;position:absolute;top:44px;right:0}',
    );
    expect(mutiran, 'podmetanje se nije primilo; provjeri oznaku').not.toBe(CSS);
    expect(pecatBlokovi(mutiran).some((b) => b.includes('position:absolute')), 'gard ne vidi drugi blok')
      .toBe(true);
    // DOKAZ DA JE PROMJENA GARDA STVARNA: stara jednoblokovna metoda istu mutaciju NE vidi.
    const samoPrvi = bezCssKomentara(mutiran).match(/\.intake-pecat\{[^}]*\}/)?.[0] ?? '';
    expect(samoPrvi, 'stari gard je ipak vidio mutaciju; usporedba je bezvrijedna')
      .not.toContain('position:absolute');
    // Blok unutar `@media` se broji kao zaseban, i kad je jedini u listu.
    expect(pecatBlokovi('@media (max-width:600px){.intake-pecat{position:absolute}}'))
      .toEqual(['position:absolute']);
    // KONTROLA SMJERA: tudji blok s apsolutnim sidrenjem nije nalaz o pecatu.
    expect(pecatBlokovi('.intake-karta{position:absolute}')).toEqual([]);
  });

  /**
   * Tijelo pravila za TOCNO zadani selektor (prvi nalaz), bez komentara.
   *
   * Usporedjuje se cijeli selektor, ne `includes`: `.intake-foot` i `.intake-footer` bi inace bili
   * isti nalaz, a to su dva razlicita mjesta (podnozje PAPIRA i podnozje STRANICE).
   */
  function blokZa(css: string, selektor: string): string {
    const pravila = [...bezCssKomentara(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    const nadjeno = pravila.find((r) => r[1].split(',').map((x) => x.trim()).includes(selektor));
    return nadjeno ? nadjeno[2] : '';
  }

  it('zaglavlje je odvojeno HAIRLINEOM, ne vidljivom trakom', () => {
    expect(blokZa(CSS, '.intake-zaglavlje')).toContain('border-bottom:1px solid var(--paper-line)');
    // MUTACIJA: deblji i obojeni rub pretvara zaglavlje obrasca u traku sucelja.
    const deblji = CSS.replace('border-bottom:1px solid var(--paper-line)', 'border-bottom:3px solid var(--red)');
    expect(deblji, 'podmetanje se nije primilo; provjeri oznaku').not.toBe(CSS);
    expect(blokZa(deblji, '.intake-zaglavlje'), 'gard ne vidi zamijenjen rub')
      .not.toContain('border-bottom:1px solid var(--paper-line)');
    // BASELINE i kontrola smjera: pogadja se tocan selektor, i samo on.
    expect(blokZa('.intake-zaglavlje{border-bottom:1px solid var(--paper-line)}', '.intake-zaglavlje'))
      .toContain('1px solid');
    expect(blokZa(CSS, '.intake-foot'), 'podnozje papira nije zaglavlje').not.toContain('border-bottom');
    expect(blokZa(CSS, '.nepostojeci-selektor')).toBe('');
  });

  it('broj lista ima TABULARNE znamenke, pa zamjena 0001 u 0013 ne trzne redak', () => {
    // Sirina broja je rezervirana u CSS-u: `list-number.ts` ga zamijeni nakon ucitavanja, a bez
    // tabularnih znamenki bi desna strana zaglavlja skocila u trenutku zamjene.
    expect(blokZa(CSS, '.intake-list-broj')).toContain('font-variant-numeric:tabular-nums');
    // MUTACIJA: bez tog svojstva `font-feature-settings` ostaje, pa tvrdnja o njemu ne bi pala.
    const bezTabularnih = CSS.replace('font-variant-numeric:tabular-nums;', '');
    expect(bezTabularnih, 'podmetanje se nije primilo; provjeri oznaku').not.toBe(CSS);
    expect(blokZa(bezTabularnih, '.intake-list-broj'), 'gard ne vidi uklonjene tabularne znamenke')
      .not.toContain('tabular-nums');
  });

  it('mete obrasca nose MJERU oznake (--fs-mono-label), jer glas nije na raspolaganju', () => {
    // Ovo je druga polovica odluke o dva glasa: mono se ne ucitava, pa se oznaka gradi mjerom,
    // razmakom slova i rezom. Ako mjera odluta, mete prestaju izgledati kao oznake obrasca.
    // Z32: broj koraka je otisao s koracima; mali pecat roka je nova oznaka na listu iste mjere.
    for (const selektor of ['.intake-zaglavlje', '.intake-pecat', '.intake-foot', '.intake-rok-pecat:not([hidden])']) {
      expect(blokZa(CSS, selektor), selektor).toContain('font-size:var(--fs-mono-label)');
    }
    // Vrijednost se CITA iz jedinog izvora istine za tokene, ne prepisuje ovdje.
    expect(read('src/shared/design-system.css')).toContain('--fs-mono-label: 11px');
    // MUTACIJA: mjera upisana brojem mimo ljestvice (oznaka prestaje pratiti token).
    const rucnaMjera = CSS.replace('font-weight:600;font-size:var(--fs-mono-label);', 'font-weight:600;font-size:13px;');
    expect(rucnaMjera, 'podmetanje se nije primilo; provjeri oznaku').not.toBe(CSS);
    expect(blokZa(rucnaMjera, '.intake-zaglavlje'), 'gard ne vidi mjeru mimo tokena')
      .not.toContain('font-size:var(--fs-mono-label)');
    // KONTROLA SMJERA: mutacija pogadja SAMO zaglavlje, ostale mete ostaju na tokenu.
    expect(blokZa(rucnaMjera, '.intake-pecat')).toContain('font-size:var(--fs-mono-label)');
  });
});

/**
 * BROJ LISTA SE MJERI NAD POHRANOM, U TRI STANJA.
 *
 * Jedan sretan slucaj ne razlikuje izracun od konstante: prazna pohrana i pokvaren zapis daju ISTI
 * ishod ("0001"), pa tek treci slucaj (dvanaest zapisa) dokazuje da se uopce broji.
 */
describe('Z7 broj ulaznog lista', () => {
  beforeEach(() => { localStorage.clear(); });

  it('prazna pohrana daje 0001', () => {
    expect(ulazniListBroj()).toBe('0001');
  });

  it('dvanaest zapisa daje 0013', () => {
    localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(Array.from({ length: 12 }, (_, i) => ({ id: i }))));
    expect(ulazniListBroj()).toBe('0013');
  });

  it('pokvaren JSON ne baca nego daje 0001', () => {
    localStorage.setItem(STORAGE_KEYS.history, '{ovo nije json');
    expect(() => ulazniListBroj()).not.toThrow();
    expect(ulazniListBroj()).toBe('0001');
  });

  it('zapis koji NIJE polje takodjer daje 0001', () => {
    // Pohrana je tudji prostor: stari ili rucno izmijenjen zapis ne smije srusiti ulaz.
    localStorage.setItem(STORAGE_KEYS.history, JSON.stringify({ nije: 'polje' }));
    expect(ulazniListBroj()).toBe('0001');
  });

  it('upisuje se u zaglavlje stvarnog markupa, i to samo ondje', () => {
    localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(Array.from({ length: 12 }, (_, i) => ({ id: i }))));
    const doc = ulaz();
    expect(tekst(doc.querySelector('[data-intake-list-broj]')), 'baseline: HTML nosi 0001').toBe('0001');
    prikaziUlazniListBroj(doc);
    expect(tekst(doc.querySelector('[data-intake-list-broj]'))).toBe('0013');
    // Ostatak zaglavlja se NE dira: mijenja se broj, ne natpis.
    expect(tekst(doc.querySelector('.intake-zaglavlje'))).toBe('Lekta · Ulazni list Nº 0013 · Nepregledano');
  });

  /**
   * OZICENJE: `main.ts` STVARNO ZOVE UPIS BROJA (pregled Z7, 2026-09-20).
   *
   * Tvrdnje iznad mjere PONASANJE funkcije nad stvarnim markupom, ali nijedna nije citala
   * `src/routes/intake/main.ts`. Brisanje poziva `prikaziUlazniListBroj(document)` zato je
   * prolazilo zeleno: broj bi na stranici zauvijek ostao "0001", a suite bi to zvala ispravnim.
   * Mjere se obje polovice, jer jedna bez druge ne vidi kvar: ponasanje (test iznad, nad
   * `index.html` markupom) i ozicenje (ovdje).
   *
   * OGRANICENJE KOJE SE IMENUJE: ovo je tvrdnja nad TEKSTOM modula, ne nad njegovim izvodjenjem.
   * `main.ts` na kraju zove `start()`, pa bi ga uvoz u testu POKRENUO (IndexedDB, kontroler,
   * ulazna sekvenca, CSS uvozi) i mjerio bi okolinu umjesto poziva.
   */
  const bezTsKomentara = (src: string): string => src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/^[ \t]*\/\/.*$/gm, ' ');
  const pozivi = (src: string): string[] => [...bezTsKomentara(src).matchAll(/prikaziUlazniListBroj\s*\(/g)].map((m) => m[0]);

  it('OZICENJE: main.ts uvozi i zove upis broja, i to PRIJE ulazne sekvence', () => {
    const main = read('src/routes/intake/main.ts');
    expect(main, 'main.ts ne uvozi upis broja')
      .toMatch(/import \{[^}]*prikaziUlazniListBroj[^}]*\} from '\.\/list-number'/);
    expect(pozivi(main), 'main.ts ne zove upis broja; broj bi zauvijek ostao 0001').toHaveLength(1);
    // Redoslijed je dio ugovora: zamjena "0001" -> stvaran broj mora se dogoditi dok se papir jos
    // slaze, a ne kao vidljiv skok nakon sekvence.
    const cist = bezTsKomentara(main);
    expect(cist.indexOf('prikaziUlazniListBroj('), 'upis broja je pao iza ulazne sekvence')
      .toBeLessThan(cist.indexOf('playIntakeEntry('));
    // MUTACIJA: brisanje poziva u KOPIJI teksta mora oboriti tvrdnju.
    const bezPoziva = main.replace('prikaziUlazniListBroj(document);', '');
    expect(bezPoziva, 'podmetanje se nije primilo; provjeri oblik poziva').not.toBe(main);
    expect(pozivi(bezPoziva), 'gard ne vidi uklonjen poziv').toHaveLength(0);
    // KONTROLA SMJERA: poziv koji stoji samo u komentaru NIJE ozicenje (komentari nisu kod, i taj
    // razred laznog nalaza je u ovom repozitoriju vec izmjeren na grafu modula i UX specovima).
    expect(pozivi('// prikaziUlazniListBroj(document);')).toHaveLength(0);
    expect(pozivi('/* zove se ovako: prikaziUlazniListBroj(document) */')).toHaveLength(0);
    // BASELINE: nad nemutiranim izvorom gard NE prijavljuje nista.
    expect(pozivi(main)).toHaveLength(1);
  });

  it('markup bez polja za broj ne baca (stranica bez zaglavlja i dalje radi)', () => {
    const prazan = document.implementation.createHTMLDocument('prazno');
    expect(() => prikaziUlazniListBroj(prazan)).not.toThrow();
  });

  /**
   * CIJI JE TO BROJ: tvrdnja koju je pregled Z7 oborio, sada izmjerena.
   *
   * Prvi prolaz je na TRI mjesta (modul, markup, poruka commita) tvrdio da je izvor "ista pohrana
   * koju cita Moji radovi". Nije: `/moji-radovi/` lokalne radove gradi iz IndexedDB sesija i
   * `lekta.history.v2` uopce ne dira. Tvrdnja koju nijedan test ne mjeri ostaje u kodu kao
   * cinjenica koju kod ne izvrsava, pa se mjeri ovdje.
   *
   * OGRANICENJE KOJE SE IMENUJE: ovo je tvrdnja nad IZVOROM (tko koji kljuc spominje), ne nad
   * ponasanjem dviju ruta u pregledniku. Dovoljna je za ono sto cuva (da se netocan pripis ne
   * vrati tiho), ali ne dokazuje sto korisnik vidi na `/moji-radovi/`.
   */
  it('izvor broja je povijest ZAVRSENIH analiza, a ne popis iz "Moji radovi"', () => {
    const mojiRadovi = read('src/routes/my-work/main.ts');
    expect(mojiRadovi, 'ruta "Moji radovi" ipak cita povijest; pripis u komentarima treba ispraviti')
      .not.toContain('STORAGE_KEYS.history');
    expect(mojiRadovi, 'lokalni popis vise ne dolazi iz IndexedDB sesija').toContain('IndexedDbDocumentSessionStore');
    // Pise ga ISKLJUCIVO zavrsena analiza na `/rad/`.
    expect(read('src/ui/app.ts')).toContain('safeStorageSet(STORAGE_KEYS.history,history)');
    // Komentar uz modul i markup ne smije vratiti oboreni pripis.
    const pripis = /ista pohrana koju cita "Moji radovi"|isti izvor kao "Moji radovi"/;
    expect(read('src/routes/intake/list-number.ts')).not.toMatch(pripis);
    expect(HTML).not.toMatch(pripis);
  });
});

/**
 * A11Y: ZAGLAVLJE, KICKER, NASLOV, UVOD, KORACI I PODNOZJE PAPIRA NISU SADRZAJ GUMBA
 * (pregled Z7, 2026-09-20).
 *
 * Potomci elementa s ulogom `button` su po ARIA specifikaciji PREZENTACIJSKI: citac ekrana ih ne
 * nudi kao zaseban sadrzaj, nego ih smota u ime gumba, a kad je ime izreceno (`aria-label`, sto Z7
 * i radi) preskoci ih zajedno s njim. Do ovog popravka je to pogadjalo bas obecanje o privatnosti:
 * "Provjera radi u tvom pregledniku. Dokument ne odlazi." bilo je nedostupno tocno onome tko papir
 * ne moze vidjeti, a isto je vrijedilo za "Ubaci rad." i uvodnu rijecenicu, koje `aria-labelledby`
 * na `#intakeStage` i sam `<h1>` obecavaju kao sadrzaj stranice. Prvi prolaz Z7 je to IMENOVAO kao
 * zateceno ogranicenje i djelomicno ostavio (koraci i podnozje su izasli, zaglavlje/naslov/uvod
 * nisu); ovaj pregled izvlaci i preostalo, bez diranja toka uploada.
 *
 * MJERI SE ODNOS, NE IME KLASE: za zadani tekst se trazi NAJDUBLJI element koji ga u cijelosti
 * nosi (nijedno njegovo dijete ga ne nosi u cijelosti), pa se od njega ide prema korijenu i trazi
 * skrivac. Trazenje najdubljeg elementa, a ne liste (elementa bez DJECE), je namjerno: uvodna
 * rijecenica ima podvucenu rijec u `<em>` s ukrasnim SVG-om, pa je tekst "Provjerit ćemo formu"
 * razdvojen izmedju teksta izravno u `<p>` i teksta u `<em>`; nijedan LIST ga ne nosi u cijelosti,
 * ali `<p>` (ciji child `<em>` ga NE nosi u cijelosti) da. Gard vrijedi i ako se markup preslozi
 * drukcije nego danas, i pada cim se uloga vrati na plohu.
 */
describe('Z7 a11y: zaglavlje, kicker, naslov, uvod i podnozje nisu u gumbu', () => {
  const doc = ulaz();

  /** Najdublji predak zadanog teksta koji ga skriva citacu ekrana, ili `null` ako takvog nema. */
  function skrivacTeksta(korijen: Document, ulomak: string): string | null {
    const sviKoNose = [...korijen.querySelectorAll('*')].filter((el) => tekst(el).includes(ulomak));
    expect(sviKoNose.length, `tekst nije nadjen u markupu: "${ulomak}"`).toBeGreaterThan(0);
    // Najdublji: nijedno DIJETE ne nosi cijeli ulomak (inace bi to dijete bilo tocnija tvrdnja).
    const nosioci = sviKoNose.filter(
      (el) => ![...el.children].some((dijete) => tekst(dijete).includes(ulomak)),
    );
    for (const nosioc of nosioci) {
      for (let el: Element | null = nosioc; el; el = el.parentElement) {
        const oznaka = `<${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(/\s+/)[0]}` : ''}>`;
        if (el.getAttribute('aria-hidden') === 'true') return `aria-hidden na ${oznaka}`;
        if (el.getAttribute('role') === 'button') return `role=button na ${oznaka}`;
      }
    }
    return null;
  }

  const TEKSTOVI = [
    'Lekta: ubaci rad.',
    'Učitaj rad u Lektu',
    'Nepregledano',
    'Ulazni list',
    // Z32: tri recenice koraka su otisle s koracima (vidi prvi describe); pribor uz list je nova
    // proza na ekranu i ne smije zavrsiti ni u gumbu ni pod aria-hidden.
    'Prije predaje',
    'Rok predaje',
    'Rok još nije unesen',
    'CITAT I LITERATURA',
    'Dokument ostaje na uređaju',
    'Provjeravamo formu, ne sadržaj',
  ];

  it.each(TEKSTOVI)('"%s" nije ni u gumbu ni pod aria-hidden', (frag) => {
    expect(skrivacTeksta(doc, frag), `tekst je skriven citacu ekrana: ${skrivacTeksta(doc, frag)}`).toBeNull();
  });

  it('MUTACIJA: isti tekst unutar gumba, odnosno pod aria-hidden, gard PRIJAVI', () => {
    const OBECANJE = 'Provjera radi u tvom pregledniku. Dokument ne odlazi.';
    const sintetski = (markup: string): Document => {
      const d = document.implementation.createHTMLDocument('mutacija');
      d.body.innerHTML = markup;
      return d;
    };
    // BASELINE: isti tekst u obicnom omotacu je cist, inace bi "prolazio" i gard koji vristi na sve.
    expect(skrivacTeksta(sintetski(`<div><p>${OBECANJE}</p></div>`), OBECANJE)).toBeNull();
    // Tocno zateceno stanje prije popravka: koraci kao potomci papira koji je i sam gumb.
    expect(skrivacTeksta(sintetski(`<div role="button" aria-label="Odaberi"><ol><li>${OBECANJE}</li></ol></div>`), OBECANJE))
      .toContain('role=button');
    expect(skrivacTeksta(sintetski(`<div aria-hidden="true"><p>${OBECANJE}</p></div>`), OBECANJE))
      .toContain('aria-hidden');
    // I kad je predak posredan (gumb nije neposredni roditelj), jer se markup preslaguje.
    expect(skrivacTeksta(sintetski(`<div role="button"><div><span><b>${OBECANJE}</b></span></div></div>`), OBECANJE))
      .toContain('role=button');
    // I kad je TEKST SAM razdvojen preko inline elementa (kao "formu" u `.intake-em`): nijedan
    // list ga ne nosi u cijelosti, ali gard ide na najdublji element koji ga NOSI (ovdje <p>).
    expect(skrivacTeksta(
      sintetski(`<div role="button" aria-label="Odaberi"><p>Provjerit ćemo <em>formu<svg><path/></svg></em> prije.</p></div>`),
      'Provjerit ćemo formu',
    )).toContain('role=button');
  });

  it('uloga je UNUTAR papira, a papir je i dalje ploha koja hvata klik i ispustanje', () => {
    const papir = doc.getElementById('intakeDropzone');
    expect(papir, 'nema papira').not.toBeNull();
    // Kontroler i ulazna sekvenca vise o `#intakeDropzone`: dok id ostaje na plohi, klik, tipka,
    // `dragover` i `drop` hvata CIJELI papir, pa se tok uploada ne mijenja ovim popravkom.
    expect(papir!.classList.contains('intake-paper')).toBe(true);
    expect(papir!.hasAttribute('aria-busy'), 'kontroler upisuje aria-busy na plohu').toBe(true);
    const gumb = papir!.querySelector('.intake-paper__gumb');
    expect(gumb, 'gumb nije unutar papira').not.toBeNull();
    expect(gumb!.getAttribute('tabindex'), 'gumb mora biti dohvatljiv tipkovnicom').toBe('0');
    // Poziv na radnju je U gumbu; zaglavlje, pecat, kicker, naslov, uvod, koraci i podnozje su SVI
    // IZVAN njega, ali unutar istog papira.
    expect(gumb!.querySelector('.intake-cta'), 'CTA je ispao iz gumba').not.toBeNull();
    expect(gumb!.querySelector('.intake-koraci'), 'koraci su opet u gumbu').toBeNull();
    expect(gumb!.querySelector('[data-intake-foot]'), 'podnozje je opet u gumbu').toBeNull();
    expect(gumb!.querySelector('.intake-zaglavlje'), 'zaglavlje je u gumbu').toBeNull();
    expect(gumb!.querySelector('.intake-pecat'), 'pecat je u gumbu').toBeNull();
    expect(gumb!.querySelector('.intake-kicker'), 'kicker je u gumbu').toBeNull();
    expect(gumb!.querySelector('#intakeTitle'), 'naslov je u gumbu').toBeNull();
    expect(gumb!.querySelector('.intake-lead'), 'uvod je u gumbu').toBeNull();
    // Z32: PRIBOR JE NA STOLU, NE NA LISTU (varijanta B): ni u gumbu ni u papiru.
    expect(papir!.querySelector('[data-intake-pribor]'), 'pribor je na listu; varijanta B ga drzi uz list').toBeNull();
    expect(doc.querySelector('.intake-stol > [data-intake-pribor]'), 'pribor nije uz list na stolu').not.toBeNull();
    expect(papir!.querySelector('.intake-poziv [data-intake-foot]'), 'podnozje je ispalo s papira').not.toBeNull();
    expect(papir!.querySelector('.intake-poziv .intake-zaglavlje'), 'zaglavlje je ispalo s papira').not.toBeNull();
    expect(papir!.querySelector('.intake-poziv .intake-pecat'), 'pecat je ispao s papira').not.toBeNull();
    expect(papir!.querySelector('.intake-poziv .intake-kicker'), 'kicker je ispao s papira').not.toBeNull();
    expect(papir!.querySelector('.intake-poziv #intakeTitle'), 'naslov je ispao s papira').not.toBeNull();
    expect(papir!.querySelector('.intake-poziv .intake-lead'), 'uvod je ispao s papira').not.toBeNull();
  });

  it('raspored se NE mijenja: omotac gumba preuzima isti stupac', () => {
    // Vizualno je papir i dalje jedan stupac: omotac mora nositi isti grid i punu sirinu, inace bi
    // se centriranje i `justify-self:end` pecata razisli s onim sto je bilo prije podjele.
    const blok = bezCssKomentara(CSS).match(/\.intake-paper__gumb\{[^}]*\}/)?.[0] ?? '';
    expect(blok, 'nema pravila za omotac gumba').not.toBe('');
    expect(blok).toContain('display:grid');
    expect(blok).toContain('justify-items:center');
    expect(blok).toContain('width:100%');
    // Prsten fokusa se selio s plohe na `:has()`, jer ploha vise nije fokusabilna.
    expect(bezCssKomentara(CSS), 'fokus i dalje visi o nefokusabilnoj plohi')
      .not.toMatch(/\.intake-paper:focus-visible/);
    expect(bezCssKomentara(CSS)).toContain('.intake-paper:has(.intake-paper__gumb:focus-visible)');
  });
});

/**
 * `intake-motion.ts` NE SMIJE GADJATI KLASU KOJU `index.html` NEMA (pregled Z7, 2026-09-20).
 *
 * `.intake-links` je do ovog pregleda bila u zavrsnoj skupini animacije, a rez (Z7, spajanje u
 * jedan redak ispod papira) ju je izbrisao iz markupa i stila, ali ne i iz `intake-motion.ts`.
 * `querySelector` na nepostojecu klasu tiho vraca `null` (`if (el) pokreni(...)` je vec zapadala
 * na to), pa je izostanak bio nevidljiv dok se ne pobroje same klase.
 */
describe('intake-motion.ts ne referencira klasu koja ne postoji u index.html', () => {
  const MOTION = read('src/routes/intake/intake-motion.ts');

  /** Svako ime klase iz argumenata querySelector/querySelectorAll, i selektor sa zarezima brojeci vise klasa (`.a, .b`). */
  function klaseIzUpita(izvor: string): string[] {
    const nizovi = [...izvor.matchAll(/querySelector(?:All)?\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]);
    const klase: string[] = [];
    for (const niz of nizovi) klase.push(...[...niz.matchAll(/\.([a-zA-Z0-9-]+)/g)].map((m) => m[1]));
    return klase;
  }

  /** Postoji li ime klase u HTML-u, bez obzira nosi li element jos koju drugu klasu. */
  const klasaPostoji = (klasa: string): boolean => new RegExp(`class="[^"]*\\b${klasa}\\b`).test(HTML);

  it('svaka `.klasa` iz querySelector/querySelectorAll poziva postoji u markupu', () => {
    const klase = klaseIzUpita(MOTION);
    expect(klase.length, 'modul ne gadja nijednu klasu preko querySelector(All)').toBeGreaterThan(0);
    const nedostaje = klase.filter((k) => !klasaPostoji(k));
    expect(nedostaje, `klasa iz intake-motion.ts nema u index.html: ${nedostaje.join(', ')}`).toEqual([]);
  });

  it('MUTACIJA: podmetnuta nepostojeca klasa gard PRIJAVI', () => {
    const sMrtvom = MOTION.replace(
      "doc.getElementById('intakeMeta')",
      "doc.getElementById('intakeMeta'), doc.querySelector('.intake-links')",
    );
    expect(sMrtvom, 'podmetanje se nije primilo; provjeri oznaku').not.toBe(MOTION);
    const nedostaje = klaseIzUpita(sMrtvom).filter((k) => !klasaPostoji(k));
    expect(nedostaje, 'gard ne vidi podmetnutu mrtvu klasu').toContain('intake-links');
  });
});

describe('A-08 i A-09: istinit promo i upload na dodir', () => {
  it('A-08: oznaka videa ne obecava popravak ni ocjenu 100, nego popis nalaza i placeni popravak', () => {
    const oznaka = ulaz().querySelector('[data-promo-video]')?.getAttribute('aria-label') ?? '';
    expect(oznaka).toContain('pokaže popis nalaza');
    expect(oznaka).toContain('popravak je zasebna, plaćena usluga');
    expect(oznaka).not.toMatch(/ocjene 100|popravi formu/);
  });

  it('A-09: opis za dodir postoji uz sakriveni natpis za ispustanje, a @media (pointer:coarse) ih zamjenjuje', () => {
    const dodir = ulaz().querySelector('.intake-hint-dodir');
    expect(tekst(dodir)).toBe('Word dokument (.docx) s ovog uređaja');
    expect(dodir!.getAttribute('aria-hidden')).toBe('true');
    const css = bezCssKomentara(CSS).replace(/\s+/g, '');
    expect(css).toContain('.intake-hint-dodir{display:none}');
    const blok = css.slice(css.indexOf('@media(pointer:coarse){'));
    expect(blok).toContain('.intake-hint{display:none}');
    expect(blok).toMatch(/\.intake-hint-dodir\{display:block;/);
  });
});

/**
 * Pojmovi za trazenje pravila pisanja, neovisni o zemlji. Tekst se prvo svede na mala slova latinice bez
 * dijakritike, pa "Упутство за мастер рад" i "Uputstvo za master rad" pogadjaju isti uzorak.
 * Rijeci dijele oba crawlera (scripts/svijet-crawler/rjecnik.json), pa nova zemlja dodaje svoj
 * jezik ondje. Uzorci u `JEZICI` samo ga dopunjuju za jezike koje pretrazuje i `pretrazi.mjs`.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RJECNIK = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../scripts/svijet-crawler/rjecnik.json'), 'utf8'));
/** Bosanski i crnogorski nemaju svoj popis: pokrivaju ih srpske i hrvatske rijeci. */
const SRODNI = { bs: ['sr', 'hr'], cnr: ['sr', 'hr'] };

export const CIRILICA = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ђ: 'd', ѓ: 'g', е: 'e', ж: 'z', з: 'z', ѕ: 'dz', и: 'i', ј: 'j', к: 'k', ќ: 'k', л: 'l',
  љ: 'lj', м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ћ: 'c', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'c', џ: 'dz', ш: 's',
};

export const svedi = (tekst) => String(tekst ?? '').toLowerCase().replace(/[\u0400-\u04ff]/g, (z) => CIRILICA[z] ?? z)
  .replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/ı/g, 'i').replace(/ø/g, 'o').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[-_/+%.]+/g, ' ').replace(/\s+/g, ' ').trim();

/** `rad` = vrsta rada, `pravilo` = vrsta dokumenta. Kratice jezika su ISO 639-1; `cnr` je crnogorski. */
export const JEZICI = {
  hr: { rad: 'zavrs?n|diplomsk|doktorsk|disertacij|seminarsk|specijalistick|\\b(?:ma|ba|msc) rad|(?:pisanj|izrad)\\w* (?:\\w+ )?rada\\b', pravilo: 'pravilnik|uput|naput|smjernic|predloz|predlos|obraz(?:ac|ci)|citiranj|hodogram|tehnick\\w* odlik|forma i sad' },
  bs: { rad: 'zavrs?n|diplomsk|magistarsk|master|doktorsk|disertacij|seminarsk|\\b(?:ma|ba|msc) rad|(?:pisanj|izrad)\\w* (?:\\w+ )?rada\\b', pravilo: 'pravilnik|uputstv|uput|smjernic|predloz|obraz(?:ac|ci)|citiranj|procedur|vodic|tehnick\\w* odlik|forma i sad' },
  sr: { rad: 'zavrs?n|diplomsk|master|magistarsk|doktorsk|disertacij|seminarsk|specijalistick|\\b(?:ma|ba|msc) rad|(?:pisanj|izrad)\\w* (?:\\w+ )?rada\\b', pravilo: 'pravilnik|uputstv|smernic|smjernic|obraz(?:ac|ci)|sablon|citiranj|procedur|tehnick\\w* odlik|forma i sad' },
  cnr: { rad: 'zavrs?n|diplomsk|master|magistarsk|doktorsk|disertacij|seminarsk|specijalistick|\\b(?:ma|ba|msc) rad|(?:pisanj|izrad)\\w* (?:\\w+ )?rada\\b', pravilo: 'pravilnik|pravila|uputstv|smjernic|obraz(?:ac|ci)|sablon|citiranj|tehnick\\w* odlik|forma i sad' },
  sl: { rad: 'zakljucn|diplomsk|magistrsk|doktorsk|disertacij|seminarsk', pravilo: 'pravilnik|navodil|smernic|predlog|obrazec|citiranj' },
  sq: { rad: 'punim\\w* (?:i |te |e )?(?:diplom|master|doktor|seminar|shkencor)|tem\\w* (?:e |se )?(?:diplom|master)|diplomes|doktorat|disertacion', pravilo: 'rregullor|udhezu|udhezim|formular|manual|citim' },
  mk: { rad: 'zavrsn|diplomsk|magistersk|doktorsk|disertacij|seminarsk', pravilo: 'pravilnik|upatstv|nasok|obrazec|citiranj' },
  en: { rad: 'thesis|theses|dissertation|final paper|graduation project|term paper', pravilo: 'guideline|guide|rulebook|regulation|template|instruction|manual|handbook|formatting' },
};

/** Upiti za trazilicu na stranici ustanove. */
export const UPITI = {
  hr: ['upute završni rad', 'pravilnik diplomski rad'], bs: ['uputstvo završni rad', 'pravilnik završni rad'], sr: ['uputstvo rad', 'упутство рад'], cnr: ['uputstvo rad', 'pravila master rad'],
  sl: ['navodila zaključno delo', 'pravilnik magistrsko delo'], mk: ['упатство труд', 'правилник магистерски'], sq: ['udhëzues punim diplome', 'rregullore punimi master'], en: ['thesis guidelines'],
};

/** Rijeci za pretragu WordPressove knjiznice datoteka; ona trazi po nazivu, pa je jedna rijec dovoljna. */
export const KNJIZNICA = {
  hr: ['pravilnik', 'upute', 'rada'], bs: ['pravilnik', 'uputstv', 'rada'], sr: ['pravilnik', 'uputstv', 'rada'], cnr: ['pravil', 'uputstv', 'rada'],
  sl: ['pravilnik', 'navodil', 'zaključn'], mk: ['правилник', 'упатство', 'pravilnik'], sq: ['rregullore', 'udhëzues', 'punim'], en: ['thesis', 'guidelines'],
};

const SUM = /natjecaj|konkurs|razpis|stipendij|izbor|imenovan|komisij|povjerenst|nabav|javna o[bd]?brana|raspored o[bd]?bran|obavijest o|obavjestenje o|spisak|lista tema|teme za|izvjestaj|izvestaj|zapisnik|odluk|rezultat|prijavljen/;

/** Kako se sastavnica zove na stranici sveucilista. */
export const SASTAVNICA = /(?:^|[^a-z])(?:fakultet|akademij|visok\w* (?:poslovn|medicinsk|tehnick|strukovn)?\w* ?skol|odjel za|fakultet[ai]\b|faculty of|school of|college of|facult[ae]|escuela|ecole|hochschule|wydzial|fakulta|fakultat|fachbereich|facolta|dipartimento|fakulte(?:si|ler)|enstitusu|yuksekokulu|konservatuvari|faculdade|escola (?:de|politecnica|superior)|instituto de|centro de (?:ciencias|tecnologia|educacao|letras|artes|humanidades|filosofia|estudos)|instituto superior|ufr |unite de formation|scuola (?:di|superiore)|padagogische hochschule|instytut|kolegium|filia |(?:学部|研究科|研究院|学府|学群|学域|学環)(?![長生入案紹]))/;
/** Stranica s popisom sastavnica. */
export const POPIS = /fakultet|sastavnic|clanic|organizacijsk|organizaci|o univerzitet|o sveucilist|akademij|facult|schools|departments|institute|einrichtung|struktur|faculdade|facultad|wydzial|fakulte|enstitu|yuksekokul|akademik birim|unidades|centros|institutos|jednostki|soucasti|学部|研究科|大学院|教育組織/;

/** Rijeci zajednickog rjecnika kao uzorak; razmak na kraju znaci cijelu rijec. */
const uPravilo = (rijeci) => rijeci.map((r) => svedi(r).replace(/[.*?^$()[\]{}|\\]/g, '\\$&') + (r.endsWith(' ') ? '\\b' : ''));
/** Kinesko i japansko pismo nema razmaka medu rijecima, pa se ondje ne trazi pocetak rijeci (isto kao u rjecnik.rs). */
const BEZ_RAZMAKA = /^[\u2e80-\uffff]/;
const odPocetka = (dijelovi) => {
  const latinica = dijelovi.filter((d) => !BEZ_RAZMAKA.test(d)); const ostalo = dijelovi.filter((d) => BEZ_RAZMAKA.test(d));
  return new RegExp([latinica.length && `\\b(?:${latinica.join('|')})`, ...ostalo].filter(Boolean).join('|'));
};
export const uzorakRijeci = (rijeci) => odPocetka(uPravilo(rijeci));
const zajednicke = (jezik, kljuc) => uPravilo((SRODNI[jezik] ?? [jezik]).flatMap((j) => RJECNIK[j]?.[kljuc] ?? []));

export function sastaviPojmove(jezici) {
  const nepoznat = jezici.find((j) => !JEZICI[j] && !RJECNIK[j]);
  if (nepoznat) throw new Error(`nema pojmova za jezik "${nepoznat}"`);
  const spoji = (kljuc, zajednicki) => odPocetka([...new Set(jezici.flatMap((j) => [...(JEZICI[j]?.[kljuc].split(/\|(?![^(]*\))/) ?? []), ...zajednicke(j, zajednicki)]))]);
  return { rad: spoji('rad', 'rad'), pravilo: spoji('pravilo', 'uputa') };
}

/** Sam rad, a ne razina studija: "diplomski rad" da, "diplomski studij" ne. */
const DJELO = /(?:zavrsn|diplomsk|master|magist\w*sk|doktorsk|seminarsk|zakljucn|specijalistick)\w* (?:i |ili )?(?:\w+ )?(?:rad(?:a|u|om|ovi|ova|ovima)?|disertacij\w*|del[ao]|nalog\w*|trud\w*|ispit\w*)\b|disertacij|\bthes[ie]s\b|dissertation/;
export const oRadu = (tekst, putanja) => { const t = svedi(`${tekst} ${putanja}`); return DJELO.test(t) && !SUM.test(t); };

/**
 * Je li poveznica dokument s pravilima pisanja; popis tema ili obrana nije. Na stranici koja je vec o radu
 * (`naStraniciORadu`) dovoljna je vrsta dokumenta, jer se ondje zove samo "Pravilnik" ili "Upute".
 */
export function jePravilo(tekst, putanja, pojmovi, naStraniciORadu = false) {
  const t = svedi(`${tekst} ${putanja}`);
  return !SUM.test(t) && pojmovi.pravilo.test(t) && (naStraniciORadu || pojmovi.rad.test(t));
}

/** Objava o jednoj obrani ili kandidatu. "Pravilnik o izradi i odbrani rada" nije takva objava. */
const DOGADAJ = /\bo[db]?bran|prezentacij|predstavljanj|kandidat|pod naslovom|pod nazivom|\bdr sci\b|promocij|popravn|raspored|termin|prijava|\bupis\w*|buduc\w* student|brucos|erasmus|posebnim potreb/;
const PRVI_PUTOKAZ = /\bdokument|pravilni|pravni akti|propis|\bakti\b|obrasc|obrazc|za student|studentsk\w* (?:sluzb|kutak)|downloads?|regulations?|preuzim|zavrsetak studij/;
const PUTOKAZ = /\bdokument|pravilni|pravni akti|propis|akti\b|obrasc|obrazc|formular|\bstud(?:ent|ij|ir)|nastav|ciklus|osnovne studije|master studije|downloads?|academics?|regulations?|za studente|studentsk|predmet/;
const VIJEST = /novost|vijest|vest|news|obavijest|obavjest|obavest|dogadaj|event|kalendar|galerij|login|prijava na|\ben\b|feed|tag|category|author|page \d/;

/** Red obilaska: veci broj znaci vjerojatniju stranicu s pravilima; 0 se ne otvara. */
export function vrijednost(tekst, putanja, pojmovi) {
  const t = svedi(`${tekst} ${putanja}`);
  if (SUM.test(t)) return 0;
  const rad = DJELO.test(t);
  const pravilo = pojmovi.pravilo.test(t);
  if (!pravilo && DOGADAJ.test(t)) return 0;
  const osnovno = rad && pravilo ? 12 : pravilo ? 8 : rad ? 7 : PRVI_PUTOKAZ.test(t) ? 6 : PUTOKAZ.test(t) ? 3 : 0;
  return VIJEST.test(svedi(putanja)) ? Math.max(0, osnovno - 5) : osnovno;
}

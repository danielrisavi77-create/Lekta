/**
 * Ogledni skup za izvore koji se prvi put navode u zakljucku (L10). Svi su radovi i izvori IZMISLJENI.
 * Redak "[f] tekst" dodaje fusnotu prethodnom odlomku. `stil` bira profil: autor-godina ili pravne fusnote.
 */
const T = 'Ovaj odlomak donosi izmišljen tekst koji popunjava poglavlje i dovoljno je dug da se ne može zamijeniti s naslovom ili stavkom popisa literature.';

export type Stil = 'autor' | 'pravo' | 'nepoznat';
export type RadZ = { readonly stil?: Stil; readonly retci: readonly string[] };

const POPIS = [
  'Anić, A. (2019). Navike čitanja. Zagreb: Izmišljena naklada.',
  'Babić, B. (2020). Škola i knjiga. Rijeka: Izmišljena naklada.',
  'Horvat, I. (2018). Knjižnice u gradu. Split: Izmišljena naklada.',
  'Horvat, I. (2021). Knjižnice na selu. Split: Izmišljena naklada.',
  'Državni zavod za statistiku (2021). Popis čitatelja. Zagreb: Državni zavod za statistiku.',
  'Kovač, K. i Marić, M. (2017). Učenik kao čitatelj. Osijek: Izmišljena naklada.',
];
const OSNOVA = 'Čitanje se uči od malih nogu (Anić, 2019), a škola tomu pridonosi (Babić, 2020).';

type Opcije = { popis?: readonly string[]; naslov?: string; iza?: readonly string[] };
export const radZ = (tijelo: string | readonly string[], zakljucak: string | readonly string[], o: Opcije = {}): RadZ => ({
  retci: ['# 1. Uvod', T, OSNOVA, '# 2. Razrada', T, ...[tijelo].flat(), `# ${o.naslov ?? '3. Zaključak'}`, T, ...[zakljucak].flat(), ...(o.iza ?? []), '# Literatura', ...(o.popis ?? POPIS)],
});

const BROJEVI = ['[1] A. Anić, Navike čitanja. Zagreb: Izmišljena naklada, 2019.', '[2] B. Babić, Škola i knjiga. Rijeka: Izmišljena naklada, 2020.', '[3] I. Horvat, Knjižnice u gradu. Split: Izmišljena naklada, 2018.', '[4] K. Kovač, Učenik kao čitatelj. Osijek: Izmišljena naklada, 2017.'];
const radB = (tijelo: string, zakljucak: string, popis = BROJEVI): RadZ => ({
  retci: ['# 1. Uvod', T, 'Čitanje se uči od malih nogu [1], a škola tomu pridonosi [2].', '# 2. Razrada', T, tijelo, '# 3. Zaključak', T, zakljucak, '# Literatura', ...popis],
});

const PRAVO = ['Anić, A., Ugovorno pravo, Izmišljena naklada, Zagreb, 2019.', 'Babić, B., Stvarno pravo, Izmišljena naklada, Rijeka, 2020.', 'Horvat, I., Obvezno pravo, Izmišljena naklada, Split, 2018.', 'Horvat, I., Radno pravo, Izmišljena naklada, Split, 2021.'];
const F1 = '[f] Anić, A., Ugovorno pravo, Izmišljena naklada, Zagreb, 2019., str. 25.';
const F2 = '[f] Babić, B., Stvarno pravo, Izmišljena naklada, Rijeka, 2020., str. 40.';
const F3 = '[f] Horvat, I., Obvezno pravo, Izmišljena naklada, Split, 2018., str. 12.';
const F4 = '[f] Horvat, I., Radno pravo, Izmišljena naklada, Split, 2021., str. 77.';
const radP = (tijelo: readonly string[], zakljucak: readonly string[]): RadZ => ({
  stil: 'pravo', retci: ['# 1. Uvod', 'Ugovor je dvostrani pravni posao koji strane slobodno uređuju.', F1, '# 2. Razrada', 'Vlasništvo je najšire stvarno pravo koje ovlaštenik ima na stvari.', F2, ...tijelo, '# 3. Zaključak', ...zakljucak, '# Literatura', ...PRAVO],
});

export const ISPRAVNI: readonly RadZ[] = [
  // zakljucak bez navoda ili s vec navedenim izvorom
  radZ(T, T),
  radZ(T, 'Škola pridonosi čitanju (Babić, 2020).'),
  radZ(T, 'Kako navodi Babić (2020), škola pridonosi čitanju.'),
  radZ(T, 'Škola pridonosi čitanju (Anić, 2019; Babić, 2020).'),
  radZ('Knjižnice su važne (Horvat, 2018).', 'Knjižnice ostaju važne (Horvat, 2018, str. 14).'),
  radZ('Prema Horvatu (2018) knjižnice su važne.', 'Knjižnice ostaju važne (Horvat, 2018).'),
  radZ('Knjižnice su važne (Horvat, 2018).', 'To potvrđuju i nalazi Horvata (2018).'),
  radZ('Učenik je čitatelj (Kovač i Marić, 2017).', 'Učenik je čitatelj (Kovač i sur., 2017).'),
  radZ('Učenik je čitatelj (Kovač et al., 2017).', 'Kovač i Marić (2017) opisuju učenika kao čitatelja.'),
  // spomen bez citatnice
  radZ('Horvat u knjizi o selu iz 2021. godine piše o knjižnicama.', 'Knjižnice na selu nestaju (Horvat, 2021).'),
  radZ('Horvat razlikuje tri vrste knjižnica.', 'Knjižnice na selu nestaju (Horvat, 2021).'),
  radZ('Horvatova podjela knjižnica općeprihvaćena je.', 'Knjižnice na selu nestaju (Horvat, 2021).'),
  radZ('Podatke o čitateljima vodi DZS.', 'Čitatelja je sve manje (Državni zavod za statistiku, 2021).'),
  radZ('Prema podacima Državnog zavoda za statistiku čitatelja je manje.', 'Čitatelja je sve manje (Državni zavod za statistiku, 2021).'),
  radZ(['Tablica 1. Čitatelji', '| 2020', '| 120', 'Izvor: Državni zavod za statistiku, 2021.'], 'Čitatelja je sve manje (Državni zavod za statistiku, 2021).'),
  radZ(['Knjižnice na selu posebna su tema.', '[f] Vidi Horvat, I. (2021), Knjižnice na selu.'], 'Knjižnice na selu nestaju (Horvat, 2021).'),
  radZ(['Slika 1. Knjižnica', 'Izvor: Horvat (2021), str. 8.'], 'Knjižnice na selu nestaju (Horvat, 2021).'),
  // identitet nije siguran
  radZ(T, 'Knjižnice se mijenjaju (Perić, 2016).'),
  radZ('Knjižnice su važne (Horvat, 2018).', 'Knjižnice ostaju važne (Horvat, 2019).'),
  radZ('Pravila su stroga (Lukić, 2015).', 'Pravila ostaju stroga (Lukić, 2015a).', { popis: [...POPIS, 'Lukić, L. (2015a). Pravila. Zagreb: Naklada.', 'Lukić, L. (2015b). Iznimke. Zagreb: Naklada.'] }),
  radZ(T, 'Pravila ostaju stroga (Lukić, 2015).', { popis: [...POPIS, 'Lukić, L. (2015a). Pravila. Zagreb: Naklada.', 'Lukić, L. (2015b). Iznimke. Zagreb: Naklada.'] }),
  radZ(T, 'Istraživanje je provedeno u gradu (Zagreb, 2021).'),
  // zakljucak nije samo zakljucak, ili ga nema
  radZ(T, 'Knjižnice na selu nestaju (Horvat, 2021).', { naslov: '3. Rasprava i zaključak' }),
  radZ(T, 'Knjižnice na selu nestaju (Horvat, 2021).', { naslov: '3. Rasprava' }),
  radZ(T, 'Knjižnice na selu nestaju (Horvat, 2021).', { naslov: '3. Zaključak poglavlja o knjižnicama' }),
  radZ(T, T, { iza: ['# Prilog', 'Upitnik je preuzet od drugog autora (Horvat, 2021).'] }),
  radZ(T, T, { iza: ['# Rasprava', 'Knjižnice na selu nestaju (Horvat, 2021).'] }),
  { retci: ['# 1. Uvod', T, OSNOVA, '# Zaključak', T, '# 2. Razrada', T, 'Knjižnice na selu nestaju (Horvat, 2021).', '# Zaključak', T, 'Učenik je čitatelj (Kovač i Marić, 2017).', '# Literatura', ...POPIS] },
  // nema dovoljno procitanih navoda ili nema popisa
  { retci: ['# 1. Uvod', T, T, '# 2. Zaključak', T, 'Knjižnice na selu nestaju (Horvat, 2021).', '# Literatura', ...POPIS] },
  { retci: ['# 1. Uvod', T, OSNOVA, '# 2. Zaključak', T, 'Knjižnice na selu nestaju (Horvat, 2021).'] },
  // citatni stil koji se ne cita
  { stil: 'nepoznat', retci: radZ(T, 'Knjižnice na selu nestaju (Horvat, 2021).').retci },
  // brojcani navodi
  radB('Knjižnice su važne [3].', 'Knjižnice ostaju važne [3].'),
  radB('Knjižnice su važne [1-3].', 'Knjižnice ostaju važne [2] i [3].'),
  radB('Knjižnice su važne [2, 3].', 'Knjižnice ostaju važne [3, str. 12].'),
  radB(T, 'Interval povjerenja je [3, 45].'),
  radB(T, 'Knjižnice ostaju važne [4].', BROJEVI.map((z) => z.replace('[2]', '[5]'))),
  // pravne fusnote
  radP([], ['Ugovor ostaje temelj prometa.']),
  radP([], ['Ugovor ostaje temelj prometa.', F1]),
  radP([], ['Ugovor ostaje temelj prometa.', '[f] Anić, op. cit. u bilj. 1, str. 30.']),
  radP(['Obveza je odnos dviju strana.', F3], ['Obveza ostaje odnos dviju strana.', '[f] Horvat, op. cit. u bilj. 3, str. 15.', 'Isto vrijedi za ugovor.', '[f] Ibid., str. 16.']),
  radP([], ['Zakonodavac je to riješio.', '[f] Zakon o obveznim odnosima, Narodne novine, br. 35/2005.']),
  radP([], ['Ta tema ostaje za drugi rad.', '[f] Više o tome u razgovoru s mentorom.']),
  radP(['Radni odnos ima posebna pravila.', '[f] Usp. Anić, A., Ugovorno pravo, Zagreb, 2019., str. 3; Horvat, I., Radno pravo, Split, 2021., str. 5.'], ['Radni odnos ostaje poseban.', F4]),
];

/** Opis, oznake izvora koje nalaz mora imenovati, rad. */
export const POGRESNI: readonly (readonly [string, readonly string[], RadZ])[] = [
  ['nov izvor u zagradi', ['Horvat 2021'], radZ(T, 'Knjižnice na selu nestaju (Horvat, 2021).')],
  ['nov izvor u recenici', ['Horvat 2021'], radZ(T, 'Kako navodi Horvat (2021), knjižnice na selu nestaju.')],
  ['isti autor, druga godina', ['Horvat 2021'], radZ('Knjižnice su važne (Horvat, 2018).', 'Knjižnice na selu nestaju (Horvat, 2021).')],
  ['uz vec navedeni', ['Horvat 2021'], radZ(T, 'Knjižnice na selu nestaju (Babić, 2020; Horvat, 2021).')],
  ['ustanova', ['Državni zavod za statistiku 2021'], radZ(T, 'Čitatelja je sve manje (Državni zavod za statistiku, 2021).')],
  ['dva autora', ['Kovač 2017'], radZ(T, 'Učenik je čitatelj (Kovač i Marić, 2017).')],
  ['dva nova', ['Horvat 2021', 'Kovač 2017'], radZ(T, ['Knjižnice na selu nestaju (Horvat, 2021).', 'Učenik je čitatelj (Kovač i Marić, 2017).'])],
  ['zakljucna razmatranja', ['Horvat 2021'], radZ(T, 'Knjižnice na selu nestaju (Horvat, 2021).', { naslov: 'Zaključna razmatranja' })],
  ['zakljucak velikim slovima', ['Horvat 2021'], radZ(T, 'Knjižnice na selu nestaju (Horvat, 2021).', { naslov: '5. ZAKLJUČAK' })],
  ['podnaslov zakljucka', ['Horvat 2021'], radZ(T, ['## 3.1. Preporuke', 'Knjižnice na selu nestaju (Horvat, 2021).'])],
  ['zakljucak bez stila', ['Horvat 2021'], { retci: radZ(T, 'Knjižnice na selu nestaju (Horvat, 2021).').retci.map((r) => r.replace(/^# /, '')) }],
  ['slova uz godinu', ['Lukić 2015b'], radZ('Pravila su stroga (Lukić, 2015a).', 'Iznimaka je malo (Lukić, 2015b).', { popis: [...POPIS, 'Lukić, L. (2015a). Pravila. Zagreb: Naklada.', 'Lukić, L. (2015b). Iznimke. Zagreb: Naklada.'] })],
  ['nov broj', ['I. Horvat 2018'], radB(T, 'Knjižnice ostaju važne [3].')],
  ['nov broj sa stranicom', ['K. Kovač 2017'], radB(T, 'Učenik je čitatelj [4, str. 12].')],
  ['pravna fusnota', ['Horvat 2021'], radP([], ['Radni odnos ima posebna pravila.', F4])],
  ['pravna, isti autor druge godine', ['Horvat 2021'], radP(['Obveza je odnos dviju strana.', F3], ['Radni odnos ima posebna pravila.', F4])],
];

const POPIS2 = [
  'Ćosić, Ž. (2016). Mediji i djeca. Zagreb: Izmišljena naklada.',
  'Europska komisija (2022). Digitalni pokazatelji. Bruxelles: Europska komisija.',
  'Jurić-Horvat, M. (2014). Roditelji i mediji. Zadar: Izmišljena naklada.',
  'Ministarstvo znanosti i obrazovanja (2019). Kurikul. Zagreb: MZO.',
  'Novak, P., Petrić, D. i Žagar, V. (2020). Ekrani u obitelji. Časopis za izmišljene studije, 4(2), 11-29.',
  'Radić, S. (2013). Slobodno vrijeme. Pula: Izmišljena naklada.',
  'Smith, J. (2015). Children and screens. London: Invented Press.',
  'Vuković, T. (2018). Igra. Sisak: Izmišljena naklada.',
];
const rad2 = (tijelo: string | readonly string[], zakljucak: string | readonly string[], naslov = '4. Zaključak', popis: readonly string[] = POPIS2): RadZ => ({
  retci: ['# 1. Uvod', 'Slobodno vrijeme djece mijenja se (Radić, 2013), a igra gubi mjesto (Vuković, 2018).', T, '# 2. Pregled', T, '# 3. Rasprava', T, ...[tijelo].flat(), `# ${naslov}`, ...[zakljucak].flat(), T, '# Literatura', ...popis],
});

/** Drugi skup, sastavljen nakon podesavanja na prvom. */
export const DRUGI_ISPRAVNI: readonly RadZ[] = [
  rad2('Ćosić (2016) opisuje utjecaj medija.', 'Mediji utječu na djecu, što potvrđuje i Ćosić (2016).'),
  rad2('Utjecaj medija opisan je drugdje (usp. Ćosić, 2016; Smith, 2015).', 'Mediji utječu na djecu (Smith, 2015).'),
  rad2('Prema Ćosiću (2016) mediji utječu na djecu.', 'Mediji utječu na djecu (Ćosić, 2016: 45).'),
  rad2('Novak, Petrić i Žagar (2020) mjerili su vrijeme pred ekranom.', 'Vrijeme pred ekranom raste (Novak i sur., 2020).'),
  rad2('Vrijeme pred ekranom raste (Novak, Petrić i Žagar, 2020).', 'Kako pokazuju Novak i suradnici (2020), vrijeme pred ekranom raste.'),
  rad2('Novak i suradnici mjerili su vrijeme pred ekranom u 200 obitelji.', 'Vrijeme pred ekranom raste (Novak i sur., 2020).'),
  rad2('Pokazatelje objavljuje Europska komisija (2022).', 'Hrvatska je iznad prosjeka (Europska komisija, 2022).'),
  rad2('Pokazatelji Europske komisije iz 2022. godine govore o rastu.', 'Hrvatska je iznad prosjeka (Europska komisija, 2022).'),
  rad2('Kurikul koji je donijelo Ministarstvo znanosti i obrazovanja propisuje medijsku pismenost.', 'Kurikul treba dopuniti (Ministarstvo znanosti i obrazovanja, 2019).'),
  rad2('MZO je kurikul objavio 2019. godine.', 'Kurikul treba dopuniti (Ministarstvo znanosti i obrazovanja, 2019).'),
  rad2('Stavove roditelja opisuje Jurić-Horvat (2014).', 'Roditelji su zabrinuti (Jurić-Horvat, 2014).'),
  rad2('O roditeljima piše Jurić-Horvat u svojoj knjizi.', 'Roditelji su zabrinuti (Jurić-Horvat, 2014).'),
  rad2('Smithova studija polazište je ovoga rada.', 'Djeca trebaju pravila (Smith, 2015).'),
  rad2('Djeca trebaju pravila („Children need rules”, Smith, 2015, str. 8).', 'Djeca trebaju pravila (Smith, 2015).'),
  rad2(['Grafikon 1. Vrijeme pred ekranom', 'Izvor: izrada autora prema Novak i sur. (2020)'], 'Vrijeme pred ekranom raste (Novak i sur., 2020).'),
  rad2(['Vrijeme pred ekranom raste.', '[f] Novak, P. i sur., Ekrani u obitelji, 2020.'], 'Vrijeme pred ekranom raste (Novak i sur., 2020).'),
  rad2(['| Autor', '| Nalaz', '| Smith (2015)', '| pravila pomažu'], 'Djeca trebaju pravila (Smith, 2015).'),
  rad2(T, 'Igra gubi mjesto (Vuković, 2018), a slobodno vrijeme se mijenja (Radić, 2013).'),
  rad2(T, 'Istraživanje je potvrdilo hipotezu, a uzorak iz 2023. godine bio je dovoljan.'),
  rad2(T, 'Ovaj rad (2024) otvara nova pitanja.'),
  rad2(T, 'Pandemija (2020) je promijenila navike djece.'),
  rad2(T, 'Novi Zakon o medijima (NN 111/2021) donosi promjene.'),
  rad2(T, 'Djeca trebaju pravila (Smith, 2015).', '4. Zaključak i rasprava'),
  rad2(T, 'Djeca trebaju pravila (Smith, 2015).', '4. Rasprava i zaključci'),
  rad2(T, 'Djeca trebaju pravila (Smith, 2015).', '4. Preporuke'),
  rad2(T, 'Djeca trebaju pravila (Smyth, 2015).'),
  rad2(T, 'Djeca trebaju pravila (Smith, 2016).'),
  rad2(T, 'Djeca trebaju pravila (Smith, 2015).', '4. Zaključak', []),
  rad2('Djeca trebaju pravila (Smith, 2015).', ['## 4.1. Ograničenja', 'Uzorak je malen, kao i kod drugih (Smith, 2015).']),
  { retci: ['# Sažetak', 'Polazi se od nalaza da djeca trebaju pravila (Smith, 2015).', ...rad2(T, 'Djeca trebaju pravila (Smith, 2015).').retci] },
  { retci: ['Sadržaj', '1. Uvod', '4. Zaključak', '# 1. Uvod', T, '# 2. Razrada', 'Igra gubi mjesto (Vuković, 2018) i vrijeme (Radić, 2013).', '# 4. Zaključak', T, '# Literatura', ...POPIS2] },
  { retci: ['# 1. Uvod', T, '# 2. Razrada', 'Igra gubi mjesto (Vuković, 2018) i vrijeme (Radić, 2013).', '# 3. Zaključak', T, '# Životopis', 'Autorica je objavila rad o igri (Smith, 2015).', '# Literatura', ...POPIS2] },
  radB('Knjižnice su važne [3], [4].', 'Učenik je čitatelj [4].'),
  radB('Knjižnice su važne [1, 3, 4].', 'Knjižnice ostaju važne [3].'),
  radB('Prema Horvatu knjižnice su važne.', 'Knjižnice ostaju važne [3].'),
  radB(T, 'Rezultat je polje a[3] u programu.'),
  radB(T, 'Knjižnice ostaju važne [9].'),
  radP([], ['Ugovor ostaje temelj prometa.', '[f] Usp. Babić, B., Stvarno pravo, Izmišljena naklada, Rijeka, 2020., str. 41.']),
  radP(['Radni odnos ima posebna pravila.', F4], ['Radni odnos ostaje poseban.', '[f] Horvat, I., Radno pravo, Izmišljena naklada, Split, 2021., str. 90.']),
  radP([], ['Sud je to potvrdio.', '[f] Vrhovni sud Republike Hrvatske, Rev 123/2015, od 3. ožujka 2016.']),
  radP([], ['O tome postoji i mrežni izvor.', '[f] https://primjer.hr/ugovor (1. veljače 2024.).']),
];

export const DRUGI_POGRESNI: readonly (readonly [string, readonly string[], RadZ])[] = [
  ['strani autor', ['Smith 2015'], rad2(T, 'Djeca trebaju pravila (Smith, 2015).')],
  ['strani autor sa stranicom', ['Smith 2015'], rad2(T, 'Djeca trebaju pravila (Smith, 2015, str. 12).')],
  ['dijakritik', ['Ćosić 2016'], rad2(T, 'Mediji utječu na djecu (Ćosić, 2016).')],
  ['padez', ['Ćosić 2016'], rad2(T, 'Prema Ćosiću (2016) mediji utječu na djecu.')],
  ['tri autora', ['Novak 2020'], rad2(T, 'Vrijeme pred ekranom raste (Novak i sur., 2020).')],
  ['ustanova', ['Europska komisija 2022'], rad2(T, 'Hrvatska je iznad prosjeka (Europska komisija, 2022).')],
  ['ministarstvo', ['Ministarstvo znanosti i obrazovanja 2019'], rad2(T, 'Kurikul treba dopuniti (Ministarstvo znanosti i obrazovanja, 2019).')],
  ['dvostruko prezime', ['Jurić-Horvat 2014'], rad2(T, 'Roditelji su zabrinuti (Jurić-Horvat, 2014).')],
  ['navodi u istoj zagradi', ['Smith 2015', 'Ćosić 2016'], rad2(T, 'Djeca trebaju pravila (Smith, 2015; Ćosić, 2016).')],
  ['zakljucci', ['Smith 2015'], rad2(T, 'Djeca trebaju pravila (Smith, 2015).', '4. Zaključci')],
  ['zakljucak i preporuke', ['Smith 2015'], rad2(T, 'Djeca trebaju pravila (Smith, 2015).', '4. Zaključak i preporuke za daljnja istraživanja')],
  ['umjesto zakljucka', ['Smith 2015'], rad2(T, 'Djeca trebaju pravila (Smith, 2015).', 'Umjesto zaključka')],
  ['prezime druge osobe', ['Smith 2015'], rad2('Igra je važna (Radić, 2013).', 'Djeca trebaju pravila (Smith, 2015).')],
  ['broj uz stari broj', ['I. Horvat 2018'], radB(T, 'Knjižnice ostaju važne [1], [3].')],
  ['pravni clanak', ['Horvat 2018'], radP([], ['Obveza je odnos dviju strana.', '[f] Horvat, I., Obvezno pravo, Izmišljena naklada, Split, 2018., str. 9.'])],
];

const POPIS3 = [
  'Agencija za odgoj i obrazovanje (2017). Smjernice. Zagreb: AZOO.',
  'Barišić, L. i Lončar, F. (2019). Poduzetništvo žena. Zagreb: Izmišljena naklada.',
  'Čačić, N. (2012a). Male tvrtke. Varaždin: Izmišljena naklada.',
  'Čačić, N. (2012b). Velike tvrtke. Varaždin: Izmišljena naklada.',
  'Green, A., Miller, T. and Stone, P. (2021). Women in business. London: Invented Press.',
  'Hrvatska gospodarska komora (2020). Poslovni pokazatelji. Zagreb: HGK.',
  'Kralj, D. (2016). Financiranje. Zagreb: Izmišljena naklada.',
  'Svjetska banka (2018). Uvjeti poslovanja. Dostupno na: https://primjer.hr/uvjeti (pristupljeno 3. ožujka 2024.).',
  'Šimić, E. (2015). Rad od kuće. Split: Izmišljena naklada.',
  'Zakon o radu (2014). Narodne novine, 93/14.',
];
const rad3 = (tijelo: string | readonly string[], zakljucak: string | readonly string[], naslov = '6. ZAKLJUČAK'): RadZ => ({
  retci: ['# 1. UVOD', T, 'Poduzetništvo žena raste (Barišić i Lončar, 2019).', '# 2. FINANCIRANJE', 'Kralj (2016) navodi tri izvora financiranja.', T, ...[tijelo].flat(), `# ${naslov}`, T, ...[zakljucak].flat(), '# LITERATURA', ...POPIS3],
});

/** Treci skup: ustanove, propisi, strani izvori i nepravilni zapisi, sastavljen prije mjere. Prva mjera: 2 lazna od 40, 0 propusta od 15. */
export const TRECI_ISPRAVNI: readonly RadZ[] = [
  rad3('Rad od kuće se širi (Šimić 2015).', 'Rad od kuće ostaje (Šimić, 2015).'),
  rad3('Rad od kuće se širi (Šimić, 2015, str. 8).', 'Rad od kuće ostaje (Šimić 2015: 9).'),
  rad3('Rad od kuće se širi (vidi Šimić, 2015).', 'Rad od kuće ostaje (Šimić, 2015).'),
  rad3('Rad od kuće se širi (Šimić, E., 2015).', 'Rad od kuće ostaje (Šimić, 2015).'),
  rad3('ŠIMIĆ (2015) piše o radu od kuće.', 'Rad od kuće ostaje (Šimić, 2015).'),
  rad3('Šimićeva (2015) piše o radu od kuće.', 'Rad od kuće ostaje (Šimić, 2015).'),
  rad3('Kako Šimić tvrdi, rad od kuće se širi (2015).', 'Rad od kuće ostaje (Šimić, 2015).'),
  rad3('Rad od kuće se širi (Barišić i Lončar, 2019; Šimić, 2015; Kralj, 2016).', 'Rad od kuće ostaje (Šimić, 2015).'),
  rad3('Pokazatelje vodi Hrvatska gospodarska komora (HGK).', 'Tvrtki je više (Hrvatska gospodarska komora, 2020).'),
  rad3('HGK (2020) vodi pokazatelje.', 'Tvrtki je više (Hrvatska gospodarska komora, 2020).'),
  rad3('Hrvatska gospodarska komora (2020) vodi pokazatelje.', 'Tvrtki je više (HGK, 2020).'),
  rad3('Podaci Hrvatske gospodarske komore pokazuju rast.', 'Tvrtki je više (Hrvatska gospodarska komora, 2020).'),
  rad3('Svjetska banka mjeri uvjete poslovanja.', 'Uvjeti su bolji (Svjetska banka, 2018).'),
  rad3('Prema Svjetskoj banci (2018) uvjeti su bolji.', 'Uvjeti su bolji (Svjetska banka, 2018).'),
  rad3('Zakon o radu uređuje radni odnos.', 'Propis treba mijenjati (Zakon o radu, 2014).'),
  rad3('Radni odnos uređen je Zakonom o radu (NN 93/14).', 'Propis treba mijenjati (Zakon o radu, 2014).'),
  rad3('Green, Miller i Stone (2021) uspoređuju zemlje.', 'Razlike postoje (Green et al., 2021).'),
  rad3('Razlike postoje (Green, Miller and Stone, 2021).', 'Razlike postoje (Green i sur., 2021).'),
  rad3('Green i suradnici uspoređuju zemlje.', 'Razlike postoje (Green i sur., 2021).'),
  rad3('Male tvrtke su otporne (Čačić, 2012a).', 'Male tvrtke su otporne (Čačić, 2012a).'),
  rad3('Male tvrtke su otporne (Čačić, 2012).', 'Velike tvrtke su sporije (Čačić, 2012b).'),
  rad3('Tvrtke se razlikuju (Čačić, 2012a, 2012b).', 'Velike tvrtke su sporije (Čačić, 2012b).'),
  rad3('Smjernice je izdala Agencija za odgoj i obrazovanje.', 'Smjernice su dobre (Agencija za odgoj i obrazovanje, 2017).'),
  rad3('AZOO je izdao smjernice 2017. godine.', 'Smjernice su dobre (Agencija za odgoj i obrazovanje, 2017).'),
  rad3('Poduzetnice su uporne (Šimić, 2015, prema Kralj, 2016).', 'Rad od kuće ostaje (Šimić, 2015).'),
  rad3(T, 'Rad od kuće ostaje (Šimić, 2015, prema Kralj, 2016).'),
  rad3(T, 'Poduzetništvo žena raste (vidi poglavlje 2).'),
  rad3(T, 'Rad je pisan od siječnja (2023) do lipnja (2024).'),
  rad3(T, 'Buduća istraživanja trebala bi obuhvatiti razdoblje nakon krize (2008-2012).'),
  rad3(T, 'Hipoteza H1 je potvrđena, a H2 odbačena.'),
  rad3(T, 'Poduzetništvo raste (Barišić i Lončar, 2019), a izvori su poznati (Kralj, 2016).'),
  rad3(T, ['Tablica 3. Pregled hipoteza', '| H1', '| potvrđena']),
  rad3('Rad od kuće se širi (Šimić, 2015).', ['Rad od kuće ostaje', 'važna tema (Šimić, 2015).']),
  rad3(T, 'Rad od kuće ostaje (Šimić, 2015).', '6. RASPRAVA I ZAKLJUČAK'),
  rad3(T, 'Rad od kuće ostaje (Šimić, 2015).', '6. DISKUSIJA'),
  rad3(['# 3. SAŽETAK POGLAVLJA', 'Šimić (2015) piše o radu od kuće.'], 'Rad od kuće ostaje (Šimić, 2015).'),
  rad3(['„Rad od kuće mijenja obitelj” (Šimić, 2015, str. 20).'], '„Rad od kuće mijenja obitelj” (Šimić, 2015, str. 20).'),
  rad3('U knjizi Rad od kuće E. Šimić opisuje iskustva.', 'Rad od kuće ostaje (Šimić, 2015).'),
  radP(['Radni odnos ima posebna pravila (vidi Horvat, Radno pravo, 2021.).'], ['Radni odnos ostaje poseban.', F4]),
  radP([], ['Vlasništvo ostaje najšire pravo.', F2, 'Isto vrijedi za ugovor.', '[f] Ibid., str. 41.']),
];

export const TRECI_POGRESNI: readonly (readonly [string, readonly string[], RadZ])[] = [
  ['rad od kuce', ['Šimić 2015'], rad3(T, 'Rad od kuće ostaje (Šimić, 2015).')],
  ['bez zareza', ['Šimić 2015'], rad3(T, 'Rad od kuće ostaje (Šimić 2015).')],
  ['s vidi', ['Šimić 2015'], rad3(T, 'Rad od kuće ostaje (vidi Šimić, 2015).')],
  ['strani autori', ['Green 2021'], rad3(T, 'Razlike postoje (Green et al., 2021).')],
  ['strani autori puni', ['Green 2021'], rad3(T, 'Green, Miller i Stone (2021) uspoređuju zemlje.')],
  ['komora', ['Hrvatska gospodarska komora 2020'], rad3(T, 'Tvrtki je više (Hrvatska gospodarska komora, 2020).')],
  ['banka', ['Svjetska banka 2018'], rad3(T, 'Uvjeti su bolji (Svjetska banka, 2018).')],
  ['propis', ['Zakon o radu 2014'], rad3(T, 'Propis treba mijenjati (Zakon o radu, 2014).')],
  ['slovo b', ['Čačić 2012b'], rad3('Male tvrtke su otporne (Čačić, 2012a).', 'Velike tvrtke su sporije (Čačić, 2012b).')],
  ['agencija', ['Agencija za odgoj i obrazovanje 2017'], rad3(T, 'Smjernice su dobre (Agencija za odgoj i obrazovanje, 2017).')],
  ['navodnik', ['Šimić 2015'], rad3(T, '„Rad od kuće mijenja obitelj” (Šimić, 2015, str. 20).')],
  ['dva nova', ['Green 2021', 'Šimić 2015'], rad3(T, 'Rad od kuće ostaje (Green i sur., 2021; Šimić, 2015).')],
  ['zavrsna razmatranja', ['Šimić 2015'], rad3(T, 'Rad od kuće ostaje (Šimić, 2015).', '6. ZAVRŠNA RAZMATRANJA')],
  ['zakljucak rada', ['Šimić 2015'], rad3(T, 'Rad od kuće ostaje (Šimić, 2015).', '6. ZAKLJUČAK RADA')],
  ['drugi rad istog autora', ['Horvat 2018'], radP(['Radni odnos ima posebna pravila.', F4], ['Obveza je odnos dviju strana.', F3])],
];

const POPIS4 = [
  'Baković, H. (2011). Turizam i otoci. Zadar: Izmišljena naklada.',
  'Brown, L. & White, K. (2020). Island tourism. London: Invented Press.',
  'Državni zavod za intelektualno vlasništvo (2023). Godišnje izvješće. Zagreb: DZIV.',
  'Grgić, V. (2009). Promet. Rijeka: Izmišljena naklada.',
  'Hrvatska turistička zajednica (2022). Turizam u brojkama. Zagreb: HTZ.',
  'Ivić, S., Jukić, T. i Knez, U. (2018). Gosti i domaćini. Izmišljeni časopis, 3(1), 5-19.',
  'Knez, U. (2014). Hoteli. Pula: Izmišljena naklada.',
  'Müller, F. (2017). Der Tourismus. Berlin: Erfundener Verlag.',
  'Tomić, R. (n.d.). Otoci danas. Dostupno na: https://primjer.hr/otoci',
  'Zlatar, M. (2006). Obala. Split: Izmišljena naklada.',
];
const rad4 = (tijelo: string | readonly string[], zakljucak: string | readonly string[], naslov = 'Zaključak'): RadZ => ({
  retci: ['# Uvod', 'Turizam je važan za otoke (Baković, 2011), a promet ga prati (Grgić, 2009).', T, '# Turizam na otocima', T, ...[tijelo].flat(), `# ${naslov}`, ...[zakljucak].flat(), T, '# Popis literature', ...POPIS4],
});

/** Cetvrti skup, sastavljen nakon popravaka po trecem i mjeren prvi put bez ikakvih izmjena koda. Prva mjera: 1 lazan od 40, 2 propusta od 15. */
export const CETVRTI_ISPRAVNI: readonly RadZ[] = [
  rad4('Obala je izgrađena (Zlatar, 2006).', 'Obalu treba čuvati (Zlatar, 2006).'),
  rad4('Zlatar (2006: 15) upozorava na izgradnju.', 'Obalu treba čuvati (Zlatar, 2006).'),
  rad4('Zlatarova analiza upozorava na izgradnju.', 'Obalu treba čuvati (Zlatar, 2006).'),
  rad4('O izgradnji upozorava M. Zlatar.', 'Obalu treba čuvati (Zlatar, 2006).'),
  rad4('Brown i White (2020) opisuju otoke.', 'Otoci su posebni (Brown & White, 2020).'),
  rad4('Otoci su posebni (Brown & White, 2020).', 'Prema Brown i White (2020) otoci su posebni.'),
  rad4('Brownova i Whiteova studija opisuje otoke.', 'Otoci su posebni (Brown i White, 2020).'),
  rad4('Müller (2017) piše o njemačkim gostima.', 'Gosti se vraćaju (Müller, 2017).'),
  rad4('Prema Mülleru gosti se vraćaju.', 'Gosti se vraćaju (Müller, 2017).'),
  rad4('Ivić, Jukić i Knez (2018) razlikuju goste.', 'Gosti se razlikuju (Ivić i sur., 2018).'),
  rad4('Gosti se razlikuju (Ivić et al., 2018).', 'Gosti se razlikuju (Ivić, Jukić i Knez, 2018).'),
  rad4('Knez (2014) piše o hotelima.', 'Hoteli su puni (Knez, 2014).'),
  rad4('HTZ redovito objavljuje podatke.', 'Noćenja je više (Hrvatska turistička zajednica, 2022).'),
  rad4('Prema podacima Hrvatske turističke zajednice noćenja je više.', 'Noćenja je više (Hrvatska turistička zajednica, 2022).'),
  rad4('Noćenja je više (HTZ, 2022).', 'Noćenja je više (Hrvatska turistička zajednica, 2022).'),
  rad4('DZIV vodi upisnik žigova.', 'Žigova je više (Državni zavod za intelektualno vlasništvo, 2023).'),
  rad4('Žigove štiti Državni zavod za intelektualno vlasništvo.', 'Žigova je više (Državni zavod za intelektualno vlasništvo, 2023).'),
  rad4('Otoci se prazne (Tomić, n.d.).', 'Otoci se prazne (Tomić, n.d.).'),
  rad4(['Grafikon 2. Noćenja', 'Izvor: Hrvatska turistička zajednica (2022)'], 'Noćenja je više (Hrvatska turistička zajednica, 2022).'),
  rad4(['Tablica 1. Hoteli', '| Hotel', '| Izvor', '| Prvi', '| Knez (2014)'], 'Hoteli su puni (Knez, 2014).'),
  rad4(['O hotelima vidi drugdje.', '[f] Knez, U., Hoteli, Pula, 2014.'], 'Hoteli su puni (Knez, 2014).'),
  rad4(T, 'Turizam ostaje važan (Baković, 2011; Grgić, 2009).'),
  rad4(T, 'Baković (2011) i Grgić (2009) slažu se oko prometa.'),
  rad4(T, 'Prema Bakoviću (2011, str. 4) turizam je važan.'),
  rad4(T, 'Zakon o otocima (NN 116/18) treba primjenjivati.'),
  rad4(T, 'U sezoni (2023) noćenja je bilo više.'),
  rad4(T, 'Pitanje ostaje otvoreno (vidi Prilog 2).'),
  rad4(T, 'Hoteli su puni (Knežević, 2014).'),
  rad4(T, 'Hoteli su puni (Knez, 2015).'),
  rad4(T, 'Hoteli su puni (Knez, 2014).', 'Rasprava i zaključna razmatranja'),
  rad4(T, 'Hoteli su puni (Knez, 2014).', 'Rezultati i zaključak'),
  rad4(T, 'Hoteli su puni (Knez, 2014).', 'Zaključivanje ugovora s gostima'),
  rad4(T, 'Hoteli su puni (Knez, 2014).', 'Prijedlozi mjera'),
  rad4(['Zaključak ovog poglavlja je da su hoteli puni (Knez, 2014).'], 'Hoteli su puni (Knez, 2014).'),
  rad4('Hoteli su puni [vidi Knez 2014].', 'Hoteli su puni (Knez, 2014).'),
  rad4('Hoteli su puni (Knez, 2014., str. 5).', 'Hoteli su puni (Knez, 2014.).'),
  radB('Knjižnice su važne [3; 4].', 'Knjižnice ostaju važne [3; 4].'),
  radB('Knjižnice su važne [2]-[4].', 'Knjižnice ostaju važne [3].'),
  radP(['Radni odnos poseban je, kako piše Horvat u knjizi o radnom pravu.'], ['Radni odnos ostaje poseban.', F4]),
  radP(['Obveza je odnos dviju strana.', F3, 'Radni odnos ima posebna pravila.', F4], ['Radni odnos ostaje poseban.', '[f] Horvat, Radno pravo, op. cit., str. 80.']),
];

export const CETVRTI_POGRESNI: readonly (readonly [string, readonly string[], RadZ])[] = [
  ['obala', ['Zlatar 2006'], rad4(T, 'Obalu treba čuvati (Zlatar, 2006).')],
  ['obala, stranica', ['Zlatar 2006'], rad4(T, 'Obalu treba čuvati (Zlatar, 2006: 15).')],
  ['ampersand', ['Brown 2020'], rad4(T, 'Otoci su posebni (Brown & White, 2020).')],
  ['njemacki autor', ['Müller 2017'], rad4(T, 'Gosti se vraćaju (Müller, 2017).')],
  ['tri autora', ['Ivić 2018'], rad4(T, 'Gosti se razlikuju (Ivić i sur., 2018).')],
  ['zajednica', ['Hrvatska turistička zajednica 2022'], rad4(T, 'Noćenja je više (Hrvatska turistička zajednica, 2022).')],
  ['zavod', ['Državni zavod za intelektualno vlasništvo 2023'], rad4(T, 'Žigova je više (Državni zavod za intelektualno vlasništvo, 2023).')],
  ['u recenici', ['Knez 2014'], rad4(T, 'Kako piše Knez (2014), hoteli su puni.')],
  ['koautor nije isti rad', ['Knez 2014'], rad4('Gosti se razlikuju (Ivić i sur., 2018).', 'Hoteli su puni (Knez, 2014).')],
  ['uz stari', ['Zlatar 2006'], rad4(T, 'Turizam ostaje važan (Baković, 2011; Zlatar, 2006).')],
  ['dva u dva odlomka', ['Knez 2014', 'Zlatar 2006'], rad4(T, ['Hoteli su puni (Knez, 2014).', 'Obalu treba čuvati (Zlatar, 2006).'])],
  ['zakljucne misli', ['Knez 2014'], rad4(T, 'Hoteli su puni (Knez, 2014).', 'Zaključne misli')],
  ['7. zakljucak', ['Knez 2014'], rad4(T, 'Hoteli su puni (Knez, 2014).', '7 Zaključak')],
  ['brojevi u nizu', ['I. Horvat 2018', 'K. Kovač 2017'], radB(T, 'Knjižnice ostaju važne [3, 4].')],
  ['pravna, dvije nove', ['Horvat 2018', 'Horvat 2021'], radP([], ['Obveza je odnos.', F3, 'Radni odnos je poseban.', F4])],
];

/** Zajednicki oblici teksta za godisnji pregled izvora. */
export const squash = (text) => text.normalize('NFC').replace(/\u00ad/g, '').replace(/\s+/g, ' ').trim();

/** Mala slova bez hrvatskih kvacica: izvori i registar pisu iste rijeci na oba nacina. */
export const fold = (text) => text.toLowerCase().replace(/[čć]/g, 'c').replace(/ž/g, 'z').replace(/š/g, 's').replace(/đ/g, 'd');

// Fakulteti u nazivima datoteka i vijesti cesto navode studenta ili mentora ("obrana-diplomskog-rada-ime-prezime").
// Izvjestaj je javan, pa vrijedi obrnuto pravilo: dvije susjedne rijeci izvan ovog rjecnika = moguce ime.
const KNOWN = new RegExp(`^(?:${[
  // rad, studij, ustanova
  'akad', 'ak$', 'god', 'zavrs', 'diplom', 'pred?', 'prije', 'poslije', 'doktor', 'spec', 'struc', 'sveuc', 'integr', 'izvanr', 'redov', 'kombin', 'stud', 'fakult', 'veleuc', 'sveucil',
  'odjel', 'odsj', 'kated', 'smjer', 'modul', 'progr', 'kolegij', 'predmet', 'predavan', 'seminar', 'vjezb', 'praks', 'rad$', 'rada$', 'radov', 'radu$', 'radni', 'radne', 'disert', 'ispit', 'semest', 'nastav', 'referad', 'sluzb',
  // dokument i korak
  'rok', 'termin', 'datum', 'kalend', 'raspor', 'plan', 'hodogr', 'odluk', 'pravil', 'uput', 'naput', 'smjern', 'obras', 'obraz', 'predloz', 'predaj', 'prijav', 'obran', 'izrad', 'izrada', 'oblik', 'pisan', 'pristup', 'ocjen', 'odobr',
  'uredj', 'uredenj', 'postup', 'dokum', 'obavij', 'novos', 'novo', 'vijest', 'katal', 'tem[aeu]', 'prilog', 'izmjen', 'dopun', 'procis', 'final', 'verzij', 'nacrt', 'prijedl', 'potpis', 'signed', 'kopija', 'web', 'tekst',
  'materij', 'aktiv', 'djelat', 'organiz', 'provod', 'provedb', 'izvedb', 'izvod', 'jednolist', 'stand', 'model', 'vredn', 'vrjedn', 'upis', 'studir', 'informac', 'opce', 'opci', 'javn', 'interni', 'novi', 'nova', 'naslov',
  'molb', 'zadav', 'zadat', 'objavlj', 'cjelov', 'izjav', 'dipl$', 'istraz', 'nast$', 'odabir', 'usmjer', 'mentor', 'moguc',
  // vrijeme
  'sijec', 'velja', 'ozuj', 'travn', 'svib', 'lip', 'srp', 'kolov', 'rujan', 'rujn', 'listop', 'studen', 'prosin', 'zimsk', 'ljetn', 'jesen', 'proljet', 'tjed', 'dan$', 'dana$', 'godin', 'mjesec',
  // podrucja
  'agrar', 'agro', 'animal', 'arhit', 'bilj', 'biolog', 'biote', 'brod', 'dental', 'drv', 'ekol', 'ekon', 'elektr', 'energ', 'engles', 'farm', 'filoz', 'fitom', 'fizik', 'fiziot', 'forenz', 'geod', 'geol', 'geot', 'glazb', 'graditelj', 'gradev', 'gradjev',
  'graf', 'hortik', 'hrv', 'human', 'infor', 'inoz', 'inzen', 'kemij', 'kinez', 'krajob', 'krimin', 'likov', 'logoped', 'logist', 'lovn', 'manag', 'mat', 'medic', 'menadz', 'metal', 'mehat', 'mediter', 'multim', 'njemac', 'novin', 'obraz', 'odgoj',
  'pedag', 'politol', 'poljopr', 'pomor', 'posl', 'povij', 'pravn', 'pravo$', 'pravos', 'prehr', 'prirod', 'promet', 'psihol', 'racun', 'rehab', 'religij', 'rud', 'sestr', 'sigurn', 'soc', 'sport', 'stomat', 'stroj', 'sum', 'tehn', 'tekst', 'teolog', 'trgov', 'turiz', 'ugost',
  'ucitelj', 'umjet', 'uprav', 'urban', 'veter', 'vet', 'zastit', 'zdrav', 'znan', 'zrakop', 'javna', 'porez', 'polit', 'komunik', 'knjiz', 'jezik', 'prim', 'kulturn', 'kultura', 'medij', 'ruraln', 'razvoj',
  // veznici, putanja i kratice
  'na$', 'za$', 'od$', 'do$', 'sa$', 'iz$', 'ili$', 'te$', 'po$', 'uz$', 'koji', 'koje', 'koja', 'nakon', 'prije', 'svi$', 'sve$', 'svih$', 'www', 'http', 'index', 'php', 'aspx', 'html?$', 'pdf$', 'docx?$', 'content', 'download', 'repository', 'upload', 'file', 'files', 'sites', 'default', 'images', 'image',
  'assets', 'media', 'static', 'site', 'portal', 'category', 'group', 'page', 'public', 'documents', 'docs', 'dokumenti', 'adam', 'contents?$', 'blocks', 'body$', 'text$', 'users?docs', 'atlantis', 'fsbonline', 'uredi$', 'ured$', 'ustroj', 'nasl', 'info', 'zivot', 'student', 'elearning', 'unizg', 'uniri', 'unios', 'unist', 'unipu',
].join('|')})`);

const FIRST_NAMES = new Set(('ana ante antonio barbara bruno dario david domagoj dora dragan dubravka filip fran franjo goran helena hrvoje iva ivan ivana ivo ivona jakov jasmina jasna jelena josip josipa '
  + 'juraj karlo katarina klara kristina krunoslav lana leona lovro lucija luka maja marija marijana marin marina marino mario marko marta martina mate matej mateja matija mihaela mirjana mirna '
  + 'monika nika nikola nikolina nina petar petra renata roko sandra sanja sara silvija slavica snjezana stjepan stipe suncica tamara tea tena tihana tomislav valentina vedran vesna vlatka zeljka zeljko zoran zrinka zvonimir').split(' '));

/** Osobno ime samo za sebe dovoljno je da se tekst ne objavi. */
export const hasFirstName = (text) => fold(text.normalize('NFC')).split(/[^a-z]+/).some((w) => FIRST_NAMES.has(w));

/** "RokPredajeZdenkoPeric" su cetiri rijeci, a ne jedna koja pocinje poznatim "rok". */
const splitCamel = (text) => text.normalize('NFC').replace(/(\p{Ll})(?=\p{Lu})/gu, '$1 ');

// Rijeci i kratice ustanova iz stvarnih naziva dokumenata koje KNOWN ne pokriva; samo cijela rijec.
const FILE_WORDS = new Set(('akalendar akgod cestitosti dabar datumi definiranim demonstratora dizajn dodiplomskom donosenje dotx dsg eff eng erfunizg evidencija fdmri fesb fgag fidit fizri fmri foi from fts icg inf ispravna izjednacavanju '
  + 'izvadak izvornosti jljetnom kal katolickog kbf kon konacna korekcija korekciji korice korigirani kriteriji link click linkclick logri merged misljenje nacin nacionalna naziva nim nove najnovije npp obaveza odjava odl odlukaoakademskomkalendaruvuaza oiri orgulje osnovno ozivljeni ozzid pada pages pds '
  + 'pohrana pohranjivanju pohranu pokretanje polaganja popis ppt prihvacanju pripremu priznavanje promjena promjenama promjene protokol protokola razlikovni rezerva rgnf samopohranjivanje sazetka sbg sds sem senata ses sfzg siz sjever soss sps '
  + 'stranice suglasnost template tijek travanj troskovi trz turnitin unin unutarnja usvaja usvajanju vano vbz vezani vijece zadnje zapisnik zavretku '
  + 'alata arca arial azurirano bibliografskih casopisa cjelozivotnom citatnica citiranja digitalni dipl empirijsko esejski formalni formalno formatu generativne inteligencije izgled izgledu izobrazba izvora izvornost izvjesce jedinica koristenje kriterijima kroz literaturnih literature mfo narrow navodenja navodenje new nacinu '
  + 'oblikovanje opremanje otvorenom podnosenja pohrani polaganje ponasanju ponavljace praktickom priloga prilozi primjeni privremeni priznavanja procedura radionica repozitoriju roman samoarhiviranje sceduly seminarski skandinavski skandinavskom softvera teorijski times ucenju umjetne uporabu word zagrebu').split(' '));

/**
 * Stroze pravilo za naziv datoteke, koji cijeli izlazi u javnu poveznicu: dovoljna je jedna rijec koja nije
 * ni poznata ni kratica domacina. Prezimena na -ic ne prolaze ni kad pocinju poznatim slovima ("Matic").
 */
export function fileMightNamePerson(url) {
  const { hostname, pathname, searchParams } = new URL(url);
  let last = pathname.split('/').at(-1);
  try { last = decodeURIComponent(last); } catch { /* neispravno kodiranje ostaje kakvo jest */ }
  const names = [last, ...[...searchParams.values()].filter((v) => /\.[a-z]{3,4}$/i.test(v))];
  const labels = hostname.split('.');
  return names.filter((name) => !/^[a-f0-9-]{20,}(?:\.\w+)?$/i.test(name)).some((name) => fold(splitCamel(name)).split(/[^a-z\u00c0-\u024f]+/)
    .some((w) => w.length > 2 && !FILE_WORDS.has(w) && !labels.includes(w) && (/..ic$/.test(w) || !KNOWN.test(w))));
}

/** Rijeci od tri ili vise slova; oznake s brojkama (sazeci, id) nisu imena. */
export function mightNamePerson(text) {
  // Jedan dio adrese u isto vrijeme: "referada/dokumenti" nisu susjedne rijeci istog naziva.
  // Parametri adrese su cesto nasumicne oznake; rastavljanje bi od njih napravilo lazne rijeci.
  const [path, ...query] = text.split('?');
  const folded = fold([splitCamel(path), ...query].join('?').normalize('NFC'));
  // "Obrana diplomskog rada ..." u jednini najavljuje jednu osobu; opci dokumenti pisu "obrane radova".
  if (hasFirstName(folded) || /(?<!(?:rok|termin|datum|plan|izrad|upute)\w*\W+(?:i\W+|za\W+)?)\bobran[aeiu]\W+(?:zavrsnog|diplomskog|doktorskog|doktorske)\W+(?:rada|disertacije)\W+(?!i\W|u\W|na\W|za\W|\d|pdf|docx?|html?)[a-z]/.test(folded.replace(/_/g, ' '))) return true;
  return folded.split(/[/?&=]+/).some((part) => {
    let strangers = 0;
    for (const word of part.split(/[^a-z0-9\u00c0-\u024f]+/).filter((w) => w.length > 2)) {
      if (/\d/.test(word)) { strangers = 0; continue; }
      strangers = KNOWN.test(word) ? 0 : strangers + 1;
      if (strangers >= 2) return true;
    }
    return false;
  });
}

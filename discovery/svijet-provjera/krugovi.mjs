/** Usporedba dvaju skupova CI artefakata na istom mjerilu, bez mreze. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { jsonl } from './uzorak.mjs';
import { izdanja, mjerila, usporedi } from './usporedi.mjs';

export function izmjeri(mjerilo, podaci) {
  const { zemlja } = mjerilo;
  const { sjeme, webovi, upute } = podaci;
  const obidjeni = new Set(webovi.map((x) => x.id));
  if (!sjeme.length || sjeme.some((x) => !x.id || !obidjeni.has(x.id))) throw new Error(zemlja + ': nedostaje ishod ustanove');
  if ([...sjeme, ...webovi, ...upute].some((x) => x.drzava !== zemlja)) throw new Error(zemlja + ': pogresna drzava');
  return usporedi([mjerilo], podaci)[0];
}

// Ponovljeni lazni nalazi iz ranijih uzoraka. Ne predstavljaju procjenu tocnosti novog kruga.
export function lazni(nalazi, ocjene) {
  const pozitivni = new Set(ocjene.filter((x) => x.tocno === true).map((x) => x.sha));
  const negativni = new Set(ocjene.filter((x) => x.tocno === false && x.sha && !pozitivni.has(x.sha)).map((x) => x.sha));
  return new Set(nalazi.map((x) => x.sha).filter((sha) => negativni.has(sha))).size;
}

// Sken i vanjska poveznica sami ne dokazuju citanje. OCR mora potvrditi isti sadrzaj.
export function nalazi(upute, ocr) {
  const pozitivno = (x) => x.presuda === 'upute' || x.presuda === 'mozda';
  const procitano = ocr.filter(pozitivno);
  return upute.filter((x) => pozitivno(x) ||
    (x.presuda === 'sken' && x.sha && procitano.some((z) => z.sha256?.startsWith(x.sha))));
}

function ucitaj(mjerilo, mapa) {
  const put = join(mapa, 'svijet-krug-' + mjerilo.zemlja);
  const izlaz = (ime) => jsonl(join(put, 'izlaz', ime + '.jsonl'));
  const adresa = new URL('./tocnost/', import.meta.url);
  const ocjene = readdirSync(adresa).filter((ime) => ime.split(/[.-]/)[0] === mjerilo.zemlja.toLowerCase() && ime.endsWith('.json'))
    .flatMap((ime) => JSON.parse(readFileSync(new URL(ime, adresa), 'utf8')).nalazi);
  const upute = nalazi(izdanja(join(put, 'izlaz')), izlaz('ocr'));
  const rezultat = izmjeri(mjerilo, {
    sjeme: jsonl(join(put, 'sjeme.jsonl')), webovi: izlaz('webovi'), upute,
    pregledano: izlaz('pregledano'), stranice: [],
  });
  return { ...rezultat, lazni: ocjene.length ? lazni(upute, ocjene) : '?' };
}

// Oba niza nastaju iz istog mjerila. Isti dokument moze vrijediti za dva fakulteta.
export function promjene(prije, sad) {
  const dobiveno = [], izgubljeno = [];
  sad.redovi.forEach((red, i) => {
    const bio = prije.redovi[i].razlog === 'nadjeno';
    const jest = red.razlog === 'nadjeno';
    if (bio !== jest) (jest ? dobiveno : izgubljeno).push(red);
  });
  return { dobiveno, izgubljeno };
}

// Zadani skup odgovara povijesnim krugovima. Nepotpun krug ne suzava uzorak.
export function odaberiMjerila(sva, popis = 'BA,HR,HU,ME,RS,SI') {
  const zemlje = new Set(popis.toUpperCase().split(','));
  const izbor = sva.filter((m) => zemlje.has(m.zemlja));
  if (izbor.length !== zemlje.size) throw new Error('Nedostaje mjerilo za izbor ' + popis);
  return izbor;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [prvi, drugi, ...opcije] = process.argv.slice(2);
  if (!drugi) throw new Error('node discovery/svijet-provjera/krugovi.mjs <prije> <sad> [--propusti]');
  const popis = opcije.find((x) => x.startsWith('--zemlje='))?.slice('--zemlje='.length);
  const redci = odaberiMjerila(mjerila(), popis).map((m) => {
    const prije = ucitaj(m, prvi), sad = ucitaj(m, drugi);
    const { dobiveno, izgubljeno } = promjene(prije, sad);
    const opis = [m.zemlja, prije.po.nadjeno, sad.po.nadjeno, sad.uputa, dobiveno.length, izgubljeno.length,
      prije.fakultetaPogodjeno, sad.fakultetaPogodjeno, sad.fakultetaSaUputom, prije.lazni, sad.lazni].join('\t');
    if (!opcije.includes('--propusti')) return opis;
    const stavke = sad.redovi.filter((x) => x.razlog !== 'nadjeno').map((x) =>
      [izgubljeno.includes(x) ? 'gubitak' : 'propust', x.razlog, x.fakultet, x.url].join('\t'));
    return [opis, ...stavke].join('\n');
  });
  console.log('zemlja\tprije\tsad\tsve\tnovo\tgubitak\tfak.prije\tfak.sad\tfak.sve\tlazni.prije\tlazni.sad');
  console.log(redci.join('\n'));
}

/**
 * Mapa PDF-ova u .docx za testiranje, istim pretvaracem kao u pregledniku (`src/import/pdf`). Bez mreze.
 *
 *   npm run pdf-u-docx -- <ulazna mapa> <izlazna mapa izvan repozitorija>
 *
 * Uz .docx datoteke nastaje `pretvorba.csv` (id, stranica, upozorenja, nemjerljivo, greska). PDF koji se ne moze
 * procitati upisuje se u CSV i ne zaustavlja ostale. Izlaz u bilo kojem git stablu se odbija.
 *
 * Datoteke NEMAJU oznaku PDF-a koju stavlja sucelje, pa ih Lekta cita kao obican Word rad i nudi popravak. Nalaz
 * za provjeru iz stupca `nemjerljivo` zato govori o pretvorbi, ne o radu.
 */
import { pretvoriMapu } from './pdf-u-docx-core.mts';

const [ulaz, izlaz] = process.argv.slice(2).filter((a) => a !== '--');
if (!ulaz || !izlaz) {
  console.error('Uporaba: npm run pdf-u-docx -- <ulazna mapa> <izlazna mapa izvan repozitorija>');
  process.exit(2);
}
try {
  const r = await pretvoriMapu(ulaz, izlaz, undefined, (redak) => console.log(redak));
  console.log(`pretvoreno: ${r.pretvoreno}, neuspjelo: ${r.neuspjelo}, popis: ${r.csv}`);
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(2);
}

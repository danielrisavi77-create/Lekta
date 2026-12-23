// Naziv studija za PRIKAZ. Nazivi u `data/catalog/zagreb-catalog.json` i `programs` u profilima su
// KLJUCEVI (odabir profila, parametar ?smjer=, spremljeni odabir), pa se tamo ne smiju mijenjati, a
// dio ih je upisan bez dijakritike ("zavrsni rad", "Gradjevinarstvo"). Zato se ispravlja samo ispis.
//
// Zamjena ide po cijeloj rijeci, nikad po korijenu: rijec koje nema na popisu ostaje kakva jest.
// Popis cuva tests/hr-dijakritika-naziva.test.ts, koji novi naziv bez dijakritike prijavi sam.
//
// Cisti JS jer ga uvoze i generatori stranica (CI na Node 20 ne uvozi .ts); tip je u display-names.d.mts.

/** Ispravan oblik; bez dijakritike se ocekuje isti zapis ("š" -> "s"), a "dj" je naveden izricito. */
const RIJECI = `biotehnički društveno geološko humanističkih inženjerstvo katoličkog klasičnu kliničko
  književnost križevcima menadžment metalurškog održivog opći poduzeća poduzetništva požega računarstva
  specijalistički stručni sveučilišni sveučilišta sveučilištem šibeniku škole tehnički tehničke teološki
  teološko učitelja veleučilište zajednički zaprešić zaštite završni
  djakovo=đakovo gradjevinarstvo=građevinarstvo krscanskih=kršćanskih krscanstvo=kršćanstvo
  vodjenje=vođenje`;

const bezDijakritike = (rijec) => rijec.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

const ISPRAVCI = new Map(RIJECI.split(/\s+/).map((zapis) => {
  const [krivo, dobro] = zapis.includes('=') ? zapis.split('=') : [bezDijakritike(zapis), zapis];
  return [krivo, dobro];
}));

/**
 * Naziv s hrvatskom dijakritikom, SAMO za ispis. Rezultat nikad ne vracaj kao kljuc, u `value`
 * izbornika, u URL ni u pohranu.
 *
 * @param {string} naziv
 * @returns {string}
 */
export function displayName(naziv) {
  return String(naziv ?? '').replace(/[A-Za-z]+/g, (rijec, pozicija, cijeli) => {
    // Slovo s dijakritikom uz rijec znaci da je ovo samo dio duze rijeci.
    if (/\p{L}/u.test(cijeli[pozicija - 1] ?? '') || /\p{L}/u.test(cijeli[pozicija + rijec.length] ?? '')) return rijec;
    const dobro = ISPRAVCI.get(rijec.toLowerCase());
    if (!dobro) return rijec;
    if (rijec === rijec.toLowerCase()) return dobro;
    if (rijec === rijec.toUpperCase()) return dobro.toUpperCase();
    return dobro[0].toUpperCase() + dobro.slice(1);
  });
}

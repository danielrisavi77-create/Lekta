// scripts/edge-lock-retry.mjs
//
// Ponovni pokusaj Edge lock provjere, SAMO za poznati mrezni kvar esm.sh-a.
//
// ZASTO. esm.sh za isti URL (`https://esm.sh/tslib@2.8.1/denonext/tslib.mjs`) povremeno posluzi
// drugu varijantu datoteke s drugim otiskom. Izmjereno 2026-11-29: build-gate je na #391 i #392 pao
// na "Integrity check failed for remote specifier" za taj URL, a rucni rerun istog commita je prosao.
// To je CDN, ne kod; do sada ga je rjesavao covjek rucnim rerunom.
//
// STO SE NE MIJENJA. Lock se ne dira i otisak se ne olabavljuje: ponovni pokusaj s `--reload`
// prolazi samo kad je sadrzaj koji esm.sh vrati JEDNAK zakljucanom. Svaka druga greska (drugi host,
// lock zastario, deno nedostupan, sintaksa) pada odmah, bez ponavljanja. Trajno pogresan sadrzaj
// pada nakon zadnjeg pokusaja.

const ANSI = /\x1b\[[0-9;]*m/g;
const INTEGRITY = /Integrity check failed for remote specifier/i;
const SPECIFIER = /Specifier:\s*(\S+)/i;

/** Je li poruka Dena integrity greska ciji je specifier na https://esm.sh/. */
export function jeEsmShOtisak(poruka) {
  const cisto = String(poruka ?? '').replace(ANSI, '');
  if (!INTEGRITY.test(cisto)) return false;
  const m = cisto.match(SPECIFIER);
  return Boolean(m) && m[1].startsWith('https://esm.sh/');
}

/** Poruka Dena bez ANSI i bez `Download` redaka (oni potisnu stvarnu gresku izvan reza ispisa). */
export function ocistiPoruku(poruka) {
  return String(poruka ?? '').replace(ANSI, '').split('\n').filter((r) => !/^\s*Download\s/.test(r)).join('\n').trim();
}

/** Specifier, stvarni i ocekivani otisak iz Denove integrity poruke (prazno kad ih nema). */
export function izvuciOtiske(poruka) {
  const cisto = String(poruka ?? '').replace(ANSI, '');
  const uzmi = (ime) => cisto.match(new RegExp(`${ime}:\\s*(\\S+)`, 'i'))?.[1] ?? '';
  return { specifier: uzmi('Specifier'), actual: uzmi('Actual'), expected: uzmi('Expected') };
}

/** Sinkrono cekanje bez petlje: skripta je sinkrona (execFileSync), pa nema event loopa za setTimeout. */
function spavaj(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Pokrece `pokreni(reload)` dok ne uspije ili dok greska nije esm.sh otisak, najvise `pokusaji` puta.
 * Prvi poziv je bez reloada; svaki ponovni s reloadom, nakon stanke iz `razmaci`. Vraca zadnji
 * rezultat i broj pokusaja.
 *
 * STANKA JE IZMJERENA POTREBA, ne ukras: na #406 (2026-11-29) tri pokusaja bez stanke pala su unutar
 * 0,6 s, jer isti CDN cvor u toj sekundi vraca istu varijantu. Rucni rerun minutama kasnije prolazi.
 * @param {(reload: boolean) => { ok: boolean, izlaz: number, poruka: string }} pokreni
 */
export function provjeriSPonavljanjem(pokreni, { pokusaji = 3, razmaci = [15000, 45000], cekaj = spavaj, javi = () => {} } = {}) {
  let rezultat = pokreni(false);
  let n = 1;
  while (!rezultat.ok && n < pokusaji && jeEsmShOtisak(rezultat.poruka)) {
    const ms = razmaci[Math.min(n - 1, razmaci.length - 1)] ?? 0;
    javi(`[edge-lock] esm.sh je posluzio sadrzaj s drugim otiskom; ponovni pokusaj ${n + 1}/${pokusaji} s --reload za ${ms / 1000} s.`);
    cekaj(ms);
    rezultat = pokreni(true);
    n += 1;
  }
  return { ...rezultat, pokusaji: n };
}

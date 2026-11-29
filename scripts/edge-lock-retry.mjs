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

/**
 * Pokrece `pokreni(reload)` dok ne uspije ili dok greska nije esm.sh otisak, najvise `pokusaji` puta.
 * Prvi poziv je bez reloada; svaki ponovni s reloadom. Vraca zadnji rezultat i broj pokusaja.
 * @param {(reload: boolean) => { ok: boolean, izlaz: number, poruka: string }} pokreni
 */
export function provjeriSPonavljanjem(pokreni, { pokusaji = 3, javi = () => {} } = {}) {
  let rezultat = pokreni(false);
  let n = 1;
  while (!rezultat.ok && n < pokusaji && jeEsmShOtisak(rezultat.poruka)) {
    javi(`[edge-lock] esm.sh je posluzio sadrzaj s drugim otiskom; ponovni pokusaj ${n + 1}/${pokusaji} s --reload.`);
    rezultat = pokreni(true);
    n += 1;
  }
  return { ...rezultat, pokusaji: n };
}

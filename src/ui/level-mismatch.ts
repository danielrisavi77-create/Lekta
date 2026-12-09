/**
 * BLAGO UPOZORENJE KAD SE STUDIJ I VRSTA RADA PROTURJEČE.
 *
 * Kombinacija "Diplomski studij" + "Završni rad" prolazila je bez ijedne riječi. Ovo NIJE blokada:
 * postoje stvarni izuzeci (npr. stručni studiji s drukčijim nazivljem), pa se samo pokaže napomena
 * i analiza ostaje dostupna. Razina se čita iz naziva studija; kad je nejasna (integrirani studij,
 * oba pojma u nazivu, nepoznat naziv), upozorenja nema, jer je bolje šutjeti nego pogoditi krivo.
 */

type Razina = 'prijediplomski' | 'diplomski' | 'poslijediplomski';

function bezDijakritika(v: string): string {
  return v.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
}

/** Razina studija iz naziva; `null` kad nije jednoznačna. */
export function razinaStudija(program: string): Razina | null {
  const t = bezDijakritika(program);
  const prij = /(?:prijediplomsk|preddiplomsk)/.test(t);
  const dipl = /(?:^|[^a-z])diplomsk/.test(t);
  const posl = /(?:poslijediplomsk|doktorsk)/.test(t);
  if (/integrirani/.test(t)) return null;
  const n = [prij, dipl, posl].filter(Boolean).length;
  if (n !== 1) return null;
  return prij ? 'prijediplomski' : dipl ? 'diplomski' : 'poslijediplomski';
}

const NEUSKLADJENO: Readonly<Record<Razina, readonly string[]>> = {
  prijediplomski: ['graduate', 'specialist', 'doctoral'],
  diplomski: ['final', 'doctoral'],
  poslijediplomski: ['final', 'graduate'],
};

const VRSTA: Readonly<Record<string, string>> = {
  final: 'završni rad',
  graduate: 'diplomski rad',
  specialist: 'specijalistički rad',
  doctoral: 'doktorski rad',
};

/** Tekst napomene ili `null` kad je kombinacija uobičajena ili razina nije jasna. */
export function levelMismatchNote(program: string, workType: string): string | null {
  const razina = razinaStudija(program);
  if (!razina || !NEUSKLADJENO[razina].includes(workType)) return null;
  return `Odabrao si ${razina} studij, a vrsta rada je ${VRSTA[workType]}. To se rijetko podudara: `
    + 'provjeri jesu li studij i vrsta rada ispravni. Analizu svejedno možeš pokrenuti.';
}

/** Čita `#programSelect` i `#workType`, piše napomenu ispod polja vrste rada (ili je uklanja). */
export function syncLevelHint(doc: Document = document): void {
  const program = (doc.getElementById('programSelect') as HTMLSelectElement | null)?.value ?? '';
  const vrsta = (doc.getElementById('workType') as HTMLSelectElement | null)?.value ?? '';
  const polje = doc.getElementById('workType')?.closest('.field');
  if (!polje) return;
  let bilj = doc.getElementById('levelMismatchHint');
  const tekst = levelMismatchNote(program, vrsta);
  if (!tekst) { bilj?.remove(); return; }
  if (!bilj) {
    bilj = doc.createElement('p');
    bilj.id = 'levelMismatchHint';
    bilj.setAttribute('role', 'status');
    bilj.className = 'ap-upozorenje';
    polje.appendChild(bilj);
  }
  bilj.textContent = tekst;
}

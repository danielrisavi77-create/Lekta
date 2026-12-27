/**
 * Sto se u pravilnicima promijenilo od proslog pregleda, i dojava samo tada.
 *
 *   node discovery/svijet/usporedi.mjs <mapa s novim nalazi/ i pravila/>            ispis izvjestaja
 *   node discovery/svijet/usporedi.mjs <mapa> --objavi                              grana i nacrt PR-a (GitHub Actions)
 *
 * Novost je novi pravilnik s vrijednostima, promijenjena vrijednost, promijenjen tekst pravilnika ili pravilnik kojega
 * vise nema. Nedostupna stranica i bolje citanje istog dokumenta nisu novost, pa miran tjedan ne javlja nista.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { githubApi, publish } from '../../scripts/source-watch/objavi.mjs';
import { inacice } from '../../scripts/svijet-crawler/inacice.mjs';
import { svedi } from './pojmovi.mjs';

const MAPA = dirname(fileURLToPath(import.meta.url));
const GRANA = 'svijet/pregled';
const NASLOV = 'Promjene pravilnika fakulteta';
const NAZIVI = { font: 'font', velicina: 'veličina slova', prored: 'prored', margine: 'margine' };
const NAJVISE = 60_000;

const tekst = (polje, v) => (v === undefined ? 'nije pronađeno' : polje === 'margine' ? `gore ${v.gore}, dolje ${v.dolje}, lijevo ${v.lijevo}, desno ${v.desno} cm` : [v].flat().join(' ili ')).replace(/(\d)\.(\d)/g, '$1,$2');
/** Naziv i citat dolaze s tudje stranice: u opisu PR-a ne smiju postati poveznica, spomen osobe ni HTML. */
const cisto = (s) => String(s ?? '').replace(/[<>`|[\]\\*_#]/g, ' ').replace(/@/g, '(at)').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
const adresa = (u) => (/^https?:\/\/[^\s<>]+$/.test(u) ? `<${u}>` : '');

// Oznake sluze citatelju dojave. Izostanak oznake nije dokaz da je uvjet obvezan ili da dokument vrijedi.
const VRSTE = [/\b(?:doktors|disertacij|doctoral|phd)/, /\b(?:master|magistars|diplomsk)/, /\b(?:zavrsn|bachelor|final paper)/, /\bseminar/];
function oprez(naslov, pravilo) {
  const citat = svedi(pravilo.citat);
  const vrste = VRSTE.filter((v) => v.test(svedi(naslov)));
  const oznake = [];
  if (/\b(?:preporuc|priporoc|recommend|suggested)/.test(citat) || pravilo.preporuka) oznake.push('moguća preporuka');
  if (pravilo.nejasno) oznake.push('nejasan opseg');
  if (vrste.length && VRSTE.some((v) => v.test(citat) && !vrste.includes(v))) oznake.push('provjeri vrstu rada');
  return oznake.length ? ` [${oznake.join(', ')}]` : '';
}

export function promjene(staro, novo) {
  const prije = new Map((staro?.dokumenti ?? []).map((d) => [`${d.id} ${d.url}`, d]));
  const poznato = new Set((staro?.dokumenti ?? []).map((d) => `${d.id} ${d.sha256}`));
  const ishod = [];
  for (const d of novo.dokumenti) {
    const p = prije.get(`${d.id} ${d.url}`); const ima = Object.keys(d.pravila ?? {});
    if (d.nestalo) { if (p && !p.nestalo && Object.keys(p.pravila ?? {}).length) ishod.push({ vrsta: 'nestalo', d, polja: [] }); continue; }
    if (d.zapreka) continue;
    if (!p) { if (ima.length && !(d.sha256 && poznato.has(`${d.id} ${d.sha256}`))) ishod.push({ vrsta: 'novo', d, polja: ima.map((polje) => ({ polje, sada: d.pravila[polje] })) }); continue; }
    if (!d.sha256 || !p.sha256 || p.sha256 === d.sha256) continue;
    const polja = Object.keys(NAZIVI).filter((k) => JSON.stringify(p.pravila?.[k]?.vrijednost) !== JSON.stringify(d.pravila?.[k]?.vrijednost)).map((polje) => ({ polje, prije: p.pravila?.[polje], sada: d.pravila?.[polje] }));
    if (polja.length) ishod.push({ vrsta: 'vrijednost', d, polja }); else if (ima.length) ishod.push({ vrsta: 'tekst', d, polja });
  }
  if (ishod.length) {
    // Neizmijenjena verzija moze biti novija od tek otkrivene. Usporedi sve dostupne dokumente ustanove.
    const nalazi = novo.dokumenti.filter((d) => !d.nestalo && d.sha256 && !d.zapreka && URL.canParse(d.url))
      .map((d) => ({ vrsta: 'dokument', ustanova: d.id, naziv: d.naslov ?? '', url: d.url, sha: d.sha256 }));
    const stariji = new Set();
    for (const r of inacice(nalazi).redci) for (const d of r.starije) {
      for (const url of d.oblici ?? [d.url]) stariji.add(`${r.ustanova} ${url}`);
    }
    for (const x of ishod) if (stariji.has(`${x.d.id} ${x.d.url}`)) x.stariji = true;
  }
  return ishod;
}

const ODJELJCI = [['vrijednost', 'Promijenjena vrijednost'], ['novo', 'Novi pravilnici'], ['nestalo', 'Pravilnici kojih više nema'], ['tekst', 'Promijenjen tekst, iste vrijednosti']];
export function izvjestaj(popis) {
  const redci = [];
  for (const [vrsta, naslov] of ODJELJCI) {
    const dio = popis.filter((x) => x.vrsta === vrsta);
    if (dio.length) redci.push('', `## ${naslov} (${dio.length})`, '');
    for (const { d, polja, stariji } of dio) {
      redci.push(`- **${cisto(d.naziv)}**, ${cisto(d.naslov) || 'dokument'} ${adresa(d.url)}${stariji ? ' (postoji novija inačica, provjeri važenje)' : ''}${d.sken ? ' (sken, provjeri znamenke)' : ''}`);
      for (const { polje, prije, sada } of polja) redci.push(`  - ${NAZIVI[polje]}: ${vrsta === 'vrijednost' ? `${tekst(polje, prije?.vrijednost)} → ` : ''}${tekst(polje, sada?.vrijednost)}${sada ? ` („${cisto(sada.citat)}”, ${cisto(sada.mjesto)})${oprez(d.naslov, sada)}` : ', provjeri izvor'}`);
    }
  }
  const sve = redci.join('\n').trim();
  return sve.length > NAJVISE - 2000 ? `${sve.slice(0, sve.lastIndexOf('\n', NAJVISE - 2000))}\n\nSkraćeno; ostatak je u datotekama PR-a.` : sve;
}

const citaj = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);

async function main([mapa, nacin]) {
  if (!mapa) throw new Error('navedi mapu s novim nalazima');
  const nove = resolve(mapa); const git = (...a) => execFileSync('git', a, { encoding: 'utf8', cwd: MAPA }).trim();
  const objavi = nacin === '--objavi';
  if (objavi) {
    // Otvoreni nacrt vec sadrzi ranije dojave: usporeduje se s njim, da se ista promjena ne javi dvaput.
    if (git('ls-remote', 'origin', `refs/heads/${GRANA}`)) { git('fetch', 'origin', GRANA); git('checkout', '-B', GRANA, 'FETCH_HEAD'); git('merge', '--no-edit', '-X', 'theirs', 'origin/master'); } else git('checkout', '-B', GRANA);
  }
  const zemlje = readdirSync(join(nove, 'pravila')).filter((f) => /^[a-z]{2}\.json$/.test(f));
  const novosti = zemlje.flatMap((f) => promjene(citaj(join(MAPA, 'pravila', f)), citaj(join(nove, 'pravila', f))));
  if (!novosti.length) { console.log('Nema promjena u pravilnicima.'); return; }
  console.log(izvjestaj(novosti));
  if (!objavi) return;
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo } = process.env;
  if (!token || !/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) throw new Error('nedostaje GITHUB_TOKEN ili GITHUB_REPOSITORY');
  const naMasteru = Object.fromEntries(zemlje.map((f) => { try { return [f, JSON.parse(git('show', `origin/master:discovery/svijet/pravila/${f}`))]; } catch { return [f, null]; } }));
  for (const vrsta of ['nalazi', 'pravila']) for (const f of zemlje) if (existsSync(join(nove, vrsta, f))) { mkdirSync(join(MAPA, vrsta), { recursive: true }); copyFileSync(join(nove, vrsta, f), join(MAPA, vrsta, f)); git('add', join(MAPA, vrsta, f)); }
  git('commit', '-m', 'chore: refresh faculty rulebook findings');
  git('push', 'origin', `HEAD:refs/heads/${GRANA}`);
  // Opis obuhvaca sve od mastera, ne samo zadnji tjedan.
  const sve = zemlje.flatMap((f) => promjene(naMasteru[f], citaj(join(MAPA, 'pravila', f))));
  const body = `Automatski pregled službenih stranica. Ovo su prijedlozi za provjeru: ništa se ne boduje i ne ulazi u profile dok to ne potvrdiš.\n\n${izvjestaj(sve)}`;
  const { kind, number } = await publish({ api: githubApi(token), repo, body, branch: GRANA, title: NASLOV });
  console.log(`${kind} #${number}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });

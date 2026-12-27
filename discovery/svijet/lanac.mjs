/**
 * Mnoge ustanove na posluzitelj ne stave meducertifikat. Preglednik ga dohvati sam, a Node ne, pa ustanova izgleda
 * nedostupno. Provjera certifikata ostaje ukljucena: ovdje se samo dodaje karika koja nedostaje, a vrh lanca i dalje
 * mora biti medu korijenima kojima sustav vjeruje.
 *
 *   import './lanac.mjs'                              dodaje poznate karike (meducertifikati.pem)
 *   node discovery/svijet/lanac.mjs <domena> [...]    pronade kariku koja nedostaje i dopise je, ako vodi do korijena
 */
import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import tls from 'node:tls';

const DATOTEKA = join(dirname(fileURLToPath(import.meta.url)), 'meducertifikati.pem');
const rastavi = (pem) => pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
const poznati = () => (existsSync(DATOTEKA) ? rastavi(readFileSync(DATOTEKA, 'utf8')) : []);

/** Vodi li certifikat, izravno ili preko drugih karika, do nekog od pouzdanih korijena. */
export function vodiDoKorijena(pem, karike, korijeni, dubina = 0) {
  const c = new X509Certificate(pem);
  const izdao = (x) => { const r = new X509Certificate(x); return c.checkIssued(r) && c.verify(r.publicKey); };
  if (!c.ca || Date.parse(c.validTo) < Date.now()) return false;
  if (korijeni.some(izdao)) return true;
  return dubina < 3 && karike.some((k) => k !== pem && izdao(k) && vodiDoKorijena(k, karike, korijeni, dubina + 1));
}

export function dodajKarike() {
  const karike = poznati();
  if (karike.length && tls.setDefaultCACertificates) tls.setDefaultCACertificates([...tls.getCACertificates('default'), ...karike]);
  return karike.length;
}

async function main(domene) {
  const korijeni = tls.getCACertificates('default');
  const karike = new Set(poznati());
  const proxy = process.env.HTTPS_PROXY ? ['-proxy', new URL(process.env.HTTPS_PROXY).host] : [];
  for (const domena of domene) {
    try {
      // Cita se samo javni certifikat posluzitelja; nista se ne salje i nicemu se jos ne vjeruje.
      const ispis = execFileSync('openssl', ['s_client', ...proxy, '-connect', `${domena}:443`, '-servername', domena], { input: '', timeout: 15_000, stdio: ['pipe', 'pipe', 'ignore'] }).toString();
      let c = new X509Certificate(rastavi(ispis)[0]);
      const nove = [];
      for (let i = 0; i < 3 && !korijeni.some((k) => c.checkIssued(new X509Certificate(k))); i += 1) {
        const adresa = /CA Issuers - URI:(\S+)/.exec(c.infoAccess ?? '')?.[1];
        if (!adresa) break;
        c = new X509Certificate(Buffer.from(await (await fetch(adresa)).arrayBuffer()));
        nove.push(c.toString().trim());
      }
      const dobre = nove.filter((p) => vodiDoKorijena(p, nove, korijeni));
      dobre.forEach((p) => karike.add(p));
      console.log(`${domena}: ${dobre.length ? dobre.map((p) => new X509Certificate(p).subject.split('\n').at(-1)).join(', ') : 'karika nije nadena'}`);
    } catch (e) { console.log(`${domena}: ${String(e.message).split('\n')[0].slice(0, 90)}`); }
  }
  writeFileSync(DATOTEKA, `${[...karike].sort().join('\n')}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
else dodajKarike();

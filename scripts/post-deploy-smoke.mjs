#!/usr/bin/env node
// scripts/post-deploy-smoke.mjs
//
// Provjera ZIVE instalacije nakon deploya (audit P1-29).
//
// ZASTO POSTOJI. Sve sto smo dosad imali mjeri kod PRIJE nego ode van: `npm run check` mjeri
// repozitorij, `verify-deploy-dist.mjs` mjeri `dist/` na build stroju. Nijedan ne zna je li ono
// sto je stvarno posluzeno ispravno. Klasa kvarova koja iz toga slijedi je stvarna, ne teorijska:
//
//   - `netlify.toml` generira pravne stranice TEK NAKON `vite build`. Ako taj korak padne, build
//     je "uspio", `dist/` na stroju je bio ispravan, a produkcija servira 404 na privatnost.html.
//   - Djelomican deploy: index.html je nov i trazi `assets/index-<hash>.js`, a CDN jos drzi stari
//     popis datoteka. Stranica se otvori i ne radi nista.
//   - `public/_headers` se ne primijeni, pa CSP i HSTS nestanu. Lokalno se to ne vidi uopce.
//   - Edge funkcija nije deployana ili joj fale tajne. `health` to javi, ali samo ako ga netko pita.
//
// STO OVAJ ALAT NAMJERNO NE RADI. Ne stvara nijedan zapis, ne salje nijedan dokument i ne trazi
// prijavu. Vrti se po rasporedu nad PRODUKCIJOM, pa svaka provjera koja bi nesto upisala postaje
// izvor smeca u zivim podacima. Autorizacija se provjerava iskljucivo tako da se gleda ODBIJA li
// se poziv BEZ tokena, sto je citanje, ne pisanje.
//
// DOKAZ DA GRIZE. Tvrdo pravilo projekta je da se gard bez mutacije ne racuna. `--self-test` vrti
// svaku tvrdnju nad SINTETICKI POKVARENIM odgovorom i trazi da je svaka od njih prijavila kvar, uz
// baseline prolaz nad zdravim odgovorom. Zato su provjere ciste funkcije nad "opazanjem", a mreza
// je odvojena: bez toga bi se mutacija mogla izvesti samo tako da se pokvari produkcija.
//
// Pokretanje:
//   node scripts/post-deploy-smoke.mjs --site https://lekta.hr \
//        --functions https://<ref>.supabase.co/functions/v1
//   node scripts/post-deploy-smoke.mjs --self-test    (bez mreze)
//   node scripts/post-deploy-smoke.mjs --require-build-info --expect-commit <sha> --strict-commit
//        (provjera KONKRETNE objave: nepoznat ili drukciji sha je PAD; vidi commitIdentityVerdict)

const DEFAULT_SITE = process.env.LEKTA_SITE_ORIGIN || 'https://lekta.hr';
const DEFAULT_FUNCTIONS = process.env.LEKTA_FUNCTIONS_ORIGIN
  || 'https://zrrjttizjyfcxmcpgzml.supabase.co/functions/v1';

/** Koliko se ceka na jedan zahtjev. Produkcija koja odgovara sporije od ovoga je i sama nalaz. */
const TIMEOUT_MS = Number(process.env.LEKTA_SMOKE_TIMEOUT_MS || '15000');

import { pathToFileURL } from 'node:url';
import { LEGAL_PAGES } from './lib/legal-pages.mjs';

// ---------------------------------------------------------------------------
// TVRDNJE (ciste funkcije nad opazanjem)
//
// Opazanje je obican objekt {status, headers, text}. Time svaka tvrdnja postaje provjerljiva bez
// mreze, pa `--self-test` moze podmetnuti kvar. Tvrdnja NIKAD sama ne dohvaca.
// ---------------------------------------------------------------------------

/** Rezultat jedne tvrdnje. `detail` je ono sto se ispisuje kad padne, pa mora reci STO je bilo. */
const ok = () => ({ ok: true });
const bad = (detail) => ({ ok: false, detail });

/** Zaglavlja citamo case-insensitive: HTTP ih ne razlikuje, a Headers i obican objekt razlikuju. */
function header(obs, name) {
  const h = obs.headers || {};
  if (typeof h.get === 'function') return h.get(name);
  const key = Object.keys(h).find((k) => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? null : h[key];
}

export function assertHtmlOk(obs, what) {
  if (obs.status !== 200) return bad(`${what}: HTTP ${obs.status}`);
  const ct = String(header(obs, 'content-type') || '');
  if (!/text\/html/i.test(ct)) return bad(`${what}: content-type "${ct}", ocekivan text/html`);
  if (!/<html[\s>]/i.test(obs.text || '')) return bad(`${what}: tijelo nije HTML dokument`);
  return ok();
}

export function assertContains(obs, marker, what) {
  if (!(obs.text || '').includes(marker)) return bad(`${what}: nedostaje marker "${marker}"`);
  return ok();
}

/**
 * Sigurnosna zaglavlja na POSLUZENOJ stranici.
 *
 * Provjerava se PRISUTNOST i jedno svojstvo koje se ne moze slucajno pogoditi (CSP mora imati
 * script-src bez 'unsafe-inline', jer bas to je razlog zbog kojeg CSP ovdje uopce nesto znaci).
 * Puna politika se ne uspoređuje doslovno: ona se mijenja, a smoke koji pada na svaku legitimnu
 * izmjenu politike brzo se iskljuci.
 */
export function assertSecurityHeaders(obs) {
  const csp = String(header(obs, 'content-security-policy') || '');
  if (!csp) return bad('nema Content-Security-Policy (public/_headers nije primijenjen?)');
  const scriptSrc = csp.match(/script-src ([^;]+)/);
  if (!scriptSrc) return bad('CSP nema script-src direktivu');
  if (/'unsafe-inline'/.test(scriptSrc[1])) return bad("CSP script-src dopusta 'unsafe-inline'");
  if (!header(obs, 'strict-transport-security')) return bad('nema Strict-Transport-Security');
  if (String(header(obs, 'x-content-type-options') || '').toLowerCase() !== 'nosniff') {
    return bad('nema X-Content-Type-Options: nosniff');
  }
  return ok();
}

/**
 * Svaki resurs koji index.html trazi mora postojati.
 *
 * Ovo hvata DJELOMICAN deploy, kvar koji nijedna build provjera ne moze vidjeti: `dist/` je na
 * build stroju bio potpun, ali CDN servira novi HTML uz stari popis datoteka. Trazimo apsolutne
 * i korijenske staze; `//` (protocol-relative) i vanjske hostove preskacemo, jer njih ne deployamo
 * mi i njihov ispad nije nalaz o nasem deployu.
 */
export function extractLocalAssets(html) {
  const out = new Set();
  const push = (u) => {
    if (!u || u.startsWith('//') || /^[a-z]+:/i.test(u) || u.startsWith('#') || u.startsWith('data:')) return;
    out.add(u.startsWith('/') ? u : `/${u}`);
  };
  for (const m of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)) push(m[1]);
  for (const m of html.matchAll(/<link\b[^>]*\brel=["'](?:stylesheet|modulepreload)["'][^>]*\bhref=["']([^"']+)["']/gi)) push(m[1]);
  for (const m of html.matchAll(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*\brel=["'](?:stylesheet|modulepreload)["']/gi)) push(m[1]);
  return [...out];
}

export function assertAssetOk(obs, url) {
  if (obs.status !== 200) return bad(`resurs ${url}: HTTP ${obs.status} (djelomican deploy?)`);
  // Netlify SPA fallback zna na nepostojecu stazu vratiti index.html sa statusom 200. Tada je
  // status lazno zelen, a preglednik bi dobio HTML ondje gdje ocekuje JavaScript.
  const ct = String(header(obs, 'content-type') || '');
  if (/\.js$/i.test(url) && !/javascript|ecmascript/i.test(ct)) {
    return bad(`resurs ${url}: content-type "${ct}" nije JavaScript (SPA fallback na 404?)`);
  }
  if (/\.css$/i.test(url) && !/text\/css/i.test(ct)) {
    return bad(`resurs ${url}: content-type "${ct}" nije CSS`);
  }
  return ok();
}

/**
 * `health` mora reci ISTINU, ne samo odgovoriti.
 *
 * Zahtijeva se status 200 I `status: 'ok'` I zdrava baza. Prijasnja verzija te funkcije je za
 * svaki zahtjev vracala 200 (audit OPS-01), pa monitor koji gleda samo HTTP status ne bi vidio
 * nista. Zato se gleda i tijelo.
 */
export function assertHealth(obs) {
  if (obs.status !== 200) return bad(`health: HTTP ${obs.status}`);
  let body;
  try { body = JSON.parse(obs.text || ''); } catch { return bad('health: odgovor nije JSON'); }
  if (body.status !== 'ok') return bad(`health: status "${body.status}"`);
  if (body?.dependencies?.database?.ok !== true) {
    return bad(`health: baza nije zdrava (${body?.dependencies?.database?.detail ?? 'bez detalja'})`);
  }
  return ok();
}

/**
 * `health` mora i MOCI pasti.
 *
 * Endpoint koji na svaki zahtjev vrati 200 ne mjeri nista. POST na health mora dati 405; ako da
 * 200, funkcija je stara ili je netko vratio "uvijek ok" ponasanje, i cijeli monitoring je od tog
 * trenutka bezvrijedan a da nista ne izgleda pokvareno.
 */
export function assertHealthRejectsPost(obs) {
  if (obs.status !== 405) return bad(`health POST: HTTP ${obs.status}, ocekivano 405 (health ne moze pasti?)`);
  return ok();
}

/**
 * Placeni put mora odbiti poziv BEZ tokena.
 *
 * 401 je jedini prihvatljiv ishod. 200 bi znacio da popravak radi bez prijave; 5xx bi znacio da
 * funkcija puca prije autha, sto je isto nalaz (tada auth nije ono sto odlucuje).
 */
export function assertRequiresAuth(obs, name) {
  if (obs.status === 401) return ok();
  return bad(`${name} bez tokena: HTTP ${obs.status}, ocekivano 401`);
}

/**
 * SKUP PRAVILA: posluzitelj mora nositi ISTU verziju kao objavljena stranica.
 *
 * `profile-rules` pravila pece u svoj paket, pa klijent objavljen bez nje radi po starim pravilima. Do
 * 2026-12-22 nista to nije mjerilo: objava je smjela izostaviti tu funkciju, a smoke je provjeravao samo
 * `repair-docx` i `create-checkout`. Funkcija starija od ove provjere na `meta=version` vraca 400, sto je
 * isti nalaz: na posluzitelju nije ovo izdanje.
 */
export function assertRulesVersion(obs, expected) {
  if (obs.status !== 200) return bad(`profile-rules: HTTP ${obs.status} na upit verzije (funkcija nije iz ovog izdanja?)`);
  let body;
  try { body = JSON.parse(obs.text || ''); } catch { return bad('profile-rules: odgovor o verziji nije JSON'); }
  const live = String(body?.datasetVersion ?? '');
  if (live !== expected) {
    return bad(`profile-rules nosi skup pravila ${live.slice(0, 12) || '?'}, a stranica ${expected.slice(0, 12)}; objavi profile-rules iz istog commita`);
  }
  return ok();
}

/** Verzija skupa pravila iz `build-info.json`; `null` za objavu stariju od tog polja ili los oblik. */
export function buildInfoRulesVersion(obs) {
  if (!assertBuildInfo(obs).ok) return null;
  const v = JSON.parse(obs.text).rulesVersion;
  return /^[0-9a-f]{64}$/.test(String(v ?? '')) ? v : null;
}

// ---------------------------------------------------------------------------
// MREZA
// ---------------------------------------------------------------------------

const RETRY_DELAY_MS = 250;
const RETRYABLE_NETWORK_CODES = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'ENETDOWN',
  'EAI_AGAIN', 'ENOTFOUND', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET',
]);

function isRetryableNetworkFailure(error) {
  if (error?.name === 'TimeoutError') return true;
  if (error?.name === 'TypeError' && /^(fetch failed|failed to fetch|network error)$/i.test(String(error.message ?? '').trim())) {
    return true;
  }
  for (let current = error; current; current = current.cause) {
    if (RETRYABLE_NETWORK_CODES.has(current.code)) return true;
  }
  return false;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function observe(url, init = {}, { fetchImpl = fetch, sleepImpl = wait } = {}) {
  let retries = 0;
  const retrySafe = ['GET', 'HEAD'].includes(String(init.method ?? 'GET').toUpperCase());
  while (true) {
    try {
      const res = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
      // Tijelo citamo uvijek. Mrežni prekid tijekom čitanja može ponoviti cijeli GET jednom.
      let text;
      try {
        text = await res.text();
      } catch (error) {
        if (isRetryableNetworkFailure(error)) throw error;
        text = '';
      }
      return { status: res.status, headers: res.headers, text, retries };
    } catch (error) {
      if (retrySafe && retries === 0 && isRetryableNetworkFailure(error)) {
        retries++;
        await sleepImpl(RETRY_DELAY_MS);
        continue;
      }
      // HTTP odgovori i pogreške koje nisu transportne nikad se ne ponavljaju.
      return {
        transport: error?.name === 'TimeoutError' ? 'timeout' : (error?.message || 'nedostupno'),
        retries,
      };
    }
  }
}

/**
 * Sve provjere nad zivom instalacijom.
 *
 * `observeImpl` je injektabilan iskljucivo zato da se lanac moze provrtjeti bez mreze u testu;
 * u radu je uvijek pravi `observe`.
 */
/**
 * `build-info.json` mora postojati i nositi 40-znamenkasti commit (pise ga `scripts/write-build-info.mjs`
 * u Netlify lancu). Bez njega se identitet OBJAVLJENOG builda ne da procitati sa zive stranice, pa se
 * raskorak "javno naspram master" vidi tek usporedbom ponasanja u pregledniku (vanjski audit 2026-09-08,
 * nalaz 3: stranica je danima stajala na commitu od 2026-09-06 a nista to nije reklo).
 *
 * Tvrdnja provjerava OBLIK, ne jednakost s masterom: zakljucana objava je namjerno stanje, pa se
 * neslaganje commita javlja kao upozorenje u CLI-ju (`--expect-commit`), ne kao pad ovdje. Pad bi bio
 * stalna crvena koju svi nauce ignorirati (isti argument kao u security-audit.yml).
 */
export function assertBuildInfo(obs) {
  if (obs.status !== 200) return bad(`build-info.json: HTTP ${obs.status}`);
  let body;
  try { body = JSON.parse(obs.text || ''); } catch { return bad('build-info.json nije JSON'); }
  if (!/^[0-9a-f]{40}$/.test(String(body?.commit ?? ''))) return bad('build-info.json nema 40-znamenkasti commit');
  if (!Number.isFinite(Date.parse(String(body?.builtAt ?? '')))) return bad('build-info.json nema valjan builtAt');
  return ok();
}

/** Commit iz `build-info.json`, ili `null` kad ga tvrdnja iznad ne bi priznala. */
export function buildInfoCommit(obs) {
  if (!assertBuildInfo(obs).ok) return null;
  return JSON.parse(obs.text).commit;
}

/**
 * OBJAVLJENA VERZIJA NASPRAM OCEKIVANE: dvije razlicite tvrdnje, dvije zastavice.
 *
 * `--expect-commit` sam po sebi je PERIODICKI NADZOR (cron salje `github.sha` mastera). Ondje je
 * neslaganje upozorenje, i to je odluka vlasnika od 2026-09-09: javna objava je zakljucana i
 * namjerno zaostaje za masterom, pa bi pad znacio stalnu crvenu koju svi nauce ignorirati.
 *
 * `--strict-commit` je PROVJERA KONKRETNE OBJAVE, korak 7 postupka u
 * `docs/deploy/RELEASE_PROOF_WORKFLOW.md`: tvrdi se da je upravo objavljen zadani commit, pa je
 * svako neslaganje pad. Bez njega "strogi smoke odbija pogresnu verziju" ne bi bilo istina ni uz
 * `--require-build-info`: ta zastavica hvata samo 404 na `build-info.json`, nikad krivi sha.
 *
 * Nepoznat identitet (nema `build-info.json`, ili ga tvrdnja ne priznaje) uz strogi mod je TAKODJER
 * pad: "ne znam koja je verzija objavljena" nije potvrda da je objavljena prava.
 *
 * @returns `{ verdict: 'skip' | 'ok' | 'warn' | 'fail', detail }`
 */
export function commitIdentityVerdict({ expectCommit, publishedCommit, strict = false }) {
  const ocekivan = String(expectCommit ?? '').trim();
  const objavljen = String(publishedCommit ?? '').trim();
  if (!ocekivan) return { verdict: 'skip', detail: '' };
  if (!objavljen) {
    if (!strict) return { verdict: 'skip', detail: '' }; // vec pokriveno nalazom `build-info` i upozorenjem o nepoznatom identitetu
    return {
      verdict: 'fail',
      detail: `strogi nadzor (--strict-commit): ocekivan je ${ocekivan.slice(0, 12)}, a identitet objave se ne da procitati `
        + '(build-info.json nedostaje ili nije valjan), pa se objavljena verzija ne moze potvrditi',
    };
  }
  if (objavljen === ocekivan) {
    return { verdict: 'ok', detail: `objavljena stranica nosi ocekivani commit ${ocekivan.slice(0, 12)}` };
  }
  const razlika = `objavljena stranica je ${objavljen.slice(0, 12)}, a ocekivan je ${ocekivan.slice(0, 12)}`;
  if (!strict) return { verdict: 'warn', detail: `${razlika}; objava zaostaje ili je zakljucana.` };
  return { verdict: 'fail', detail: `strogi nadzor (--strict-commit): ${razlika}; objavljena verzija NIJE ona koja se tvrdi.` };
}

export async function runSmoke({ site, functions, observeImpl = observe }) {
  const nalazi = [];
  /**
   * Zabiljezi nalaz uz HOST i STATUS.
   *
   * Oboje sluzi `classifyRun`: bez njih se ne moze razlikovati pokvaren deploy od promatraca koji
   * ne moze do mreze. Kad je opazanje transportno palo, tvrdnja se uopce NE zove: nad praznim
   * opazanjem bi dala tocan opis krivog uzroka ("nema CSP-a") i time slala u pogresnu dijagnozu.
   */
  const zapisi = (id, host, obs, tvrdnja) => {
    if (obs && obs.transport) {
      const retryDetail = obs.retries ? ' (nakon jednog ponovnog pokušaja)' : '';
      nalazi.push({ id, host, ok: false, unreachable: true, retries: obs.retries ?? 0, detail: `nedostupno: ${obs.transport}${retryDetail}` });
      return false;
    }
    const r = tvrdnja();
    nalazi.push({
      id, host, status: obs?.status, ...r,
      ...(obs?.retries ? { retries: obs.retries } : {}),
    });
    return r.ok;
  };

  // 1. Naslovnica.
  const index = await observeImpl(`${site}/`);
  const naslovnicaOk = zapisi('index', 'site', index, () => assertHtmlOk(index, 'naslovnica'));
  zapisi('index:headers', 'site', index, () => assertSecurityHeaders(index));

  // 2. Resursi koje naslovnica trazi. Ovo je najvrjednija provjera: djelomican deploy se ne vidi
  //    nigdje drugdje, a stranica je tada mrtva iako sve izgleda deployano.
  //
  // OVISNA PROVJERA, pa se vrti SAMO ako se naslovnica ucitala. Kad nije, "nema nijednog resursa"
  // je istina o stranici koje nema, a ne o buildu; kao samostalan nalaz je slala u krivu dijagnozu
  // i k tome kvarila klasifikaciju (nalaz bez HTTP statusa razbijao je prepoznavanje presretaca,
  // pa je odsjecen promatrac izgledao kao ispad).
  const assets = naslovnicaOk ? extractLocalAssets(index.text || '') : [];
  if (naslovnicaOk && !assets.length) {
    zapisi('assets', 'site', index, () => bad('naslovnica ne referencira nijedan lokalni resurs (prazan build?)'));
  }
  for (const a of assets) {
    const obs = await observeImpl(`${site}${a}`);
    zapisi(`asset:${a}`, 'site', obs, () => assertAssetOk(obs, a));
  }

  // 3. Pravne stranice. Generira ih korak POSLIJE `vite build`, pa su prva stvar koja padne kad
  //    se lanac deploya prekine, i jedina koja nosi pravnu posljedicu.
  for (const [file, marker] of LEGAL_PAGES) {
    const obs = await observeImpl(`${site}/${file}`);
    zapisi(`legal:${file}`, 'site', obs, () => {
      const html = assertHtmlOk(obs, file);
      return html.ok ? assertContains(obs, marker, file) : html;
    });
  }

  // 3b. Identitet objavljenog builda. Sam oblik je nalaz; usporedbu s masterom radi CLI kao upozorenje.
  //
  // TRI ishoda, ne dva. 404 znaci da je objavljeni build stariji od `write-build-info` (zakljucana objava
  // od 2026-09-06 ga nema), pa identitet objave NIJE poznat: to nije ni prolaz ni ispad, nego `unknown`.
  // Izmjereno 2026-09-09: periodicki smoke je nad zivom stranicom bio crven ISKLJUCIVO zbog tog 404,
  // dok su svih ostalih 27 provjera prolazile; stalna crvena koju svi nauce ignorirati je gora od
  // upozorenja. `unknown` zato ne ruši operativni status (health, CSP, pravne stranice), ali CLI uz
  // `--expect-commit` (provjera KONKRETNE objave) na njemu i dalje pada: nova objava build-info MORA imati.
  const buildInfo = await observeImpl(`${site}/build-info.json`);
  if (buildInfo && !buildInfo.transport && buildInfo.status === 404) {
    nalazi.push({ id: 'build-info', host: 'site', status: 404, ok: false, unknown: true,
      detail: 'build-info.json: HTTP 404; objavljeni build je stariji od write-build-info, identitet objave NEPOZNAT' });
  } else {
    const buildOk = zapisi('build-info', 'site', buildInfo, () => assertBuildInfo(buildInfo));
    if (buildOk) nalazi[nalazi.length - 1].commit = buildInfoCommit(buildInfo);
  }

  // 4. Edge funkcije.
  const health = await observeImpl(`${functions}/health`);
  zapisi('health', 'functions', health, () => assertHealth(health));
  const healthPost = await observeImpl(`${functions}/health`, { method: 'POST' });
  zapisi('health:post', 'functions', healthPost, () => assertHealthRejectsPost(healthPost));
  const repair = await observeImpl(`${functions}/repair-docx`, { method: 'POST', body: '{}' });
  zapisi('auth:repair-docx', 'functions', repair, () => assertRequiresAuth(repair, 'repair-docx'));
  // create-checkout ide u istoj objavi kao klijent (release.yml); bez ovoga bi izostala ili pala
  // funkcija prosla neopazeno (Codex na #339). Samo citanje: poziv bez tokena mora dobiti 401.
  const checkout = await observeImpl(`${functions}/create-checkout`, { method: 'POST', body: '{}' });
  zapisi('auth:create-checkout', 'functions', checkout, () => assertRequiresAuth(checkout, 'create-checkout'));

  // 5. Skup pravila. Bez verzije u build-info (objava starija od polja) nema s cime usporediti, pa nalaza
  //    nema; provjera KONKRETNE objave (--strict-commit) na izostanak pada u CLI-ju.
  const ocekivanaPravila = buildInfo.transport ? null : buildInfoRulesVersion(buildInfo);
  if (ocekivanaPravila) {
    const pravila = await observeImpl(`${functions}/profile-rules?v=1&meta=version`);
    zapisi('rules-version', 'functions', pravila, () => assertRulesVersion(pravila, ocekivanaPravila));
  }

  return nalazi;
}

/**
 * Je li ovo nalaz o produkciji ili o nama?
 *
 * SMOKE KOJI VICE VUK GASI SE. Kad promatrac ne moze do mreze (egress politika, DNS, pao runner),
 * naivna provjera prijavi da je SVE pokvareno i nakon druge takve dojave nitko je vise ne gleda.
 * Zato se ta situacija imenuje umjesto da se prijavi kao ispad.
 *
 * Signal je struktura, ne pogadjanje: stranica i Edge funkcije su kod DVA RAZLICITA pruzatelja
 * (Netlify i Supabase). Da oba propadnu u istoj sekundi, i to na potpuno isti nacin, gotovo je
 * uvijek nemoguce; ono sto tako izgleda je promatrac koji je odsjecen. Uvjeti su kumulativni:
 *   - nijedna provjera nije prosla,
 *   - vidjena su OBA hosta (inace je to ispad jednog pruzatelja, sto JEST nalaz),
 *   - svi kvarovi su ili transportni ili dijele jedan te isti status IZ `STATUS_PRESRETACA`.
 *
 * Djelomican kvar NIKAD nije neuvjerljiv: ako je isla makar jedna provjera, mreza radi.
 *
 * Popis statusa je NAMJERNO uzak. Prva verzija je gutala BILO KOJI istovjetan status i self-test
 * ju je odmah oborio: dvaput 200 s pokvarenim tijelom (nema CSP-a, health degradiran) proglasila
 * bi neuvjerljivim, iako 200 dokazuje da smo do oba hosta DOSLI. Sire je i opasnije: 503 na oba
 * pruzatelja jest malo vjerojatan, ali ako se dogodi, to je ispad zbog kojeg netko MORA ustati,
 * pa 503 ovdje svjesno nije.
 */
const STATUS_PRESRETACA = new Set([
  403, // proxy ili WAF odbija CONNECT / zahtjev
  407, // proxy trazi autentikaciju
  451, // blokirano na pravnoj osnovi (filtar mreze)
  511, // captive portal trazi prijavu
]);

export function classifyRun(nalazi) {
  if (!nalazi.length) return 'inconclusive';
  // `unknown` nalaz (identitet objave nepoznat) nije ni prolaz ni pad: ne racuna se u `pali`, a sam po
  // sebi ne moze dati `ok` jer `ok` trazi da NIJEDAN nalaz nije pao. Vidi runSmoke 3b.
  const pali = nalazi.filter((n) => !n.ok && !n.unknown);
  // Samo `unknown` nalazi, bez ijednog prolaza: nista nije dokazano, pa ni "ok".
  if (!pali.length) return nalazi.some((n) => n.ok) ? 'ok' : 'inconclusive';
  if (pali.length !== nalazi.filter((n) => !n.unknown).length) return 'fail';
  const hostovi = new Set(nalazi.map((n) => n.host));
  if (hostovi.size < 2) return 'fail';
  const sviTransportni = pali.every((n) => n.unreachable);
  const statusi = new Set(pali.map((n) => n.status));
  const jedanIstiStatus = !pali.some((n) => n.unreachable)
    && statusi.size === 1
    && STATUS_PRESRETACA.has([...statusi][0]);
  return sviTransportni || jedanIstiStatus ? 'inconclusive' : 'fail';
}

// ---------------------------------------------------------------------------
// SELF-TEST (mutacije: dokaz da svaka tvrdnja grize)
// ---------------------------------------------------------------------------

const ZDRAV_HTML = '<!doctype html><html><head><script type="module" src="/assets/index-abc.js"></script>'
  + '<link rel="stylesheet" href="/assets/index-abc.css"></head><body>AZOP</body></html>';
const ZDRAVA_ZAGLAVLJA = {
  'content-type': 'text/html; charset=utf-8',
  'content-security-policy': "default-src 'self'; script-src 'self' 'sha256-x'",
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
};
const ZDRAV_HEALTH = JSON.stringify({ status: 'ok', dependencies: { database: { ok: true } } });

/**
 * Svaka mutacija ima ime, ULAZ i tvrdnju koja ju MORA prijaviti. Uz to ide BASELINE nad zdravim
 * ulazom: bez njega bi "prolazila" i provjera koja vristi na sve.
 */
const MUTACIJE = [
  ['naslovnica 404', () => assertHtmlOk({ status: 404, headers: ZDRAVA_ZAGLAVLJA, text: ZDRAV_HTML }, 'x')],
  ['naslovnica servira JSON', () => assertHtmlOk({ status: 200, headers: { 'content-type': 'application/json' }, text: '{}' }, 'x')],
  ['tijelo nije HTML', () => assertHtmlOk({ status: 200, headers: ZDRAVA_ZAGLAVLJA, text: 'ok' }, 'x')],
  ['nedostaje pravni marker', () => assertContains({ text: '<html>prazno</html>' }, 'AZOP', 'x')],
  ['CSP nestao (_headers nije primijenjen)', () => assertSecurityHeaders({ headers: { ...ZDRAVA_ZAGLAVLJA, 'content-security-policy': '' } })],
  ["CSP dopusta 'unsafe-inline'", () => assertSecurityHeaders({ headers: { ...ZDRAVA_ZAGLAVLJA, 'content-security-policy': "script-src 'self' 'unsafe-inline'" } })],
  ['HSTS nestao', () => assertSecurityHeaders({ headers: { ...ZDRAVA_ZAGLAVLJA, 'strict-transport-security': '' } })],
  ['nosniff nestao', () => assertSecurityHeaders({ headers: { ...ZDRAVA_ZAGLAVLJA, 'x-content-type-options': '' } })],
  ['resurs 404 (djelomican deploy)', () => assertAssetOk({ status: 404, headers: {} }, '/assets/index-abc.js')],
  ['SPA fallback vrati HTML umjesto JS', () => assertAssetOk({ status: 200, headers: { 'content-type': 'text/html' } }, '/assets/index-abc.js')],
  ['health degradiran', () => assertHealth({ status: 200, text: JSON.stringify({ status: 'degraded', dependencies: { database: { ok: false, detail: 'timeout' } } }) })],
  // MASKIRANA MUTACIJA. Prva verzija je za 'degraded' UVIJEK rusila i bazu, pa je provjeru statusa
  // pokrivala provjera baze: uklanjanje retka `body.status !== 'ok'` proslo je i self-test i vitest.
  // Ovaj slucaj razdvaja to dvoje, jer health smije degradirati i zbog ovisnosti koja nije baza.
  ['health degradiran uz ZDRAVU bazu (druga ovisnost)', () => assertHealth({ status: 200, text: JSON.stringify({ status: 'degraded', dependencies: { database: { ok: true } } }) })],
  ['health bez polja status', () => assertHealth({ status: 200, text: JSON.stringify({ dependencies: { database: { ok: true } } }) })],
  ['health 200 ali baza pala', () => assertHealth({ status: 200, text: JSON.stringify({ status: 'ok', dependencies: { database: { ok: false } } }) })],
  ['health nije JSON', () => assertHealth({ status: 200, text: '<html>502</html>' })],
  ['health 503', () => assertHealth({ status: 503, text: ZDRAV_HEALTH })],
  ['health uvijek 200 (OPS-01 regresija)', () => assertHealthRejectsPost({ status: 200 })],
  ['popravak radi bez tokena', () => assertRequiresAuth({ status: 200 }, 'repair-docx')],
  ['popravak puca prije autha', () => assertRequiresAuth({ status: 500 }, 'repair-docx')],
  ['profile-rules nosi drugi skup pravila', () => assertRulesVersion({ status: 200, text: JSON.stringify({ v: 1, datasetVersion: 'b'.repeat(64) }) }, 'a'.repeat(64))],
  ['profile-rules starija od upita verzije (400)', () => assertRulesVersion({ status: 400, text: '{"error":"bad_request"}' }, 'a'.repeat(64))],
  // Identitet builda (vanjski audit 2026-09-08, nalaz 3).
  ['build-info nedostaje (lanac bez write-build-info)', () => assertBuildInfo({ status: 404, text: '' })],
  ['build-info nije JSON (SPA fallback vratio HTML)', () => assertBuildInfo({ status: 200, text: '<html>x</html>' })],
  ['build-info bez commita', () => assertBuildInfo({ status: 200, text: JSON.stringify({ builtAt: '2026-09-09T00:00:00Z' }) })],
  ['build-info sa skracenim commitom', () => assertBuildInfo({ status: 200, text: JSON.stringify({ commit: 'abc123', builtAt: '2026-09-09T00:00:00Z' }) })],
];

/**
 * Mutacije nad `classifyRun`. Ova funkcija odlucuje hoce li se nekoga probuditi, pa su joj obje
 * greske skupe: lazna uzbuna gasi monitor, propusten ispad ga cini beskorisnim. Zato se mjere OBA
 * smjera, ne samo "prepoznaje li nedostupnost".
 */
const F = (host, status, extra = {}) => ({ id: 'x', host, status, ok: false, ...extra });
const P = (host) => ({ id: 'x', host, status: 200, ok: true });

const KLASIFIKACIJA = [
  // Ono zbog cega funkcija postoji.
  ['sve transportno palo na oba hosta -> neuvjerljivo',
    () => classifyRun([F('site', undefined, { unreachable: true }), F('functions', undefined, { unreachable: true })]) === 'inconclusive'],
  ['isti HTTP status na oba hosta (proxy/WAF) -> neuvjerljivo',
    () => classifyRun([F('site', 403), F('functions', 403)]) === 'inconclusive'],
  // Ono sto se NE SMIJE progutati kao "neuvjerljivo".
  ['ispad JEDNOG pruzatelja je nalaz, ne neuvjerljivost',
    () => classifyRun([F('site', 503), F('site', 503)]) === 'fail'],
  ['djelomican kvar je nalaz: mreza ocito radi',
    () => classifyRun([P('site'), F('functions', 500)]) === 'fail'],
  ['razliciti statusi na oba hosta su stvaran ispad',
    () => classifyRun([F('site', 404), F('functions', 500)]) === 'fail'],
  ['mjesavina transportnog i HTTP kvara je nalaz',
    () => classifyRun([F('site', undefined, { unreachable: true }), F('functions', 500)]) === 'fail'],
  ['status 200 koji je pao na TIJELU nije neuvjerljiv',
    () => classifyRun([F('site', 200), F('functions', 200)]) === 'fail'],
  ['dvostruki 503 budi ljude: to je ispad, ne filtar',
    () => classifyRun([F('site', 503), F('functions', 503)]) === 'fail'],
  ['dvostruki 404 je pokvaren deploy, ne filtar',
    () => classifyRun([F('site', 404), F('functions', 404)]) === 'fail'],
  ['407 s proxyja je neuvjerljivo',
    () => classifyRun([F('site', 407), F('functions', 407)]) === 'inconclusive'],
  // Zdravi slucajevi.
  ['sve prolazi -> ok', () => classifyRun([P('site'), P('functions')]) === 'ok'],
  ['prazan popis je neuvjerljiv, ne uspjeh', () => classifyRun([]) === 'inconclusive'],
  // Identitet objave nepoznat (build-info 404) uz zdrave ostale provjere: operativno ok, ne pad.
  ['build-info unknown uz zdrave provjere -> ok', () => classifyRun([F('site', 200, { ok: true }), F('site', 404, { unknown: true }), F('functions', 200, { ok: true })]) === 'ok'],
  ['samo unknown nalaz, bez prolaza -> neuvjerljivo', () => classifyRun([F('site', 404, { unknown: true })]) === 'inconclusive'],
  ['unknown ne skriva stvaran pad', () => classifyRun([F('site', 404, { unknown: true }), F('site', 500), F('functions', 200, { ok: true })]) === 'fail'],
];

/**
 * Mutacije nad `commitIdentityVerdict`. Mjere se OBA smjera, jer su obje greske skupe iz suprotnih
 * razloga: strogi mod koji propusti krivi sha cini objavu nedokazanom, a blagi mod koji pada na
 * zaostaloj objavi gasi periodicki nadzor (odluka vlasnika 2026-09-09).
 */
const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);
const IDENTITET = [
  ['strogi mod: krivi sha je PAD',
    () => commitIdentityVerdict({ expectCommit: SHA_A, publishedCommit: SHA_B, strict: true }).verdict === 'fail'],
  ['strogi mod: nepoznat identitet je PAD, ne prolaz',
    () => commitIdentityVerdict({ expectCommit: SHA_A, publishedCommit: null, strict: true }).verdict === 'fail'],
  ['strogi mod: podudaran sha prolazi',
    () => commitIdentityVerdict({ expectCommit: SHA_A, publishedCommit: SHA_A, strict: true }).verdict === 'ok'],
  ['blagi mod (cron): krivi sha je UPOZORENJE, ne pad',
    () => commitIdentityVerdict({ expectCommit: SHA_A, publishedCommit: SHA_B }).verdict === 'warn'],
  ['blagi mod (cron): nepoznat identitet ne dodaje drugu dojavu',
    () => commitIdentityVerdict({ expectCommit: SHA_A, publishedCommit: null }).verdict === 'skip'],
  ['bez --expect-commit nema tvrdnje ni u strogom modu',
    () => commitIdentityVerdict({ expectCommit: '', publishedCommit: SHA_A, strict: true }).verdict === 'skip'],
  ['razmaci oko sha-a ne smiju praviti lazno neslaganje',
    () => commitIdentityVerdict({ expectCommit: ` ${SHA_A}\n`, publishedCommit: SHA_A, strict: true }).verdict === 'ok'],
];

const BASELINE = [
  ['naslovnica', () => assertHtmlOk({ status: 200, headers: ZDRAVA_ZAGLAVLJA, text: ZDRAV_HTML }, 'x')],
  ['pravni marker', () => assertContains({ text: ZDRAV_HTML }, 'AZOP', 'x')],
  ['zaglavlja', () => assertSecurityHeaders({ headers: ZDRAVA_ZAGLAVLJA })],
  ['resurs js', () => assertAssetOk({ status: 200, headers: { 'content-type': 'text/javascript' } }, '/assets/index-abc.js')],
  ['resurs css', () => assertAssetOk({ status: 200, headers: { 'content-type': 'text/css' } }, '/assets/index-abc.css')],
  ['health', () => assertHealth({ status: 200, text: ZDRAV_HEALTH })],
  ['health POST', () => assertHealthRejectsPost({ status: 405 })],
  ['auth', () => assertRequiresAuth({ status: 401 }, 'repair-docx')],
  ['skup pravila', () => assertRulesVersion({ status: 200, text: JSON.stringify({ v: 1, datasetVersion: 'a'.repeat(64) }) }, 'a'.repeat(64))],
  ['build-info', () => assertBuildInfo({ status: 200, text: JSON.stringify({ commit: 'a'.repeat(40), builtAt: '2026-09-09T00:00:00.000Z' }) })],
];

function selfTest() {
  let pao = 0;
  for (const [ime, f] of BASELINE) {
    const r = f();
    if (!r.ok) { console.error(`  BASELINE FAIL  ${ime}: ${r.detail}`); pao++; }
  }
  for (const [ime, f] of MUTACIJE) {
    const r = f();
    if (r.ok) { console.error(`  NEUHVACENO  ${ime}`); pao++; }
    else console.log(`  uhvaceno    ${ime}`);
  }
  for (const [ime, f] of KLASIFIKACIJA) {
    if (!f()) { console.error(`  KLASIFIKACIJA FAIL  ${ime}`); pao++; }
    else console.log(`  ok          klasifikacija: ${ime}`);
  }
  for (const [ime, f] of IDENTITET) {
    if (!f()) { console.error(`  IDENTITET FAIL  ${ime}`); pao++; }
    else console.log(`  ok          identitet: ${ime}`);
  }
  // Izvlacenje resursa je i samo tvrdnja: prazan popis znaci da smoke ne bi provjerio NISTA.
  const nadjeni = extractLocalAssets(ZDRAV_HTML);
  if (nadjeni.length !== 2) { console.error(`  BASELINE FAIL  izvlacenje resursa: ${nadjeni.length}, ocekivano 2`); pao++; }
  if (extractLocalAssets('<script src="https://cdn.example/x.js"></script>').length !== 0) {
    console.error('  BASELINE FAIL  vanjski resurs se ne smije provjeravati'); pao++;
  }
  if (pao) {
    console.error(`[post-deploy-smoke] SELF-TEST FAIL: ${pao} problema`);
    process.exit(1);
  }
  console.log(`[post-deploy-smoke] SELF-TEST OK: ${BASELINE.length} baseline, ${MUTACIJE.length} mutacija (sve uhvacene), `
    + `${KLASIFIKACIJA.length} tvrdnji o klasifikaciji, ${IDENTITET.length} o identitetu objave.`);
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

// STRAZA IDE PREKO `pathToFileURL`, NIKAD PREKO `file://` + staze. Na Windowsu je `process.argv[1]`
// oblika `C:\...\post-deploy-smoke.mjs`, a `import.meta.url` `file:///C:/.../post-deploy-smoke.mjs`,
// pa se rucno slijepljen `file://` NIKAD ne poklopi: skripta bi se ucitala, nista ne izvela i izasla
// s kodom 0. Tako je izgledala kao da prolazi, dok je CI (Linux, gdje se straza poklapa) bio crven
// 40 puta zaredom, i nitko to nije mogao reproducirati lokalno (izmjereno 2026-09-07).
// Gard: tests/post-deploy-smoke-cli.test.ts.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) {
    selfTest();
  } else {
    const site = String(arg('site', DEFAULT_SITE)).replace(/\/+$/, '');
    const functions = String(arg('functions', DEFAULT_FUNCTIONS)).replace(/\/+$/, '');
    console.log(`[post-deploy-smoke] site=${site} functions=${functions}`);
    const nalazi = await runSmoke({ site, functions }).catch((e) => {
      console.error(`[post-deploy-smoke] FAIL: lanac je puknuo prije kraja: ${e?.message ?? e}`);
      process.exitCode = 1;
      return null;
    });
    if (nalazi) {
    for (const n of nalazi) {
      const retryDetail = n.retries ? ' (uspjelo nakon ponovnog pokušaja)' : '';
      console.log(n.ok ? `  ok    ${n.id}${retryDetail}` : `  ${n.unreachable ? '????' : (n.unknown ? '????' : 'FAIL')}  ${n.id}: ${n.detail}`);
    }
    // Objavljeni commit naspram ocekivanog (`--expect-commit`, u cronu `github.sha` mastera). Bez
    // `--strict-commit` je UPOZORENJE, ne pad: zakljucana objava je namjerno stanje (vlasnik, 2026-09-09),
    // a stalna crvena bi se naucila ignorirati. Uz `--strict-commit` (provjera KONKRETNE objave, korak 7 u
    // docs/deploy/RELEASE_PROOF_WORKFLOW.md) je pad. Presuda je u `commitIdentityVerdict`; da nema
    // `build-info.json` uopce, to je vec nalaz `build-info` gore.
    const expectCommit = String(arg('expect-commit', '')).trim();
    const strictCommit = process.argv.includes('--strict-commit');
    const buildNalaz = nalazi.find((n) => n.id === 'build-info');
    const objavljeno = buildNalaz?.commit ?? null;
    if (objavljeno) console.log(`[post-deploy-smoke] objavljeni build: ${objavljeno.slice(0, 12)}`);
    // Identitet objave NEPOZNAT (build-info 404). Dvije razlicite tvrdnje, dvije zastavice:
    //  - `--expect-commit` je USPOREDBA s masterom u periodickom nadzoru (cron salje `github.sha`); tu je
    //    nepoznat identitet upozorenje, kao i neslaganje commita, jer je zakljucana objava namjerno stanje.
    //  - `--require-build-info` je provjera KONKRETNE objave (nakon deploya koji tvrdi da nosi build-info);
    //    tu je 404 PAD, jer objava koja se tvrdi mora to i dokazati.
    // Operativni status (health, CSP, pravne stranice) i dokaz identiteta se time ne mijesaju.
    // IZLAZ IDE PREKO `process.exitCode`, NIKAD `process.exit()`: uz zivu fetch uticnicu `exit()` rusi Node
    // na Windowsu (izmjereno 2026-09-09 u tests/post-deploy-smoke-build-info-cli.test.ts: kod 0xC0000409
    // umjesto 1; isti razred kao u master-ci, vidi CLAUDE.md). Zato se ishod skupi u `kod` i postavi na kraju.
    let kod = 0;
    let identitetPao = false;
    // ZASTAVICA KOJA TIHO NE RADI NISTA JE GORA OD NEPOSTOJECE: `--strict-commit` bez `--expect-commit`
    // nema s cim usporediti, pa bi izgledao kao stroga provjera a bio no-op. Zato je to pad.
    if (strictCommit && !expectCommit) {
      console.error('[post-deploy-smoke] FAIL: --strict-commit trazi i --expect-commit <sha>; bez njega nema s cim usporediti.');
      kod = 1;
      identitetPao = true;
    }
    if (buildNalaz?.unknown) {
      if (process.argv.includes('--require-build-info')) {
        console.error('[post-deploy-smoke] FAIL: trazen je build-info.json (--require-build-info), a stranica ga nema; identitet objave se ne da potvrditi.');
        kod = 1;
        identitetPao = true;
      } else {
        console.log('::warning::identitet objavljenog builda je NEPOZNAT (build-info.json 404): objava je starija od write-build-info. Operativne provjere vrijede, dokaz identiteta ne; uz --require-build-info ovo je pad.');
      }
    }
    // Objavljena verzija naspram ocekivane (vidi `commitIdentityVerdict`).
    const identitet = commitIdentityVerdict({ expectCommit, publishedCommit: objavljeno, strict: strictCommit });
    if (identitet.verdict === 'ok') console.log(`[post-deploy-smoke] ${identitet.detail}`);
    else if (identitet.verdict === 'warn') console.log(`::warning::${identitet.detail}`);
    else if (identitet.verdict === 'fail') {
      console.error(`[post-deploy-smoke] FAIL: ${identitet.detail}`);
      kod = 1;
      identitetPao = true;
    }
    // Provjera konkretne objave mora imati i dokaz o skupu pravila; izostanak nije prolaz.
    if (strictCommit && !nalazi.some((n) => n.id === 'rules-version')) {
      console.error('[post-deploy-smoke] FAIL: strogi nadzor (--strict-commit): build-info.json nema rulesVersion, pa se skup pravila posluzitelja ne moze usporediti s buildom.');
      kod = 1;
      identitetPao = true;
    }
    const pali = nalazi.filter((n) => !n.ok && !n.unknown);
    const ishod = classifyRun(nalazi);
    if (ishod === 'inconclusive') {
      // IZLAZNI KOD 2, ne 1. Ovo NIJE tvrdnja da je produkcija pokvarena, nego da je nismo vidjeli.
      // Radni tok ispod na 2 javlja drukcije nego na 1, jer bi inace nedostupna mreza budila
      // ljude s dojavom o ispadu koji se nije dogodio.
      console.error('[post-deploy-smoke] NEUVJERLJIVO: nijedna provjera nije prosla, a oba pruzatelja'
        + ' (stranica i Edge) padaju istovjetno. To je gotovo uvijek promatrac bez mreze (egress'
        + ' politika, DNS, proxy), ne ispad. Provjeri dostupnost pa ponovi; ne tvrdi nista o produkciji.');
      kod = 2;
    } else if (ishod === 'fail') {
      console.error(`[post-deploy-smoke] FAIL: ${pali.length} od ${nalazi.length} provjera pada nad zivom instalacijom.`);
      kod = 1;
    } else if (!identitetPao) {
      const nepoznati = nalazi.filter((n) => n.unknown).length;
      console.log(`[post-deploy-smoke] OK: ${nalazi.length - nepoznati} provjera nad zivom instalacijom${nepoznati ? `, ${nepoznati} s nepoznatim ishodom (vidi upozorenje)` : ''}.`);
    }
    process.exitCode = kod;
    }
  }
}

// Brojanje posjeta bez kolacica (T53, docs/agents/ANALITIKA_I_ALARMI.md).
//
// ZASTO VLASTITI POSILJATELJ, a ne skripta dobavljaca: tudja skripta bi na stranici koja otvara
// studentski rad imala pristup cijelom DOM-u, slala bi naslov stranice, punu adresu, jezik i
// rezoluciju, a CSP bi morao dopustiti tudji script-src. Ovako na nasoj stranici radi samo nas kod,
// a u zahtjevu je tocno ono sto `visitPayload` slozi. Umami prima isti oblik (POST /api/send).
//
// ISKLJUCENO DOK NEMA ID-a: bez LEKTA_WEB_ANALYTICS_ID build ne dobiva ni skriptu, ni oznaku u
// HTML-u, ni host u CSP-u, pa zahtjev nije ni moguc.

const VISIT_ENDPOINT = 'https://gateway.umami.is/api/send';
const VISIT_ORIGIN = 'https://gateway.umami.is';
export const VISIT_FILE = 'posjeti.js';
/** Rijec koju pravni tekst mora nositi prije ukljucivanja: imenovan primatelj podataka. */
const VISIT_LEGAL_MARKER = 'Umami';
/** Pravne stranice koje moraju imenovati primatelja (sluge iz src/legal/legal-content.ts). */
const VISIT_LEGAL_FILES = Object.freeze(['privatnost.html', 'kolacici.html']);
/** Admin i interna konzola se ne broje; 404 se ne broji jer mu je putanja proizvoljan tudji unos. */
export const VISIT_EXCLUDED = Object.freeze(['admin.html', '404.html', 'verification.html']);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const VISIT_TAG = `<script defer src="/${VISIT_FILE}"></script>`;

/** '' = iskljuceno. Neispravna vrijednost je greska builda, ne tiho iskljucenje. */
export function resolveVisitId(raw) {
  const id = String(raw ?? '').trim();
  if (id && !UUID.test(id)) throw new Error('LEKTA_WEB_ANALYTICS_ID nije UUID (Umami: Settings > Websites > Website ID)');
  return id.toLowerCase();
}

/**
 * Tijelo zahtjeva. Samo: putanja, tri utm oznake uskog oblika, domena s koje je posjetitelj dosao i
 * dnevna sol (Umami njome mijesa svoj hash, pa isti posjetitelj sutra ima drugi). Nikad `ref`,
 * `session`, hash, naslov stranice, jezik ni rezolucija.
 *
 * Funkcija se doslovno (`toString`) ugradjuje u posjeti.js, pa ne smije citati nista izvan sebe.
 */
function visitPayload(websiteId, loc, referrer, now) {
  const query = new URLSearchParams(loc.search);
  const kept = [];
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign']) {
    const value = query.get(key);
    if (value && /^[A-Za-z0-9._-]{1,60}$/.test(value)) kept.push(key + '=' + value);
  }
  let from = '';
  try {
    const url = new URL(referrer);
    if (/^https?:$/.test(url.protocol) && url.hostname !== loc.hostname) from = url.origin + '/';
  } catch { /* prazan ili neispravan referrer: ostaje prazno */ }
  return {
    type: 'event',
    payload: {
      website: websiteId,
      hostname: loc.hostname,
      url: loc.pathname.slice(0, 200) + (kept.length ? '?' + kept.join('&') : ''),
      referrer: from,
      salt: now.toISOString().slice(0, 10),
    },
  };
}

/** Jedan zahtjev po ucitavanju. Postuje DNT i GPC, preskace automatizirane preglednike i tudje domene. */
function sendVisit(websiteId, host, endpoint, build, win) {
  const nav = win.navigator;
  if (win.location.hostname !== host || nav.webdriver) return false;
  if (nav.doNotTrack === '1' || win.doNotTrack === '1' || nav.globalPrivacyControl === true) return false;
  try {
    win.fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(build(websiteId, win.location, win.document.referrer, new Date())),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      keepalive: true,
    }).catch(function () {});
    return true;
  } catch {
    return false;
  }
}

/** Sadrzaj dist/posjeti.js. */
export function visitScript(id, siteOrigin) {
  const args = [id, new URL(siteOrigin).hostname, VISIT_ENDPOINT].map((v) => JSON.stringify(v)).join(',');
  return `(function(){${visitPayload.toString()}\n${sendVisit.toString()}\nsendVisit(${args},visitPayload,window);})();\n`;
}

/** Dodaje oznaku pred </head>; drugi prolaz je no-op. */
export function withVisitTag(html, name) {
  if (html.includes(VISIT_TAG)) return html;
  if (!/<\/head>/i.test(html)) throw new Error(`${name}: nema </head>, brojac se ne moze ugraditi`);
  return html.replace(/<\/head>/i, () => `${VISIT_TAG}</head>`);
}

/** Dodaje host SAMO u connect-src; script-src ostaje netaknut. */
export function withVisitCsp(headers) {
  let hits = 0;
  const out = headers.replace(/^(\s*Content-Security-Policy:.*?\bconnect-src )([^;]*)/gm, (all, head, hosts) => {
    hits++;
    return hosts.split(/\s+/).includes(VISIT_ORIGIN) ? all : `${head}${hosts.trimEnd()} ${VISIT_ORIGIN}`;
  });
  if (!hits) throw new Error('_headers nema CSP connect-src, brojac se ne moze dopustiti');
  return out;
}

/**
 * Provjera izgradjenog dist/ (zove je i verify-deploy-dist). `pages` je [putanja, html].
 * Prazan niz = cisto. Bez ID-a ne smije postojati NIJEDAN trag brojaca.
 */
export function visitCounterProblems({ id, pages, headers, script }) {
  const problems = [];
  const csp = headers.split('\n').filter((l) => /^\s*Content-Security-Policy:/.test(l)).join('\n');
  const tagged = pages.filter(([, html]) => html.includes(VISIT_FILE)).map(([name]) => name);
  if (!id) {
    if (tagged.length) problems.push(`brojac je iskljucen, a ugradjen je u: ${tagged.join(', ')}`);
    if (script !== null) problems.push(`brojac je iskljucen, a dist/${VISIT_FILE} postoji`);
    if (csp.includes(VISIT_ORIGIN)) problems.push('brojac je iskljucen, a CSP dopusta njegov host');
    return problems;
  }
  if (script === null || !script.includes(id)) problems.push(`dist/${VISIT_FILE} ne postoji ili ne nosi zadani ID`);
  if (!new RegExp(`connect-src [^;]*${VISIT_ORIGIN.replaceAll('.', '\\.')}(?=[\\s;]|$)`).test(csp)) problems.push('CSP connect-src ne dopusta brojac');
  for (const name of tagged) if (VISIT_EXCLUDED.includes(name)) problems.push(`${name} se ne smije brojati`);
  const missing = pages.filter(([name]) => !VISIT_EXCLUDED.includes(name) && !tagged.includes(name)).map(([name]) => name);
  if (missing.length) problems.push(`${missing.length} stranica bez brojaca, prva: ${missing[0]}`);
  for (const file of VISIT_LEGAL_FILES) {
    const html = pages.find(([name]) => name === file)?.[1] ?? '';
    if (!html.includes(VISIT_LEGAL_MARKER)) {
      problems.push(`${file} ne spominje ${VISIT_LEGAL_MARKER}: prvo objavi pravni tekst (docs/deploy/NADZOR_T53_T54.md), pa ukljuci brojac`);
    }
  }
  return problems;
}

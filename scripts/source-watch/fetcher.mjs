/**
 * Pristojan dohvat javnih stranica za godisnji pregled izvora (docs/GODISNJI_PREGLED.md).
 *
 * Jedan zahtjev po domacinu u isto vrijeme, razmak izmedju njih, robots.txt, vremenska granica i granica
 * velicine. Nikad ne salje kolacice ni prijavu. Svaki neuspjeh je `nedostupno` s razlogom: mrezni kvar
 * NIJE dokaz da se izvor promijenio (`promijenjeno`) ni da je uklonjen (`nestalo`, samo 404 i 410).
 */
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const AGENT_TOKEN = 'source-watch';
export const USER_AGENT = `${AGENT_TOKEN}/1.0 (tjedna provjera javnih stranica)`;

const DEFAULTS = {
  delayMs: 1000, timeoutMs: 30_000, maxBytes: 40 * 1024 * 1024, globalLimit: 12, hostFailLimit: 3,
  maxRedirects: 5, maxCrawlDelayMs: 10_000, budgetMs: 45 * 60_000, retryMs: 3000, maxRetryAfterMs: 60_000,
};

const PRIVATE = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) PRIVATE.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 127], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) PRIVATE.addSubnet(net, bits, 'ipv6');

export function isPrivateAddress(address) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  const ip = mapped ?? address;
  return !isIP(ip) || PRIVATE.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
}

/** Sekunde ili datum iz Retry-After; null kad ga nema ili nije citljiv. */
export function retryAfterMs(value, now = Date.now()) {
  if (!value) return null;
  const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(ms) ? Math.max(0, ms) : null;
}

/** Samo javne http(s) adrese: preusmjerenje s fakultetske stranice ne smije voditi u privatnu mrezu. */
export function isPublicHttpUrl(value) {
  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  const { username, password, port } = url;
  if (username || password || port) return false;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  return isIP(host) === 0 && host.includes('.') && !host.endsWith('.') && !/\.(local|internal|localhost|lan)$/i.test(host);
}

/** RFC 9309: grupa za nas agent ili `*`; pobjedjuje najdulje pravilo, a kod izjednacenja Allow. */
export function parseRobots(text) {
  const groups = [];
  let group = null;
  let open = false;
  const sitemaps = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const m = /^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*$/.exec(raw.replace(/#.*$/, ''));
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'sitemap') { if (m[2] && sitemaps.length < 5) sitemaps.push(m[2]); continue; }
    if (key === 'user-agent') {
      if (!open) { group = { agents: [], rules: [], delay: null }; groups.push(group); open = true; }
      group.agents.push(m[2].toLowerCase());
      continue;
    }
    if (!group) continue;
    open = false;
    if ((key === 'disallow' || key === 'allow') && m[2]) group.rules.push({ allow: key === 'allow', path: m[2] });
    if (key === 'crawl-delay' && Number.isFinite(Number(m[2]))) group.delay = Number(m[2]);
  }
  const own = groups.filter((g) => g.agents.includes(AGENT_TOKEN));
  const used = own.length ? own : groups.filter((g) => g.agents.includes('*'));
  const rules = used.flatMap((g) => g.rules);
  return {
    sitemaps,
    delayMs: Math.max(0, ...used.map((g) => (g.delay ?? 0) * 1000)),
    allows(path) {
      let best = null;
      for (const rule of rules) {
        if (!pathMatches(rule.path, path)) continue;
        if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
      }
      return best ? best.allow : true;
    },
  };
}

/** Uzorak s `*` i zavrsnim `$`, bez regexa iz tudjeg teksta (katastrofalno vracanje). */
function pathMatches(pattern, path) {
  const anchored = pattern.endsWith('$');
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (let i = 1; i < parts.length; i += 1) {
    if (anchored && i === parts.length - 1) return path.length - parts[i].length >= at && path.endsWith(parts[i]);
    const hit = path.indexOf(parts[i], at);
    if (hit < 0) return false;
    at = hit + parts[i].length;
  }
  return !anchored || at === path.length;
}

const unavailable = (reason, extra = {}) => ({ kind: 'nedostupno', reason, ...extra });

export function classifyHttpStatus(status) {
  if (status === 304) return { kind: 'isto' };
  if (status === 404 || status === 410) return { kind: 'nestalo', reason: `HTTP ${status}` };
  if (status >= 200 && status < 300) return { kind: 'dohvaceno' };
  return unavailable(`HTTP ${status}`);
}

async function readCapped(response, maxBytes) {
  if (Number(response.headers.get('content-length') ?? 0) > maxBytes) return null;
  if (!response.body) return new Uint8Array();
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) return null;
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export function createFetcher(options = {}) {
  const cfg = { ...DEFAULTS, ...options };
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const resolveHost = options.resolveHost ?? (options.fetchImpl ? async () => [] : (name) => lookup(name, { all: true }));
  const startedAt = Date.now();
  const hosts = new Map();
  let active = 0;
  let requests = 0;
  const waiting = [];

  // Red cekanja dijeli cijeli domacin, a kvar i robots.txt pripadaju adresi: ugasen http:// ne znaci da ne radi https://.
  const lines = new Map();
  const hostOf = (url) => {
    const { host, origin } = new URL(url);
    if (!lines.has(host)) lines.set(host, { chain: Promise.resolve(), last: 0 });
    if (!hosts.has(origin)) hosts.set(origin, { line: lines.get(host), failures: 0, robots: null });
    return hosts.get(origin);
  };
  const acquire = async () => {
    if (active >= cfg.globalLimit) await new Promise((resolve) => waiting.push(resolve));
    else active += 1;
  };
  const release = () => { const next = waiting.shift(); if (next) next(); else active -= 1; };

  /** Javno ime smije pokazivati samo na javne adrese. Ime koje se ne moze razrijesiti prijavit ce sam dohvat. */
  async function addressProblem(url) {
    const found = await resolveHost(new URL(url).hostname).catch(() => []);
    return found.some(({ address }) => isPrivateAddress(address)) ? 'domaćin pokazuje na privatnu adresu' : null;
  }

  async function once(url, headers) {
    requests += 1;
    const response = await fetchImpl(url, {
      headers: { 'user-agent': USER_AGENT, 'accept-language': cfg.jezik ?? 'hr,en;q=0.5', ...headers },
      redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(cfg.timeoutMs),
    });
    const redirect = [301, 302, 303, 307, 308].includes(response.status);
    const bytes = redirect ? null : await readCapped(response, cfg.maxBytes);
    if (redirect) await response.body?.cancel().catch(() => {});
    return { status: response.status, headers: response.headers, bytes, redirect };
  }

  /** Svi zahtjevi istom domacinu idu redom kroz njegov lanac; globalna granica vrijedi preko domacina. */
  function polite(url, headers) {
    const host = hostOf(url);
    const run = host.line.chain.then(async () => {
      if (host.failures >= cfg.hostFailLimit) return { failed: 'domaćin nedostupan' };
      if (Date.now() - startedAt > cfg.budgetMs) return { failed: 'isteklo ukupno vrijeme pregleda' };
      host.address ??= addressProblem(url);
      const problem = await host.address;
      if (problem) return { failed: problem };
      const gap = Math.max(cfg.delayMs, Math.min(host.robots?.delayMs ?? 0, cfg.maxCrawlDelayMs));
      await acquire();
      try {
        for (let attempt = 0; ; attempt += 1) {
          const wait = host.line.last + gap - Date.now();
          if (wait > 0) await sleep(wait);
          try {
            const result = await once(url, headers);
            if (result.status === 429 || result.status >= 500) {
              const asked = retryAfterMs(result.headers.get('retry-after'));
              // Dulja trazena pauza od nase granice znaci: ovaj krug ga vise ne diramo.
              if (asked !== null && asked > cfg.maxRetryAfterMs) { host.failures = cfg.hostFailLimit; return result; }
              if (attempt === 0) { host.line.last = Date.now(); await sleep(Math.max(asked ?? 0, cfg.retryMs)); continue; }
              if (result.status === 429 || result.status === 503) host.failures += 1;
              return result;
            }
            host.failures = 0;
            return result;
          } catch (error) {
            const code = error?.cause?.code ?? error?.name ?? 'greška';
            if (attempt === 0 && error?.name !== 'TimeoutError') { host.line.last = Date.now(); await sleep(cfg.retryMs); continue; }
            host.failures += 1;
            return { failed: `mreža: ${String(code).slice(0, 60)}` };
          } finally { host.line.last = Date.now(); }
        }
      } finally { release(); }
    });
    host.line.chain = run.catch(() => {});
    return run;
  }

  /** `null` = zabranjeno ili robots nedostupan; RFC: 4xx znaci bez ogranicenja, 5xx i mrezni kvar zabranu. */
  async function robotsProblem(url) {
    const host = hostOf(url);
    host.robotsLoad ??= (async () => {
      let target = new URL('/robots.txt', url).href;
      for (let hop = 0; hop <= cfg.maxRedirects; hop += 1) {
        const got = await polite(target, {});
        if (got.failed) return got.failed;
        if (got.redirect) {
          const next = resolveUrl(got.headers.get('location'), target);
          if (!next || !isPublicHttpUrl(next)) break;
          target = next;
          continue;
        }
        if (got.status >= 500) return `robots.txt vraća HTTP ${got.status}`;
        const type = got.headers.get('content-type') ?? '';
        const text = got.status < 300 && !/html/i.test(type) ? new TextDecoder().decode((got.bytes ?? new Uint8Array()).slice(0, 512_000)) : '';
        host.robots = parseRobots(text);
        return null;
      }
      host.robots = parseRobots('');
      return null;
    })();
    const problem = await host.robotsLoad;
    if (problem) return problem;
    const { pathname, search } = new URL(url);
    return host.robots.allows(pathname + search) ? null : 'robots.txt ne dopušta';
  }

  /** `known` nosi `etag` i `lastModified` iz zadnjeg prihvacenog stanja. */
  async function get(url, known = {}) {
    let current = url;
    for (let hop = 0; hop <= cfg.maxRedirects; hop += 1) {
      if (!isPublicHttpUrl(current)) return unavailable('adresa nije javna http(s) adresa');
      const problem = await robotsProblem(current);
      if (problem) return unavailable(problem);
      const headers = {};
      if (known.etag) headers['if-none-match'] = known.etag;
      if (known.lastModified) headers['if-modified-since'] = known.lastModified;
      const got = await polite(current, headers);
      if (got.failed) return unavailable(got.failed);
      if (got.redirect) {
        const next = resolveUrl(got.headers.get('location'), current);
        if (!next) return unavailable(`HTTP ${got.status} bez odredišta`);
        current = next;
        continue;
      }
      const verdict = classifyHttpStatus(got.status);
      if (verdict.kind !== 'dohvaceno') return { ...verdict, url: current };
      if (!got.bytes) return unavailable('dokument je prevelik');
      if (got.bytes.length === 0) return unavailable('prazan odgovor');
      return {
        kind: 'dohvaceno', url: current, bytes: got.bytes,
        contentType: (got.headers.get('content-type') ?? '').toLowerCase(),
        etag: got.headers.get('etag'), lastModified: got.headers.get('last-modified'),
      };
    }
    return unavailable('previše preusmjerenja');
  }

  /** Mape stranica koje robots.txt navodi; prazno kad ih nema ili robots nije dostupan. */
  async function sitemaps(url) {
    if (!isPublicHttpUrl(url)) return [];
    await robotsProblem(url);
    return hostOf(url).robots?.sitemaps ?? [];
  }

  return { get, sitemaps, requestCount: () => requests };
}

export function resolveUrl(href, base) {
  if (!href) return null;
  try {
    const url = new URL(href.trim(), base);
    url.hash = '';
    return url.href;
  } catch { return null; }
}

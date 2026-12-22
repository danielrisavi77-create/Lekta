// scripts/ops-alarm.mjs
//
// Dojava vlasniku na Telegram (T54). Pokrece ga .github/workflows/ops-alarm.yml; odluke su u
// scripts/ops-alarm-core.mjs, a koraci za ukljucivanje u docs/deploy/NADZOR_T53_T54.md.
//
// REPOZITORIJ JE JAVAN, PA JE I OVAJ LOG JAVAN: ispisuju se samo kljuc i vrsta dojave, nikad brojke,
// odgovor Telegrama ni adresa poziva (nosi token).
//
//   node scripts/ops-alarm.mjs --state <datoteka>   jedan krug provjere
//   node scripts/ops-alarm.mjs --proba              posalji probnu poruku
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { decide, liveSignals, opsSignals, parseState, smokeSignal } from './ops-alarm-core.mjs';
import { assertHealth, assertHtmlOk, classifyRun, observe } from './post-deploy-smoke.mjs';

const DEFAULT_SITE = 'https://lekta.hr';
const DEFAULT_FUNCTIONS = 'https://zrrjttizjyfcxmcpgzml.supabase.co/functions/v1';
const SMOKE_WORKFLOW = 'post-deploy-smoke.yml';
/** Ime koraka u post-deploy-smoke.yml koji se izvede samo kad runner nije vidio produkciju. */
export const INCONCLUSIVE_STEP = 'Neuvjerljiv ishod';
const ATTEMPTS = 3;
const RETRY_MS = 20_000;
/** Pad runa salje GitHubov mail; dok Telegram ne radi, to se smije dogoditi najvise jednom u 6 h. */
const FAIL_AGAIN_MS = 6 * 3600_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** `off` = nista nije postavljeno; `invalid` = napola ili krivo postavljeno. */
export function telegramConfig(env) {
  const token = String(env.TELEGRAM_BOT_TOKEN ?? '').trim();
  const chat = String(env.TELEGRAM_CHAT_ID ?? '').trim();
  if (!token && !chat) return { status: 'off' };
  if (!/^\d+:[A-Za-z0-9_-]{30,}$/.test(token) || !/^-?\d+$/.test(chat)) return { status: 'invalid' };
  return { status: 'ready', token, chat };
}

/** Vraca true samo uz potvrdu Telegrama. Nikad ne baca i nikad ne ispisuje adresu ni odgovor. */
export async function sendTelegram(config, text, { fetchImpl = fetch } = {}) {
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${config.token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: config.chat, text: text.slice(0, 4000), link_preview_options: { is_disabled: true } }),
      signal: AbortSignal.timeout(15_000),
    });
    return res.ok && (await res.json())?.ok === true;
  } catch {
    return false;
  }
}

/** Ponavlja provjeru dok ne prodje, da jedan izgubljen zahtjev ne probudi vlasnika. */
async function probe(id, host, url, assertion, { fetchImpl, sleepImpl }) {
  let finding;
  for (let i = 0; i < ATTEMPTS; i++) {
    if (i) await sleepImpl(RETRY_MS);
    const obs = await observe(url, {}, { fetchImpl, sleepImpl });
    finding = { id, host, status: obs.status, ok: !obs.transport && assertion(obs).ok, unreachable: Boolean(obs.transport) };
    if (finding.ok) break;
  }
  return finding;
}

async function getJson(url, headers, fetchImpl) {
  try {
    const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(15_000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

async function readSmoke(env, fetchImpl) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPOSITORY) return null;
  const headers = { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' };
  const base = `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions`;
  // Samo zakazani runovi: rucno pokretanje smije gledati i staging.
  const runs = await getJson(`${base}/workflows/${SMOKE_WORKFLOW}/runs?event=schedule&status=completed&per_page=1`, headers, fetchImpl);
  const run = runs?.workflow_runs?.[0];
  if (!run) return null;
  if (run.conclusion !== 'success') return smokeSignal(run, false);
  const jobs = await getJson(`${base}/runs/${run.id}/jobs`, headers, fetchImpl);
  const steps = jobs?.jobs?.flatMap((j) => j.steps ?? []);
  // Nepoznati koraci: ne moze se iskljuciti neuvjerljiv ishod, pa se oporavak ne tvrdi.
  return smokeSignal(run, !steps?.length || steps.some((s) => s.name === INCONCLUSIVE_STEP && s.conclusion === 'success'));
}

export async function collectSignals(env, { fetchImpl = fetch, sleepImpl = sleep } = {}) {
  const site = env.LEKTA_SITE_ORIGIN || DEFAULT_SITE;
  const functions = env.LEKTA_FUNCTIONS_ORIGIN || DEFAULT_FUNCTIONS;
  const net = { fetchImpl, sleepImpl };
  const live = await Promise.all([
    probe('stranica', 'site', `${site}/`, (o) => assertHtmlOk(o, 'naslovnica'), net),
    probe('posluzitelj', 'functions', `${functions}/health`, assertHealth, net),
  ]);
  const signals = liveSignals(live, classifyRun(live) === 'inconclusive');
  const smoke = await readSmoke(env, fetchImpl);
  if (smoke) signals.push(smoke);
  // Brojke samo uz zdravu bazu: kad je baza dolje, to vec javlja `posluzitelj`.
  const token = String(env.OPS_STATUS_TOKEN ?? '').trim();
  if (token && live[1].ok) {
    const body = await getJson(`${functions}/health?ops=1`, { authorization: `Bearer ${token}` }, fetchImpl);
    signals.push(...opsSignals(body?.ops));
  }
  return signals;
}

/** @returns izlazni kod. */
export async function run({ env, statePath, proba = false, now = Date.now(), log = console.log, ...net }) {
  const config = telegramConfig(env);
  if (config.status !== 'ready') {
    log(config.status === 'off'
      ? '::notice::Dojava je iskljucena: TELEGRAM_BOT_TOKEN i TELEGRAM_CHAT_ID nisu postavljeni.'
      : '::warning::Dojava ne radi: TELEGRAM_BOT_TOKEN ili TELEGRAM_CHAT_ID nedostaje ili nije ispravan.');
    return proba ? 1 : 0;
  }
  if (proba) {
    const sent = await sendTelegram(config, 'Lekta: probna dojava. Ako ovo vidiš, dojava radi.', net);
    log(sent ? 'Probna poruka je poslana.' : '::error::Telegram nije prihvatio probnu poruku.');
    return sent ? 0 : 1;
  }
  if (!String(env.OPS_STATUS_TOKEN ?? '').trim()) {
    log('::notice::OPS_STATUS_TOKEN nije postavljen: greske korisnika, besplatni popravci i uplate se ne nadziru.');
  }

  const before = parseState(existsSync(statePath) ? readFileSync(statePath, 'utf8') : '');
  const { messages, delivered, failed } = decide(before, await collectSignals(env, net), now);
  const sent = !messages.length || await sendTelegram(config, ['Lekta nadzor', ...messages.map((m) => m.text)].join('\n\n'), net);
  const quiet = before.sendFailedAt && now - Date.parse(before.sendFailedAt) < FAIL_AGAIN_MS;
  const after = sent
    ? { ...delivered, sendFailedAt: messages.length ? null : before.sendFailedAt }
    : { ...failed, sendFailedAt: quiet ? before.sendFailedAt : new Date(now).toISOString() };
  writeFileSync(statePath, JSON.stringify(after));
  for (const m of messages) log(`${m.kind}: ${m.key}`);
  if (!messages.length) log('Nema nove dojave.');
  if (sent) return 0;
  log(`${quiet ? '::warning::' : '::error::'}Telegram nije prihvatio poruku; pokusaj se ponavlja u sljedecem krugu.`);
  return quiet ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf('--state');
  const statePath = i > 0 ? process.argv[i + 1] : '';
  const proba = process.argv.includes('--proba');
  if (!proba && !statePath) {
    console.error('Potrebno: --state <datoteka> ili --proba');
    process.exitCode = 1;
  } else {
    process.exitCode = await run({ env: process.env, statePath, proba });
  }
}

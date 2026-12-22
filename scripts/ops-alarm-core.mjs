// Odluke dojave vlasniku (T54), bez mreze i bez datoteka. CLI je scripts/ops-alarm.mjs.
//
// Pravila protiv poplave: jedna poruka kad kvar pocne, podsjetnik najvise jednom u 24 h, poruka o
// oporavku samo ako je kvar bio javljen, i najmanje 60 min izmedju dva javljanja istog kvara.
// `hold` (ne znam ili sivo podrucje izmedju dva praga) ne mijenja stanje: nepoznato nije oporavak.

const MIN = 60_000;
const REMIND_MS = 24 * 60 * MIN;
const SPACING_MS = 60 * MIN;

/** Prag je iznad 20 jer jedna pokvarena stranica posalje najvise 20 gresaka (`_errSent` u app.ts). */
const ERRORS_MIN = 25;
const ERRORS_FACTOR = 3;
/** Klizni prozor od 24 h titra oko granice, pa oporavak trazi osjetan pad. */
const FREE_RECOVERY_RATIO = 0.8;

const TITLES = {
  stranica: 'Stranica lekta.hr ne radi ispravno',
  posluzitelj: 'Poslužitelj ili baza ne rade ispravno',
  'provjera-produkcije': 'Pala je redovita provjera produkcije',
  'greske-korisnika': 'Porastao je broj grešaka kod korisnika',
  'besplatni-popravci': 'Potrošena je ukupna dnevna granica besplatnih popravaka',
  naplata: 'Uplate čekaju ručnu obradu',
  nadzor: 'Nadzor ne može pročitati brojke',
};
const ALARM_KEYS = Object.freeze(Object.keys(TITLES));

const num = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const int = (v) => Number.isInteger(v) && v >= 0;

/** Stranica i posluzitelj iz nalaza `{ id, ok, status, unreachable }`; `blind` = runner bez mreze. */
export function liveSignals(findings, blind) {
  return findings.map((f) => ({
    key: f.id,
    state: blind ? 'hold' : f.ok ? 'ok' : 'bad',
    detail: f.unreachable ? 'Nema odgovora.' : `Odgovor: HTTP ${Number(f.status) || 'nepoznat'}.`,
  }));
}

/** Zadnji zavrsen zakazani post-deploy-smoke. Neuvjerljiv run je zelen, ali ne dokazuje oporavak. */
export function smokeSignal(run, inconclusive) {
  const key = 'provjera-produkcije';
  const detail = 'Popis palih provjera je u GitHubu: Actions, post-deploy-smoke.';
  if (['failure', 'timed_out', 'startup_failure'].includes(run?.conclusion)) return { key, state: 'bad', detail };
  return { key, state: run?.conclusion === 'success' && !inconclusive ? 'ok' : 'hold', detail };
}

/** Brojke iz `health?ops=1`. `ops` null ili krivog oblika = nadzor je slijep, ne "sve je nula". */
export function opsSignals(ops) {
  const e = ops?.clientErrors;
  const f = ops?.freeRepairs;
  const p = ops?.payments;
  const errorsOk = e?.ok === true && int(e.lastHour) && num(e.hourlyBaseline);
  const freeOk = f?.ok === true && (f.mode === 'off' || (f.mode === 'on' && int(f.used) && int(f.cap)));
  const payOk = p?.ok === true && int(p.total);
  const out = [{
    key: 'nadzor',
    state: errorsOk && freeOk && payOk ? 'ok' : 'bad',
    // Jedan neuspio upit nije kvar; javlja se tek drugi uzastopni.
    confirm: 2,
    detail: 'Provjeri je li OPS_STATUS_TOKEN jednak u Supabaseu i GitHubu i je li funkcija health objavljena.',
  }];
  if (errorsOk) {
    const limit = Math.max(ERRORS_MIN, Math.ceil(e.hourlyBaseline * ERRORS_FACTOR));
    out.push({
      key: 'greske-korisnika',
      state: e.lastHour >= limit ? 'bad' : e.lastHour < limit / 2 ? 'ok' : 'hold',
      detail: `U zadnjih sat vremena: ${e.lastHour}. Uobičajeno po satu: ${e.hourlyBaseline.toFixed(1).replace('.', ',')}.`,
    });
  }
  if (freeOk) {
    out.push({
      key: 'besplatni-popravci',
      state: f.mode === 'off' ? 'ok' : f.used >= f.cap ? 'bad' : f.used < f.cap * FREE_RECOVERY_RATIO ? 'ok' : 'hold',
      detail: f.mode === 'off' ? '' : `U zadnja 24 sata: ${f.used} od ${f.cap}. Novi besplatni popravci se odbijaju dok broj ne padne.`,
    });
  }
  if (payOk) out.push({ key: 'naplata', state: p.total > 0 ? 'bad' : 'ok', detail: `Broj uplata: ${p.total}. Postupak: GO_LIVE_NAPLATA, odjeljak 5.1.` });
  return out;
}

/** Stanje iz predmemorije je nepouzdan ulaz: sve sto nije dogovorenog oblika se odbacuje. */
export function parseState(text) {
  const alarms = {};
  let sendFailedAt = null;
  const t = (v) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null);
  try {
    const raw = JSON.parse(text);
    sendFailedAt = t(raw?.sendFailedAt);
    for (const key of ALARM_KEYS) {
      const a = raw?.alarms?.[key];
      if (a && typeof a.bad === 'boolean' && t(a.since)) {
        alarms[key] = { bad: a.bad, since: a.since, runs: int(a.runs) ? a.runs : 0, sent: t(a.sent), told: a.told === true };
      }
    }
  } catch { /* nema stanja ili je osteceno: krece se ispocetka */ }
  return { alarms, sendFailedAt };
}

function age(ms) {
  const h = Math.floor(ms / (60 * MIN));
  return h < 1 ? 'manje od sat vremena' : h < 48 ? `${h} h` : `${Math.floor(h / 24)} dana`;
}

/**
 * @returns `{ messages, delivered, failed }`: dva moguca novo stanja, ovisno o tome je li poruka
 * otisla. Neisporucena poruka se tako ponavlja u sljedecem krugu umjesto da se izgubi.
 */
export function decide(state, signals, nowMs) {
  const now = new Date(nowMs).toISOString();
  const delivered = { ...state.alarms };
  const failed = { ...state.alarms };
  const messages = [];
  for (const s of signals) {
    if (s.state === 'hold') continue;
    const prev = state.alarms[s.key];
    if (s.state === 'ok') {
      if (!prev?.bad) continue;
      // `sent` prezivi oporavak da kvar koji titra ne zaobidje razmak.
      const calm = { bad: false, since: now, runs: 0, sent: prev.sent, told: false };
      delivered[s.key] = calm;
      if (!prev.told) { failed[s.key] = calm; continue; }
      messages.push({ key: s.key, kind: 'oporavak', text: `OPORAVAK: ${TITLES[s.key]}\nKvar je prošao. Trajao je: ${age(nowMs - Date.parse(prev.since))}.` });
      continue;
    }
    const entry = prev?.bad
      ? { ...prev, runs: prev.runs + 1 }
      : { bad: true, since: now, runs: 1, sent: prev?.sent ?? null, told: false };
    delivered[s.key] = entry;
    failed[s.key] = entry;
    const wait = entry.told ? REMIND_MS : SPACING_MS;
    if (entry.runs < (s.confirm ?? 1) || (entry.sent && nowMs - Date.parse(entry.sent) < wait)) continue;
    messages.push({
      key: s.key,
      kind: entry.told ? 'podsjetnik' : 'kvar',
      text: `${entry.told ? `JOŠ TRAJE (${age(nowMs - Date.parse(entry.since))})` : 'KVAR'}: ${TITLES[s.key]}\n${s.detail}`,
    });
    delivered[s.key] = { ...entry, sent: now, told: true };
  }
  return { messages, delivered: { alarms: delivered }, failed: { alarms: failed } };
}

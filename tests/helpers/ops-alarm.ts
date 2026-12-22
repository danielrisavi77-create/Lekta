export const T0 = Date.parse('2026-12-22T08:00:00.000Z');
export const HOUR = 3600_000;

interface Core {
  parseState(text: string): unknown;
  decide(state: never, signals: never, now: number): { messages: Array<{ kind: string }>; delivered: unknown };
}

/** [sat, stanje signala, ocekivana vrsta poruke ili '']. Stanje ide kroz JSON kao u predmemoriji. */
const SCENARIOS: Record<string, Array<[number, string, string]>> = {
  'jedan kvar': [[0, 'ok', ''], [1, 'bad', 'kvar'], [1.5, 'bad', ''], [24, 'bad', ''], [25, 'bad', 'podsjetnik'], [26, 'bad', ''], [27, 'ok', 'oporavak'], [28, 'ok', '']],
  titranje: [[0, 'bad', 'kvar'], [0.3, 'ok', 'oporavak'], [0.5, 'bad', ''], [0.7, 'ok', ''], [0.9, 'bad', ''], [1, 'bad', 'kvar']],
  'nepoznato nije oporavak': [[0, 'bad', 'kvar'], [1, 'hold', ''], [2, 'ok', 'oporavak']],
};

/** Usporedjuje poslane poruke s ocekivanima; prazan niz je cisto. */
export function alarmFloodProblems(core: Core): string[] {
  const out: string[] = [];
  for (const [name, steps] of Object.entries(SCENARIOS)) {
    let text = '';
    const got = steps.map(([h, state]) => {
      const r = core.decide(core.parseState(text) as never, [{ key: 'stranica', state, detail: 'x' }] as never, T0 + h * HOUR);
      text = JSON.stringify(r.delivered);
      return r.messages.map((m) => m.kind).join('+');
    });
    if (got.join() !== steps.map((s) => s[2]).join()) out.push(`${name}: ${got.join()}`);
  }
  return out;
}

// scripts/web-analytics.mjs
//
// Zadnji generator u lancu (T53): ugradjuje brojac posjeta u gotove stranice u dist/, ukljucujuci
// one koje generatori pisu mimo Vitea. Bez LEKTA_WEB_ANALYTICS_ID ne mijenja nijednu datoteku.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SITE_ORIGIN } from './site-origin.mjs';
import {
  resolveVisitId, visitCounterProblems, visitScript, withVisitCsp, withVisitTag, VISIT_EXCLUDED, VISIT_FILE,
} from './lib/visit-counter.mjs';

/** Cita dist/ u oblik koji `visitCounterProblems` provjerava. */
export function readVisitDist(dist) {
  const pages = fs.readdirSync(dist, { recursive: true })
    .map((p) => String(p).replaceAll('\\', '/'))
    .filter((p) => p.endsWith('.html'))
    .sort()
    .map((p) => [p, fs.readFileSync(path.join(dist, p), 'utf8')]);
  const file = path.join(dist, VISIT_FILE);
  return {
    pages,
    headers: fs.readFileSync(path.join(dist, '_headers'), 'utf8'),
    script: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null,
  };
}

export function applyWebAnalytics({ dist, id, siteOrigin }) {
  if (!id) return { enabled: false, pages: 0 };
  const before = readVisitDist(dist);
  const after = {
    pages: before.pages.map(([name, html]) => [name, VISIT_EXCLUDED.includes(name) ? html : withVisitTag(html, name)]),
    headers: withVisitCsp(before.headers),
    script: visitScript(id, siteOrigin),
  };
  // Provjera PRIJE pisanja: odbijeno ukljucivanje ne ostavlja napola izmijenjen dist/.
  const problems = visitCounterProblems({ id, ...after });
  if (problems.length) throw new Error(problems.join('; '));
  for (const [name, html] of after.pages) fs.writeFileSync(path.join(dist, name), html, 'utf8');
  fs.writeFileSync(path.join(dist, '_headers'), after.headers, 'utf8');
  fs.writeFileSync(path.join(dist, VISIT_FILE), after.script, 'utf8');
  return { enabled: true, pages: after.pages.length - after.pages.filter(([n]) => VISIT_EXCLUDED.includes(n)).length };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  try {
    const r = applyWebAnalytics({ dist, id: resolveVisitId(process.env.LEKTA_WEB_ANALYTICS_ID), siteOrigin: SITE_ORIGIN });
    console.log(r.enabled ? `[web-analytics] brojac ugradjen u ${r.pages} stranica` : '[web-analytics] iskljuceno (nema LEKTA_WEB_ANALYTICS_ID), dist/ nije mijenjan');
  } catch (e) {
    console.error(`[web-analytics] FAIL: ${e?.message ?? e}`);
    process.exitCode = 1;
  }
}

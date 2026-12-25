/**
 * Generator popisa: koliko je citatni stil svakog profila POTKRIJEPLJEN tvrdnjom (T3).
 *
 * ZASTO POSTOJI. `rules.recommendedCitation` nije samo oznaka: preko `citationMeta().mode` bira
 * KOJI citatni motor uopce radi, pa time i koje se provjere boduju. Izmjereno na
 * `fpzg-novinarstvo-bibliografija.docx`, mijenjanjem SAMO tokena:
 *
 *     apa7 (autor-godina)   ocjena 72, 26 bodovanih provjera, 126 bodova u nazivniku
 *     ieee (brojcani)       ocjena 70, 21 bodovana provjera,  100 bodova u nazivniku
 *
 * Od 12. 12. 2026. prema odluci vlasnika provjere vezane uz stil na profilima bez
 * verificirane tvrdnje imaju savjetodavnu ulogu do izricitog odabira korisnika.
 * Javni indeks za tu odluku izvodi se iz istih redaka kao izvještaj o pokrivenosti.
 *
 * Pokreni:  npm run citation-claim-coverage
 * Gard:     tests/citation-claim-coverage.test.ts (drift + ratchet koji smije samo padati)
 */
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { withProvenance } from './lib/provenance.mjs';
import { CITATION_TOKENS } from '../src/citations/citation-meta';
import { mergeDraftSources, type AggregatedDraftFile, type FanoutDraftFile } from '../src/profiles/drafts-merge';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

interface DraftEntry {
  checkId?: string;
  status?: string;
  value?: unknown;
  authority?: string;
  sourceId?: string;
  sourcePage?: string | null;
  quote?: string | null;
}

/**
 * Imenovani stilovi i korijeni po kojima se ime prepoznaje u citatu. `custom` i `none` nisu ovdje:
 * oni po definiciji ne imenuju stil, pa se od njihova citata to ni ne trazi.
 */
const NAMED_STYLE_ROOT: Record<string, string[]> = {
  ieee: ['ieee'],
  // Izvori pisu i hrvatski oblik ("vankuverskim stilom").
  vancouver: ['vancouver', 'vankuver'],
  apa7: ['apa'],
  harvard: ['harvard'],
  'chicago-notes': ['chicago'],
  'chicago-author': ['chicago'],
  mla9: ['mla'],
};

/**
 * profileId -> citation-style tvrdnje iz autorskih draftova (izvor istine).
 *
 * Cita OBA oblika staging datoteka istom gap-fill semantikom kao runtime
 * (`src/profiles/drafts-merge.ts`): agregirani `{ profiles }` je autoritativan, fan-out
 * `{ profileId, entries }` popunjava samo profile bez agregiranog staginga. Do 2026-12-09
 * generator je citao samo agregirani oblik, pa je svaki profil ciji je nacrt u fan-out obliku
 * izlazio kao `none` iako nosi verificiranu citatnu tvrdnju.
 */
function citationClaims(): Record<string, DraftEntry[]> {
  const aggregated: AggregatedDraftFile[] = [];
  const fanout: FanoutDraftFile[] = [];
  const profilesDir = join(root, 'data/profiles');
  for (const unit of readdirSync(profilesDir)) {
    const dir = join(profilesDir, unit, 'drafts');
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      let parsed: { profiles?: unknown; profileId?: unknown; entries?: unknown };
      try {
        parsed = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      } catch {
        continue;
      }
      if (parsed.profiles && typeof parsed.profiles === 'object') {
        aggregated.push(parsed as unknown as AggregatedDraftFile);
      } else if (typeof parsed.profileId === 'string' && Array.isArray(parsed.entries)) {
        fanout.push(parsed as unknown as FanoutDraftFile);
      }
    }
  }
  const out: Record<string, DraftEntry[]> = {};
  for (const [profileId, entries] of Object.entries(mergeDraftSources(aggregated, fanout).profiles)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries as DraftEntry[]) {
      if (entry.checkId !== 'citation-style') continue;
      // Neprovjeren nacrt i povucen zapis nisu tvrdnja, pa ne smiju ni potvrditi ni osporiti token.
      if (entry.status === 'draft' || entry.status === 'retired') continue;
      (out[profileId] ??= []).push(entry);
    }
  }
  return out;
}

const registry = JSON.parse(
  readFileSync(join(root, 'data/profiles/verified-profiles.json'), 'utf8'),
) as Array<{ id: string; rules?: { recommendedCitation?: string } }>;

const claims = citationClaims();
const rows = registry
  .filter((p) => p.rules?.recommendedCitation)
  .map((p) => {
    const entries = claims[p.id] ?? [];
    const status = entries.some((e) => e.status === 'verified')
      ? 'verified'
      : entries.length
        ? 'advisory'
        : 'none';
    const backing = entries.find((e) => e.status === 'verified') ?? entries[0];
    /**
     * Tvrdnja imenuje stil, a njezin vlastiti citat to ime nikad ne izgovara. Nije sitnica: takva
     * tvrdnja je ZAKLJUCAK iz opisa ("citati se pisu u fusnoti" -> chicago-notes), a ne prijepis
     * odredbe. Izmjereno na dan uvodjenja: 33 takve tvrdnje, od cega 14 sa statusom `verified`.
     */
    const unnamed = entries.some((e) => {
      const roots = NAMED_STYLE_ROOT[String(e.value)];
      if (!roots) return false;
      const quote = String(e.quote ?? '').toLowerCase();
      return !roots.some((r) => quote.includes(r));
    });
    return {
      profileId: p.id,
      token: p.rules!.recommendedCitation!,
      claim: status,
      claimedValue: backing?.value ?? null,
      authority: backing?.authority ?? null,
      sourceId: backing?.sourceId ?? null,
      quoteNamesStyle: !unnamed,
    };
  })
  .sort((a, b) => a.profileId.localeCompare(b.profileId));

const counts = rows.reduce<Record<string, number>>((acc, r) => {
  acc[r.claim] = (acc[r.claim] ?? 0) + 1;
  return acc;
}, {});

/** Token koji tvrdnja izricito NE potvrdjuje (vrijednost se razilazi), odvojeno od pukog izostanka. */
const contradicted = rows.filter(
  (r) => r.claimedValue != null && String(r.claimedValue) !== r.token,
);

/**
 * Token kojeg motor NE POZNAJE. Nije kozmetika: `citationMeta` na nepoznat token pada na `custom`,
 * pa profil koji je htio APA autor-godina dobije granu "bez stila" i time izgubi pet bodovanih
 * provjera i 26 bodova nazivnika (izmjereno). Kanonski token za APA je `apa7`, ne `apa`.
 */
const unknownToken = rows.filter((r) => !CITATION_TOKENS.includes(r.token));

/** Profili cija tvrdnja imenuje stil koji njezin citat ne spominje. */
const styleNotInQuote = rows.filter((r) => r.quoteNamesStyle === false);

const artifact = {
  schemaVersion: 1,
  napomena:
    'GENERIRANO (npm run citation-claim-coverage). Ne uredjuj rucno. Mjeri je li citatni token ' +
    'profila potkrijepljen tvrdnjom; NE mijenja bodovanje.',
  counts,
  contradictedCount: contradicted.length,
  unknownTokenCount: unknownToken.length,
  unknownToken,
  styleNotInQuoteCount: styleNotInQuote.length,
  styleNotInQuote,
  byToken: rows.reduce<Record<string, number>>((acc, r) => {
    acc[r.token] = (acc[r.token] ?? 0) + 1;
    return acc;
  }, {}),
  contradicted,
  rows,
};

writeFileSync(
  join(root, 'docs/generated/citation-claim-coverage.json'),
  JSON.stringify(withProvenance(artifact, 'npm run citation-claim-coverage'), null, 2) + '\n',
);
console.log(
  `citation-claim-coverage.json: ${rows.length} profila (` +
    Object.entries(counts)
      .sort()
      .map(([k, v]) => `${k}:${v}`)
      .join(' ') +
    `), proturjecnih ${contradicted.length}, motoru nepoznatih tokena ${unknownToken.length}, stil neimenovan u citatu ${styleNotInQuote.length}`,
);

// U javni dio idu isključivo već javni identifikatori profila. Ni stil, ni status,
// ni dokaz ili izvor iz privatnog registra nisu dio ove projekcije.
const publicIds = new Set<string>(
  JSON.parse(readFileSync(join(root, 'data/profiles/verified-profiles-index.json'), 'utf8'))
    .map((profile: { id: string }) => profile.id),
);
const pending = rows.filter((row) => row.claim !== 'verified').map((row) => row.profileId).sort();
if (pending.length === 0 || pending.some((id) => !publicIds.has(id)) || new Set(pending).size !== pending.length) {
  throw new Error('Nepotpun ili nejavan izbor profila za potvrdu stila citiranja.');
}
writeFileSync(join(root, 'src/citations/choice-index.generated.json'), JSON.stringify(pending, null, 2) + '\n');
console.log(`Broj profila za izričit odabir stila: ${pending.length}`);

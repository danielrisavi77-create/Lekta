import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { existsSync, statSync, createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { stripDevOnly } from './scripts/strip-dev-only.mjs';
import { resolveDevTools } from './scripts/dev-console.mjs';
import { classificationGuard } from './scripts/security/classification-guard.mjs';
import { substituteCspTokens } from './scripts/lib/csp-headers.mjs';
import { rewritePublicSeo } from './scripts/site-origin.mjs';
import { bakedRulesVersion } from './scripts/write-build-info.mjs';
import { awaitedChunkPreloads } from './src/build/awaited-chunks';
import { checkEntryBudgets, type BundleLike } from './src/build/bundle-entry-graph';

// Vite dev i preview posluzuju HTML kao 'text/html' bez charseta i oslanjaju se na
// <meta charset="utf-8"> u dokumentu. Ovaj mali plugin eksplicitno dodaje
// 'charset=utf-8' u HTTP zaglavlje da hrvatski dijakritici (c, c, s, z, d) budu
// ispravni i kad bi neki posrednik ili predmemorija zanemarili meta tag.
function htmlCharsetUtf8() {
  const patch = (server) => {
    server.middlewares.use((_req, res, next) => {
      const orig = res.setHeader.bind(res);
      res.setHeader = (name, value) => {
        if (String(name).toLowerCase() === 'content-type' && value === 'text/html') {
          value = 'text/html; charset=utf-8';
        }
        return orig(name, value);
      };
      next();
    });
  };
  return {
    name: 'lekta-html-charset-utf8',
    apply: 'serve',
    configureServer: patch,
    configurePreviewServer: patch,
  };
}

// Staging site ima vlastiti javni origin. Početne MPA stranice nose SEO meta-podatke
// iz izvornog HTML-a, pa ih build mora uskladiti s generatorima koji već čitaju
// LEKTA_SITE_ORIGIN. Izvorni HTML i dalje nosi lektahr.netlify.app kao zamjenski token;
// od T49 build ga u produkciji zamjenjuje s https://lekta.hr.
function siteOriginHtml(siteOrigin: string) {
  const productionOrigin = 'https://lektahr.netlify.app';
  return {
    name: 'lekta-site-origin-html',
    apply: 'build' as const,
    transformIndexHtml: {
      order: 'pre' as const,
      handler: (html: string) => html.replaceAll(productionOrigin, siteOrigin),
    },
    generateBundle(_options: unknown, bundle: Record<string, { type: string; source?: string | Uint8Array }>) {
      for (const asset of Object.values(bundle)) {
        if (asset.type !== 'asset' || asset.source == null) continue;
        const source = typeof asset.source === 'string' ? asset.source : new TextDecoder().decode(asset.source);
        const replaced = source.replaceAll(productionOrigin, siteOrigin);
        if (replaced !== source) asset.source = replaced;
      }
    },
    writeBundle() {
      // Vite kopira public/ nakon bundlanja, pa sitemapovi i robots.txt ne prolaze kroz
      // generateBundle. Obradi ih ovdje da staging nema javne URL-ove produkcije i da nije
      // indeksiran (rewritePublicSeo u scripts/site-origin.mjs).
      for (const name of ['sitemap.xml', 'sitemap-pages.xml', 'robots.txt']) {
        const file = resolve(__dirname, 'dist', name);
        if (!existsSync(file)) continue;
        const source = readFileSync(file, 'utf8');
        const replaced = rewritePublicSeo(name, source, siteOrigin);
        if (replaced !== source) writeFileSync(file, replaced, 'utf8');
      }
    },
  };
}

/**
 * CSP allowlista: zamijeni tokene u `dist/_headers` KONKRETNIM hostovima (audit SEC-01, SEC-02).
 *
 * Do 2026-08-17 su `connect-src` i `form-action` sadrzavali `https://*.supabase.co`, dakle svaki
 * Supabase projekt na svijetu, uz komentar koji je tvrdio da je neocekivan odljev podataka
 * tehnicki onemogucen. Nije bio: injektiran kod je smio slati podatke na napadacev projekt, a
 * wildcard je to izgledao kao da pokriva.
 *
 * Origin se izvodi iz iste env varijable kojom je konfigurirana i sama aplikacija, pa CSP ne moze
 * odlutati od toga na sto se app zapravo spaja. Bez env varijable pada na produkcijski projekt,
 * jer je za CSP bolje biti prestrog nego dopustiti sve.
 *
 * `public/_headers` Vite kopira nakon bundlanja, pa se obrada radi u `writeBundle`, isto kao za
 * sitemap i robots.txt.
 */
function cspAllowlist() {
  const origin = (url: string): string => {
    try {
      return new URL(url).origin;
    } catch {
      return '';
    }
  };
  const supabase =
    origin(process.env.VITE_LEKTA_SUPABASE_URL ?? '') || 'https://zrrjttizjyfcxmcpgzml.supabase.co';
  // Stripe hostovi su fiksni i stoje doslovno u public/_headers, pa ovdje nema sto zamjenjivati:
  // Payment Element se montira u stranici i ne trazi poddomenu po racunu, za razliku od hosted
  // checkouta naslijedjenog providera koji je do 2026-09-23 trazio vlastiti token. Zamjena zivi u
  // scripts/lib/csp-headers.mjs, isti modul koji verify-deploy-dist i gate-mutations koriste.

  return {
    name: 'lekta-csp-allowlist',
    apply: 'build' as const,
    writeBundle() {
      const file = resolve(__dirname, 'dist', '_headers');
      if (!existsSync(file)) return;
      const source = readFileSync(file, 'utf8');
      const replaced = substituteCspTokens(source, { supabase });
      if (replaced !== source) writeFileSync(file, replaced, 'utf8');
    },
  };
}

// Lekta je klijentska aplikacija; index.html je glavni entry, a verification.html je
// odvojeni interni admin view (verifikacijska konzola, Faza C.3) koji ne dira glavni
// app ni golden put. Sva analiza je lokalna u pregledniku (vidi VISION.md, docs/).
// DEPLOY=1: javni produkcijski build. Izostavlja verification.html (internu konzolu) iz
// grafa, pa ispada i njen import.meta.glob svih source PDF-ova (~163MB). Time javni bundle
// pada na ~3MB i interni alat nije izlozen. Default (bez DEPLOY) ukljucuje sve entryje pa
// `npm run check` i lokalni QA ostaju nepromijenjeni.
// Interni dev alati (setup modal, QA konzola, verification.html entry + ~163MB source PDF-ova)
// su SAFE-BY-DEFAULT iskljuceni iz produkcijskog builda; ukljucuju se samo u dev serveru ili uz
// eksplicitni DEV_CONSOLE=1 (scripts/dev-console.mjs, routes-02). Odluka (devTools) se racuna po
// buildu unutar defineConfig nize i prosljeduje pluginovima.

// REZE dev-only regije iz HTML-a (setup modal, QA konzola) kad build NIJE dev: to su interni
// alati koje javni build ne smije ni sadrzavati (audit P0), ne samo skrivati. Par s __DEV_TOOLS__
// define-om koji iz JS bundlea tree-shakea pripadajuci kod (src/ui/app.ts).
function stripDevOnlyHtml(devTools: boolean) {
  return {
    name: 'lekta-strip-dev-only',
    apply: 'build' as const,
    transformIndexHtml: {
      order: 'pre' as const,
      handler: (html: string) => (devTools ? html : stripDevOnly(html)),
    },
  };
}

// performance-01b (audit): fieldValidation.publicSources (PID + sha256 provenijencija javnih PDF
// uzoraka; ~174 KB raw, ~1300 sha256 hashova visoke entropije) je AUTORSKA provenijencija koju ZIVI
// runtime NIKAD ne cita (grep src/ = samo komentari i tipovi; renderValidationSummary cita sample/
// scope/productDecision/confirmed/observedDeviations, NE publicSources). Strip ga iz PRODUKCIJSKOG
// bundlea (NE iz izvora data/profiles/verified-profiles.json): manji glavni chunk bez gubitka funkcije.
//   apply:'build' -> vitest NE primjenjuje plugin pa dobiva PUN JSON (title-page test cita raw JSON i
//   dalje radi). enforce:'pre' -> transform vidi sirovi JSON prije vite:json. Gate na !devTools: QA/
//   verifikacijski build (DEV_CONSOLE=1) zadrzava punu provenijenciju za internu konzolu.
function stripRuntimeDeadProvenance(devTools: boolean) {
  return {
    name: 'lekta-strip-provenance',
    apply: 'build' as const,
    enforce: 'pre' as const,
    transform(code: string, id: string) {
      if (devTools) return null;
      const path = id.split('?')[0].replace(/\\/g, '/');
      if (path.endsWith('/verified-profiles.json')) {
        const data = JSON.parse(code) as Array<{ fieldValidation?: { publicSources?: unknown } }>;
        for (const p of data) {
          if (p.fieldValidation && 'publicSources' in p.fieldValidation) delete p.fieldValidation.publicSources;
        }
        return { code: JSON.stringify(data), map: null };
      }
      // Citatni specovi (data/tools/citation-specs/verified/*.json) bundlaju se CIJELI preko
      // import.meta.glob, a klijent (src/citations/faculty-styles.ts) cita samo verifiedAt;
      // `verifiedBy` (potpis verifikatora) je mrtva provenijencija u bundleu (odluka vlasnika
      // 2026-08-23: ime ne mora biti javno). Strip iz bundlea, izvor i SEO generator netaknuti.
      // Time `verifiedBy` opet moze biti never-marker (scripts/security/never-markers.mjs),
      // treci sloj zastite drafts evidencea uz reviewedBy i confirmedVia.
      if (/\/data\/tools\/citation-specs\/verified\/[^/]+\.json$/.test(path)) {
        const spec = JSON.parse(code) as Record<string, unknown>;
        if ('verifiedBy' in spec) {
          delete spec.verifiedBy;
          return { code: JSON.stringify(spec), map: null };
        }
      }
      return null;
    },
  };
}

// Host-neovisni guard: svaki produkcijski (ne-dev) build koji bi ipak emitirao internu konzolu
// pada odmah, ne samo u netlify lancu (routes-02). Dopunjuje scripts/verify-deploy-dist.mjs.
function assertSafeBuild(devTools: boolean) {
  return {
    name: 'lekta-assert-safe-build',
    apply: 'build' as const,
    closeBundle() {
      if (devTools) return; // QA build (DEV_CONSOLE=1) smije imati konzolu
      const leaked = resolve(__dirname, 'dist', 'verification.html');
      if (existsSync(leaked)) {
        throw new Error(
          '[assert-safe-build] dist/verification.html je u safe buildu (interna konzola bi procurila). ' +
          'Gradi s DEV_CONSOLE=1 samo za lokalni QA.',
        );
      }
    },
  };
}

// AUD-54 (audit performance): automatski bundle-size guard. Dosad nista nije cuvalo (a) da
// verified-profiles-heavy ostane LAZY (zaseban chunk, ne uvucen u glavni entry) ni (b) da glavni
// index chunk ne naraste tiho preko budzeta. Vite prag 500 kB je samo UPOZORENJE (ne pada build),
// pa je regresija (npr. staticki import teskih profila) prolazila neopazeno. Ovaj plugin PADA
// produkcijski build kad se invarijanta prekrsi, pa je `npm run check` hvata. QA/DEV_CONSOLE build
// ima drukciji graf pa se guard tamo preskace.
/**
 * REGISTRIRAN 2026-08-17 (audit TEST-04). Do tada je ovaj plugin postojao, imao smislenu
 * provjeru i komentar koji tvrdi da "PADA produkcijski build kad se invarijanta prekrsi", ali
 * NIJE bio u `plugins` nizu, pa se nikad nije izvrsio. Bio je gori od nepostojanja: citatelj
 * koda je vjerovao da budzet bundlea netko cuva.
 */
function bundleSizeGuard(devTools: boolean) {
  /**
   * BUDZET JE PODIGNUT NA STVARNU VELICINU 2026-08-17, i to nije odobrenje nego zaustavljanje.
   *
   * Komentar je do danas glasio "glavni entry je ~502 KB danas", uz budzet od 700 KB. Kad je
   * plugin prvi put stvarno registriran (audit TEST-04), izmjereno je 929 KB: entry je narastao
   * ~85% i probio stari budzet za 33%, a nitko to nije vidio jer se guard nikad nije izvrsio.
   *
   * Lazy split JE netaknut (verified-profiles-heavy i templates-heavy su zasebni chunkovi, prva
   * provjera ispod prolazi), dakle nije rijec o urusenom code-splitu nego o postupnom rastu.
   * Smanjivanje entryja je zaseban posao; dok se ne odradi, budzet je postavljen na danasnju
   * mjeru s malom rezervom, da guard barem SPRIJECI DALJNJI rast umjesto da ne radi nista.
   *
   * Ne podizi ovaj broj bez mjerenja i biljeske zasto. Guard koji se podigne svaki put kad
   * zasmeta je isto sto i guard koji nije registriran.
   */
  /**
   * 2026-08-19: `repair-map.json` je prebacen u LIJENI chunk (ensureRepairMapHeavy), pa je budzet
   * vracen na 960 KB i entry je sada UDOBNO ispod njega, ne tik uz granicu.
   *
   * Kratka povijest, da se ne ponovi: dokazni cip u repair panelu trazio je provenijenciju
   * (stranica ili odjeljak sluzbene upute + godina provjere), sto je mapu podiglo 466 -> 621 KB i
   * entry preko granice na 1068 KB. Prvo je budzet privremeno podignut na 1080 KB, ali to je bilo
   * lijecenje simptoma: nijedan podatak iz te mape ne treba prije nego korisnik OTVORI repair
   * panel, dakle iza analize i iza interakcije. Lijeni uvoz je maknuo cijelu mapu iz prvog painta.
   *
   * Guard i dalje ima dvije uloge: cuva da lazy split ne pukne (provjera heavy chunkova iznad) i
   * da entry ne pocne opet rasti. Ne podizi ovaj broj bez mjerenja i biljeske zasto; guard koji se
   * podigne svaki put kad zasmeta je isto sto i guard koji nije registriran.
   */
  /**
   * 2026-08-31: MJERI SE CIJELI STATICKI GRAF ULAZA, ne vise samo vlastiti kod entry chunka.
   *
   * Stara mjera je bila `Buffer.byteLength(indexEntry.code)`. Cim bi DRUGI HTML ulaz staticki
   * uveo isti modul, Rollup bi zajednicki dio hoistao u zajednicki chunk, entry bi se urusio u
   * stub, a guard bi prolazio zauvijek mjereci nista. Mjerenje sada ide kroz `chunk.imports`
   * tranzitivno (src/build/bundle-entry-graph.ts, cista funkcija + tests/bundle-size-guard.test.ts).
   *
   * Izmjereno na wt/temelji, PRIJE ijedne promjene grafa: entry sam 665.976 B (650 KB), cijeli
   * staticki graf 815.148 B (796 KB) kroz 15 chunkova. Guard je dakle vec mjerio 82% stvarnog
   * troska. Budzet je OSTAO 960 KB (rezerva 164 KB); nije podignut i ne smije se podici bez
   * mjerenja i biljeske.
   *
   * Tocni bajtovi driftaju nekoliko stotina B izmedju stabala (hashirana imena i sadrzaj chunkova);
   * na stablu spajanja izmjereno je 815.115 B. Omjer i presuda se time ne mijenjaju, pa ove brojke
   * citaj kao red velicine iz konkretnog mjerenja, ne kao invarijantu.
   *
   * Dinamicki uvozi se namjerno ne broje: lazy chunkovi (analiza, popravak, predlosci) ne ulaze
   * u prvi paint, pa bi njihovo brojanje ponistilo smisao code-splita.
   */
  /**
   * BUDZET PO ULAZU (2026-09-05). Do tada je guard mjerio SAMO `index`; cim `/` postane cisti ulaz za
   * dokument, taj ulaz mjeri ~8 KB i prolazi zauvijek, a analizator (ulaz `rad`) ostaje bez ijedne
   * mjere. Brojke su iz stvarnog builda toga dana, zaokruzene navise kao red velicine:
   *
   *     rad         analizator, app chunk 687 KB raw               -> 960 KB (2026-12-22 spusteno, nize)
   *     index       do reza isti graf kao rad; poslije ~25 KB       -> 960 KB, spusta se u rezu
   *     saznajVise  ui-boot + page.css, 21 KB raw                   -> 128 KB
   *     mojiRadovi  ui-boot + session store + history, 30 KB raw    -> 128 KB
   *
   * mojiRadovi je do istog dana staticki vukao 740 KB hunspell wasm chunka, ne zato sto ga uvozi nego
   * zato sto je rolldown svoje runtime pomocnike smjestio u taj chunk (vidi advancedChunks nize).
   * Budzet od 128 KB je ono sto tu regresiju cini VIDLJIVOM: da je budzet bio 960 KB, prosla bi.
   */
  const ENTRY_BUDGETS: Readonly<Record<string, number>> = {
    // 2026-12-22: rezultat i popravak su lijeni (`src/ui/result-parts.ts`), pa je graf pao s oko 900 na
    // 550 KB. Budzet prati tu mjeru: povratak samo `repair-panel.ts` (77 KB) ovdje mora pasti.
    rad: 580 * 1024,
    // REZ NASLOVNICE (2026-09-05): `/` je cisti ulaz za dokument. Izmjereno na prvom buildu poslije
    // reza: entry 6 KB + ui-boot + hero-depth + IndexedDB store, intake gate lijen. Budzet je
    // namjerno tijesan: povratak analizatora na `/` (uvoz `src/ui/app.ts`) dodaje 687 KB i pada
    // odmah, sto je cijela poanta ulaza koji ne vuce nista.
    index: 160 * 1024,
    saznajVise: 128 * 1024,
    mojiRadovi: 128 * 1024,
  };
  return {
    name: 'lekta-bundle-size-guard',
    apply: 'build' as const,
    generateBundle(_opts: unknown, bundle: BundleLike) {
      if (devTools) return;
      const chunks = Object.values(bundle).filter(
        (o): o is { type: 'chunk'; fileName: string; name: string; isEntry: boolean; code: string } =>
          (o as { type: string }).type === 'chunk',
      );
      // FAZA B3 (2026-08-23, rules-on-demand): invarijanta je OKRENUTA. Do B3 je guard
      // zahtijevao da heavy postoji kao zaseban lazy chunk; sada pravila stizu per-profil
      // sa servera (profile-rules Edge funkcija), lokalni provider je DEV-only
      // (tree-shakean iz produkcijskog builda), pa bulk chunkovi NE SMIJU postojati:
      // njihova pojava znaci da je netko vratio bulk isporuku baze pravila pregledniku.
      for (const [name, pattern] of [
        ['verified-profiles-heavy', /verified-profiles-heavy/],
        ['repair-map', /(^|\/)repair-map-/],
      ] as const) {
        const bulk = chunks.find((c) => pattern.test(c.fileName));
        if (bulk) {
          throw new Error(
            `[bundle-guard] ${name} chunk (${bulk.fileName}) postoji u javnom buildu: bulk baza ` +
            'pravila se od faze B3 NE isporucuje pregledniku (rules-on-demand, profile-rules ' +
            'endpoint). Vjerojatno je lokalni provider usao u produkcijski graf; vidi ' +
            'src/profiles/profile-rules-local.ts i wireProfileRulesProvider u app.ts.',
          );
        }
      }
      // SENTINEL: entry koji se ne moze naci znaci da guard mjeri NISTA. Do 2026-08-31 se
      // `if (indexEntry)` tiho preskakao, pa bi preimenovan ili maknut ulaz ugasio provjeru bez
      // ijednog traga. Nula izmjerenih chunkova je pad, ne cist prolaz (isti obrazac kao
      // klasifikacijski guard).
      const problems = checkEntryBudgets(bundle, ENTRY_BUDGETS);
      if (problems.length > 0) {
        throw new Error(
          '[bundle-guard] ' + problems.map((p) => p.detail).join(' | ') + '. ' +
          'Nedostajuci ulaz: provjeri rollupOptions.input (guard bez entryja bi prolazio vakuumski). ' +
          'Preko budzeta: nesto tesko je uslo u pocetni graf (heavy profili, wasm, nova velika ovisnost); ' +
          'code-splitaj (dinamicki uvoz) ili svjesno podigni budzet uz mjerenje i biljesku.',
        );
      }
    },
  };
}

// Preload fontova iznad folda: font-display:swap + kasno otkrivanje (tek nakon parsiranja CSS-a)
// daju vidljiv FOUT bljesak na serifnim naslovima. Preload ih pokrece vec pri parsiranju HTML-a,
// paralelno s JS-om; ukupni transfer se NE povecava (iste datoteke se ionako skidaju). Imena su
// hashirana pri buildu pa linkove moze ubaciti samo build (transformIndexHtml + sken bundlea).
// crossorigin je OBAVEZAN i za same-origin (font fetch je uvijek CORS anonymous; bez atributa
// preglednik preload ne bi uparivao s @font-face zahtjevom pa bi datoteku skinuo DVAPUT).
// POPIS JE PO STRANICI, NE PO BUNDLEU. Do 2026-09-05 je plugin skenirao CIJELI bundle i ubacivao
// isti popis u svaku stranicu, pa je cisti ulaz `/` preloadao podatkovni mono koji na njemu nema
// nijednu metu, i to PRIJE fontova koje stvarno crta. Zato se cita koje `.woff2` referenciraju
// CSS listovi TE stranice.
//
// Z7 opcija a (odluka vlasnika 2026-09-26) je obitelji sveo na dvije i sve rute nose iste, pa je
// podjela po stranici sada bez ucinka. Ostaje svejedno: kad se popis mijenja, mijenja se ovdje i
// na jednom mjestu, a sentinel ispod i dalje pada ako se imena razidju s datotekama koje
// `src/assets/fonts/fonts.css` deklarira.
// PRELOAD NOSE SAMO DVA REZA (Z31): uspravni Instrument Serif 400 i Geist Mono (varijabilni rez je
// ujedno i rez 400), oba iz podskupa LATIN. Kurziv i latin-ext se skidaju tek kad ih tekst trazi:
// preload bi ih povukao i na stranicu koja ih ne crta, a svaki preload se natjece s LCP-om.
// Gard: tests/entry-fonts.test.ts.
function fontPreload() {
  const WANTED = [
    /instrument-serif-latin-400-normal/,
    /geist-mono-latin-wght-normal/,
  ];
  type Asset = { source?: string | Uint8Array };
  return {
    name: 'lekta-font-preload',
    apply: 'build' as const,
    transformIndexHtml: {
      order: 'post' as const,
      handler(html: string, ctx: { bundle?: Record<string, Asset>; filename?: string }) {
        if (!ctx.bundle) return html;
        const cssHrefs = Array.from(html.matchAll(/href="\/([^"]+\.css)"/g), (m) => m[1]);
        const vezani = new Set<string>();
        for (const href of cssHrefs) {
          const izvor = ctx.bundle[href]?.source;
          const tekst = typeof izvor === 'string' ? izvor : izvor ? Buffer.from(izvor).toString('utf8') : '';
          for (const m of tekst.matchAll(/url\(\s*["']?\/?([^"')]+\.woff2)/g)) vezani.add(m[1].replace(/^\//, ''));
        }
        const odabrani = [...vezani].filter((f) => WANTED.some((r) => r.test(f))).sort();
        // SENTINEL: stranica koja ucitava CSS a nije nasla nijedan font znaci da je citanje
        // bundlea puklo (promijenjen oblik `source`, druga staza), ne da fontova nema. Tihi
        // preskok bi vratio FOUT na naslovima i nitko ga ne bi primijetio do vizualnog pregleda.
        if (cssHrefs.length > 0 && odabrani.length === 0) {
          throw new Error(`[lekta-font-preload] ${ctx.filename ?? 'stranica'} ucitava ${cssHrefs.length} CSS lista a nijedan font nije prepoznat`);
        }
        const links = odabrani
          .map((f) => `<link rel="preload" as="font" type="font/woff2" crossorigin href="/${f}">`)
          .join('');
        return links ? html.replace('</title>', '</title>' + links) : html;
      },
    },
  };
}

// Podaci koje pocetni graf CEKA na vrhu modula (`await import(...)` u profile-registry, profile-claim i
// profile-runtime-maps). Vite ih ne vidi kao staticke, pa ih preglednik otkrije tek kad skine i pokrene
// cijeli `rad`: jos jedan krug mreze prije nego je gumb upotrebljiv. Preload ih trazi odmah, bez ijednog
// dodatnog bajta. Racun i sentinel: src/build/awaited-chunks.ts, tests/awaited-chunks.test.ts.
function awaitedPreload() {
  return {
    name: 'lekta-awaited-preload',
    apply: 'build' as const,
    transformIndexHtml: {
      order: 'post' as const,
      handler(html: string, ctx: { bundle?: BundleLike; chunk?: { fileName: string } }) {
        if (!ctx.bundle || !ctx.chunk) return html;
        const links = awaitedChunkPreloads(ctx.bundle, ctx.chunk.fileName)
          .map((f) => `<link rel="modulepreload" crossorigin href="/${f}">`).join('');
        return links ? html.replace('</head>', links + '</head>') : html;
      },
    },
  };
}

// Citatni alati po fakultetu (/alati/citati/**, /alati/brojac-kartica.html) NISU Vite ulazi
// nego build-time IZLAZ generatora u dist/ (SEO: ~178 pred-renderanih stranica, ne stavljaju
// se kao ulazi da ne zatrpaju dev graf). Posljedica je da ih `npm run dev` sam po sebi ne
// prikazuje. Ovaj plugin to popravlja: pri startu dev/preview servera pokrene generator,
// servira njegov izlaz iz dist/ i regenerira ga (uz full-reload) kad promijenis verificiran
// spec ili motor. LEKTA_SITE_ORIGIN='' u dev-u daje root-relativne linkove (ostaju na localhostu).
function citationTools() {
  const genOut = () => {
    try {
      execFileSync(process.execPath, ['scripts/generate-citation-tools.mjs'], {
        cwd: __dirname,
        stdio: 'inherit',
        env: { ...process.env, LEKTA_SITE_ORIGIN: process.env.LEKTA_SITE_ORIGIN || '' },
      });
    } catch (e) {
      console.error('[citati-dev] generator nije uspio:', (e && e.message) || e);
    }
  };
  const serveGenerated = (req, res, next) => {
    const url = String(req.url || '').split('?')[0];
    const hit = url.startsWith('/alati/citati/') || url === '/alati/brojac-kartica.html' || url === '/alati/sitemap-alati.xml';
    if (hit) {
      let rel = url.replace(/^\/+/, '');
      if (url.endsWith('/')) rel += 'index.html';
      const file = resolve(__dirname, 'dist', rel);
      if (existsSync(file) && statSync(file).isFile()) {
        res.setHeader('Content-Type', url.endsWith('.xml') ? 'application/xml; charset=utf-8' : 'text/html; charset=utf-8');
        createReadStream(file).pipe(res);
        return;
      }
    }
    next();
  };
  const WATCH = /(citation-specs[\\/]verified|generate-citation-tools\.mjs|src[\\/]citations[\\/]|src[\\/]tools[\\/]citation\.ts|zagreb-catalog\.json|verified-profiles\.json)/;
  let timer;
  return {
    name: 'lekta-citation-tools',
    apply: 'serve' as const,
    configureServer(server) {
      genOut();
      server.middlewares.use(serveGenerated);
      server.watcher.add([
        resolve(__dirname, 'data/tools/citation-specs/verified'),
        resolve(__dirname, 'scripts/generate-citation-tools.mjs'),
      ]);
      server.watcher.on('all', (_e, file) => {
        if (file && WATCH.test(String(file))) {
          clearTimeout(timer);
          timer = setTimeout(() => {
            genOut();
            server.ws.send({ type: 'full-reload' });
          }, 200);
        }
      });
    },
    configurePreviewServer(server) {
      genOut();
      server.middlewares.use(serveGenerated);
    },
  };
}

// Dvije nezgode pri bundlanju hunspell-asm (WASM Hunspell za hrvatski pravopis) za preglednik:
//   (1) emscripten runtime uvoz. dist/esm/loadModule.js radi `import * as runtime from './lib/node/hunspell'`
//       pa getModuleLoader POZIVA `runtimeModule(...)` kao funkciju. Emscripten glue je UMD/CJS
//       (`module.exports = Module`), pa `import * as` daje nepozivljiv namespace -> "t is not a function".
//       (Node probe radi jer Node uzima CJS `main`; Vite bundla ESM `module`.) Prebaci na DEFAULT import
//       (default CJS = sam Module factory, pozivljiv) i na browser varijantu (Node varijanta referira
//       __filename; wasm je inline/SINGLE_FILE pa locateFile ne treba). Vite `browser` polje ovu
//       pod-putanju ionako ne remapira.
//   (2) nanoid. hunspell-asm i emscripten-wasm-loader uvoze nanoid kao `import * as nanoid` pa ga zovu
//       `nanoid(45)`. Namespace objekt nije pozivljiv, a resolucija je dvoznacna (nested nanoid@2 CJS vs
//       hoistani nanoid@3 ESM bez default exporta). nanoid ovdje sluzi ISKLJUCIVO za jedinstveno ime
//       privremene datoteke u WASM in-memory FS-u, pa ga u potpunosti INLINEAMO trivijalnim generatorom.
// Isti fix u dev i build (bez `apply`); par s optimizeDeps.exclude da esbuild pre-bundle ne zaobide ovo.
function fixHunspellNanoid() {
  const INLINE = "const nanoid=(n=21)=>{let s='';const a='useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict';for(let i=0;i<n;i++)s+=a[Math.random()*64|0];return s};";
  return {
    name: 'lekta-fix-hunspell-nanoid',
    enforce: 'pre' as const,
    transform(code: string, id: string) {
      if (!/\/(hunspell-asm|emscripten-wasm-loader)\//.test(id.replace(/\\/g, '/'))) return null;
      // Jeftini bail: veliki emscripten glue (~740 KB) nema nijedan marker; ne skeniraj ga uzalud.
      if (!code.includes('nanoid') && !code.includes('lib/node/hunspell')) return null;
      let out = code;
      // namespace import runtime -> default import + browser varijanta (pozivljivi Module factory)
      out = out.replace(/import \* as (\w+) from (['"])\.\/lib\/node\/hunspell\2/, 'import $1 from $2./lib/browser/hunspell$2');
      // preostale reference na node varijantu (belt-and-suspenders) -> browser
      if (out.includes('./lib/node/hunspell')) out = out.replace(/\.\/lib\/node\/hunspell/g, './lib/browser/hunspell');
      if (/import (?:\* as )?nanoid from ['"]nanoid['"];?/.test(out)) out = out.replace(/import (?:\* as )?nanoid from ['"]nanoid['"];?/, INLINE);
      return out === code ? null : { code: out, map: null };
    },
  };
}

export default defineConfig(({ command }) => {
  const devTools = resolveDevTools(command, process.env);
  const siteOrigin = (process.env.LEKTA_SITE_ORIGIN || 'https://lekta.hr').replace(/\/+$/, '');
  const input: Record<string, string> = {
    index: resolve(__dirname, 'index.html'),
    rad: resolve(__dirname, 'rad', 'index.html'),
    saznajVise: resolve(__dirname, 'saznaj-vise', 'index.html'),
    mojiRadovi: resolve(__dirname, 'moji-radovi', 'index.html'),
    usporedba: resolve(__dirname, 'landing_usporedba.html'),
    benchmark: resolve(__dirname, 'landing_benchmark.html'),
    citatiLiteratura: resolve(__dirname, 'citati-i-literatura.html'),
    alati: resolve(__dirname, 'alati.html'),
    citat: resolve(__dirname, 'citat.html'),
    kartice: resolve(__dirname, 'kartice.html'),
    naslovnica: resolve(__dirname, 'naslovnica.html'),
    literatura: resolve(__dirname, 'literatura.html'),
    izjava: resolve(__dirname, 'izjava.html'),
    admin: resolve(__dirname, 'admin.html'),
  };
  // Interna verifikacijska konzola ulazi u build SAMO kad su dev alati ukljuceni (QA opt-in).
  // admin.html (Lekta Control Center) NIJE u ovoj grani: za razliku od verification.html (razvojni
  // QA alat protiv lokalnih izvornih PDF-ova), Control Center mora citati zivu produkcijsku
  // Supabase bazu da bi uopce imao smisla, pa ide bezuvjetno uz ostalih 10 stranica. Prava
  // sigurnosna granica je posve poslužiteljska (JWT + admin_users, admin-stats/index.ts) - skrivanje
  // iza devTools flaga ovdje ne bi bilo prava sigurnost, samo nezgoda. noindex meta u admin.html
  // sprjecava indeksiranje/sitemap unatoc tome sto je stranica u buildu.
  // demo.html (noindex, bez ijedne poveznice prema njemu) je razvojna scena s istim pravilom: na dev
  // posluzitelju i u testovima radi iz korijena repoa, a javni build je ne nosi.
  if (devTools) {
    input.verification = resolve(__dirname, 'verification.html');
    input.demo = resolve(__dirname, 'demo.html');
  }
  return {
    plugins: [htmlCharsetUtf8(), siteOriginHtml(siteOrigin), citationTools(), fixHunspellNanoid(), stripRuntimeDeadProvenance(devTools), stripDevOnlyHtml(devTools), fontPreload(), awaitedPreload(), cspAllowlist(), classificationGuard(devTools, __dirname), bundleSizeGuard(devTools), assertSafeBuild(devTools)],
    // Verzija skupa pravila s kojom build nastaje; klijent je usporedjuje s odgovorom posluzitelja. Dev je
    // ne nosi: lokalno stablo smije biti ispred udaljenog backenda.
    define: { __DEV_TOOLS__: JSON.stringify(devTools), __LEKTA_RULES_VERSION__: JSON.stringify(command === 'build' ? bakedRulesVersion() : '') },
    // hunspell-asm se ne pre-bundla u dev-u da fixHunspellNanoid transform (Vite plugin) stigne do
    // njega; inace bi ga esbuild optimizer pre-bundlao mimo plugina i nanoid poziv bi pao u dev-u.
    optimizeDeps: { exclude: ['hunspell-asm'] },
    // Dev watcher po defaultu gleda sve osim node_modules/.git. U repou zive git worktreei
    // (.claude/worktrees/*/) s vlastitim izgradenim dist/ stablima (tisuce citatnih HTML-ova);
    // watchanje svega toga iscrpi file handleove na Windowsu i rusi `npm run dev` (EMFILE).
    // Iskljuci .claude i vlastiti dist iz watchera; serviranje dist/ (citationTools) ne ovisi
    // o watcheru, a njegov targetirani watcher.add za citation-spec ostaje nepromijenjen.
    server: {
      watch: { ignored: ['**/.claude/**', '**/dist/**'] },
      /**
       * UX suite (`playwright.config.ts`) se vrti nad DEV posluziteljem, pa se moduli analize
       * transformiraju tek na prvi zahtjev. Prvi testovi koji pokrenu analizu placaju taj hladan
       * trosak, i to usporedno s ostalim radnicima; mjereno lokalno sa 4 radnika, 4 od 12 prolaza
       * `repair-panel` speca preslo je 90 s cekanja na `#resultView`, dok je isti test izoliran
       * gotov u ~9 s. Nije bio ni pad analize ni reload stranice: nijedne navigacije, nijedne
       * greske u konzoli, samo transform koji jos traje.
       *
       * `warmup` transformira ove datoteke i njihov graf uvoza pri dizanju posluzitelja, dakle
       * JEDNOM i serijski, umjesto usporedno pod mjeracem vremena. Korisno je i u svakodnevnom
       * radu: prva analiza nakon `npm run dev` krece bez cekanja.
       */
      warmup: {
        clientFiles: ['./src/routes/workspace/main.ts', './src/analysis/analyze-docx.worker.ts', './src/analysis/analyze-docx-client.ts'],
      },
    },
    // NAPOMENA (audit performance-05, ODBIJENO nakon mjerenja): `json.stringify:true` bi veliki JSON
    // emitirao kao `JSON.parse('...')` (brzi V8 parse), ALI Vite ASCII-escapea sav ne-ASCII u \uXXXX.
    // Ovaj korpus je gusto hrvatski (c, c, z, s, d): mjereno 20.402 \u escapea, glavni chunk naraste
    // 2,48 -> 4,32 MB raw i 369 -> 473 KB gzip (+28% na zici). Parse-dobitak ne pokriva veci download na
    // mobitelu. Pravi lijek je performance-01/02 (maknuti podatke iz runtime grafa), ne stringify.
    build: {
      target: 'es2022',
      // Font nikad ne ide u CSS kao data: URI: list koji ga nosi blokira prvo crtanje, CSP ga ne
      // dopusta, a pravne stranice i 404 trebaju datoteku. Mali hrvatski rezovi su ispod Viteova praga.
      assetsInlineLimit: (datoteka: string) => (datoteka.endsWith('.woff2') ? false : undefined),
      rollupOptions: {
        input,
        output: {
          /**
           * HUNSPELL U VLASTITOM CHUNKU (2026-09-05). Izmjereno: rolldown je svoje runtime pomocnike
           * (`__export`/`__toESM`, izvezeni kao `t`) smjestio u chunk hunspell-asmova `dist/esm/index.js`
           * (740 KB raw, 290 KB gzip). Svaki modul koji treba taj pomocnik, a `auth/session.ts` i
           * `report/repair-history.ts` ga trebaju iako u izvoru nemaju NIJEDAN uvoz, staticki je vukao
           * cijeli wasm: `/moji-radovi/` i `admin.html` preloadali su 290 KB koje nikad ne izvrse.
           * Grupa s visokim prioritetom drzi hunspell odvojeno, pa pomocnici zavrse u malom chunku.
           * Dokaz je budzet ulaza `mojiRadovi` (128 KB) u bundleSizeGuard, koji bez ove grupe pada.
           */
          advancedChunks: {
            groups: [{ name: 'hunspell', test: /hunspell-asm/, priority: 100 }],
          },
        },
      },
    },
  };
});

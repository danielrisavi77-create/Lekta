// Javne stranice s pravilima za jedinice izvan Hrvatske: jedna po fakultetu, s odjeljkom za svaku vrstu
// rada i poveznicom na izvorni dokument. Dokument se ne prenosi (odluka 2026-12-27), pa je stranica
// citljiv prikaz pravila, a mjerodavan ostaje izvor. Sadrzaj je iskljucivo iz profila.
export const COUNTRY_SLUGS = {
  BA: 'bosna-i-hercegovina',
  RS: 'srbija',
  ME: 'crna-gora',
  SI: 'slovenija',
  MK: 'sjeverna-makedonija',
  IN: 'indija',
  JP: 'japan',
  PT: 'portugal',
  DE: 'njemacka',
  AT: 'austrija',
  CH: 'svicarska',
  HU: 'madarska',
  FR: 'francuska',
  ES: 'spanjolska',
  IT: 'italija',
};

const worldUnitPath = (country, unitId) => `/fakulteti/${COUNTRY_SLUGS[country]}/${unitId}/`;

const cm = (n) => String(n).replace('.', ',');
/** Kratak zapis koji stane u tablicu na mobitelu. */
const margins = (v) => (!v ? null : new Set([v.top, v.right, v.bottom, v.left]).size === 1
  ? `${cm(v.top)} cm sa svih strana`
  : `gore ${cm(v.top)}, desno ${cm(v.right)}, dolje ${cm(v.bottom)}, lijevo ${cm(v.left)} cm`.replace(/(\d), (?=[dl])/g, '$1 · '));

const RULES = [
  { key: 'font', checkKey: 'checkFont', dimension: 'font' },
  { key: 'size', checkKey: 'checkSize', dimension: 'font-size' },
  { key: 'spacing', checkKey: 'checkSpacing', dimension: 'line-spacing' },
  { key: 'margins', checkKey: 'checkMargins', dimension: 'margins' },
];

/** Pravila jednog profila; `advisory` su ona koja izvor navodi samo kao preporuku. */
export function worldRuleRows(profile, advisoryDimensions, fieldSpecs) {
  return RULES.flatMap(({ key, checkKey, dimension }) => {
    const spec = fieldSpecs.find((s) => s.key === key);
    const value = profile.rules?.[checkKey] === true ? (key === 'margins' ? margins : spec.format)(profile.rules[key]) : null;
    return value == null ? [] : [{ label: spec.label, value, advisory: advisoryDimensions.includes(dimension) }];
  });
}

/** Stranica jednog fakulteta, ili null kad nema nijednog pravila. */
export function buildWorldUnitPage({ inst, unit, profiles, advisory, fieldSpecs, workTypes, order, origin, escapeHtml, sourceLinkHtml, entryHref, pageShell }) {
  const relPath = worldUnitPath(inst.country, unit.id);
  const sections = order.flatMap((workType) => profiles.filter((p) => p.workTypes.includes(workType)).map((profile) => ({
    workType, profile, rows: worldRuleRows(profile, advisory[profile.id] ?? [], fieldSpecs),
  }))).filter((s) => s.rows.length);
  if (!sections.length) return null;

  const full = unit.name === inst.name ? inst.name : `${unit.name}, ${inst.name}`;
  const title = `Pravila za pisanje rada: ${full} | Lekta`;
  const labels = sections.map((s) => workTypes[s.workType].label).join(', ');
  const description = `Font, veličina slova, prored i margine: ${full} (${inst.countryName}). Vrste rada: ${labels}. S poveznicom na službeni dokument.`;
  const canonical = `${origin}${relPath}`;
  const countryHref = `/fakulteti/${COUNTRY_SLUGS[inst.country]}/`;
  const crumbs = [
    { name: 'Fakulteti', href: '/fakulteti/' },
    { name: inst.countryName, href: countryHref },
    { name: inst.name, href: `${countryHref}#${inst.id}` },
  ];
  const sectionHtml = ({ workType, profile, rows }) => `
<section id="${workTypes[workType].slug}">
<h2>${escapeHtml(workTypes[workType].labelCap)}</h2>
<table class="by-program"><thead><tr><th>Pravilo</th><th>Vrijednost</th><th>Vrsta</th></tr></thead><tbody>
${rows.map((r) => `<tr><td>${escapeHtml(r.label)}</td><td>${escapeHtml(r.value)}</td><td>${r.advisory ? 'Preporuka' : 'Obvezno'}</td></tr>`).join('\n')}
</tbody></table>
<p>Službeni dokument:</p>
<ul class="source-list">${profile.sources.map((s) => `<li>${sourceLinkHtml(s)}</li>`).join('')}</ul>
<p><a href="${escapeHtml(entryHref(unit.id, workType))}">Provjeri ${escapeHtml(workTypes[workType].label)}</a></p>
</section>`;
  const checkedAt = sections.map((s) => s.profile.verifiedAt).filter(Boolean).sort().at(-1);
  const bodyHtml = `
<p class="lekta-kicker">${crumbs.map((c) => `<a href="${escapeHtml(c.href)}">${escapeHtml(c.name)}</a>`).join('<span class="sep">/</span>')}</p>
<h1>${escapeHtml(unit.name)}</h1>
<p class="lekta-lead">Pravila za oblikovanje rada iz službenih dokumenata ustanove. Lekta ih provjerava u tvom dokumentu, u pregledniku.</p>
${sections.map(sectionHtml).join('')}
<div class="lekta-disclaimer">
  Pravila su iz službenog dokumenta pročitali program i umjetna inteligencija${checkedAt ? ` (${checkedAt.split('-').reverse().map(Number).join('. ')}.)` : ''}. Ako se dokument i ova stranica razlikuju, vrijedi dokument i uputa mentora.
</div>
<div class="lekta-links"><a href="${countryHref}">Svi fakulteti: ${escapeHtml(inst.countryName)}</a> <a href="/">Naslovna</a></div>`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [...crumbs, { name: unit.name, href: relPath }].map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: `${origin}${c.href}` })),
  };
  return {
    path: relPath, canonical, verifiedAt: checkedAt,
    workTypes: new Map(sections.map((s) => [s.workType, { path: `${relPath}#${workTypes[s.workType].slug}`, label: workTypes[s.workType].labelCap }])),
    html: pageShell({ title, description, canonical, bodyHtml, jsonLd, extraScripts: ['/fakulteti-analytics.js'], ctaHref: entryHref(unit.id, sections[0].workType) }),
  };
}

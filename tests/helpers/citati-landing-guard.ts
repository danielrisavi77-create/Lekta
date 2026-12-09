// Gard za citati-i-literatura.html (revizija C-04 do C-08). Vraca popis problema; prazan je cisto.
const EM_EN = new RegExp('[' + String.fromCharCode(0x2013, 0x2014) + ']');
const URL_OK = /^\/\?utm_source=alat_citati_literatura&utm_medium=organic&utm_campaign=free_tool#top$/;

export function citatiLandingProblems(html: string): string[] {
  const p: string[] = [];
  const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
  const main = html.match(/<main[\s\S]*?<\/main>/)?.[0] ?? '';
  if (style.length < 500 || main.length < 500) return ['sentinel: nema stila ili maina'];

  const ctas = [...main.matchAll(/<a\b[^>]*data-analyzer-cta[^>]*>/g)].map((m) => m[0]);
  if (ctas.length !== 2) p.push('C-04: ocekivana tocno 2 CTA-a, ima ' + ctas.length);
  for (const [i, a] of ctas.entries()) {
    if (!URL_OK.test(a.match(/href="([^"]+)"/)?.[1] ?? '')) p.push('C-04: CTA ' + (i + 1) + ' nema /#top s utm oznakom');
    if (!/class="btn btn-primary"/.test(a)) p.push('C-08: CTA ' + (i + 1) + ' nije btn btn-primary');
  }
  if (/href="\/"/.test(main)) p.push('C-04: gola "/" poveznica');
  if (/Povuci \.docx|Učitaj \.docx i|type="file"|dropzone/i.test(main)) p.push('C-04: obecanje dropzonea');

  const claims: [string, RegExp][] = [
    ['red velicine', /Red veličine/], ['jeftinije', /jeftinije od ljudskog/], ['100+', /100\+/],
    ['cest razlog', /Čest razlog/], ['lektura', /lektura obično/], ['soft-launch', /soft-launch/i],
    ['teaser', /teaser/i], ['uskoro', /uskoro/i], ['EUR', /\bEUR\b/], ['iznos', /\d+,\d{2}\s*(€|EUR)/],
    ['fee-row', /class="fee-row"/],
  ];
  for (const [n, re] of claims) if (re.test(main)) p.push('C-05: ' + n);
  if (!main.includes('href="/saznaj-vise/#cjenik"')) p.push('C-05: nema poveznice na cjenik');
  if (!main.includes('Besplatno tijekom bete')) p.push('C-05: nema naziva statusa');
  const d = main.match(/<p class="disclaimer">([\s\S]*?)<\/p>/)?.[1] ?? '';
  if (!d) p.push('C-05: nema disclaimera');
  if (/imenovanje|drugim pristupima/.test(d)) p.push('C-05: disclaimer tvrdi usporedbu');

  if (main.includes('class="folio"') || /\.folio/.test(style)) p.push('C-06: folio');
  if (/\.paper:before/.test(style)) p.push('C-06: .paper:before');
  if (!/<div class="hero-back"><a class="backlink"[^>]*>[^<]*<\/a><\/div>\s*<div class="paper">/.test(main)) p.push('C-06: backlink nije iznad kartice');
  if (!/main\[data-premium-surface\] \.hero::after\{display:none\}/.test(style)) p.push('C-06: dijagonalni ukras');
  if (!/\.backlink\{[^}]*min-height:44px/.test(style)) p.push('C-06: meta backlinka < 44px');

  if (/border-left/.test(style)) p.push('C-07: border-left');
  for (const m of style.matchAll(/border-radius:\s*(\d+)px/g)) if (Number(m[1]) > 2) p.push('C-07: radius ' + m[1] + 'px');
  if ((main.match(/class="pillars"/g) ?? []).length !== 1) p.push('C-07: vise mreza kartica');
  if ((main.match(/<article class="pillar">/g) ?? []).length !== 3) p.push('C-07: broj kartica');
  if (!/<ol class="steps card">(?:[\s\S]*<li>){3}[\s\S]*<\/ol>/.test(main)) p.push('C-07: nema numeriranog popisa');

  const faq = main.indexOf('class="section faq-section"');
  const cta = main.indexOf('<div class="cta">');
  if (faq < 0 || cta < faq) p.push('C-08: FAQ nije prije zavrsnog CTA-a');
  if (cta >= 0 && main.indexOf('</details>', cta) !== -1) p.push('C-08: FAQ iza CTA-a');
  if (EM_EN.test(html)) p.push('kanon: em ili en crtica');
  return p;
}

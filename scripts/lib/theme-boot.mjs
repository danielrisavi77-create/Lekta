// Prekidac teme za samostalne staticke stranice (pravne, pokrivenost, 404).
//
// Skripta se CITA iz index.html, ne prepisuje: CSP u public/_headers dopusta inline skriptu samo po
// sha256 hashu te jedne skripte (tests/csp-hash.test.ts), pa bi svaki razmak razlike znacio da je
// preglednik odbije i tema se opet ne pamti.
import fs from 'node:fs';
import path from 'node:path';

/** Tocan sadrzaj jedine inline skripte iz danog HTML-a glavne stranice. */
export function themeBootFrom(html) {
  const skripte = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  if (skripte.length !== 1 || !skripte[0].includes("localStorage.getItem('lekta.theme')")) {
    throw new Error('[theme-boot] index.html mora imati tocno jednu inline skriptu, prekidac teme.');
  }
  return skripte[0];
}

/** Gotova oznaka <script> za <head>; mora stajati prije <style> da stranica ne bljesne. */
export function themeBootTag(root) {
  return `<script>${themeBootFrom(fs.readFileSync(path.join(root, 'index.html'), 'utf8'))}</script>`;
}

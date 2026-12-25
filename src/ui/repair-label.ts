// Prikaz oznake popravka. `label` u data/profiles/repair-map.json dolazi iz draftova profila i
// pisan je dijelom bez kvacica, a negdje nosi internu biljesku. Ovdje se mijenja SAMO tekst koji
// student vidi; podaci ostaju netaknuti, a identitet stavke je i dalje `ruleId`.

/** Oznake s internom biljeskom: zamjenjuje se cijeli niz, ostaje sto studentu treba. */
const CIJELE = new Map<string, string>([
  ['Font (preporuka, vidi napomenu o tenziji)', 'Font (preporuka)'],
  ['Font (samo primjer, fiksna je potpora hrvatskih znakova)', 'Font (samo primjer)'],
  ['Format papira A4 (polozeni/landscape - provjera je orijentacijski neutralna)', 'Format papira A4 (položeni)'],
  ['Velicina slova (tijelo, 14pt - odstupa od opce FFRI vrijednosti)', 'Veličina slova (tijelo, 14 pt)'],
]);

/** Rijeci bez kvacica; dodatak uz naziv (vrijednost, dio rada) ostaje kakav jest. */
const RIJECI = new Map<string, string>([
  ['Velicina', 'Veličina'],
  ['predlozak', 'predložak'],
  ['asimetricna', 'asimetrična'],
]);

export function repairDisplayLabel(label: string): string {
  return CIJELE.get(label) ?? label.replace(/\p{L}+/gu, (rijec) => RIJECI.get(rijec) ?? rijec);
}

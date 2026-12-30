// Published guidance, not a binding or scored faculty regulation.
export const bakGuide = {
  title: 'Baltazar Zaprešić · Seminarska kuharica',
  url: 'https://www.bak.hr/wp-content/uploads/2023/07/Antal-Balog-Seminarska-kuharica.pdf',
  note: 'Savjetodavni profil za seminarski rad. A. Balog u poglavlju 8 na str. 40 navodi čitljiv font poput Times New Romana, 11 ili 12 pt, prored 1,5 ili 2, margine 2,5 cm i lijevo poravnanje. Prednost imaju upute kolegija i mentora. Ove preporuke ne nose bodove.',
};

type Section = { margins?: Record<string, number | null> | null };
export function bakObservations(size: unknown, spacing: unknown, sections: Section[]) {
  const values = sections.flatMap(s => ['top','right','bottom','left'].map(k => s.margins?.[k]));
  const measured = values.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  const margins = measured.some(x => Math.abs(x - 2.5) > 0.01)
    ? 'barem jedan rub odstupa od 2,5 cm'
    : measured.length && measured.length === values.length ? 'svi rubovi su 2,5 cm' : 'nisu očitani svi rubovi';
  const describe = (x: unknown, choices: number[]) => {
    const n = Number(x);
    if (!Number.isFinite(n) || n <= 0) return 'nije očitano';
    return n.toLocaleString('hr-HR') + (choices.some(v => Math.abs(v - n) < 0.01) ? '' : ' (izvan preporuke)');
  };
  return `Dominantna veličina u pt — ${describe(size, [11,12])}. Prored — ${describe(spacing, [1.5,2])}. Margine — ${margins}. ${bakGuide.note}`;
}

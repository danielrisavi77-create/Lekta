import zemlje from './zemlje.json' with { type: 'json' };

/** Zaglavlje jezika za zemlju: bez njega dvojezicni posluzitelj vrati englesku inacicu, u kojoj pravila cesto nema. */
export const jezikZemlje = (kod) => {
  const jezici = zemlje.find((z) => z.kod === String(kod).toUpperCase())?.jezici ?? [];
  return [...new Set([...jezici, 'en'])].map((j, i) => (i ? `${j};q=${Math.max(0.9 - 0.2 * i, 0.1).toFixed(1)}` : j)).join(',');
};

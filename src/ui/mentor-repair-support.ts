/**
 * Javne granice prijedloga za popravak. Mjerodavni poslužiteljski skup ostaje
 * u param-authority. Test uspoređuje fontove i granice s njegovim stvarnim odgovorom.
 * U klijentski paket ne uvoziti privatne parametre pojedinih profila.
 */
export const MENTOR_REPAIR_FONTS = [
  'Arial', 'Arial Narrow', 'Book Antiqua', 'Bookman Old Style', 'Calibri', 'Cambria',
  'Courier New', 'Merriweather', 'Times New Roman', 'Titillium', 'Verdana',
] as const;

const within = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

export function mentorRepairSupported(id: string, values: Record<string, unknown>): boolean {
  switch (id) {
    case 'font':
      return typeof values.fontName === 'string'
        && MENTOR_REPAIR_FONTS.some(name => name.toLowerCase() === String(values.fontName).trim().toLowerCase());
    case 'font-size': return within(values.fontSizePt, 8, 16);
    case 'line-spacing': return within(values.multiplier, 1, 3);
    case 'margins': return ['top', 'right', 'bottom', 'left'].every(side => within(values[side], 1, 5));
    default: return false;
  }
}

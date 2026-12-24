/**
 * Napomena za program koji je u katalogu, a pravila mu ne propisuje fakultet pod kojim stoji. Bez nje bi
 * odabir nosio status ustanove ("Službene tehničke provjere"), iako za taj program nema nijednog pravila.
 */
const NAPOMENE: Readonly<Record<string, string>> = {
  'fpzg|Združeni interdisciplinarni diplomski studij o jugoistočnoj Europi':
    'Pravila za rad na ovom združenom studiju određuju partnerska sveučilišta, a nisu objavljena u uputama FPZG-a. Ovo je zato samo opća provjera; pravila za predaju potvrdi s mentorom.',
};

export const programNote = (unitId: string, program: string): string | null => NAPOMENE[`${unitId}|${program}`] ?? null;

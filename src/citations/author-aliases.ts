/**
 * Dodatni oblici imena za spajanje citatnice i zapisa literature, uz one iz `authorAliases`.
 * Godina se i dalje mora poklopiti. Prezime na kraju ("Ime I. Prezime") dodaje se SAMO zapisu
 * literature: da ga dobiju obje strane, "Prva vijest" i "Druga vijest" iste godine lazno bi se spojile.
 */
const USTANOVA = /(?:^|\s)(?:press|news|bank|group|times|post|review|reports?|cent(?:er|re)|institute?|agency|university|council|commission|foundation|network|department|ministarstvo|zavod|agencija|udruga|sveučilište|fakultet|vlada|ured|hrvatsk\p{L}*)(?:\s|$)/iu;

export function dodatniAliasi(author: unknown, citatnica: boolean): string[] {
  const raw = String(author || '').trim().slice(0, 300);
  const out: string[] = [];
  // "DRDC - Puni naziv" i "Puni naziv (DRDC)": kratica velikim slovima i puni naziv.
  const crtica = /^(\p{Lu}{2,10})\s+[-\u2010-\u2015]\s+(\p{Lu}.*)$/u.exec(raw);
  if (crtica) out.push(crtica[1], crtica[2]);
  const zagrada = /\s\((\p{Lu}{2,10})\)$/u.exec(raw);
  if (zagrada) out.push(zagrada[1]);
  const ministarstvo = /^(?:U\.?\s?S\.?|United States)\s+(Department of .+)$/i.exec(raw);
  if (ministarstvo) out.push(ministarstvo[1]);
  if (citatnica || raw.includes(',')) return out;
  const prvi = raw.split(/\s+(?:i|and|&)\s+/i)[0];
  const rijeci = prvi.split(/\s+/);
  const osoba = rijeci.length >= 2 && rijeci.length <= 4 && !USTANOVA.test(prvi)
    && rijeci.every((w, i) => /^\p{Lu}\p{Ll}[\p{L}'’-]*$/u.test(w) || (i < rijeci.length - 1 && /^\p{Lu}\.?$/u.test(w)));
  const prezime = rijeci[rijeci.length - 1];
  if (osoba && prezime.length >= 3) out.push(prezime);
  return out;
}

/**
 * Drugi autor zapisa, za usporedbu "isti autor i godina": "Prezime (2014)" i "Prezime i Drugi (2014)" vec se
 * razlikuju u citatnici, pa im slova a/b ne trebaju. Cita samo dio ispred godine u zagradi.
 */
export function drugiAutor(text: unknown): string {
  const autori = /^([^()]{2,200})\(\s?(?:18|19|20)\d{2}/.exec(String(text || ''))?.[1] ?? '';
  return /(?:\s(?:i|and|&)|;)\s+(\p{Lu}[\p{L}'’-]+)/u.exec(autori)?.[1].toLowerCase() ?? '';
}

/** Uredbe s vlastitim potpunim brojem ne razlikuju se sufiksom na godini autora. */
export function referenceIdentity(text: string): string {
  const act=/^(Uredba|Direktiva) \(EU\) ((?:19|20)\d{2}\/[1-9]\d{0,5}) Europskog parlamenta i Vijeća\b/u.exec(text);
  if(act && text.includes('Službeni list EU, L, '+act[2]+'.')) return act[1]+' '+act[2];
  return drugiAutor(text);
}

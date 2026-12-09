// ULAZ NA /rad/: istekla prijava .
//
// Istekla prijava (401 s poziva iz /rad/) ne smije izgledati kao da je posao izgubljen. Umjesto
// golog modala prijave prikazuje se traka s jasnom porukom i gumbom; dokument, odabrani profil
// i rezultat provjere se NE diraju (nista se ne resetira), a nakon ponovne prijave nastavlja se
// radnja koja je zatrazila prijavu.
//
// Izdvojeno iz src/ui/app.ts jer taj modul ima ratchet velicine (tests/ui-module-budget.test.ts).
export const SESSION_EXPIRED_MESSAGE = 'Prijava je istekla, prijavi se ponovno';

/** Prikazuje traku isteka prijave. Vraca false kad je na stranici nema (npr. na `/`), pa pozivatelj ima povratni put. */
export function showSessionExpired(doc: Document, onSignIn: () => void): boolean {
  const banner = doc.querySelector<HTMLElement>('#sessionExpired');
  const button = doc.querySelector<HTMLButtonElement>('#sessionExpiredBtn');
  if (!banner || !button) return false;
  button.onclick = onSignIn;
  banner.classList.remove('hidden');
  // Korisnik moze biti nisko na stranici (npr. uz panel popravka): traka mora doci u vidljivo
  // podrucje, a gumb dobiva fokus. Prijava se odmah otvara, pa fokus modala poslije preuzima.
  banner.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  button.focus({ preventScroll: true });
  return true;
}

export function hideSessionExpired(doc: Document): void {
  doc.querySelector<HTMLElement>('#sessionExpired')?.classList.add('hidden');
}

/** 401 s poziva: traka s porukom uz odmah otvorenu prijavu (gumb je povratni put ako je korisnik zatvori). */
export function expire(openAuth: (after?: () => void) => void, retry?: () => void): void {
  const resume = (): void => openAuth(() => { hideSessionExpired(document); retry?.(); });
  showSessionExpired(document, resume);
  resume();
}

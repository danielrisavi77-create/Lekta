/**
 * OPORAVAK NAKON GRESKE POPRAVKA (plan T10). Cista funkcija: iz ishoda klijenta (`uploadRepair`) i faze u kojoj
 * je greska nastala izvodi STO korisnik smije sljedece, bez DOM-a.
 *
 * Kljucna razlika je "prije slanja" naspram "poslije slanja". Kad je zahtjev otisao i odgovor nije stigao (prekid
 * veze, istek roka), NE ZNA SE je li server posao izvrsio i naplatio; slijepi ponovni pokusaj bi tada mogao
 * potrositi drugo pravo. Zato je prvi korak provjera POSTOJECEG posla kroz postojeci mehanizam ("Moji popravci",
 * `repair-history.ts`), a ponovni pokusaj je dopusten tek nakon te provjere. Kad je server ODGOVORIO (bilo koji
 * HTTP status), ishod je poznat i ponovni pokusaj je siguran.
 */
export type RepairFailurePhase = 'before-send' | 'after-send';

export type RepairRecoveryAction =
  /** Ponovni pokusaj je siguran: server je odgovorio ili zahtjev nije ni otisao. */
  | 'retry'
  /** Nepoznat ishod nakon slanja: prvo provjeri postojeci posao, tek onda ponovni pokusaj. */
  | 'check-existing-job'
  /** Prava pristupa odbijena ili istekla: ponovna prijava, pa ponovni pokusaj. */
  | 'reauth'
  /** Privola ili uvjeti su promijenjeni: osvjezi i ponovno potvrdi. */
  | 'refresh-consent'
  /** Nema smislenog ponovnog pokusaja (kvota, prevelik dokument, iskljuceni fixeri). */
  | 'none';

export interface RepairRecovery {
  action: RepairRecoveryAction;
  /** Je li gumb za ponovni pokusaj odmah dopusten. Za `check-existing-job` je `false` dok se provjera ne otvori. */
  retryAllowed: boolean;
  message: string;
}

export interface RepairFailureLike {
  kind: string;
  status?: number;
  /** Razlog 503 iz `uploadRepair` (T87), a uz `access` uzrok neuspjele prijave. */
  code?: string;
  message?: string;
}

const CONSENT_MARKER = /uvjeti su a[zž]urirani|consent_required/i;

/** Zasto slanje nije ni pocelo jer nema pristupa (`kind: 'access'`, uzrok u `code`). */
const ACCESS_FAILURE: Record<string, { cause: string; next: string }> = {
  timeout: { cause: 'Provjera prijave trajala je predugo.', next: 'Popravak nije poslan; provjeri vezu i pokušaj ponovno.' },
  unavailable: { cause: 'Popravak trenutačno nije dostupan.', next: 'Dokument nije poslan, a odabir i privola ostaju sačuvani. Provjeri vezu i pokušaj ponovno.' },
  rate_limited: { cause: 'Previše pokušaja u kratkom vremenu.', next: 'Dokument nije poslan, a odabir i privola ostaju sačuvani. Pričekaj nekoliko minuta pa pokušaj ponovno.' },
  captcha: { cause: 'Provjera da nisi robot nije prošla.', next: 'Dokument nije poslan, a odabir i privola ostaju sačuvani. Ako koristiš blokator sadržaja, dopusti challenges.cloudflare.com pa pokušaj ponovno.' },
  unknown: { cause: 'Popravak trenutačno nije moguće pokrenuti.', next: 'Dokument nije poslan, a odabir i privola ostaju sačuvani. Pokušaj ponovno za koji trenutak.' },
};

function accessRecovery(code: string | undefined, phase: RepairFailurePhase): RepairRecovery {
  const { cause, next } = ACCESS_FAILURE[code ?? ''] ?? ACCESS_FAILURE.unknown;
  // `after-send`: ishod RANIJEG slanja nije poznat, pa ni ovdje nema slijepog ponavljanja.
  return phase === 'after-send'
    ? { action: 'check-existing-job', retryAllowed: false, message: `${cause} Prethodni popravak možda je još u obradi. Prvo učitaj Moje popravke prije novog pokušaja.` }
    : { action: 'retry', retryAllowed: true, message: `${cause} ${next}` };
}

export function recoveryFor(outcome: RepairFailureLike, phase: RepairFailurePhase): RepairRecovery {
  if (outcome.kind === 'access') return accessRecovery(outcome.code, phase);
  if (outcome.kind === 'unauthorized') {
    return { action: 'reauth', retryAllowed: true, message: 'Prijava je istekla ili nije valjana. Prijavi se ponovno pa pokušaj popravak još jednom; ništa nije naplaćeno.' };
  }
  if (outcome.kind === 'error' && outcome.status === 400 && CONSENT_MARKER.test(outcome.message ?? '')) {
    return { action: 'refresh-consent', retryAllowed: false, message: 'Uvjeti su ažurirani. Osvježi stranicu i ponovno potvrdi privolu prije popravka.' };
  }
  // T87: iskljucen popravak nije slijepa ulica. Server je odbio prije obrade, pa nista nije naplaceno, a
  // nalazi lokalne analize i dalje vrijede: korisnik ih moze ispraviti sam ili pokusati kasnije.
  if (outcome.kind === 'error' && outcome.status === 503 && outcome.code === 'disabled') {
    return {
      action: 'none',
      retryAllowed: false,
      message: 'Automatski popravak je trenutačno isključen. Ništa nije poslano na obradu ni naplaćeno. Nalazi analize i dalje vrijede: možeš ih ispraviti sam u Wordu prema popisu ili popravak pokušati kasnije.',
    };
  }
  if (outcome.kind === 'error' && outcome.status === 503 && outcome.code === 'busy') {
    return { action: 'retry', retryAllowed: true, message: 'Poslužitelj je trenutačno zauzet drugim popravcima. Popravak nije pokrenut i tvoj dokument nije mijenjan; ništa nije naplaćeno. Pokušaj ponovno za minutu.' };
  }
  if (outcome.kind === 'rate_limited' || outcome.kind === 'too_large' || outcome.kind === 'no_live_fixers' || outcome.kind === 'paywall') {
    return { action: 'none', retryAllowed: false, message: 'Ponovni pokušaj istim dokumentom i odabirom ne bi promijenio ishod.' };
  }
  if (outcome.kind === 'error' && outcome.status === undefined) {
    if (phase === 'after-send') {
      return {
        action: 'check-existing-job',
        retryAllowed: false,
        message: 'Veza je prekinuta nakon slanja, pa ne znamo je li popravak na serveru dovršen. Prvo provjeri Moje popravke; ako popravka ondje nema, tek onda pokušaj ponovno.',
      };
    }
    return { action: 'retry', retryAllowed: true, message: 'Dokument nije poslan (prekid veze prije slanja). Provjeri vezu i pokušaj ponovno; ništa nije naplaćeno.' };
  }
  if (outcome.kind === 'error') {
    // Samo ova dva odgovora nose uputu za studenta; ostali opisi iz klijenta su tehnicki.
    const uputa = outcome.status === 409 || outcome.code === 'unavailable' ? outcome.message : '';
    return { action: 'retry', retryAllowed: true, message: uputa || 'Poslužitelj je vratio grešku, pa popravak nije isporučen. Pokušaj ponovno za koji trenutak.' };
  }
  return { action: 'retry', retryAllowed: true, message: outcome.message || 'Popravak nije uspio. Pokušaj ponovno.' };
}

import { CITATION_TOKENS } from '../citations/citation-meta';
import { emitProfileConfirmed } from './profile-confirmed-events';
import { confirmField } from './profile-origin';
import { readSelectionIds, type SelectionIds } from './profile-selection-ids';
import { citationForDefinition, isCitationLocked, type DefinitionLike } from './work-selection';

type Profile = (DefinitionLike & { id: string }) | null | undefined;
type Snapshot = Partial<SelectionIds> & { citationChoice?: string };

// Samo potvrda u snimci rada smije preživjeti ponovno učitavanje. Vežemo je uz
// definiciju, svih sedam odabira i stil. Sam naziv stila u starijim snimkama,
// povijesti ili globalnim postavkama nije dokaz da ga je korisnik odabrao.
function choiceKey(profileId: string | null, ids: SelectionIds): string {
  return JSON.stringify([profileId, ids]);
}

export class ProfileCitationSelection {
  private readonly style: HTMLSelectElement;
  private readonly score: HTMLInputElement;
  private profileId: string | null = null;
  private defaultStyle: string;
  private recommended = false;
  private confirmed: string | null = null;
  private hasDocument = false;
  private pendingRestore = false;
  private changedAfterConfirmation = false;

  constructor(
    private readonly doc: Document,
    private readonly requiresChoice: (id: string | null) => boolean,
  ) {
    this.style = doc.querySelector<HTMLSelectElement>('#citationStyle')!;
    this.score = doc.querySelector<HTMLInputElement>('#scoreCitationStyle')!;
    this.defaultStyle = this.formDefault();
  }

  private formDefault(): string {
    return [...this.style.options].find(option => option.hasAttribute('selected'))?.value ?? this.style.options[0].value;
  }

  private known(style: unknown): style is string {
    return typeof style === 'string' && CITATION_TOKENS.includes(style)
      && [...this.style.options].some(option => option.value === style);
  }

  sync(profile: Profile, changed: boolean, saved?: Snapshot, session = false): void {
    this.profileId = profile?.id ?? null;
    const recommendation = citationForDefinition(profile);
    this.recommended = this.known(recommendation);
    this.defaultStyle = this.known(recommendation) ? recommendation : this.formDefault();
    this.style.disabled = isCitationLocked(profile);
    this.doc.getElementById('citationLockNote')?.classList.toggle('hidden', !this.style.disabled);
    if (changed || this.style.disabled || saved) {
      if (this.hasDocument && this.confirmed) this.changedAfterConfirmation = true;
      this.confirmed = null;
      this.pendingRestore = false;
      this.style.value = this.defaultStyle;
    }
    if (saved && !this.style.disabled && this.known(saved.citation)) {
      const current = readSelectionIds(this.doc);
      const ids = { ...current, citation: saved.citation };
      if (Object.entries(ids).every(([key, value]) => saved[key as keyof SelectionIds] === value)) {
        this.style.value = ids.citation;
        this.pendingRestore = session && !this.hasDocument;
        const key = choiceKey(this.profileId, ids);
        if (this.pendingRestore && saved.citationChoice === key) this.confirmed = key;
      }
    }
    this.render();
  }

  // Obnova primjenjuje profil prije učitavanja datoteke. Samo taj prvi programski
  // ulaz može preuzeti potvrdu. Novi File je novi rad čak i kad su imena jednaka.
  fileChanged(file: File | null, programmatic: boolean): void {
    if (!(this.pendingRestore && programmatic && file)) {
      this.confirmed = null;
      this.style.value = this.defaultStyle;
    }
    this.pendingRestore = false;
    this.changedAfterConfirmation = false;
    this.hasDocument = !!file;
    this.render();
  }

  private canScore(): boolean {
    return this.hasDocument && !this.style.disabled && this.style.value !== 'custom' && this.known(this.style.value);
  }

  get explicit(): boolean {
    return this.canScore() && this.confirmed !== null
      && this.confirmed === choiceKey(this.profileId, readSelectionIds(this.doc));
  }

  bind(refresh: () => void, signal?: AbortSignal): void {
    // Prije postojećeg onchange koji osvježava prikaz i globalne postavke.
    this.style.addEventListener('change', () => this.choose(true), { capture: true, signal });
    this.score.addEventListener('change', () => {
      this.choose(this.score.checked);
      refresh();
    }, { signal });
    // Nakon ručnog prelaska na drugi profil korisnik može završiti odabir bez
    // novog stila. Snimka rada tada više ne smije vraćati prethodnu potvrdu.
    this.doc.getElementById('profileSheetDone')?.addEventListener('click', () => {
      if (this.changedAfterConfirmation && this.profileId) this.saveProfile();
    }, { signal });
  }

  saveProfile(): void {
    this.changedAfterConfirmation = false;
    emitProfileConfirmed({
      profileDefinitionId: this.profileId,
      selectionIds: this.snapshot(),
      confirmedAt: Date.now(),
    });
  }

  /** Stil je pocetna vrijednost obrasca: profil ga ne propisuje, a provjere ga ipak boduju. */
  get assumed(): boolean {
    return !this.style.disabled && !this.recommended && !this.requiresChoice(this.profileId)
      && this.style.value === this.formDefault();
  }

  private choose(include: boolean): void {
    if (include) confirmField('#citationStyle', this.doc);
    this.confirmed = include && this.canScore() ? choiceKey(this.profileId, readSelectionIds(this.doc)) : null;
    this.render();
    if (this.hasDocument) this.saveProfile();
  }

  snapshot(): SelectionIds & { citationChoice?: string } {
    const ids = readSelectionIds(this.doc);
    return this.explicit ? { ...ids, citationChoice: this.confirmed! } : ids;
  }

  summary(label: string): string {
    if (!this.requiresChoice(this.profileId)) return label;
    return label + (this.explicit ? ' · stil ulazi u ocjenu' : ' · savjeti bez bodova');
  }

  private render(): void {
    const enabled = this.requiresChoice(this.profileId);
    this.doc.getElementById('citationScoring')!.hidden = !enabled;
    this.score.checked = enabled && this.explicit;
    this.score.disabled = !enabled || !this.canScore();
    this.doc.getElementById('citationScoreNote')!.textContent = enabled ? this.scoreNote() : '';
  }

  private scoreNote(): string {
    if (!this.hasDocument) return 'Nakon učitavanja rada možeš uključiti bodovanje stila.';
    if (this.style.value === 'custom') {
      return 'Za posebne upute nema automatskog bodovanja stila. Odaberi konkretan stil za bodovanje.';
    }
    return this.explicit
      ? 'Provjere ovog stila ulaze u ocjenu rada. Isključi ih za savjete bez bodova.'
      : 'Provjere stila daju savjete bez bodova. Za bodovanje potvrdi ponuđeni stil ili odaberi drugi.';
  }
}

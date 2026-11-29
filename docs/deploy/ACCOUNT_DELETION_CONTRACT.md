# Ugovor brisanja Academic Suite racuna (0210, Katedra #24)

Migracija: `supabase/migrations/0210_academic_account_deletion.sql`. Smoke: `scripts/academic-account-deletion-smoke.sql`,
mutacije: `scripts/academic-account-deletion-mutation-check.sh` (CI `db-smoke`).

## Tok za Katedrin server (samo service_role)

1. `academic_account_deletion_begin(p_user_id)`: otkazuje aktivne agentske runove, tombstonea manifeste, meko brise
   projekte i vraca `{deletion_id, status: 'storage_pending', storage_objects: [{bucket, path}]}`. Neporavnana naplata
   (`katedra_billing_attempts` reserved ili pending_reconciliation, `katedra_request_reservations` reserved) vraca
   `{status: 'blocked', reason: 'billing_unreconciled'}` i ne mijenja nista.
2. Server brise svaki vraceni objekt kroz Storage API.
3. `academic_account_deletion_finalize(p_user_id)`: dok `storage.objects` ima ijedan objekt korisnika (prefiks
   `<uid>/` u `katedra-temporary-materials` i `academic-project-files` te svaka putanja iz manifesta) vraca
   `storage_pending` s `remaining_objects` i ne brise nista. Inace arhivira naplatu, brise Academic Suite podatke i
   iz kataloga provjerava da nijedna `academic_`, `katedra_`, `agent_`, `completion_` tablica ni `lekta_checks` s
   `user_id uuid` vise nema redak (inace rollback i greska). Ishod `ready_for_identity_deletion`.
4. Server zove `auth.admin.deleteUser(uid)`, sto brise identitet i ukida sesije.
5. `academic_account_deletion_complete(p_user_id)`: `completed` samo ako `auth.users` nema redak, Storage je prazan
   i nijedna public tablica (stupac `user_id uuid` ili FK na `auth.users`) ne drzi korisnika. Inace
   `identity_pending`, `storage_pending` ili `residual_data` s popisom tablica.

Uspjeh prema korisniku smije se javiti tek na `completed`. Svaki korak je idempotentan; ponovljeni poziv nakon
uspjeha vraca pohranjeni ishod (`replayed: true`). Pozivi istog korisnika serijalizirani su advisory lockom.

## Sto ostaje

- `academic_account_deletions`: `subject_ref = sha256(user_id)`, statusi, vremena, brojevi. Bez FK na `auth.users`.
- `billing_retention_archive`: entitlements, manual_orders, checkout_consents, katedra_topups, katedra_project_locks
  (bez teme), settled katedra_billing_attempts, katedra_usage i stanje novcanika. Bez user_id, naslova i teme;
  veza na uplatu (order_id, stripe_session_id, payment_id) ostaje, pa je to pseudonimizacija, ne anonimizacija.
  `retain_until` = dogadaj + 11 godina (pretpostavka).
- Tablice izvan Academic Suitea brise kaskada iz `auth.users` u koraku 4.

## Otvorena pitanja za vlasnika

- Rok i popis zakonski cuvanih zapisa (11 godina je pretpostavka); smije li `consent_text` ostati.
- `webhook_events.raw_payload` nema FK na korisnika i moze sadrzavati osobne podatke; nije obuhvaceno.
- Bucketi `repair` i `guarantee-evidence` su Lektini tokovi i nisu u ovom obuhvatu.
- Katedrine tablice iz raspona 0104 do 0199 s `user_id` i prefiksom iz koraka 3 koje ova migracija ne brise
  izricito srusit ce finalize (fail-closed) dok se ne dodaju u brisanje ili ne dobiju kaskadu.
- Pretpostavka: vlasnik `postgres` cita `storage.objects` mimo RLS-a (Supabase zadano).

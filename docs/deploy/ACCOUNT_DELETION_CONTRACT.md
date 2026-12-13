# Ugovor brisanja Academic Suite racuna (0212, Katedra #24)

Migracije: `supabase/migrations/0212_academic_account_deletion.sql` i `supabase/migrations/0213_billing_retention_po_zakonu.sql`
(rokovi arhive naplate i ciscenje). Smoke: `scripts/academic-account-deletion-smoke.sql`,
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
  Rokovi (0213, odluka 2026-12-09):
  - Isprave o placanju (`entitlements`, `manual_orders`, `katedra_topups`): do 31.12. godine koja je 11 godina
    nakon godine dogadaja (Europe/Zagreb). Pravna osnova: Zakon o racunovodstvu (izmjena NN 151/2025, najmanje 11 godina od kraja poslovne
    godine), Opci porezni zakon (10 godina od pocetka zastare), GDPR cl. 17(3)(b). Payload samo polja isprave
    (iznos, valuta, datum, vanjski id placanja ili racuna, opis usluge, status povrata).
  - Sve ostalo (`checkout_consents` s `consent_text`, `katedra_project_locks`, `katedra_billing_attempts`,
    `katedra_usage`, `guarantee_claims`, `katedra_wallets`): dogadaj + najvise 1 godina (odluka vlasnika).
  - Pravilo provodi okidac `billing_retention_archive_policy` za svaki upis i izmjenu; neklasificiran izvor dobiva
    1 godinu. `billing_retention_purge_expired()` (samo service_role) brise retke s `retain_until < current_date`;
    pg_cron posao `purge-billing-retention-archive` je vrti dnevno u 03:50 UTC.
- Tablice izvan Academic Suitea brise kaskada iz `auth.users` u koraku 4.

## Klasifikacija tablica s user_id (produkcija, 48)

| Tablica | 0212 |
|---|---|
| academic_projects | obrisano u finalize (+ meko brisanje u begin) |
| academic_ruleset_snapshots, academic_documents, academic_document_sections, academic_generation_runs, academic_section_revisions, academic_sources, academic_source_chunks, academic_section_sources, academic_audit_runs, academic_audit_findings, academic_policy_attestations, academic_demo_usage | kaskada iz academic_projects + izravno brisanje po user_id (sigurnosna mreza) |
| academic_deletion_queue | kaskada iz academic_projects + izravno brisanje; vidi napomenu |
| lekta_checks, completion_ai_usage, completion_lekta_handoff_tokens | kaskada iz academic_projects + izravno brisanje |
| agent_runs, agent_payload_manifests | begin: otkazano / tombstone; finalize: obrisano (Storage objekti moraju biti obrisani prije) |
| katedra_projects, katedra_request_reservations | obrisano u finalize |
| katedra_project_locks, katedra_billing_attempts (settled), katedra_topups, katedra_usage, katedra_wallets (stanje) | arhivirano, pa obrisano u finalize |
| entitlements, manual_orders, checkout_consents | arhivirano u finalize; redak brise kaskada iz auth.users u koraku d) |
| guarantee_claims | arhivirano (bez evidence_path); otvoren (pending) zahtjev blokira brisanje; redak brise kaskada iz auth.users |
| admin_users, partner_accounts | blokira (manual_review_required): ODLUKA VLASNIKA |
| repair_inflight, repair_attempt_log | bili MISSING (nemaju FK na auth.users): sada izravno brisanje u finalize |
| document_slots, report_generations, coupon_grants, rulebook_submissions, referral_codes, preflight_checks, repair_jobs, repair_local_jobs, integrity_checks, bonus_outbox, corpus_contributions, deadline_subscriptions, user_notification_preferences | kaskada iz auth.users (on delete cascade) u koraku d); complete provjerava iz kataloga da nista ne ostane |
| faculty_requests | on delete set null (anonimizira se, redak ostaje) |

Napomene:
- academic_deletion_queue (0053) je red za MEKO brisanje jednog projekta s rokom povrata od 30 dana. 0212 ga ne koristi jer je brisanje racuna konacno i odmah; redci nestaju kaskadom s projektom, pa sukoba nema. begin postavlja purge_after = now(), sto je dopusteno CHECK-om iz 0053.
- Storage dokaz sada obuhvaca i Lektine buckete `repair` i `guarantee-evidence` (prefiks `<uid>/`), jer repair_jobs i guarantee_claims nestaju kaskadom pa bi objekti ostali bez vlasnika. `corpus` putanje nemaju user_id (doprinos uz privolu) i nisu obuhvacene.
- Otvoreno za vlasnika: admin_users i partner_accounts (OIB poslovnog subjekta) trenutno blokiraju; corpus_contributions brise kaskada, objekt ostaje; rokovi arhive naplate su u odjeljku "Sto ostaje" (0213).

## Otvorena pitanja za vlasnika

- Rokovi arhive naplate i ciscenje rijeseni u 0213 (odluka 2026-12-09); `consent_text` ostaje najvise 1 godinu.
- `webhook_events.raw_payload` nema FK na korisnika i moze sadrzavati osobne podatke; nije obuhvaceno.
- Katedrine tablice iz raspona 0104 do 0199 s `user_id` i prefiksom iz koraka 3 koje ova migracija ne brise
  izricito srusit ce finalize (fail-closed) dok se ne dodaju u brisanje ili ne dobiju kaskadu.
- Pretpostavka: vlasnik `postgres` cita `storage.objects` mimo RLS-a (Supabase zadano).

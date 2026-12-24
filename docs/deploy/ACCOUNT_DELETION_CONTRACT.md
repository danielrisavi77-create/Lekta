# Ugovor brisanja Academic Suite racuna (0212, Katedra #24)

Migracija: `supabase/migrations/0212_academic_account_deletion.sql`. Smoke: `scripts/academic-account-deletion-smoke.sql`,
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

## Kad brisanje stoji zbog propalog povrata (vlasnik)

Povrat Passa sa statusom `failed` ili `canceled` drzi `billing_unreconciled` dok novac stvarno nije vracen:

    select session_id, payment_intent_id, refund_id, status, last_error_code, amount from public.katedra_pass_refunds
    where status in ('failed', 'canceled', 'needs_review');

Za `needs_review` prvo pogledaj `last_error_code`:

- `provider_unavailable`: Stripe nije odgovorio. Ne diraj nista; posao iz koraka 4 ponovno procita povrat i vrati mu
  stvarni status. Ako je to `failed` ili `canceled`, nastavi od koraka 1.
- `refund_history_ambiguous` ili bilo koji drugi: za istu uplatu postoji vise povrata ili podaci ne odgovaraju. Koraci
  1 do 4 to NE rjesavaju i brisanje racuna stoji. Ne radi novi povrat: u Stripeu zbroji sto je vec vraceno. Zakljucenje
  takvog retka trazi zasebnu provjeru i zahvat, jer posao iz koraka 4 ne moze sam odluciti koji je povrat pravi.

Koraci za `failed` i `canceled`:

1. U Stripeu za isti `payment_intent_id` napravi novi povrat punog iznosa i zapisi njegov `re_`.
2. U SQL editoru zamijeni oznaku. Stara ostaje u `previous_refund_ids`:

       begin;
       select set_config('request.jwt.claims', '{"role":"service_role"}', true);
       select public.record_katedra_pass_refund(r.session_id,
         (public.claim_katedra_pass_refund(r.user_id, r.project_id, r.session_id, r.payment_intent_id, r.amount, r.currency)
           ->> 'lease_token')::uuid, '<novi re_>', 'pending', null)
       from public.katedra_pass_refunds r
       where r.session_id = '<cs_>' and r.status in ('failed', 'canceled');
       commit;

3. Mora vratiti jedan redak. Greska `Refund lease or identity changed` znaci da Katedrin posao upravo drzi zapis (ponovi
   za 5 minuta) ili da je oznaka vec jednom zamijenjena. Nula redaka znaci da status vise nije `failed` ni `canceled`.
4. Katedrina ruta `/api/internal/refund-reconciliation` procita ishod novog povrata i upise `succeeded`, pa se brisanje
   racuna moze ponoviti. Njezin raspored nije u Katedrinu repozitoriju (2026-12-24): provjeri da je zakazana ili je pozovi.

Ne upisuj `succeeded` bez potvrde iz Stripea: to je dokaz da je novac vracen, i vise se ne mijenja.

## Sto ostaje

- `academic_account_deletions`: `subject_ref = sha256(user_id)`, statusi, vremena, brojevi. Bez FK na `auth.users`.
- `billing_retention_archive`: entitlements, manual_orders, checkout_consents, katedra_topups, katedra_project_locks
  (bez teme), settled katedra_billing_attempts, katedra_usage i stanje novcanika. Bez user_id, naslova i teme;
  veza na uplatu (order_id, stripe_session_id, payment_id) ostaje, pa je to pseudonimizacija, ne anonimizacija.
  `retain_until` = dogadaj + najvise 1 godina (odluka vlasnika 2026-12-09; ranija pretpostavka od 11 godina je ukinuta).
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
| katedra_pass_refunds, withdrawal_requests, katedra_withdrawal_reservations (0221 do 0223) | povrat koji nije `succeeded` blokira (billing_unreconciled), nerijesen raskid blokira (manual_review_required); povrati i rijeseni raskidi arhivirani bez e-maila, razloga i reference, pa obrisano u finalize |
| agent_payload_manifests, agent_payload_upload_intents, agent_material_run_lineage, agent_provider_executions (0224, 0228) | finalize prvo provjeri da u Storageu nema datoteka, zatim potvrdi preostale retke i sve obrise |
| admin_users, partner_accounts | blokira (manual_review_required): ODLUKA VLASNIKA |
| repair_inflight, repair_attempt_log | bili MISSING (nemaju FK na auth.users): sada izravno brisanje u finalize |
| document_slots, report_generations, coupon_grants, rulebook_submissions, referral_codes, preflight_checks, repair_jobs, repair_local_jobs, integrity_checks, bonus_outbox, corpus_contributions, deadline_subscriptions, user_notification_preferences | kaskada iz auth.users (on delete cascade) u koraku d); complete provjerava iz kataloga da nista ne ostane |
| faculty_requests | on delete set null (anonimizira se, redak ostaje) |

Napomene:
- academic_deletion_queue (0053) je red za MEKO brisanje jednog projekta s rokom povrata od 30 dana. 0212 ga ne koristi jer je brisanje racuna konacno i odmah; redci nestaju kaskadom s projektom, pa sukoba nema. begin postavlja purge_after = now(), sto je dopusteno CHECK-om iz 0053.
- Storage dokaz sada obuhvaca i Lektine buckete `repair` i `guarantee-evidence` (prefiks `<uid>/`), jer repair_jobs i guarantee_claims nestaju kaskadom pa bi objekti ostali bez vlasnika. `corpus` putanje nemaju user_id (doprinos uz privolu) i nisu obuhvacene.
- Otvoreno za vlasnika: admin_users i partner_accounts (OIB poslovnog subjekta) trenutno blokiraju; corpus_contributions brise kaskada, objekt ostaje; rok cuvanja arhive naplate je najvise 1 godina (odluka vlasnika 2026-12-09).

## Otvorena pitanja za vlasnika

- Rok arhive naplate odlucen (najvise 1 godina od dogadaja, odluka vlasnika 2026-12-09). Otvoreno: tko i kada brise zapise kojima je `retain_until` prosao (0212 nema posao ciscenja), popis cuvanih zapisa i smije li `consent_text` ostati.
- `katedra_pass_payments` i `katedra_pass_revocations` (0227) nose samo oznake uplate (`cs_`, `pi_`), bez korisnika, i `retain_until` od jedne godine. Ni njih ni arhivu po isteku jos ne brise nitko.
- `webhook_events.raw_payload` nema FK na korisnika i moze sadrzavati osobne podatke; nije obuhvaceno.
- Katedrine tablice iz raspona 0104 do 0199 s `user_id` i prefiksom iz koraka 3 koje ova migracija ne brise
  izricito srusit ce finalize (fail-closed) dok se ne dodaju u brisanje ili ne dobiju kaskadu.
- Pretpostavka: vlasnik `postgres` cita `storage.objects` mimo RLS-a (Supabase zadano).

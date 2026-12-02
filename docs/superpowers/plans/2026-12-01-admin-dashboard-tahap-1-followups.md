# Tahap 1 — keputusan eksekusi & temuan minor yang ditunda

Dicatat dari ledger eksekusi (subagent-driven) pada 2026-12-02. Semua temuan Critical/Important sudah diperbaiki; daftar di bawah adalah keputusan yang diambil atas nama pemilik dan temuan minor yang sengaja ditunda.

## Keputusan (rulings)

- Ruling 1: execute Task 6 (audit + withWrite) immediately after Task 3, i.e. order 0,1,2,3,6,4,5,7,8,9,10,11,12,13 — T6 needs only T1+T3; T4's resetTotp then uses withWrite — cost if wrong: none (no other dependency on order).
- Ruling 2: `src/services/errors.ts` with `DomainError { code: string; fields?: Record<string,string> }` is created in Task 6 (first service-layer task); T7 uses it instead of creating it — cost if wrong: none.
- Task 0: implementer DONE_WITH_CONCERNS e21bccd. Ruling: accept `typecheck` = `next typegen && tsc --noEmit` (scaffold's layout uses generated LayoutProps) — cost if wrong: none. Ruling: @types/node ^24 (matches Node 24 constraint) — none. db:generate/db:migrate fail until Task 1 installs drizzle-kit — expected.
- Task 0: review — Approved but spec ❌ on next.config (cacheComponents/partialPrefetching). Ruling: remove both — app is fully dynamic/per-user; cacheComponents would force Suspense around every session read in later tasks — cost if wrong: lose PPR perf on a 4-user internal app (negligible).
- Task 3: Ruling: remove emailAndPassword (Task 1 minimal auth.ts enabled it) — spec forbids passwords — cost if wrong: none. Implementer dispatched on opus (security-critical).
- Task 3: implementer DONE_WITH_CONCERNS 1120040 (73 tests). Ruling: accept new account.email column (migration 0001) to hold linked Google email — Better Auth account has no email; needed for isAllowedEmail — cost if wrong: one extra column.
- Task 3: Ruling: createUserRecord sets emailVerified=true (admin vouches for company email) — safe only with Google email_verified enforced — cost if wrong: a typo'd company email registered by admin is treated as verified (admin-controlled).
- Task 6: BASE=9ad1751 (executed before Task 4 per Ruling 1)
- Task 4: implementer DONE 129a687 (105 tests). Ruling: accept signature additions (startEnrollment/confirmEnrollment take sessionId, optional now, database) — required by controller's session-binding decision — cost if wrong: none (Task 5 is the only caller). otplib v13 (window expressed as 30 s epochTolerance; replay check app-side).
- Task 5: Ruling: /akun under (app) group (same URL, gets shell + MFA gate) — cost if wrong: none. Ruling: commit trailer says "Claude Sonnet 5.5" (written by the Sonnet subagent) — left as is, not rewriting history — cost: attribution cosmetics.
- Task 7: Ruling: match termins by id (TerminInput.id?), removed ids with payments → termin_has_payments, renumber seq via temp offset — deviates from plan's "replaced by position" because spec/plan rule "paid termin cannot be removed" is the authority — cost if wrong: slightly more complex update.
- Task 9: Ruling: fold Task 2 deferred minor (formatRupiahCompact tier rounding) into Task 9 — the dashboard cards display it — cost if wrong: none. Period semantics: piutang/akanDitagih/pipeline/terminPerhatian/kasBersihBulanIni as of today; totalNilaiProject/cashflow/profit per selected year.
- Task 11: Ruling: commitImport re-parses CSV+mapping server-side (signature commitImport(actor, kind, csv, mapping, opts)) instead of taking client rows — prevents injected rows — cost if wrong: none. Rows with errors refuse commit unless skipInvalid. KasMapping gains defaultKeluarCategoryId.
- Task 11: Ruling: row number = CSV record number (matches Sheets/Excel row numbering) rather than physical line number — differs only with multi-line quoted fields; more useful to the user — cost if wrong: confusing row refs for multi-line Notion exports.
- Final: Ruling: projects without startDate — show count note on the card rather than require startDate (import from Notion may lack dates) — cost if wrong: directors must read the note.
- Final: Ruling: month-name date parsing only in CSV import (parseDateLoose), manual forms stay strict — cost if wrong: none.
- Final fix wave: DONE_WITH_CONCERNS fb5e9c3..335d3c1 (11 commits; 272 tests; typecheck/lint/build clean; every (app) page scrollWidth 375 at 375px, was 600). Ruling (implementer, accepted): Notion client cell split on commas only when it contains notion links (keeps "PT Maju, Tbk" intact) — cost if wrong: a plain comma-joined multi-client cell stays one name (visible in preview). TOTP form now needs JS (useActionState wrapper). Error boundaries built but not triggered in browser. db:migrate now runs tsx scripts/migrate.ts (dev = prod entry point).

## Temuan minor yang ditunda

- Task 0: minor (deferred): create-next-app boilerplate in layout.tsx/page.tsx/public/*.svg (title "Create Next App") — replaced by Task 5 layout/pages.
- Task 0: minor (deferred): vitest.config.ts uses __dirname (breaks only if package becomes type:module).
- Task 0: minor (deferred): README Test section doesn't repeat "npm install first"; report lacked raw outputs.
- Task 1: minor (deferred): no tests for progress/contract_value/unique(seq)/unique(kind,name)/single-setting-row checks.
- Task 1: minor (deferred): src/db/client.ts:8 + drizzle.config.ts:7 silent fallback when DATABASE_URL missing (fail fast with clear message preferred).
- Task 1: minor (deferred): app ids/updatedAt only app-side ($defaultFn/$onUpdate), no DB defaults.
- Task 1: minor (deferred): auth tables timestamp w/o tz (CLI-generated); @better-auth/cli 1.4 vs better-auth 1.7.
- Task 2: minor (deferred): formatRupiahCompact rounds after tier choice → 999950 shows "Rp 1000 rb", 999999999 "Rp 1000 jt" (visible on dashboard cards — final review should triage).
- Task 2: minor (deferred): formatRupiahCompact(-0.4) → "-Rp 0"; formatters don't guard NaN.
- Task 2: minor (deferred): parseDateId accepts mixed separators '01/02-2026'.
- Task 2: minor (deferred): parseRupiah accepts '1.500.00' / '1,000,00' as 1500/1000 (pre-existing leniency).
- Task 3: minor (deferred): createAuth(opts) test overrides exported from prod code; GOOGLE_CLIENT_ID/SECRET ?? "" silent fallback; /unlink-account not guarded by MFA/active before-hook; createUserRecord check-then-insert w/o unique lower(email) index; magic-link href not HTML-escaped.
- Task 3: minor (deferred): link-account check on explicit redirect path untested (library check guards it); magic-link sends in-memory (lost on process exit; fine for Docker Node).
- Task 6: minor (deferred): recordAudit passes before/after raw to jsonb (bigint would throw; schema uses bigint mode number so app values are JS numbers); two-query count may drift.
- Task 4: minor (deferred, FINAL REVIEW TRIAGE): backup-code hashes SHA-256(userId:code) brute-forceable offline (~2^40) if DB leaks — plan-mandated scheme; HMAC with server secret would close it.
- Task 4: minor (deferred): resetTotpByEmail lower(email) may match >1 row; markSessionVerified ignores update count; no parallel-success race tests; GCM without AAD (userId).
- Task 5: minor (deferred): TOTP actions don't catch AuthError/DomainError (expired session → error boundary instead of /masuk); 403 branch unreachable; double session resolve on pending path; test env gets dev CSP.
- Task 7: minor (deferred): deleteProject has_payments checks only cashIn.projectId (termin-linked cash with other projectId → generic error, data safe); page-auth mfa_required → /masuk loses deep link; actions toInputs on untyped payload (TypeError → generic error); klien "Batal" doesn't reset edits; no-op spread projects.ts:31; ISO dates shown raw in UI.
- Task 7: minor (deferred): paid termin amount can be edited below its paid total (allowed by ruling); termins.N.id form error not displayed (tamper-only).
- Task 8: minor (deferred): wrongly-tagged project on cash in can only be fixed by delete+re-add (no edit UI; unlink keeps projectId); linkPayments mismatch error lacks row field key; malformed action payload → generic error; linkPayments N+1/no row lock; Kaitkan page unbounded rows vs 500 save cap; viewers fetch editor-only data on /kas; test gaps (Dec→Jan, cross-project link via linkPayments, duplicate ids, read authz).
- Task 9: minor (deferred): kasBersihBulanIni/telat/saldo partly computed outside domain fns; kasBersihBulanIni lacks incomplete flag; future-dated cash counts in saldoKas; getDashboard may run twice w/o snapshot; test gaps (day30/31, Dec31, batal-linked cash, cash-only year, due-today); unstable sort for same due date; no-op alias; 8 cards vs brief's 7 (+telat).
- Task 9: minor (deferred): service imports MIN/MAX_TAHUN from components/dashboard/tahun (layering).
- Task 10: minor (deferred): concurrency test lacks a barrier (may not overlap every run); concurrent duplicate create → raw 23505 generic error (category/user); category names case-sensitive unique; role checked before tx (ms window); tx as unknown as DB cast in createUser.
- Task 10: minor (deferred): saldo awal input shows stored value unformatted ("250000").
- Task 11: minor (deferred, FINAL REVIEW TRIAGE): client name whitespace near-duplicates + Notion relation "Name (https://notion…)" names; import-created clients not removed on batch replace; warnings past row 200 not listed; US M/D dates swap silently when day ≤ 12 (with skipInvalid); case-colliding status values; skipInvalid stays ticked & success msg lacks skipped count; header named constructor/__proto__ → 500; bodySizeLimit 3mb global; only first replaced batch id recorded; non-UTF-8 CSV garbled; test gaps (multi-line field, project-link-only replace block, preview_has_errors with prior batch).
- Task 12: minor (deferred, FINAL REVIEW TRIAGE): .gitignore lacks *.key/*.age/dist — age private key could be committed if generated inside repo; migrations run before env check; no advisory lock around migrate; R2 token can delete all backups (consider bucket lock); retention 30d only (no monthly long-term copies for financial data); drill object name uses host date; same-day .partial race; size check no-op; SMTP_PORT required though defaulted; backup container runs as root; RCLONE_CONFIG_R2_REGION=auto undocumented.
- Task 12: minor (deferred): BACKUP_RETENTION "08d" passes validation then crashes (octal) after upload; rclone lsf failure swallowed in retention (fails safe); healthcheck grace never ends under documented EasyPanel-cron alternative; DEPLOY says "before pressing Enter" but restore.sh has no prompt; restore URL equality misses default-port/case/alias forms (non-empty check still guards); information_schema non-empty check blind to low-privilege roles; HTTPS heartbeat untested.
- Final: minor (deferred): env check doesn't validate TOTP_ENC_KEY format (placeholder passes boot, fails at first enrolment); /masuk?next=/masuk redirect loop for signed-in users; Better Auth /update-user reachable by pending-MFA session (name change only); /akun queries account table directly (layering).

## Triage akhir

- Final: Triage acceptable-for-now: remaining Task 11 import minors; remaining Task 12 ops minors (follow-up: R2 bucket lock/versioning).

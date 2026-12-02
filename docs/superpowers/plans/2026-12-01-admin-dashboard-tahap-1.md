# Arvatech Internal — Tahap 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An internal web app at `admin.arvatech.id` where Ade records projects, contracts & termin, and cash in/out, and three directors read a dashboard (total project value, project status, cash flow, profit, piutang) — behind Google/email-link login plus mandatory TOTP.

**Architecture:** One Next.js 16 App Router app. Business rules live in pure functions (`src/domain/*`), data access and authorization in service functions (`src/services/*`) that take an explicit `actor`, and pages/server actions are thin wrappers around services. PostgreSQL 17 via Drizzle; Better Auth handles Google + magic-link sign-in; TOTP is our own second-step gate stored on the session row.

**Tech Stack:** Next.js 16, React 19, TypeScript (strict), Tailwind CSS 4, Drizzle ORM + drizzle-kit + `postgres` driver, Better Auth (Google provider + magic-link plugin, Drizzle adapter), Nodemailer (SMTP), `otplib` (TOTP), `qrcode`, `zod`, `recharts`, `papaparse`, Vitest. Dev runs entirely in Docker (Node is not installed on the host).

**Spec:** `docs/superpowers/specs/2026-12-01-admin-dashboard-design.md` (Tahap 1 only; §13 Tahap 2 is out of scope for this plan).

## Global Constraints

- Repo: `D:\Repo\arvatech-internal` (empty git repo on `main`). Work on branch `feat/tahap-1`.
- Node 24 / `node:24-alpine`; every npm/node command runs as `docker compose run --rm dev <cmd>` (Task 0 defines the service).
- UI copy: Bahasa Indonesia. Currency: Rupiah only, stored as integer (`bigint`, mode `number`); never floats.
- Timezone: Asia/Jakarta. Dates the user enters are calendar dates (`date` columns, `YYYY-MM-DD` strings in TS). "Hari ini" always comes from `todayJakarta()`.
- Enums (exact values): `Role = 'viewer' | 'editor' | 'admin'`; `ProjectStatus = 'prospek' | 'berjalan' | 'tertunda' | 'selesai' | 'batal'`; `ProjectJenis = 'proyek' | 'maintenance'`; `PaymentScheme = 'lunas_awal' | 'dp_pelunasan' | 'termin'`; `TerminStatus = 'lunas' | 'sebagian' | 'belum' | 'telat'`; `CategoryKind = 'masuk' | 'keluar'`. UI labels: Prospek, Berjalan, Tertunda, Selesai, Batal; Proyek, Maintenance; Lunas di awal, DP + pelunasan, Termin.
- Role order `viewer < editor < admin`. Viewer: read only. Editor: CRUD data. Admin: editor + users/roles + categories + settings + audit log + import.
- Every service function that reads or writes data calls `assertRole(actor, min)` first; every write goes through one DB transaction that also writes an `audit_log` row.
- Every service validates its input with a zod schema on the server (forms may validate too, but the server is the authority); invalid input → `DomainError('invalid_input')` carrying the field messages in Indonesian.
- Login: Google or magic link to the company email; then TOTP is mandatory for every role. TOTP: SHA-1, 6 digits, 30 s step, accept window ±1 step; 10 single-use backup codes (stored as hashes); 5 failed attempts → locked 15 minutes; secret encrypted with AES-256-GCM using env `TOTP_ENC_KEY` (32 bytes, base64).
- Only pre-registered, active users may sign in. Nobody can self-register.
- Every response: `X-Robots-Tag: noindex, nofollow`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security: max-age=63072000; includeSubDomains` (production only), and CSP `default-src 'self'; script-src 'self' 'nonce-<nonce>' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://lh3.googleusercontent.com; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com; object-src 'none'` (dev adds `'unsafe-eval'` to script-src).
- Default categories — keluar: Gaji, Server & Hosting, Domain, Tools/Langganan, Operasional, Pajak, Lain-lain; masuk: Pembayaran Project, Maintenance, Lain-lain. Default client: "Internal (Arvatech)". Default setting `dataLengkapSejak = '2026-01-01'`, `saldoAwal = null`, `importLocked = false`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Server clock in UTC vs WIB at midnight** — a termin due "today" in Jakarta must count as piutang (not telat), even when the server's UTC date is still yesterday. → Task 2 test `todayJakarta handles 17:30Z as next day`.
2. **Indonesian number/date formats in imported CSV** (`Rp 1.500.000`, `1.500.000,00`, `1,500,000`, `(250.000)`, blank rows, `31/01/2026`, `2026-01-31`) — parsed correctly or rejected per row with a reason, never silently imported as a wrong amount. → Task 2 tests for `parseRupiah`/`parseDateId`, Task 11 test for per-row errors.
3. **A user deactivated or demoted while logged in** must lose that access on the very next request, not at session expiry. → Task 3 test `deactivated user's existing session is rejected` and `demoted editor cannot write`.
4. **Overpayment and odd links** — cash in larger than the termin, cash in linked to a termin of a *batal* project, or linking a termin that belongs to another project — sisa never negative, batal never counted, cross-project link rejected. → Task 2 test `overpaid termin has sisa 0`, Task 8 test `link rejects termin of another project`.
5. **Deleting a project or termin that already has payments** — must be refused with a clear message instead of deleting money records or leaving orphan links. → Task 7 test `cannot delete termin with linked cash in`.

---

### Task 0: Bootstrap the repo and dev environment

**Files:**
- Create: Next.js 16 app scaffold (via create-next-app), `compose.yaml`, `.env.example`, `.gitignore` additions (`.env*` except `.env.example`), `vitest.config.ts`, `tests/smoke.test.ts`, `docs/superpowers/specs/2026-12-01-admin-dashboard-design.md` (copied from `D:\Repo\arvatech\docs\superpowers\specs\`), `README.md` (how to run dev/test).

**Interfaces:**
- Produces: compose services `dev` (node:24-alpine, repo mounted at `/app`, named volume for `node_modules`, port `127.0.0.1:3000:3000`), `db` (postgres:17-alpine, `127.0.0.1:5433:5432`, volume), `db-test` (postgres:17-alpine, tmpfs, `127.0.0.1:5434:5432`), `mailpit` (axllent/mailpit, SMTP 1025, UI `127.0.0.1:8025`). npm scripts: `dev`, `build`, `start`, `test` (`vitest run`), `test:watch`, `typecheck` (`tsc --noEmit`), `lint`, `db:generate`, `db:migrate`.
- Env vars (in `.env.example`): `DATABASE_URL`, `TEST_DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `TOTP_ENC_KEY`.

- [ ] **Step 1:** `git -C D:/Repo/arvatech-internal checkout -b feat/tahap-1`. Scaffold with a one-off container (no compose yet): `docker run --rm -v D:/Repo/arvatech-internal:/app -w /app node:24-alpine npx create-next-app@16 . --ts --tailwind --app --src-dir --eslint --import-alias "@/*" --use-npm --yes` → exits 0, `package.json` exists. If create-next-app refuses because `docs/` already exists, scaffold into `/tmp/app` inside the container and copy its contents into `/app` (keeping `docs/` and `.git`).
- [ ] **Step 2:** Write `compose.yaml`, `.env.example`, Vitest config (node environment, `tests/**/*.test.ts`, `src/**/*.test.ts`), and `tests/smoke.test.ts`: `expect(1 + 1).toBe(2)`.
- [ ] **Step 3: Run** `docker compose run --rm dev npm install` then `docker compose run --rm dev npm test` → `1 passed`; `docker compose run --rm dev npm run typecheck` → exit 0.
- [ ] **Step 4:** Copy the spec into `docs/superpowers/specs/`; write README (dev: `docker compose up dev db mailpit`; test: `docker compose up -d db-test && docker compose run --rm dev npm test`).
- [ ] **Step 5: Commit** `chore: bootstrap Next.js 16 app with Docker dev environment`

---

### Task 1: Database schema, migrations, test DB helper

**Files:**
- Create: `drizzle.config.ts`, `src/db/client.ts`, `src/db/schema/auth.ts` (generated by Better Auth CLI, then extended), `src/db/schema/app.ts`, `src/db/schema/index.ts`, `src/db/seed-defaults.ts`, `drizzle/` (migrations), `tests/helpers/db.ts`, `tests/db/schema.test.ts`

**Interfaces:**
- Produces tables (Drizzle export names in parentheses):
  - Better Auth core: `user` (`user`) + extra columns `role` (Role, default `'viewer'`), `active` (bool, default true), `totpSecretEnc` (text null), `totpEnabledAt` (timestamp null), `totpFailedCount` (int default 0), `totpLockedUntil` (timestamp null); `session` (`session`) + extra column `mfaVerified` (bool default false); `account` (`account`); `verification` (`verification`).
  - `backup_code` (`backupCode`): id, userId → user (cascade), codeHash, usedAt null.
  - `client` (`client`): id, name (unique), notes, isInternal (bool), createdAt, updatedAt.
  - `project` (`project`): id, clientId → client (restrict), name, jenis, status, progress (int 0–100, check), startDate (date null), targetDate (date null), contractValue (bigint ≥ 0, default 0), paymentScheme, notionUrl null, notes, importBatchId null, timestamps.
  - `termin` (`termin`): id, projectId → project (restrict), seq (int), label, amount (bigint > 0), dueDate (date, not null), timestamps; unique (projectId, seq).
  - `category` (`category`): id, kind, name, active; unique (kind, name).
  - `cash_in` (`cashIn`): id, date, amount (bigint > 0), categoryId → category, description, projectId null → project (restrict), terminId null → termin (restrict), importBatchId null, timestamps.
  - `cash_out` (`cashOut`): id, date, amount (bigint > 0), categoryId → category, description, projectId null → project (restrict), importBatchId null, timestamps.
  - `setting` (`setting`): single row id=1, dataLengkapSejak (date), saldoAwal (bigint null), importLocked (bool).
  - `audit_log` (`auditLog`): id, userId null → user, at (timestamptz default now), entity (text), entityId (text), action (`'create'|'update'|'delete'`), before (jsonb null), after (jsonb null).
  - `import_batch` (`importBatch`): id, kind (`'kas'|'project'`), createdBy → user, createdAt, rowCount.
- `src/db/client.ts`: `export const db` (Drizzle over `DATABASE_URL`) and `export type DB = typeof db`; `export type Tx` (transaction type).
- `seedDefaults(db: DB): Promise<void>` — idempotent insert of default categories, internal client, setting row.
- `tests/helpers/db.ts`: `testDb: DB` (on `TEST_DATABASE_URL`, migrations applied once in Vitest global setup), `resetDb(): Promise<void>` (truncate all app + auth tables, then `seedDefaults`), `seedProject(over?)`, `seedTermin(projectId, over?)`, `categoryId(kind, name): Promise<string>`. (`seedUser` arrives in Task 3, once `Actor` exists.)

- [ ] **Step 1: Write failing tests** `tests/db/schema.test.ts`:

```ts
test('seedDefaults creates categories, internal client and settings', async () => {
  await resetDb();
  const cats = await testDb.select().from(category);
  expect(cats.filter(c => c.kind === 'keluar').map(c => c.name)).toEqual(expect.arrayContaining(['Gaji','Server & Hosting','Domain','Tools/Langganan','Operasional','Pajak','Lain-lain']));
  expect(cats.filter(c => c.kind === 'masuk').map(c => c.name)).toEqual(expect.arrayContaining(['Pembayaran Project','Maintenance','Lain-lain']));
  const [s] = await testDb.select().from(setting);
  expect(s).toMatchObject({ dataLengkapSejak: '2026-01-01', saldoAwal: null, importLocked: false });
  expect((await testDb.select().from(client)).find(c => c.isInternal)?.name).toBe('Internal (Arvatech)');
});
test('seedDefaults is idempotent', async () => { await resetDb(); await seedDefaults(testDb); expect((await testDb.select().from(category)).length).toBe(10); });
test('termin due date is required and amount must be positive', async () => { /* insert termin with amount 0 → rejects; without dueDate → rejects */ });
test('project with termin cannot be hard-deleted (restrict)', async () => { /* delete project row → rejects with FK violation */ });
```

- [ ] **Step 2: Run** `docker compose run --rm dev npx vitest run tests/db` → FAIL (modules missing).
- [ ] **Step 3:** Generate Better Auth Drizzle schema with its CLI, add the extra columns above, write `app.ts`, run `npm run db:generate` to create the first migration, implement `client.ts`, `seedDefaults`, and the test helper (global setup runs migrations against `TEST_DATABASE_URL`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(db): schema, migrations and default seed`

---

### Task 2: Domain rules — money, dates, finance calculations

**Files:**
- Create: `src/domain/money.ts`, `src/domain/dates.ts`, `src/domain/finance.ts`, `src/domain/*.test.ts`

**Interfaces:**
- `money.ts`: `parseRupiah(input: string): number | null` (accepts `Rp`, dots or commas as thousand separators, a `,00`/`.00` zero-decimal tail, parentheses or leading `-` as negative; returns `null` for empty/unparseable or non-zero decimals); `formatRupiah(n: number): string` → `"Rp 1.500.000"`; `formatRupiahCompact(n: number): string` → `"Rp 650 rb"`, `"Rp 85 jt"`, `"Rp 2,4 M"` (one decimal, comma, trailing `,0` dropped).
- `dates.ts`: `todayJakarta(now?: Date): string`; `monthKey(date: string): string` (`'YYYY-MM'`); `parseDateId(input: string): string | null` (accepts `DD/MM/YYYY`, `D/M/YYYY`, `YYYY-MM-DD`, `DD-MM-YYYY`; validates real calendar dates); `addDays(date: string, n: number): string`.
- `finance.ts` (all pure, amounts in Rupiah integers):
  - `type TerminFact = { terminId: string; projectId: string; projectStatus: ProjectStatus; amount: number; dueDate: string; paid: number }`
  - `terminStatus(t: { amount: number; dueDate: string; paid: number }, today: string): TerminStatus` — lunas if paid ≥ amount; else telat if dueDate < today; else sebagian if paid > 0; else belum.
  - `sisaTermin(amount: number, paid: number): number` — `max(0, amount - paid)`.
  - `summarizeTagihan(facts: TerminFact[], today: string): { piutang: number; telat: number; akanDitagih: number }` — only `berjalan|tertunda|selesai`; piutang = Σ sisa with dueDate ≤ today; telat = Σ sisa with dueDate < today; akanDitagih = Σ sisa with dueDate > today.
  - `pipelineValue(projects: { status: ProjectStatus; contractValue: number }[]): number` — Σ contractValue of `prospek`.
  - `totalNilaiProject(projects: { status: ProjectStatus; contractValue: number; startDate: string | null }[], year: number): number` — status not prospek/batal and startDate in year.
  - `type MonthRow = { month: string; masuk: number; keluar: number; net: number; complete: boolean }`
  - `monthlyCashflow(cashIn: { date: string; amount: number }[], cashOut: { date: string; amount: number }[], year: number, dataLengkapSejak: string): MonthRow[]` — exactly 12 rows `YYYY-01..12`; `complete` = month ≥ monthKey(dataLengkapSejak).
  - `profitTahunBerjalan(rows: MonthRow[], today: string): number` — Σ net of rows with `complete` and month ≤ monthKey(today).
  - `saldoKas(saldoAwal: number | null, cashIn, cashOut, sejak: string): number | null` — null if saldoAwal null; else saldoAwal + Σ in − Σ out for dates ≥ sejak.

- [ ] **Step 1: Write failing tests** (key cases; one `test` each):

```ts
expect(parseRupiah('Rp 1.500.000')).toBe(1500000);
expect(parseRupiah('1.500.000,00')).toBe(1500000);
expect(parseRupiah('1,500,000')).toBe(1500000);
expect(parseRupiah('(250.000)')).toBe(-250000);
expect(parseRupiah('')).toBeNull();
expect(parseRupiah('12,5')).toBeNull();
expect(formatRupiah(1500000)).toBe('Rp 1.500.000');
expect(formatRupiahCompact(2400000000)).toBe('Rp 2,4 M');
expect(formatRupiahCompact(85000000)).toBe('Rp 85 jt');
expect(formatRupiahCompact(650000)).toBe('Rp 650 rb');
// todayJakarta handles 17:30Z as next day
expect(todayJakarta(new Date('2026-12-01T17:30:00Z'))).toBe('2026-12-02');
expect(parseDateId('31/01/2026')).toBe('2026-01-31');
expect(parseDateId('31/02/2026')).toBeNull();
expect(terminStatus({ amount: 100, dueDate: '2026-12-01', paid: 0 }, '2026-12-01')).toBe('belum');
expect(terminStatus({ amount: 100, dueDate: '2026-11-30', paid: 40 }, '2026-12-01')).toBe('telat');
expect(terminStatus({ amount: 100, dueDate: '2026-12-05', paid: 40 }, '2026-12-01')).toBe('sebagian');
// overpaid termin has sisa 0
expect(sisaTermin(100, 150)).toBe(0);
// summarizeTagihan: due today counts as piutang not telat; batal and prospek ignored
expect(summarizeTagihan([
  f({ status: 'berjalan', amount: 100, dueDate: '2026-12-01', paid: 0 }),
  f({ status: 'berjalan', amount: 200, dueDate: '2026-11-01', paid: 50 }),
  f({ status: 'selesai', amount: 300, dueDate: '2027-01-01', paid: 0 }),
  f({ status: 'batal', amount: 999, dueDate: '2026-01-01', paid: 0 }),
  f({ status: 'prospek', amount: 999, dueDate: '2026-01-01', paid: 0 }),
], '2026-12-01')).toEqual({ piutang: 250, telat: 150, akanDitagih: 300 });
expect(totalNilaiProject([{ status: 'berjalan', contractValue: 10, startDate: '2026-03-01' }, { status: 'prospek', contractValue: 5, startDate: '2026-03-01' }, { status: 'selesai', contractValue: 7, startDate: '2025-12-31' }, { status: 'batal', contractValue: 9, startDate: '2026-02-01' }, { status: 'berjalan', contractValue: 4, startDate: null }], 2026)).toBe(10);
// monthlyCashflow: 12 rows, months before dataLengkapSejak incomplete; profitTahunBerjalan excludes them and future months
const rows = monthlyCashflow([{ date: '2025-12-31', amount: 1 }, { date: '2026-01-15', amount: 100 }, { date: '2026-03-02', amount: 50 }], [{ date: '2026-01-20', amount: 30 }], 2026, '2026-02-01');
expect(rows).toHaveLength(12);
expect(rows[0]).toEqual({ month: '2026-01', masuk: 100, keluar: 30, net: 70, complete: false });
expect(profitTahunBerjalan(rows, '2026-03-10')).toBe(50);
expect(saldoKas(null, [], [], '2026-01-01')).toBeNull();
expect(saldoKas(1000, [{ date: '2025-12-31', amount: 5 }, { date: '2026-01-02', amount: 10 }], [{ date: '2026-01-03', amount: 3 }], '2026-01-01')).toBe(1007);
```

- [ ] **Step 2: Run** `docker compose run --rm dev npx vitest run src/domain` → FAIL.
- [ ] **Step 3: Implement** the three modules per Interfaces (`todayJakarta` via `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' })`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(domain): money, date and finance rules`

---

### Task 3: Authentication core — sign-in, allowlist, current user, roles

**Files:**
- Create: `src/lib/auth/auth.ts` (Better Auth instance), `src/app/api/auth/[...all]/route.ts`, `src/lib/auth/actor.ts`, `src/lib/auth/allowlist.ts`, `src/lib/mail.ts`, `scripts/user-add.ts`, `tests/helpers/actors.ts`, `tests/auth/actor.test.ts`, `tests/auth/allowlist.test.ts`

**Interfaces:**
- `auth.ts`: Better Auth with Drizzle adapter; `socialProviders.google`; `magicLink` plugin with `disableSignUp: true`, link expiry 10 minutes, `sendMagicLink` → `sendMail`; account linking enabled for Google with different emails allowed **only** through the signed-in "Hubungkan Google" flow (Task 4 page); a `databaseHooks.user.create.before` hook that always refuses creation (users are created only by `scripts/user-add.ts` or the admin service in Task 10). Verify option names against the installed Better Auth version's docs.
- `allowlist.ts`: `isAllowedEmail(db: DB, email: string): Promise<boolean>` — true iff an active user has this email (case-insensitive) or an active user has a linked Google account with this email.
- `mail.ts`: `sendMail(to: string, subject: string, text: string, html?: string): Promise<void>` via Nodemailer SMTP env vars.
- `actor.ts`:
  - `type Actor = { id: string; name: string; email: string; role: Role; sessionId: string; mfaVerified: boolean; totpEnrolled: boolean }`
  - `class AuthError extends Error { code: 'unauthenticated' | 'mfa_required' | 'forbidden' }`
  - `getActor(headers: Headers): Promise<Actor | null>` — reads the session via Better Auth, then **re-reads the user row** (role, active, totp) on every call; returns null if no session or user inactive.
  - `requireActor(opts?: { min?: Role; allowPendingMfa?: boolean }): Promise<Actor>` — uses `next/headers`; throws `unauthenticated` (null), `mfa_required` (not `mfaVerified` and not `allowPendingMfa`), `forbidden` (role below `min`, default `viewer`).
  - `assertRole(actor: Actor, min: Role): void` — throws `AuthError('forbidden')`; also throws `mfa_required` if `!actor.mfaVerified`. Used by every service.
  - `deactivateUser` side effect lives in Task 10; here only: inactive ⇒ `getActor` returns null.
- `scripts/user-add.ts`: `npm run user:add -- --email <e> --name <n> --role <r>` inserts a user (used to create Ade as the first admin, and by tests through the same exported `createUserRecord(db, { email, name, role }): Promise<string>`).

- [ ] **Step 1: Write failing tests:**

```ts
test('isAllowedEmail: registered active user (any case) → true; unknown → false; inactive → false', ...);
test('isAllowedEmail: linked Google email of active user → true', ...);
test('assertRole: viewer cannot pass editor; editor passes viewer; admin passes all', ...);
test('assertRole throws mfa_required when session not MFA-verified', ...);
// Review Focus 3
test("deactivated user's existing session is rejected", async () => {
  const a = await seedUser('editor'); // creates user + session with mfaVerified=true
  await testDb.update(user).set({ active: false }).where(eq(user.id, a.id));
  expect(await getActorBySessionToken(a.sessionToken)).toBeNull();
});
test('demoted editor cannot write on next request', async () => {
  const a = await seedUser('editor');
  await testDb.update(user).set({ role: 'viewer' }).where(eq(user.id, a.id));
  const fresh = await getActorBySessionToken(a.sessionToken);
  expect(() => assertRole(fresh!, 'editor')).toThrow(AuthError);
});
test('user creation through Better Auth sign-up is refused', ...);
```

  (`getActorBySessionToken(token: string): Promise<Actor | null>` is the testable core of `getActor`; export it from `actor.ts`. `tests/helpers/actors.ts` exports `seedUser(role: Role, over?: Partial<{ email: string; name: string; active: boolean; mfaVerified: boolean }>): Promise<Actor & { sessionToken: string }>` — inserts a user plus a session row (`mfaVerified` default true); every later task's tests use it.)
- [ ] **Step 2: Run** `npx vitest run tests/auth` → FAIL.
- [ ] **Step 3: Implement** per Interfaces.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(auth): Better Auth sign-in with allowlist and role checks`

---

### Task 4: TOTP second factor and backup codes

**Files:**
- Create: `src/lib/crypto.ts`, `src/services/totp.ts`, `scripts/user-reset-totp.ts`, `tests/auth/totp.test.ts`

**Interfaces:**
- `crypto.ts`: `encryptSecret(plain: string): string`, `decryptSecret(enc: string): string` (AES-256-GCM, random 12-byte IV, output `base64(iv|tag|ciphertext)`, key from `TOTP_ENC_KEY`).
- `totp.ts`:
  - `startEnrollment(userId: string): Promise<{ otpauthUrl: string; qrDataUrl: string }>` — new secret stored encrypted but `totpEnabledAt` stays null until confirmed; issuer `Arvatech Internal`, label = user email.
  - `confirmEnrollment(userId: string, sessionId: string, code: string): Promise<{ ok: true; backupCodes: string[] } | { ok: false; reason: 'invalid' | 'locked' }>` — on success sets `totpEnabledAt`, marks session `mfaVerified`, replaces backup codes with 10 new ones (format `xxxx-xxxx`, lowercase base32), returns them once.
  - `verifyTotp(userId: string, sessionId: string, code: string, now?: Date): Promise<{ ok: true } | { ok: false; reason: 'invalid' | 'locked'; lockedUntil?: Date }>` — accepts a TOTP code or an unused backup code (marks it used); failure increments `totpFailedCount`; 5th failure sets `totpLockedUntil = now + 15 min` and resets the count; while locked every attempt returns `locked` without checking the code; success resets the count and sets session `mfaVerified = true`.
  - `resetTotp(actor: Actor, targetUserId: string): Promise<void>` — admin only; clears secret, enabledAt, lock, backup codes; deletes the target's sessions; writes audit `{ entity: 'user', action: 'update', after: { totpReset: true } }`.
  - `scripts/user-reset-totp.ts`: `npm run user:reset-totp -- --email <e>` (server-side recovery for the last admin; same effect, audit userId null).

- [ ] **Step 1: Write failing tests:**

```ts
test('encryptSecret/decryptSecret round-trip; ciphertext differs each call; tampered value throws', ...);
test('confirmEnrollment with a valid code enables TOTP, verifies the session and returns 10 unique backup codes', ...);
test('verifyTotp accepts code from previous step (window ±1) and rejects two steps old', ...);
test('backup code works once, second use is invalid', ...);
test('5 wrong codes lock for 15 minutes; correct code during lock returns locked; after 15 minutes correct code passes', async () => {
  // drive with explicit `now` values
});
test('resetTotp by editor is forbidden; by admin clears TOTP, deletes target sessions and writes audit', ...);
test('stored secret is not the plain base32 secret', ...);
```

- [ ] **Step 2: Run** `npx vitest run tests/auth/totp.test.ts` → FAIL.
- [ ] **Step 3: Implement** with `otplib` (SHA-1, 6 digits, 30 s, window 1), backup codes hashed with SHA-256 + per-user salt (codes are random, high-entropy).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(auth): mandatory TOTP with backup codes and lockout`

---

### Task 5: Proxy, security headers, login and security pages

**Files:**
- Create: `src/proxy.ts`, `src/lib/security-headers.ts`, `src/app/masuk/page.tsx`, `src/app/masuk/totp/page.tsx`, `src/app/keamanan/totp/page.tsx` (enrollment + backup codes), `src/app/akun/page.tsx` (profile + "Hubungkan Google"), `src/app/(app)/layout.tsx` (nav + `requireActor()`), `src/app/robots.ts`, `tests/proxy.test.ts`

**Interfaces:**
- `security-headers.ts`: `buildCsp(nonce: string, isDev: boolean): string` and `securityHeaders(isProd: boolean): Record<string, string>` — exact values from Global Constraints.
- `proxy.ts`: generates a nonce per request, forwards it as request header `x-nonce`, sets CSP + security headers on every response; redirects requests without a Better Auth session cookie to `/masuk?next=<path>` for everything except `/masuk*`, `/api/auth/*`, static assets.
- `(app)/layout.tsx`: `requireActor()`; on `mfa_required` → redirect `/keamanan/totp` when `!totpEnrolled`, else `/masuk/totp`; on `unauthenticated` → `/masuk`; on `forbidden` → render a 403 message.
- `robots.ts`: `Disallow: /` for all agents; root layout adds `<meta name="robots" content="noindex, nofollow">`.
- Login page: "Masuk dengan Google" button and an email field "Kirim link masuk" (always answers "Jika email terdaftar, link sudah dikirim." — no account enumeration).

- [ ] **Step 1: Write failing tests** `tests/proxy.test.ts` (call the exported `proxy(request)` with `NextRequest`):

```ts
test('every response carries CSP with a fresh nonce, X-Robots-Tag noindex and DENY', ...);
test('CSP prod has no unsafe-eval; dev adds it', () => { expect(buildCsp('n', false)).not.toContain('unsafe-eval'); expect(buildCsp('n', true)).toContain("'unsafe-eval'"); });
test('HSTS only in production', ...);
test('request without session cookie to / redirects to /masuk?next=%2F', ...);
test('/masuk and /api/auth/* are not redirected', ...);
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** proxy, headers, and the four pages (forms call Better Auth client for sign-in and server actions wrapping `startEnrollment` / `confirmEnrollment` / `verifyTotp`; QR shown as `<img src={qrDataUrl}>`; backup codes shown once with "Saya sudah menyimpan kode ini").
- [ ] **Step 4: Run** tests → PASS; `npm run typecheck` → 0.
- [ ] **Step 5: Manual check (Mailpit):** `docker compose up dev db mailpit`, `npm run user:add -- --email ade@example.test --name Ade --role admin`, request a link at `http://localhost:3000/masuk`, open it from Mailpit (`http://localhost:8025`), enroll TOTP, sign out, sign in again → asked for TOTP; a link to an unregistered email produces no email.
- [ ] **Step 6: Commit** `feat(auth): proxy with nonce CSP, login, TOTP and account pages`

---

### Task 6: Audit log and the write helper

**Files:**
- Create: `src/services/audit.ts`, `tests/services/audit.test.ts`

**Interfaces:**
- `type AuditEntry = { userId: string | null; entity: string; entityId: string; action: 'create' | 'update' | 'delete'; before: unknown; after: unknown }`
- `recordAudit(tx: Tx, e: AuditEntry): Promise<void>`
- `withWrite<T>(actor: Actor, min: Role, fn: (tx: Tx, audit: (e: Omit<AuditEntry, 'userId'>) => Promise<void>) => Promise<T>): Promise<T>` — `assertRole(actor, min)`, opens a transaction, passes an `audit` bound to `actor.id`. Every mutating service in later tasks uses `withWrite`.
- `listAudit(actor: Actor, filter: { entity?: string; userId?: string; page: number }): Promise<{ rows: AuditRow[]; total: number }>` — admin only, newest first, 50 per page.

- [ ] **Step 1: Write failing tests:** `withWrite rolls back the audit row when fn throws`; `withWrite by viewer throws forbidden before opening a transaction`; `listAudit by editor is forbidden`; `listAudit returns newest first`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(audit): audit log and transactional write helper`

---

### Task 7: Klien, Project and Termin

**Files:**
- Create: `src/services/clients.ts`, `src/services/projects.ts`, `src/lib/validation/project.ts`, `src/app/(app)/klien/page.tsx` (+ form), `src/app/(app)/project/page.tsx`, `src/app/(app)/project/baru/page.tsx`, `src/app/(app)/project/[id]/page.tsx`, `src/app/(app)/project/[id]/edit/page.tsx`, `src/app/(app)/project/actions.ts`, `tests/services/projects.test.ts`, `tests/services/clients.test.ts`

**Interfaces:**
- `clients.ts`: `listClients(actor)`, `createClient(actor, { name, notes })`, `updateClient(actor, id, {...})`, `deleteClient(actor, id)` — delete refused (`DomainError('client_in_use')`) if any project uses it; the internal client can't be deleted or renamed.
- `projects.ts`:
  - `type ProjectInput = { clientId: string; name: string; jenis: ProjectJenis; status: ProjectStatus; progress: number; startDate: string | null; targetDate: string | null; contractValue: number; paymentScheme: PaymentScheme; notionUrl: string | null; notes: string }`
  - `type TerminInput = { label: string; amount: number; dueDate: string }`
  - `createProject(actor, input: ProjectInput, termins: TerminInput[]): Promise<string>`; `updateProject(actor, id, input, termins)` — termins replaced by position (`seq` 1..N); a termin that has linked cash in may change label/dueDate/amount but cannot be removed.
  - `deleteProject(actor, id)` — refused (`DomainError('has_payments')`) if any cash in/out references the project; otherwise deletes its termins then the project.
  - `listProjects(actor, filter: { status?: ProjectStatus; clientId?: string; jenis?: ProjectJenis })`: rows with `clientName`, `paid`, `sisa`, `termCount`.
  - `getProject(actor, id)`: project + termins each with `paid`, `sisa`, `status` (via `terminStatus`, today = `todayJakarta()`) + cash-in history.
  - `schemeWarning(input: ProjectInput, termins: TerminInput[]): string | null` — "Skema … biasanya N termin" when `lunas_awal`≠1 or `dp_pelunasan`≠2 termins; "Total termin Rp X berbeda Rp Y dari nilai kontrak" when Σ ≠ contractValue. Warnings never block saving.
  - `class DomainError extends Error { code: string }` lives in `src/services/errors.ts`.
- Validation (zod): name 1–200 chars, progress 0–100, contractValue ≥ 0 integer, termin amount > 0 integer, dueDate valid, targetDate ≥ startDate when both set, notionUrl must start with `https://www.notion.so/` or `https://notion.so/` when set.

- [ ] **Step 1: Write failing tests:**

```ts
test('viewer cannot create project (forbidden); editor can and an audit row is written', ...);
test('createProject stores termins with seq 1..N', ...);
test('schemeWarning: dp_pelunasan with 3 termins warns; total ≠ contract value warns with the difference', ...);
// Review Focus 5
test('cannot delete termin with linked cash in', async () => { /* updateProject dropping a paid termin → DomainError('termin_has_payments') */ });
test('cannot delete project with payments; project without payments deletes with its termins', ...);
test('getProject computes termin status and sisa (overpaid → sisa 0)', ...);
test('validation rejects progress 120 and targetDate before startDate', ...);
test('internal client cannot be deleted', ...);
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** services, then pages (list with filters; detail shows termin table with status badges; form lets the user add/remove termin rows and shows `schemeWarning` live; viewer sees no edit buttons). **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(project): clients, projects and termin with audit`

---

### Task 8: Kas masuk, kas keluar, kaitkan pembayaran

**Files:**
- Create: `src/services/cash.ts`, `src/lib/validation/cash.ts`, `src/app/(app)/kas/page.tsx`, `src/app/(app)/kas/kaitkan/page.tsx`, `src/app/(app)/kas/actions.ts`, `tests/services/cash.test.ts`

**Interfaces:**
- `type CashInInput = { date: string; amount: number; categoryId: string; description: string; projectId: string | null; terminId: string | null }`; `type CashOutInput = { date: string; amount: number; categoryId: string; description: string; projectId: string | null }`.
- `createCashIn(actor, input)`, `updateCashIn(actor, id, input)`, `deleteCashIn(actor, id)`, and the same three for cash out.
- Rules: category kind must match (`masuk` for cash in); if `terminId` is set, `projectId` is set to that termin's project (and a different explicit `projectId` is rejected with `DomainError('termin_project_mismatch')`); inactive category cannot be chosen for new rows.
- `listCash(actor, filter: { month?: string; kind?: CategoryKind; categoryId?: string; projectId?: string; unlinkedOnly?: boolean })` → rows with category name, project name, termin label; plus totals `{ masuk, keluar }`.
- `linkPayments(actor, links: { cashInId: string; terminId: string | null }[]): Promise<{ updated: number }>` — editor+, one transaction, one audit row per changed cash in; `terminId: null` unlinks.

- [ ] **Step 1: Write failing tests:**

```ts
test('cash in with a keluar category is rejected', ...);
test('cash in linked to a termin gets that termin\'s project', ...);
// Review Focus 4
test('link rejects termin of another project', ...);
test('linkPayments links several rows atomically: one invalid id → nothing changes', ...);
test('payment linked to a batal project is stored but excluded from piutang (via summarizeTagihan)', ...);
test('viewer cannot create cash; listCash totals match rows', ...);
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** services and pages (Kas: month filter defaults to current month, quick-add form at top — date defaults to `todayJakarta()`, amount field accepts `1.500.000` via `parseRupiah`; Kaitkan: table of unlinked cash in, per row project → termin select showing sisa, one "Simpan" button). **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(kas): cash in/out and bulk payment linking`

---

### Task 9: Dashboard

**Files:**
- Create: `src/services/dashboard.ts`, `src/app/(app)/page.tsx`, `src/components/dashboard/*` (cards, `CashflowChart`, `ProfitChart`, project table, termin list), `tests/services/dashboard.test.ts`

**Interfaces:**
- `type DashboardData = { year: number; today: string; kartu: { totalNilaiProject: number; projectBerjalan: { berjalan: number; total: number }; kasBersihBulanIni: number; profitTahunBerjalan: number; piutang: number; piutangTelat: number; akanDitagih: number; pipeline: number; saldoKas: number | null }; cashflow: MonthRow[]; statusCount: Record<ProjectStatus, number>; projects: { id: string; name: string; clientName: string; contractValue: number; status: ProjectStatus; progress: number; piutang: number }[]; terminPerhatian: { terminId: string; projectId: string; projectName: string; clientName: string; label: string; dueDate: string; sisa: number; status: 'telat' | 'jatuh_tempo' }[]; incompleteBefore: string }`
- `getDashboard(actor: Actor, year: number, today?: string): Promise<DashboardData>` — viewer+; uses Task 2 functions only (no duplicate math in SQL beyond sums per termin/month); `projectBerjalan.total` = projects not batal; `kasBersihBulanIni` = net of today's month; `terminPerhatian` = telat ones (oldest first) then those due within 30 days (soonest first), only countable statuses; per-project `piutang` = that project's share of `summarizeTagihan(...).piutang`.
- Page: year select (current year default, years that have data), 7 cards (+ Saldo kas card only when not null), Recharts bar chart masuk vs keluar with incomplete months hatched and a note "data belum lengkap sebelum <tanggal>", line/bar profit chart labelled "Profit (basis kas)", status chips, project table, termin list. Mobile: cards 2 per row, tables scroll horizontally inside their card, charts full width.

- [ ] **Step 1: Write failing tests** (seed a fixed scenario, `today = '2026-12-01'`):

```ts
test('cards match the spec definitions for a seeded scenario', async () => {
  // seed: P1 berjalan 2026-02-01 value 100jt, termins 30jt due 2026-03-01 (paid 30jt), 70jt due 2026-11-15 (paid 20jt);
  //       P2 prospek value 50jt; P3 batal value 80jt with unpaid termin; P4 selesai 2025 value 40jt termin 40jt due 2027-01-10 unpaid;
  //       cash in 2026-03-05 30jt (P1/t1), 2026-11-20 20jt (P1/t2), 2026-12-01 5jt unlinked; cash out 2026-12-01 8jt; setting saldoAwal null
  const d = await getDashboard(viewer, 2026, '2026-12-01');
  expect(d.kartu).toMatchObject({ totalNilaiProject: 100_000_000, piutang: 50_000_000, piutangTelat: 50_000_000, akanDitagih: 40_000_000, pipeline: 50_000_000, kasBersihBulanIni: -3_000_000, saldoKas: null, projectBerjalan: { berjalan: 1, total: 3 } });
  expect(d.terminPerhatian[0]).toMatchObject({ projectName: 'P1', status: 'telat', sisa: 50_000_000 });
});
test('saldoKas card value appears when saldoAwal is set', ...);
test('months before dataLengkapSejak are incomplete and excluded from profit', ...);
test('unauthenticated/unverified actor cannot load dashboard', ...);
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** service, then page/components. **Step 4: Run** → PASS.
- [ ] **Step 5: Manual check:** with seed data, open `/` at 375 px width (browser devtools) — no horizontal page scroll, all cards readable.
- [ ] **Step 6: Commit** `feat(dashboard): director dashboard with cash flow, profit and receivables`

---

### Task 10: Pengaturan — pengguna & peran, kategori, keuangan, audit

**Files:**
- Create: `src/services/users.ts`, `src/services/categories.ts`, `src/services/settings.ts`, `src/app/(app)/pengaturan/{pengguna,kategori,keuangan,audit}/page.tsx`, `tests/services/users.test.ts`, `tests/services/settings.test.ts`

**Interfaces:**
- `users.ts`: `listUsers(actor)`; `createUser(actor, { email, name, role })` (uses `createUserRecord`); `updateUser(actor, id, { name?, role?, active? })` — deactivation deletes the user's sessions; `resetTotp` re-exported from Task 4. Rule: refuse (`DomainError('last_admin')`) any change that would leave zero active admins, including the actor demoting/deactivating themself.
- `categories.ts`: `listCategories(actor, kind?)`, `createCategory(actor, { kind, name })`, `updateCategory(actor, id, { name?, active? })` — no delete (deactivate instead), admin only for writes.
- `settings.ts`: `getSettings(actor)`; `updateSettings(actor, { dataLengkapSejak?, saldoAwal?, importLocked? })` — admin only; `importLocked` can go false → true only (once "mulai dipakai", never back).

- [ ] **Step 1: Write failing tests:** `only admin can manage users`; `last active admin cannot demote or deactivate self`; `second admin makes demotion possible`; `deactivating a user deletes their sessions`; `importLocked cannot be turned back off`; `editor cannot update settings`; `category with existing rows can be deactivated, not deleted`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** services and pages (users table with role select, active toggle, "Reset TOTP"; audit page uses `listAudit` with entity/user filters and a before/after diff view). **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(settings): users and roles, categories, finance settings, audit view`

---

### Task 11: Impor awal (Sheets kas, Notion project)

**Files:**
- Create: `src/services/import.ts`, `src/app/(app)/pengaturan/impor/page.tsx`, `tests/services/import.test.ts`, `tests/fixtures/kas-sample.csv`, `tests/fixtures/notion-projects-sample.csv`

**Interfaces:**
- `type KasMapping = { date: string; amount: string; description: string; category?: string; kindColumn?: string; kindValues?: { masuk: string; keluar: string }; defaultKind: CategoryKind; defaultCategoryId: string }` (column names from the CSV header).
- `type RowResult<T> = { row: number; ok: true; value: T } | { row: number; ok: false; error: string }`
- `previewKas(csv: string, mapping: KasMapping): { rows: RowResult<CashInInput | CashOutInput>[]; monthly: { month: string; masuk: number; keluar: number }[] }` — pure; uses `parseDateId`/`parseRupiah`; negative amounts become `keluar` when no kind column; blank rows skipped; unknown category names fall back to `defaultCategoryId` and are reported in the preview.
- `type ProjectMapping = { name: string; client?: string; status?: string; statusValues?: Record<string, ProjectStatus>; startDate?: string; notionUrl?: string }`
- `previewProjects(csv: string, mapping: ProjectMapping): RowResult<ProjectInput & { clientName: string }>[]` — contractValue 0, paymentScheme `termin`, jenis `proyek`, unmapped status → `berjalan` (reported).
- `commitImport(actor, kind: 'kas' | 'project', rows: ...[]): Promise<{ batchId: string; inserted: number }>` — admin only; refused when `importLocked`; **replaces** the previous batch of the same kind (deletes its rows first — kas rows already linked to a termin block the replace with `DomainError('batch_has_links')`); new clients created by name; one `import_batch` row + one audit row.
- The exact mapping for Ade's real Sheets and Notion exports is chosen in the page at import time (Ade picks columns from dropdowns filled from the CSV header); nothing about the real column names is hard-coded.

- [ ] **Step 1: Write failing tests.** `row` = 1-based line number in the CSV including the header. `tests/fixtures/kas-sample.csv` is exactly:

```
Tanggal,Keterangan,Jumlah
15/01/2026,Pembayaran A,Rp 1.500.000
20/01/2026,Beli domain,(250.000)

31/02/2026,Salah tanggal,100.000
05/02/2026,Salah angka,abc
03/02/2026,Pembayaran B,"2.000.000,00"
```

```ts
test('previewKas parses Indonesian formats and reports bad rows with their row number', () => {
  const p = previewKas(kasCsv, mapping);
  expect(p.rows.filter(r => !r.ok).map(r => r.row)).toEqual([5, 6]);
  expect(p.monthly).toContainEqual({ month: '2026-01', masuk: 1_500_000, keluar: 250_000 });
  expect(p.monthly).toContainEqual({ month: '2026-02', masuk: 2_000_000, keluar: 0 });
});
test('previewProjects maps statuses and defaults unmapped to berjalan', ...);
test('commitImport replaces the previous batch of the same kind', ...);
test('commitImport is refused when importLocked', ...);
test('commitImport refuses to replace a kas batch whose rows are linked to termin', ...);
test('commitImport by editor is forbidden', ...);
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** service and page (upload CSV → pick columns → preview table with errors + monthly totals → "Impor"). **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(import): CSV import for cash and projects with preview and batch replace`

---

### Task 12: Production image, backup and restore

**Files:**
- Create: `Dockerfile` (multi-stage, `output: 'standalone'`, non-root, runs migrations on start via `node dist/migrate.js` then `server.js`), `scripts/migrate.ts`, `ops/backup/Dockerfile`, `ops/backup/backup.sh`, `ops/backup/restore.sh`, `docs/DEPLOY.md`

**Interfaces:**
- `backup.sh`: `pg_dump --format=custom "$DATABASE_URL" | age -r "$BACKUP_AGE_RECIPIENT" > /tmp/<YYYY-MM-DD>.dump.age`, upload with `rclone` to `r2:$R2_BUCKET/arvatech-internal/`, then delete remote objects older than 30 days. Env: `DATABASE_URL`, `BACKUP_AGE_RECIPIENT`, `RCLONE_CONFIG_R2_*`, `R2_BUCKET`. Runs daily 02:00 WIB (EasyPanel cron or `crond` in the image).
- `restore.sh <object-name>`: download, `age -d -i $AGE_IDENTITY_FILE`, `pg_restore --clean --if-exists` into `$TARGET_DATABASE_URL`.
- `docs/DEPLOY.md`: EasyPanel steps (Postgres 17 service **without** exposed port; app service from this repo's Dockerfile; env vars; domain `admin.arvatech.id`); Google OAuth client (authorised redirect `https://admin.arvatech.id/api/auth/callback/google`); SMTP mailbox `noreply@arvatech.id` with SPF/DKIM; first admin via `npm run user:add`; backup service; restore drill.

- [ ] **Step 1: Verify image:** `docker build -t arvatech-internal .` → success; `docker run` against the compose `db` with `DATABASE_URL` → migrations applied, `GET /masuk` 200 with CSP + `X-Robots-Tag`.
- [ ] **Step 2: Backup/restore drill locally:** seed data, run `backup.sh` against a local MinIO/R2-compatible target (or a local rclone remote), restore into an empty database, compare row counts of `project`, `termin`, `cash_in`, `cash_out`, `audit_log` → identical.
- [ ] **Step 3: Commit** `chore(ops): production image, encrypted backup to R2 and restore drill`

---

### Task 13: End-to-end verification

**Files:** none

- [ ] **Step 1:** `docker compose run --rm dev npm test` → all pass; `npm run typecheck` and `npm run lint` → 0 errors; `npm run build` → success.
- [ ] **Step 2: Browser walkthrough** (dev stack + Mailpit): admin signs in by link → TOTP enrol → creates editor + viewer users → editor (separate browser profile) signs in, enrols TOTP, creates a client, a project with 2 termins, a cash in linked to termin 1, a cash out → viewer sees the dashboard numbers update, has no edit controls, and gets 403 when POSTing a server action directly (replay the editor's request with the viewer's cookies) → admin demotes the editor; the editor's next save is refused → admin resets the viewer's TOTP; viewer must enrol again → audit page shows every step.
- [ ] **Step 3:** Console has no CSP violations on `/`, `/project/[id]`, `/kas`, `/pengaturan/impor`; response headers include CSP with nonce, HSTS absent in dev.
- [ ] **Step 4:** Record results in `docs/superpowers/plans/2026-12-01-admin-dashboard-tahap-1.md` under a `## Verification log` heading and commit `docs: tahap 1 verification log`.

## Verification log

Date: 2026-12-02. Branch `feat/tahap-1` at 4605cfd. Dev stack (dev, db, db-test, mailpit) in Docker; local git-ignored `.env` with dummy secrets; browser = Claude built-in browser (one profile, so users were switched by signing out and in; the editor and replay checks also used curl with a session cookie forged for the editor against the dev DB).

**Step 1 — automated**
- PASS `npm test`: 23 files, 229 tests passed.
- PASS `npm run typecheck`: 0 errors.
- PASS `npm run lint`: 0 problems.
- PASS `npm run build`: success, 20 routes listed.

**Step 2 — walkthrough**
- PASS Admin signs in by magic link, TOTP enrol (QR + manual key, code accepted), 10 backup codes shown once, lands on dashboard.
- PASS Admin creates editor and viewer at /pengaturan/pengguna; both listed with "TOTP: belum disiapkan".
- PASS Editor signs in by link and enrols TOTP; nav has no Pengaturan link.
- PASS Editor creates client "PT Klien Uji", project "Website Uji" (Rp 10.000.000, 2 termins 4.000.000 + 6.000.000), cash in 4.000.000 linked to termin 1 (listed with "Termin 1DP"), cash out 750.000 (+ 1.000 used to capture the request). Needed a workaround, see FAIL 1.
- PASS Viewer dashboard reflects the data: kas bersih bulan ini Rp 3,2 jt (4.000.000 - 751.000), profit 2026 Rp 3,2 jt, akan ditagih Rp 6 jt, project berjalan 1 dari 1, chart shows December bars.
- PASS Viewer has no edit controls: /kas, /project, /project/[id], /klien contain no form or button besides the filters; /project/baru, /project/[id]/edit, /kas/kaitkan, /pengaturan/* render the 403 page.
- PASS Viewer replays the editor's captured server action (`Next-Action` 4078cd08..., same body) with the viewer's cookies: refused with `{"ok":false,"error":"Anda tidak punya izin untuk tindakan ini."}`, no row written. Note: refusal is an ActionResult body with HTTP 200, not an HTTP 403 status.
- PASS Admin demotes editor to viewer (UI): the editor's sessions are revoked; replaying the editor's save with the old cookie returns "Sesi Anda berakhir..."; with a freshly forged session for the now-viewer it returns "Anda tidak punya izin untuk tindakan ini."; no rows written. Before the demotion the same curl save succeeded.
- PASS Admin resets viewer's TOTP: secret, lock and sessions cleared; the viewer's next sign-in goes to /keamanan/totp (enrol again).
- PASS /pengaturan/audit lists all 12 entries (2 user create, client, project, cash in, 5 cash out, role change, TOTP reset) with WIB times.
- PASS (a) 5 wrong TOTP codes: "Terlalu banyak percobaan. Coba lagi setelah 09:50 WIB." (DB lock 02:50 UTC = 09:50 WIB, 15 min).
- PASS (b) `/masuk/totp?next=//evil.com` then a valid code lands on `/` (stays on-site).
- PASS (c, partly) 375x812: KPI cards 2 per row, table (544 px) scrolls inside its card (overflow auto, 318 px wide); viewport reset to desktop afterwards. See FAIL 2 for the page-level scroll.
- PASS (d) Cash-flow chart legend: Kas keluar red, Kas masuk green.
- PASS (e) Import preview of `tests/fixtures/kas-sample.csv` (Kas, columns mapped by hand): 5 rows, 3 ready, 2 errors; errors on rows 5 ("31/02/2026") and 6 ("abc"); totals 2026-01 masuk 1.500.000 / keluar 250.000, 2026-02 masuk 2.000.000. Import not committed.

**Step 3 — CSP / headers**
- PASS No CSP violations (no "Refused to..." console entries, no `securitypolicyviolation` events) on `/`, `/project/[id]`, `/kas`, `/pengaturan/impor`. Only console errors: dev HMR "WebSocket connection to ws://localhost:3000/_next/hmr failed" (Docker dev noise; not a CSP report).
- PASS Response has `Content-Security-Policy` with `nonce-...` + `strict-dynamic`; 23 nonce attributes in `/project/[id]` HTML; `Strict-Transport-Security` absent in dev; `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex, nofollow` present.

**Failures**
- FAIL 1: `seedDefaults` (default categories, internal client, settings row) is never called outside tests (no call in `scripts/`, `src/`, migrations, or README). On a fresh migrated DB the kategori select is empty, so no cash can be recorded (category is required) until categories exist. Worked around by running `seedDefaults(db)` once from a temp script. Fix idea: call it from `scripts/migrate.ts` (or a boot step) after migrating.
- FAIL 2: At 375 px the app header (`<header class="flex items-center gap-6 ...">`) is 512 px wide, so the document scrolls horizontally (`documentElement.scrollWidth` 512 vs `clientWidth` 375; user name and "Keluar" are off-screen). Dashboard content itself fits (main right edge 359 px). Note `innerWidth` also reported 512 here, so the literal `scrollWidth <= innerWidth` check passes while the page still scrolls sideways.

**Observations (not failures)**
- "Total nilai project 2026" is Rp 0 although the one project (no start date) is worth Rp 10.000.000; presumably year attribution uses the start date.
- The /masuk/totp step has no sign-out or "use another account" link.
- Role/active/TOTP-reset controls use `window.confirm`, so they need a real click and an accepted dialog.

**Not covered**
- Google sign-in (dummy credentials).
- A second real browser profile (users switched in one profile; editor actions after demotion driven by curl with a forged session).
- Backup-code login, the Keuangan and Kategori settings pages, project edit/delete, termin edit, cash "Kaitkan pembayaran" flow, import commit and lock ("Mulai pakai"), and the production image / HSTS in production mode.
- Any browser other than the built-in one.

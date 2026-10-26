# Business OS

One simple place for a small business to run customers, tasks, appointments, jobs, invoices and money — instead of Excel, paper and WhatsApp.

Built with Next.js 16 (App Router, server actions), React 19, TypeScript, Tailwind CSS 4 and PostgreSQL with Row Level Security.

---

## Quick start (Windows, macOS or Linux — no Docker needed)

Requirements: Node.js 20.9+ (tested on Node 24).

```bash
npm install
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env
npm run db:local              # terminal 1: starts a local PostgreSQL 18 on port 54329 (leave it running)
npm run db:migrate            # terminal 2: creates the schema
npm run db:seed               # optional: demo business with sample data
npm run dev                   # http://localhost:3000
```

`npm run db:local` downloads nothing at runtime — it uses the `embedded-postgres` package (real PostgreSQL binaries) and keeps
its data in `~/.business-os/pgdata` (outside the project, because synced folders such as OneDrive can corrupt a live database).
You can use any other PostgreSQL 14+ instead (Supabase, Neon, RDS, a local install): just point `DATABASE_URL` at it.

Demo accounts created by `npm run db:seed` are listed at the top of [`scripts/seed.ts`](scripts/seed.ts). They are for local use only.

### All commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server |
| `npm run db:local` | Local PostgreSQL for development (no Docker) |
| `npm run db:migrate` | Apply migrations in `db/migrations` to `DATABASE_URL` |
| `npm run db:migrate:test` | Apply migrations to `TEST_DATABASE_URL` (tests do this automatically) |
| `npm run db:seed` | Demo business (skips if it already exists) |
| `npm run jobs` | Run scheduled reminders once (alternative to the cron endpoint) |
| `npm test` | Unit + integration tests (needs PostgreSQL running; uses `TEST_DATABASE_URL`) |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |
| `npm run check` | typecheck + lint + tests + production build |

---

## What's in the app

| Area | What works |
| --- | --- |
| **Sign-up / sign-in** | Email + password (scrypt), DB-backed sessions (httpOnly cookie, 30 days), rate-limited login, change password |
| **Businesses** | Several businesses per user with a switcher; owner / manager / employee roles; managers get money access only if the owner enables it |
| **Team** | Invite by email (link shown to copy when email isn't configured — never pretends it was sent), roles, job titles, remove/restore access, workload (open / overdue / done) |
| **Overview** | Money in, expenses, net, unpaid invoices, active customers, tasks due today, overdue tasks, upcoming appointments, chart, "needs attention", my tasks, recent activity; today / week / month / custom range |
| **Customers** | Create, edit, archive/restore, search (name, phone digits, email, company), status & tag filters, sorting, pagination, duplicate warnings, profile with tasks, jobs, invoices, appointments, files and a full history timeline |
| **Spreadsheet import/export** | CSV template, automatic column matching (English, Hebrew, Arabic headers; comma or semicolon files), preview with per-row errors and duplicate detection, all-or-nothing import, downloadable list of rejected rows; Excel-ready CSV exports with formula-injection protection |
| **Tasks** | List and board views, My / All / Today / Upcoming / Overdue / Completed, quick add, assign, priorities, complete & reopen (with undo), filters, export; employees change status of their tasks only |
| **Appointments** | Day / week / month / list, create, edit, reschedule, cancel, completed / no-show, business-hours check, double-booking prevention (app check + database constraint), business timezone everywhere |
| **Jobs** | Kanban + list, customer, team, dates, priority, agreed price, progress from real task completion, linked tasks / appointments / invoices / expenses / files |
| **Money** | Income and expenses (with receipt upload), categories, filters, totals per currency, edit with audit trail, archive with reason, monthly summary |
| **Invoices** | Drafts with line items, discount and tax; server-side totals; issue with safe sequential numbering; partial and full payments; void payments; void invoices; printable page and PDF; issued invoices are locked by database triggers |
| **Documents** | Private uploads (10 MB, type + content checks) linked to customers, jobs or expenses; authorised downloads only |
| **Reports** | Income/expenses by month and category, invoiced amounts, overdue invoices, who owes you, team completion, one-click exports |
| **Search & quick actions** | Ctrl/⌘ K global search; "New" menu for customer, task, appointment, job, income, expense, invoice; inline "add new customer" in pickers |
| **Notifications** | In-app: task assigned, appointment assigned, overdue tasks, upcoming appointments, invoices due/overdue (scheduled job) |
| **Settings** | Business profile, default currency, timezone, date format, week start, left-to-right / right-to-left layout, business hours, invoice numbering, tax, invoice footer |

### How the numbers are calculated

- **Money in (revenue)** = money actually received in the period: income records, which include invoice payments. A payment *is* an income record linked to the invoice, so it can never be counted twice.
- **Issuing an invoice is not income.** Unpaid balances appear only under "Unpaid invoices / Still owed".
- **Expenses** = recorded expenses in the period. **Net** = money in − expenses (cash basis), default currency only.
- **Different currencies are never added together.** Each currency is shown separately; there is no conversion.
- **Invoice totals** (server-side, integer minor units): line = round(qty × price); subtotal = Σ lines; tax = round((subtotal − discount) × rate); total = subtotal − discount + tax. Rounding is half away from zero.
- **Overdue** is not stored: an issued / partially-paid invoice past its due date is shown as overdue.
- Archived income/expenses and voided payments are excluded from all totals but kept in the records.

This is an operational bookkeeping tool, not certified accounting or tax software.

---

## Architecture

```
src/
  app/                    Next.js routes
    (auth)/               sign-in, sign-up, invitation, "no business" pages
    (app)/                the signed-in app (shell + all modules)
    print/invoices/[id]   printable invoice (browser "Save as PDF" works for every language)
    api/                  CSV exports, document downloads, invoice PDF, cron, health
    actions/              server actions (thin: re-read session → call a service → refresh)
  server/                 business logic ("services"), one file per module, all server-only
    db.ts                 PostgreSQL client, withTenant() / withSystem()
    session.ts            cookies, current user/business, permission guards
  lib/                    shared pure helpers: money, time zones, CSV, validation, permissions
  components/             design system (ui/), forms, shell, module components
  proxy.ts                optimistic redirect to sign-in (real checks happen on the server)
db/migrations/            SQL migrations (schema, RLS policies, triggers)
scripts/                  local PostgreSQL, migrations, seed, scheduled jobs
tests/                    unit + integration tests (Vitest, real PostgreSQL)
```

**Request flow.** Every page and server action calls `requireCtx()` / `runAction()`, which reads the session cookie, loads the user's
*active* membership for the chosen business from the database (never trusting a business id, role or price from the browser), and
passes a context to the service. Services validate input with Zod, check the central permission rules (`src/lib/permissions.ts`)
and run their SQL inside `withTenant()`:

```sql
begin;
select set_config('app.user_id', '<verified user id>', true);
set local role app_user;          -- restricted role: Row Level Security now applies to every query
...                               -- the service's queries
commit;
```

### Database schema (PostgreSQL)

| Table | Purpose |
| --- | --- |
| `users`, `sessions`, `rate_limits` | Accounts (scrypt hashes), sessions (SHA-256 of token), login throttling. **Not accessible to `app_user`.** |
| `businesses` | Business profile and settings (currency, timezone, hours, invoice numbering, tax) |
| `memberships` | User ↔ business, role, active/inactive, money access, job title |
| `invitations` | Hashed, expiring, single-use invite tokens bound to an email |
| `customers` | CRM records; tags array; normalised phone digits for search/duplicates; archive |
| `projects`, `project_members` | Jobs and the team on them |
| `tasks` | Tasks with status, priority, assignee, due date, customer/job links |
| `appointments` | Time-ranged appointments; **exclusion constraint** prevents double booking per team member |
| `invoices`, `invoice_items` | Invoices (bigint minor units, explicit currency), line items |
| `income_records` | Every amount received, including invoice payments (`invoice_id`); idempotency keys |
| `expenses` | Spending, optional job link; receipts are documents |
| `documents` | File metadata; content lives in private storage |
| `activity_events` | Append-only audit/activity log (no update/delete) |
| `notifications` | In-app notifications with de-duplication keys |
| `people` (view) | Names/emails of members of the current business only |

All business tables carry `business_id` and use **composite foreign keys** `(business_id, x_id)`, so a record can never point
to another business's record. Money columns are `bigint` minor units with a `char(3)` currency code.

---

## Security model

- **Tenant isolation in the database.** Row Level Security policies on every business table, based on verified membership
  (`app.is_member`, `app.is_staff`, `app.can_finance`, `app.can_see_customer`, …). Even a query that forgets its
  `where business_id = …` returns nothing from other businesses (covered by tests).
- **Roles enforced twice**: in the service layer (clear error messages) and in RLS/triggers (defence in depth). Employees see
  only their tasks/appointments and the customers/jobs they work on; a trigger stops them editing anything but the status of tasks they
  didn't create. Money tables require owner or manager-with-money-access.
- **Financial integrity**: issued invoices and their lines are locked by triggers; invoices, income, expenses and the activity log
  can't be deleted (archive/void instead); invoice rows are locked during payments; payments can't exceed the balance; idempotency
  keys stop double submissions; invoice numbers are allocated under a row lock.
- **Auth**: scrypt password hashing, constant-time comparison, dummy hash for unknown emails, DB-backed rate limits on sign-in and
  sign-up, httpOnly + SameSite=Lax cookies (Secure in production), server actions protected by Next.js origin checks. Forms always
  POST, so passwords can never end up in a URL.
- **Files**: stored outside the web root, random keys, size/type/magic-byte checks, downloaded only through an authorised route
  with `Content-Disposition: attachment`, `nosniff` and a sandbox CSP.
- **Output safety**: CSV formula-injection protection, no stack traces or SQL errors shown to users, security headers
  (`X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`).
- **Audit trail**: important customer, task, appointment, job, money, invoice, payment, document and team actions are logged with actor
  and safe metadata (no passwords, tokens or card data).

Remaining risks / not yet done: no 2FA or password-reset email flow yet (needs email delivery); no virus scanning of uploads;
rate limiting is per-IP + per-account in the database (add a CDN/WAF limit for large deployments); no Content-Security-Policy for
app pages yet; the local file storage adapter needs a persistent disk (or an S3/Supabase adapter) on serverless hosts.

---

## Deployment

1. **Database**: any PostgreSQL 14+ with the `btree_gist` extension (Supabase, Neon, RDS, Azure, self-hosted).
   Create a UTF-8 database and set `DATABASE_URL` to a role that will own the tables (on Supabase: the `postgres` role, session-mode
   connection string). Run `npm run db:migrate` once per release (it is safe to re-run).
2. **App**: `npm ci && npm run build && npm start` on any Node 20.9+ host (Railway, Render, Fly.io, a VPS) or deploy to Vercel.
   Set `APP_URL` (https), `CRON_SECRET`, `STORAGE_DIR` (persistent disk) and optionally `RESEND_API_KEY` + `EMAIL_FROM`.
3. **Scheduled reminders**: call `GET /api/cron` with `Authorization: Bearer $CRON_SECRET` every 15–60 minutes
   (`vercel.json` already does this on Vercel when `CRON_SECRET` is set), or run `npm run jobs` from cron/Task Scheduler.
4. **Files on serverless hosts**: local disk is not persistent on Vercel. Implement the `FileStorage` interface in
   `src/server/storage.ts` for S3/R2/Supabase Storage (private bucket) before relying on uploads there.
5. Health check: `GET /api/health`.

### Data deletion policy

- Users can export all their business data (CSV) at any time from Reports.
- Inside the app, financial records, invoices, payments and the activity log are never hard-deleted — they are archived or voided so
  the books stay complete. Customers, jobs, tasks and documents are archived (hidden) rather than destroyed.
- Removing a team member deactivates their access immediately; their past actions remain attributed in the history.
- Permanent deletion of a business or account (e.g. a GDPR erasure request) is an administrator operation: export the data, then delete
  the business's rows in one transaction (the foreign keys are `restrict`, so nothing is removed by accident) and delete its folder in
  `STORAGE_DIR`. Automating this as an in-app "close business" flow is listed under next steps.

---

## Optional integrations

| Integration | Status |
| --- | --- |
| Email (Resend) | Used for invitations when `RESEND_API_KEY` + `EMAIL_FROM` are set; otherwise the app shows the invite link to share |
| Online payments | Not connected. `src/server/payments/provider.ts` defines the adapter; a provider must verify its signed webhook and then call `recordPayment()`. Card data is never stored |
| SMS / WhatsApp / AI | Not implemented; nothing in the UI claims otherwise |
| Calendar sync | Not implemented |

## Localisation

All layout uses logical CSS properties (`ms-`/`me-`, `ps-`/`pe-`, `start`/`end`), and Settings → *Layout direction* switches the whole
app to right-to-left for Hebrew/Arabic. User data in any language is stored and searched correctly (UTF-8, Unicode case rules). The
interface text itself is English today; translating it is the next localisation step.

## Testing

`npm test` runs 54 tests against a real PostgreSQL database (`TEST_DATABASE_URL`, wiped per test file): money arithmetic, CSV parsing
and injection protection, timezones/DST, route protection, authentication and rate limiting, tenant isolation (including direct SQL
under RLS), owner/manager/employee permissions, customer CRUD/search/duplicates, CSV import/export, task assignment and completion,
appointment conflicts and business hours, invoice totals, numbering under concurrency, partial/full payments, duplicate payment
prevention, voiding rules, dashboard/report consistency, document authorisation and scheduled reminders.

The end-to-end workflows (A–F) were also exercised manually in the browser; there is no automated browser test suite yet.

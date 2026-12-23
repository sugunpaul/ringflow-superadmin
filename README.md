# RingFlow Super Admin

The internal console for running the RingFlow platform: clients, leads, plans and subscriptions, invoices and payments, usage, integrations status, support, notifications, audit logs and platform settings. It is served at `/super-admin` and shares the `ringflow` MongoDB database with the Phase 1 apps (`ringflow-main`, `ringflow-admin`, `ringflow-backEnd`).

Stack: Next.js 16 (App Router, Cache Components), TypeScript, MongoDB with Mongoose, Zod, bcryptjs.

## Setup

```bash
npm install
cp .env.example .env.local        # then fill in MONGODB_URI and the rest
npm run db:setup                  # collections, validators, indexes (idempotent)
SUPER_ADMIN_PASSWORD='…' npm run setup:super-admin -- --email you@company.com --name "Your Name"
npm run dev                       # http://localhost:3002/super-admin
```

Super Admins exist only through `setup:super-admin`, run on a server with database access. There is no sign-up page and no API that grants the role. Without `--verified`, the script prints a verification link; the account can't sign in until the email is verified. With no `EMAIL_SERVER` in development, emails (verification, password reset, client invitations) are written to the server log instead of sent. In production, `EMAIL_SERVER` and `EMAIL_FROM` are required, and sending fails without them.

For a local database with transactions, run `npm run db:local` (an in-memory MongoDB replica set on port 27017, data in `.data/`) and set `MONGODB_URI=mongodb://127.0.0.1:27017/?replicaSet=rs0`.

### Demo data

```bash
DEMO_USER_PASSWORD='…' npm run seed:demo          # add --reset to rebuild the two demo organizations
```

Creates two independent organizations, **Sunrise Hotel** and **Green Valley Resorts**, with users, calls, WhatsApp messages, enquiries, usage, subscriptions, invoices, tickets and five sample leads. Everything is `isSample: true` and shows a SAMPLE DATA badge. Demo integrations are `demo_only` and never live. The seed is idempotent and refuses to run when `NODE_ENV=production`. Demo client passwords come from `DEMO_USER_PASSWORD`; none appear in the frontend.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js on port 3002 |
| `npm run check` | typecheck + lint + tests |
| `npm test` | Node test runner against an in-memory replica set (no external database needed) |
| `npm run db:setup` | Create collections, validators and indexes |
| `npm run setup:super-admin` | Create a Super Admin (`--email`, `--name`, `--verified`; password from `SUPER_ADMIN_PASSWORD`) |
| `npm run seed:demo` | Seed the demo organizations (`--reset` to rebuild) |
| `npm run db:local` | Local MongoDB replica set for development |

## How it's put together

```
app/super-admin/(auth)/      login, forgot/reset password, verify email (public)
app/super-admin/(console)/   every console page; layout = sidebar, top bar, search, alerts
app/api/super-admin/         REST API (all JSON, all validated with Zod)
lib/db/                      connection, Mongoose models, schema setup (validators + indexes)
lib/services/                business logic and aggregation pipelines (server only)
lib/api/middleware.ts        authenticateUser, requireSuperAdmin, requireOrganizationMembership,
                             requireClientAdmin, requirePermission, rate limits, CSRF, errors
lib/auth/                    sessions, password hashing, rate limiting, page guards
lib/validation/              Zod schemas shared by the API and the pages
scripts/                     setup, seed and local database scripts
tests/                       auth, RBAC, clients, analytics, operations, seed and schema tests
```

Pages are Server Components that call `lib/services` directly after `requireSuperAdminPage()`. Forms post JSON to the API with `components/console/api-form.tsx`, so every change goes through the same validation, authorization, rate limiting and audit logging.

## Security model

- **Sessions:** a random token in an `HttpOnly`, `SameSite=Strict` cookie (`Secure` in production). Only its SHA-256 hash is stored (`super_admin_sessions`). Sessions have an absolute lifetime and an idle timeout, both set in Platform settings. Logout and password changes revoke sessions.
- **Role checks:** every request re-reads the user from the database. The role is never taken from the request, the cookie or the frontend. `proxy.ts` only redirects visitors without a cookie. The real checks are in the API middleware and in each page.
- **Input:** strict Zod objects (unknown keys rejected), `$`-prefixed and dotted keys rejected (NoSQL injection), ObjectIds validated before any query (400), search text regex-escaped.
- **CSRF:** `SameSite=Strict` cookies, an Origin / `Sec-Fetch-Site` check, and JSON-only bodies (415 otherwise).
- **Rate limits** (MongoDB-backed) on sign-in, password reset, verification, client creation, invitations, broadcasts and settings.
- **Tenant isolation:** client-scoped API routes take the organization from the URL path, never from the body. Tenant middleware checks membership, role, permission and suspension.
- **Secrets:** server-only modules (`import "server-only"`). Only `NEXT_PUBLIC_APP_NAME` / `NEXT_PUBLIC_APP_URL` reach the browser. Provider credentials are never queried by this app.
- **Audit:** client-level actions go to `audit_logs` (shared with Phase 1); platform-level actions go to `platform_audit_logs`. The console reads them only.
- **Database user:** give this app a MongoDB user with `readWrite` on the `ringflow` database only (no cluster or admin roles).

## Payments

No payment gateway is connected. Payments are recorded manually against invoices. `lib/services/payment-providers.ts` defines the provider interface a gateway (Stripe, Razorpay…) would implement, and payments carry a unique `(provider, providerReference)` so webhook retries can't double count.

## Known limitations

- **Phase 1 lead validator:** `ringflow-main` and `ringflow-backEnd` re-apply their `leads` validator on startup and don't allow the `qualified` status or the `manual` source. Add both there, or those writes fail on the shared database.
- **Suspension in the client workspace:** suspension is enforced by this app's tenant middleware. The Phase 1 workspace (`ringflow-admin/lib/auth/workspace.ts`) does not check organization status yet.
- **Settings not yet enforced:** `maintenanceMode` and `allowClientSignups` are stored for the client apps but not enforced. The notification email toggles are stored, but those emails are not sent yet.
- **Not-found status codes:** an unknown or malformed id on a console page shows the not-found page, but with HTTP 200, because the page streams. The API returns 400/404.
- **Live integrations:** Exotel and WhatsApp are not connected (by design for this phase).

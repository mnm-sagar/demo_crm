# Warrgyizmorsch — Multi-Tenant SaaS CRM

A focused MERN multi-tenant SaaS CRM: JWT auth + RBAC, database-backed
subscription plans with backend-enforced feature gating, Razorpay Test
Mode billing with real signature verification, and tenant-isolated lead
and user management.

Backend: Node/Express/Mongoose (`server/`). Frontend: React/Vite (`client/`).

For the full architecture, data model, API map, and the deliberate design
decisions behind it, see **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.
For the final acceptance/QA evidence (every requirement, with live
request/response proof), see **[docs/QA_REPORT.md](docs/QA_REPORT.md)**.

---

## 1. Prerequisites

- **Node.js 18+** and npm
- **MongoDB, running as a replica set** — `register-company` uses a
  multi-document Mongo transaction, which a standalone `mongod` cannot
  run. Either:
  - **MongoDB Atlas** (a replica set by default — easiest), or
  - a local **single-node replica set**:
    ```
    mongod --replSet rs0 --dbpath <your-data-dir>
    mongosh --eval "rs.initiate()"
    ```
- A **Razorpay Test Mode** account (free) for `RAZORPAY_KEY_ID` /
  `RAZORPAY_KEY_SECRET` — https://dashboard.razorpay.com/app/keys (make
  sure "Test Mode" is toggled on before copying keys).

## 2. Setup

```bash
# 1. Install every dependency. server/ and client/ are both npm
#    workspaces of this root package, so this one command covers both and
#    puts everything in a single root node_modules/ — there is no
#    per-package install step and no second lockfile.
npm install

# 2. Configure the backend
cp server/.env.example server/.env
# then edit server/.env and fill in:
#   MONGO_URI            (replica-set connection string, see §1)
#   JWT_SECRET            (any long random string — see the comment
#                          in server/.env.example for a one-liner to
#                          generate one)
#   RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET   (Test Mode keys, see §1)

# 3. Configure the frontend (optional — the default already matches
#    the backend's default port)
cp client/.env.example client/.env
```

`server/.env` and `client/.env` are git-ignored — never commit them.
See `server/.env.example` and `client/.env.example` for every variable the
app reads — those two are the only templates, and nothing is configured
outside of them.

## 3. Seed the database

```bash
npm run server:seed          # or: cd server && npm run seed
```

Idempotent — safe to re-run. Creates (if not already present):

- A **Super Admin** account (`admin@example.com`) with a dev-only
  password **printed to the console on that first run** (see
  `server/src/utils/seed.js` if you need to read it again — the value is
  clearly marked dev-only and is not a real secret, but it is
  intentionally not repeated in this document).
- The two required plans, **Lead Management (₹499/year, `LEAD_MANAGEMENT`)**
  and **Full CRM (₹1,099/year, `LEAD_MANAGEMENT` + `USER_MANAGEMENT`)**.

## 4. Run it

Two terminals:

```bash
# Terminal 1 — backend, http://localhost:5050
npm run server:dev            # or: cd server && npm run dev

# Terminal 2 — frontend, http://localhost:5173
npm run client:dev            # or: cd client && npm run dev
```

Both are workspace passthroughs defined in the root `package.json`; run
them from the repo root, or `cd` into the package and use its own script —
either works, since the dependencies live in the shared root
`node_modules/`.

Confirm the backend and its DB connection are up:

```bash
curl http://localhost:5050/health
# {"success":true,"data":{"status":"ok","db":{"state":"connected","readyState":1}}}
```

> **Windows note:** if you see a log line like `[mongo] initial connection
> failed with a DNS-shaped error ... retrying once with public DNS
> resolvers` — that's an intentional, tested fallback in
> `server/src/config/db.js` for local resolver configs that break
> `mongodb+srv://` SRV lookups (seen on some Windows/VPN setups). It is
> expected behavior, not a bug; the connection succeeds on the retry.

Then open **http://localhost:5173**.

## 5. Test credentials

- **Super Admin:** `admin@example.com` / the password printed by
  `npm run seed` on its first run (§3 above). Never hardcoded here.
- **Tenant Owner / Tenant User:** there are no pre-seeded tenant
  accounts — register a company through the UI (`/register`) to create
  one. This is deliberate: it's also the first step of the demo (§7)
  and exercises the real registration → payment flow end to end.

## 6. Running tests

```bash
npm run server:test          # or: cd server && npm test
```

268/268 tests pass by default. Four integration suites
(`auth.integration.test.js`, `billing.integration.test.js`,
`leads.integration.test.js`, `multitenancy.integration.test.js`) also
contain real, assertion-bearing live-MongoDB tests that are gated behind
`RUN_LIVE_DB_TESTS=1` (skipped by default for portability — no assumption
of a reachable external Mongo in CI):

```bash
cd server && RUN_LIVE_DB_TESTS=1 npx jest tests/multitenancy.integration.test.js tests/leads.integration.test.js tests/billing.integration.test.js --verbose
```

```bash
npm run client:build         # or: cd client && npm run build
```

## 7. Demo steps

All three flows below are independently verified live in
[docs/QA_REPORT.md](docs/QA_REPORT.md) §4 (exact requests/responses); the
steps below are how to walk through them in the browser.

### Demo 1 — ₹499 Lead Management plan

1. `/register` → fill in a new company/owner → choose **Lead Management (₹499)**.
2. On `/payment`, complete Razorpay Test Mode checkout — card
   `4100 2800 0000 1007`, any future expiry, any CVV. This is a real
   Checkout.js flow; the backend independently re-verifies the HMAC
   signature before activating anything (never trusts "success" from the
   frontend alone).
3. Land on `/dashboard` — plan, tenant, and expiry are shown.
4. `/leads` — create a few leads, search, filter by status/source,
   paginate, change a lead's status, assign it, edit it, delete one.
5. Try `/users` — the nav item is locked in the UI. To prove the backend
   (not just the UI) enforces this, open devtools/curl and call
   `GET /api/users` with the same session's token directly — it returns
   `403 FEATURE_NOT_AVAILABLE`, not a UI-only restriction.

### Demo 2 — ₹1,099 Full CRM plan

1. Register a **second** company, this time choosing **Full CRM (₹1,099)**.
2. Complete Razorpay Test Mode checkout as above.
3. `/users` now works: create a tenant user, deactivate them, delete them.
4. `/leads` — create leads and assign them to the new tenant user.

### Demo 3 — Tenant isolation

1. While logged in as Tenant A (Demo 1), open devtools/curl and copy a
   real lead id from Tenant B's (Demo 2) `/leads` list.
2. Call `GET /api/leads/<Tenant B's lead id>` using Tenant A's token —
   `404`, not Tenant B's data. Same result for `PATCH`, `PATCH .../status`,
   `PATCH .../assignment`, and `DELETE` on that id, in both directions,
   and for `/api/users/:id` between two Full CRM tenants.
3. `GET /api/leads` as each tenant only ever returns that tenant's own
   leads — zero cross-contamination.

### Super Admin

Log in as the seeded Super Admin (§5) and visit `/admin/plans` (create,
edit, activate/deactivate plans — all DB-backed, not hardcoded) and
`/admin/tenants` (view/suspend/reactivate tenants; suspending one
immediately blocks that tenant's API access on its very next request).

---

## 8. Architecture & the strongest engineering decisions

Full detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The
short version, for a reviewer who wants the highlights without reading
the whole codebase:

- **Tenant isolation is structural, not incidental.** Every tenant-owned
  query is scoped by `tenantId` derived server-side from the JWT-
  authenticated, DB-reloaded user — never from `req.body`, `req.query`,
  `req.params`, or any client-supplied field. Single-document
  read/update/delete/assign/status operations use one atomic,
  tenant-scoped filter (`findOneAndUpdate({ _id, tenantId }, ...)`) —
  never "find by id, then check tenant, then write" — which closes off
  the TOCTOU gap that pattern invites. See
  `server/src/utils/tenantScope.js` and
  `server/src/middleware/tenantContext.js`.
- **Feature gating is backend-authoritative.** `requireFeature(...)`
  re-derives the tenant's active Subscription and Plan from MongoDB on
  every single request — nothing about plan/feature access is cached in
  the JWT. A ₹499 Lead Management subscriber gets `403
  FEATURE_NOT_AVAILABLE` calling `/api/users` directly via curl, even
  though the frontend never renders a Users link for that plan; a
  downgraded or suspended tenant loses access on its very next request,
  not at token expiry. See `server/src/middleware/requireFeature.js`.
- **Payment activation only follows real signature verification.** The
  Razorpay order amount is always `plan.price` read from MongoDB at
  order-creation time (the client cannot supply a price — the create-order
  validator has no such field). `POST /api/billing/verify` computes the
  HMAC-SHA256 signature server-side with `RAZORPAY_KEY_SECRET` (which
  never leaves the server — only `RAZORPAY_KEY_ID` reaches the browser)
  and only activates a subscription on a genuine match; an invalid
  signature leaves the subscription `PENDING`. Verification is
  idempotent (unique index + status compare-and-swap), so a retried or
  double-submitted verify call cannot double-activate or extend a
  subscription. See `server/src/services/billingService.js`.
- **Route guards in the frontend are UX, not security.** `ProtectedRoute`
  / `RoleRoute` / `FeatureRoute` (`client/src/routes/`) hide screens a
  user can't use, but every one of them says so in its own comments:
  the backend middleware chain is the actual authorization boundary, and
  every capability shown or hidden in the UI is independently re-checked
  server-side.

Known, deliberate tradeoffs (see docs/ARCHITECTURE.md §8 for the full
reasoning): logout invalidates *all* sessions for a user (a `tokenVersion`
bump, not a per-device blocklist); the JWT is held in memory only on the
frontend (a hard refresh logs the user out); access tokens are
short-lived (`JWT_EXPIRES_IN=15m`) with no refresh-token flow, both
accepted as reasonable for this assignment's scope.

## 9. API overview

**Runnable API documentation: [docs/postman/](docs/postman/)** — a Postman
collection covering all 32 routes (42 requests, 8 folders) with request bodies,
field rules, error codes, and auto-captured tokens/ids. It also carries a
**Security checks** folder of requests that are *supposed* to fail — cross-tenant
reads, feature-gate bypasses, forged prices, invalid signatures — each asserting
the exact status and error code, so a green run is evidence the guarantees below
actually hold. Import it into Postman, or drive it from the CLI with newman.

Full map with middleware chains: docs/ARCHITECTURE.md §6. Summary:

| Area | Routes | Guarded by |
|---|---|---|
| Auth | `POST /api/auth/register-company`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | public / JWT |
| Plans (public) | `GET /api/plans` | public (active plans only) |
| Billing | `POST /api/billing/create-order`, `POST /api/billing/verify`, `GET /api/billing/subscription`, `GET /api/billing/payments` | JWT (+ owner role for create-order/payments) |
| Tenant users | `GET/POST /api/users`, `GET/PATCH/DELETE /api/users/:id`, `PATCH /api/users/:id/status` | JWT + `TENANT_OWNER` + `USER_MANAGEMENT` feature |
| Leads | `GET/POST /api/leads`, `GET/PATCH/DELETE /api/leads/:id`, `PATCH /api/leads/:id/assignment`, `PATCH /api/leads/:id/status` | JWT + tenant role + `LEAD_MANAGEMENT` feature |
| Super Admin | `GET/POST/PATCH /api/admin/plans*`, `GET/PATCH /api/admin/tenants*`, `GET /api/admin/payments`, `GET /api/admin/stats` | JWT + `SUPER_ADMIN` (structurally separate router — never tenant-scoped) |

Response envelope: `{ success: true, data }` on success, `{ success:
false, message, code }` on failure — see CLAUDE.md §17.

## 10. Project structure

```
crm/
├── server/     Express/Mongoose API — src/{config,controllers,middleware,
│               models,routes,services,utils,validators}, tests/
├── client/     React/Vite SPA — src/{api,components,context,hooks,
│               layouts,pages,routes,utils}
├── docs/       ARCHITECTURE.md (design/decisions), QA_REPORT.md (acceptance
│               evidence), postman/ (runnable API documentation)
├── CLAUDE.md   Project requirements/instructions this build follows
└── .claude/    Claude Code agent definitions used to build this project
```

## 11. About the build process

This project was built with Claude Code using a sequence of specialist
agents (architect → backend-core → auth-rbac → multitenancy-security →
billing-razorpay → leads → frontend → integration → security-review →
test-qa → demo-polish), orchestrated per `CLAUDE.md` and `WORKFLOW.md`.
Those files, and `.claude/agents/*.md`, describe that process in detail
if you want to see how the requirements map to the implementation
sequence — they're development-process documentation, not part of the
running application.

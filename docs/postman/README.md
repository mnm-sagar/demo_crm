# Postman collection

Complete, runnable API documentation for the CRM backend — all 32 routes,
grouped into 8 folders, with request bodies, field rules, error codes, and
assertions.

| File | What it is |
|---|---|
| `warrgyizmorsch-crm.postman_collection.json` | The collection — 42 requests across 8 folders |
| `warrgyizmorsch-crm.postman_environment.json` | The 4 values you fill in |

## Import and run

1. Postman → **Import** → drop both files in.
2. Select **Warrgyizmorsch CRM — Local** from the environment picker (top right).
3. Start the backend (`npm run server:dev`) and seed it once (`npm run server:seed`).
   The seed prints a dev-only Super Admin password on its first run — paste it into
   the `superAdminPassword` environment variable. It is deliberately not committed.
4. Run **`2. Plans (public)` → List public plans**, then
   **`1. Auth` → Register company**. Between them they populate the plan ids, your
   JWT, and the tenant id, so everything else works without pasting anything.

Prefer the CLI? The collection runs under [newman](https://github.com/postmanlabs/newman) as-is:

```bash
npx newman run docs/postman/warrgyizmorsch-crm.postman_collection.json \
  -e docs/postman/warrgyizmorsch-crm.postman_environment.json \
  --env-var "superAdminPassword=<from npm run server:seed>" \
  --folder "0. Health" --folder "2. Plans (public)"
```

## Folders

| # | Folder | Notes |
|---|---|---|
| 0 | Health | Liveness + DB connectivity. Mounted at the root, not under `/api`. |
| 1 | Auth | Onboarding, login, `/me`, logout. Rate-limited. |
| 2 | Plans (public) | The pricing catalogue. Run first — it captures both plan ids. |
| 3 | Billing | Razorpay Test Mode order creation and HMAC verification. |
| 4 | Leads | Tenant-scoped CRUD, search, filter, pagination, assignment, status. |
| 5 | Users | Team management — Full CRM plan only. |
| 6 | Super Admin | Platform administration. Uses a separate token. |
| 7 | Security checks | **Requests that are supposed to fail.** See below. |

## Folder 7 is the interesting one

Every request in **Security checks** asserts a specific failure — a cross-tenant
lead read returning `404` rather than `403`, a Lead-Management tenant hitting the
Users API and getting `403 FEATURE_NOT_AVAILABLE`, a forged signature leaving the
subscription inactive, a tampered price being ignored in favour of the database
one. A green run there is evidence the guarantees in
[`../ARCHITECTURE.md`](../ARCHITECTURE.md) hold, not just that they are written
down.

Two of them need setup before they mean anything: paste another tenant's real
lead id into `foreignLeadId`, and hold a `TENANT_USER` token for the
self-escalation check. Each request's description says so.

## Where variables live

The environment holds **only what you fill in** — `baseUrl`, `superAdminEmail`,
`superAdminPassword`, `foreignLeadId`. Everything captured at run time (tokens,
created ids) lives in **collection** scope, written by the test scripts.

That split is load-bearing. Postman resolves environment variables *before*
collection ones, so a key present in both with an empty environment value shadows
whatever a script stored — `{{token}}` would keep resolving to `""` even after a
successful login. Keeping the captured keys out of the environment file is what
prevents it. The collection also ships working defaults for `baseUrl` and
`superAdminEmail`, so it runs standalone with no environment selected at all.

## Keeping it honest

Paths and methods here were diffed against the live Express router stack — all 42
requests resolve to a real route, and all 32 routes are covered. Response shapes
the test scripts rely on were checked against actual responses from a running
server.

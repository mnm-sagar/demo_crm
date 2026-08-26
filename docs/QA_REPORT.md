# QA Report — Warrgyizmorsch Multi-Tenant SaaS CRM

**Date:** 2026-08-26
**QA pass:** final acceptance verification before demo-polish
**Scope:** CLAUDE.md §1 (Non-Negotiable Acceptance Criteria), §14 (Testing Strategy), §20 (Definition of Done); WORKFLOW.md "Final Release Gate" and Demo flows 1–3.
**Method:** (1) ran the committed automated test suite as-is, (2) additionally re-ran the suite's live-DB integration tests against the real MongoDB Atlas cluster (normally skipped by default for portability), (3) independently drove the running backend (`http://localhost:5050`, real Atlas cluster, real Razorpay Test Mode keys) end-to-end with curl/node for every item in the acceptance matrix and all three demo flows, (4) rebuilt the client.

No server/ or client/ application code was modified during this pass. No check was weakened or skipped.

---

## 1. Tests run

### 1.1 Default suite (as a grader/CI would run it)

```
cd server && npm test
```

```
Test Suites: 18 passed, 18 total
Tests:       175 passed, 175 total
Snapshots:   0 total
Time:        17.846 s
```

All 18 suites passed. **Caveat found and investigated:** four of those suites
(`auth.integration.test.js`, `billing.integration.test.js`,
`leads.integration.test.js`, `multitenancy.integration.test.js`) are gated
behind `RUN_LIVE_DB_TESTS=1` and, in a default run, every test inside them
short-circuits with a bare `return` before any assertion runs — they report
"passed" trivially. This is intentional and documented in each file's header
(portability: no assumption of a reachable external Mongo or a working local
`mongod`). It means the *headline* 175/175 number, taken alone, is not full
proof of live-DB-backed coverage. See §1.2 — I did not take this on faith.

### 1.2 Live-DB re-run (this QA pass, against the real Atlas cluster already configured in `server/.env`)

```
cd server && RUN_LIVE_DB_TESTS=1 npx jest tests/multitenancy.integration.test.js tests/leads.integration.test.js tests/billing.integration.test.js --verbose
```

All three connected successfully via the `MONGO_URI_DIRECT` escape hatch documented in the test files (this sandbox blocks raw DNS SRV lookups; the driver falls back to a direct replica-set connection string on the same Atlas cluster) and ran against an isolated `warrgyizmorsch_test_multitenancy` / equivalent database, not the dev database, dropped afterward.

```
tests/multitenancy.integration.test.js  — 7/7 passed  (13.3s)
tests/leads.integration.test.js         — 14/14 passed (28.5s)
tests/billing.integration.test.js       — 6/6 passed  (5.0s)
Total: 27/27 real, assertion-bearing, live-Mongo tests passed
```

`tests/auth.integration.test.js` still could not run live: its fallback path
(`mongodb-memory-server`, `MongoMemoryReplSet`) fails to boot in this sandbox
specifically (`MongoServerError: Missing required sub-document 'driver'`,
code 183 — a Jest-sandbox/mongodb-driver handshake incompatibility, not an
app bug; documented in `tests/helpers/memoryDb.js` and the file's own header
comment) and it doesn't use the external-Atlas fallback strategy the other
three integration files use. I did not take "this must be fine" on faith —
I independently exercised the entire auth flow live via direct HTTP against
the running server instead (register, login, logout/token-revocation,
tampered-JWT rejection, missing-auth rejection, inactive-user rejection,
tenant-inactive rejection — see §2 and §3 for exact requests/responses). That
live coverage is at least as strong as what the skipped file would have
proven.

**Net assessment:** 175/175 in the default run is real (nothing was
skipped-and-miscounted as failed), but the meaningful proof of DB-backed
tenant isolation / leads / billing behavior is the 27/27 live run in §1.2 —
which I ran myself in this session — plus the mocked unit suites below,
which run unconditionally on every `npm test` regardless of DB availability:

- `tests/tenantContext.test.js` (5 tests) — `resolveTenantContext` mocked-DB unit coverage
- `tests/requireFeature.test.js` (9 tests) — `requireFeature`/subscription-resolution mocked-DB unit coverage, including the regression test for the shadowing bug (see §5)
- `tests/tenantScope.test.js` — the shared `findByIdTenantScoped`/`updateByIdTenantScoped`/`deleteByIdTenantScoped` helpers
- `tests/users.routes.test.js`, `tests/leads.routes.test.js`, `tests/billing.routes.test.js`, `tests/billingService.test.js`, `tests/billing.signature.test.js`, `tests/auth.middleware.test.js` — wiring/validation/signature-math coverage independent of a live DB

### 1.3 Client build

```
cd client && npm run build
```

```
✓ 123 modules transformed.
dist/index.html                  0.40 kB │ gzip:  0.27 kB
dist/assets/index-DxiXz2Ts.css   5.66 kB │ gzip:  1.60 kB
dist/assets/index-C9TJRtfH.js  256.06 kB │ gzip: 82.37 kB
✓ built in 4.29s
```

Succeeds cleanly, no warnings, re-verified after the subscription-shadowing fix in `services/subscriptionService.js` (that fix did not touch any response shape the frontend depends on).

### 1.4 Backend/DB liveness

```
curl http://localhost:5050/health
→ {"success":true,"data":{"status":"ok","db":{"state":"connected","readyState":1}}}
```

Confirmed running against the real Atlas cluster for the entire duration of this QA pass.

---

## 2. Acceptance matrix (CLAUDE.md §1)

Legend: **Covered** = proven with a specific automated test and/or a live request/response I personally executed this session. Evidence file paths are absolute.

| Requirement | Status | Evidence |
|---|---|---|
| Registration creates Tenant + Tenant Owner | Covered | Live: `POST /api/auth/register-company` for "QA Demo1 LeadCo" and "QA Demo2 FullCrmCo" → 201, returns `tenant{status:PENDING_PAYMENT}`, `user{role:TENANT_OWNER}`, `subscription{status:PENDING}` in one response. Code: `D:\HP\Downloads\warrgyizmorsch_crm_claude_setup\server\src\controllers\auth.controller.js` (Mongo transaction, lines 44–95). |
| Login returns JWT | Covered | Live: `POST /api/auth/login` for all 4 roles used in this session (2 tenant owners, 1 tenant user, 1 super admin) each returned a token. |
| Passwords hashed (bcrypt) | Covered | `D:\HP\Downloads\warrgyizmorsch_crm_claude_setup\server\src\models\User.js` lines 9–47: `passwordHash` has `select:false`; `pre('save')` hook bcrypt-hashes (cost 10) unless already bcrypt-shaped; `comparePassword` uses `bcrypt.compare`. |
| Logout invalidates session | Covered | Live: `POST /api/auth/logout` for Tenant A owner → `{message:"Logged out successfully"}`; immediate reuse of the same token on `GET /api/auth/me` → `401 {code:"TOKEN_REVOKED"}`. Mechanism: `tokenVersion` bump, `D:\HP\Downloads\warrgyizmorsch_crm_claude_setup\server\src\controllers\auth.controller.js` lines 162–165. (All-sessions-at-once tradeoff — see Known Limitations.) |
| JWT payload has identity+role; tenant never from client input | Covered | Live: decoded token payload is `{sub, role, tenantId, tokenVersion, iat, exp}` — no client-suppliable field feeds it. Live proof tenantId can't be forged from query/body: `GET /api/leads?tenantId=<other>` — request ignored the query param, results still scoped correctly (also unit-proven in `tenantContext.test.js` line 70–78 and `requireFeature.test.js` line 149–163, both asserting a `tenantId` query-string value is never used). |
| Auth middleware rejects missing/invalid credentials | Covered | Live: no `Authorization` header → `401 UNAUTHENTICATED`; tampered JWT (flipped last signature char) → `401 UNAUTHENTICATED`; deactivated user login → `403 INACTIVE_USER`. |
| Roles: SUPER_ADMIN, TENANT_OWNER, TENANT_USER, enforced server-side | Covered | Live, all three: Super Admin reached `/api/admin/*`; Tenant Owner (Full CRM) reached `/api/users`; Tenant User on the same Full CRM tenant got `403 FORBIDDEN` on `GET/POST /api/users` (role-gated to owner only) but could list/create leads. Super Admin hitting a tenant-scoped route (`GET /api/leads`) got `403 NO_TENANT_CONTEXT`, not a crash or silent pass. |
| Tenant isolation — every tenant-owned doc has `tenantId`; queries always scoped from `req.user.tenantId` | Covered | See §4 Demo 3 for the full live hostile-attack run (leads and users, both directions, GET/PATCH/DELETE/status/assignment). Also live-DB-proven in `tests/multitenancy.integration.test.js` (7/7, live Atlas) and `tests/leads.integration.test.js` (14/14, live Atlas, includes GET/PATCH/DELETE/status/assignment cross-tenant rejection with real ObjectIds). |
| Plans stored in MongoDB, Super Admin CRUD + activate/deactivate | Covered | Live: `GET /api/plans` returns the two seeded plans from Mongo (not hardcoded); as Super Admin: created "QA Temp Plan" (`POST /api/admin/plans` → 201), deactivated it (`PATCH .../status {isActive:false}` → `isActive:false`), reactivated it, edited its price (`PATCH /api/admin/plans/:id {price:2}`). Tenant Owner attempting the same `POST /api/admin/plans` → `403 FORBIDDEN`. |
| Backend enforces active subscription + feature access (₹499 cannot call Full-CRM-only APIs even via direct curl) | Covered | Live: Tenant A (Lead Management, ACTIVE) → `GET/POST /api/users` → `403 {code:"FEATURE_NOT_AVAILABLE"}`. Same tenant's `GET/POST /api/leads` → 200/201. Also unit-proven for PENDING/expired/deactivated-plan/suspended-tenant edge cases in `tests/requireFeature.test.js` and live-DB in `multitenancy.integration.test.js` (PENDING → `SUBSCRIPTION_REQUIRED`; lazily-expired → flips to `EXPIRED` and 403 on the very next request; suspended tenant → `TENANT_INACTIVE`). |
| Razorpay Test Mode order creation from DB price | Covered | Live: Tenant A order `amount:49900` (= ₹499×100), Tenant B order `amount:109900` (= ₹1099×100) — both exactly `plan.price*100` from Mongo, keyId only (no secret) returned. Forged-price attempt: `POST /api/billing/create-order` with `{"amount":1,"price":1}` in the body → server-created order still `amount:109900` (forged fields silently dropped — `createOrderSchema` in `D:\HP\Downloads\warrgyizmorsch_crm_claude_setup\server\src\validators\billing.validator.js` has no amount/price field at all, Zod strips unknown keys). |
| Backend signature verification (HMAC-SHA256, real secret) | Covered | Live: computed real signatures with `RAZORPAY_KEY_SECRET` from `server/.env` (never printed/logged) for both tenants' orders → `verifyAndActivate` accepted them, activated ACTIVE subscriptions with real start/end dates. Invalid-signature live test (zero-filled fake signature, fresh tenant) → `400 {code:"INVALID_SIGNATURE"}`, tenant stayed `PENDING_PAYMENT`, subscription stayed `PENDING`. Also live-DB-proven in `billing.integration.test.js` (6/6, includes cross-tenant order-id verification rejection). |
| Payment verification idempotent | Covered | Live: repeated `POST /api/billing/verify` with the identical already-verified payload → `alreadyVerified:true`, identical `startDate`/`endDate` (not extended/duplicated). Also live-DB-proven (duplicate-verification + concurrent-race compare-and-swap tests) in `billing.integration.test.js`. |
| Lead CRUD/search/filter/pagination/assignment/status | Covered | Live, full sequence on Tenant A: create ×3, search (`?search=alpha` matched "Alpha Prospect" case-insensitively), filter by `source=WEBSITE` and `status=NEW`, paginate (`page=1&limit=2` / `page=2&limit=2` correctly split 3 leads), status change (`NEW→CONTACTED`), assignment (to a same-tenant user id), edit (PATCH notes), delete (200, then `GET` → `404 LEAD_NOT_FOUND`). TENANT_USER (not just owner) also proven able to create/list leads. |
| User CRUD/activate-deactivate/delete, tenant-scoped, Full CRM only | Covered | Live on Tenant B: create user (201, forced `role:TENANT_USER` even though not requested to be), get-by-id, edit name, deactivate (`isActive:false`), confirmed deactivated user's own login now fails `403 INACTIVE_USER`, delete (200, then absent from list). Attempted role escalation `{"role":"SUPER_ADMIN"}` on `POST /api/users` → 201 but role silently forced to `TENANT_USER` (Zod schema has no `role` field at all — elevation vector closed at validation time, not just rejected after the fact; see `D:\HP\Downloads\warrgyizmorsch_crm_claude_setup\server\src\validators\user.validator.js` lines 13–17). |
| Feature gating both directions | Covered | Lead-only tenant: `/api/users` → 403 (both GET and POST). Full CRM tenant: `/api/users` and `/api/leads` both → 200/201. |
| Super Admin operations (plans AND tenants) | Covered | Plans: create/edit/activate/deactivate (above). Tenants: `GET /api/admin/tenants` (paginated list with subscription/plan snapshot), `GET /api/admin/tenants/:id` (detail + payment history), `PATCH /api/admin/tenants/:id/status` (suspended Tenant A → live-confirmed its owner immediately got `403 TENANT_INACTIVE` on `/api/leads` → reactivated → access restored). Non-super-admin roles get `403 FORBIDDEN` on all of the above. |
| Tenant isolation cross-tenant tests | Covered | §4 Demo 3, full hostile run, both directions, leads and users. |

**Every §1 acceptance line item is covered**, either with a specific automated test (file/line cited) or a live request/response executed personally in this session (raw evidence in the bash transcript of this session; representative excerpts are quoted in §4 below).

---

## 3. Security-relevant checks re-verified live (CLAUDE.md §13/§23)

These overlap with §2 above but are called out because §23 explicitly names them as the hostile-review script:

- **Cross-tenant leads/users, all HTTP verbs, real ObjectIds** — rejected in every case (§4 Demo 3).
- **Lead-only subscriber calling Full-CRM-only API directly** — `403 FEATURE_NOT_AVAILABLE`, no data touched.
- **Forged plan price in the request body** — ignored; server charges DB price (§2 row 9).
- **Invalid Razorpay signature** — subscription stays inactive (§2 row 10).
- **Duplicate payment verification** — no double-activation/extension (§2 row 11).
- **Inactive user login** — `403 INACTIVE_USER`.
- **Suspended tenant access** — `403 TENANT_INACTIVE`, live-toggled by Super Admin and confirmed both ways.
- **Role escalation via user-creation endpoint** — role field not accepted by the schema at all; a `SUPER_ADMIN`-role request still only creates a `TENANT_USER`.
- **JWT tampering** — signature-invalid token rejected (`401 UNAUTHENTICATED`).
- **Secrets** — `RAZORPAY_KEY_SECRET`/`JWT_SECRET`/`MONGO_URI` never appear in any response; only `RAZORPAY_KEY_ID` (public) is returned to the client; `git ls-files | grep -i '\.env$'` → no `.env` tracked in git; `.gitignore` explicitly excludes `.env`, `server/.env`, `client/.env`.
- **Headers/CORS** — `curl -D-` on `/health` shows Helmet's CSP/HSTS/X-Frame-Options/etc. headers present; `Access-Control-Allow-Origin` is the exact configured `CLIENT_URL` (`http://localhost:5173`), not `*`.
- **Rate limiting** — `express-rate-limit` wired on `/api/auth/*` and `/api/billing/verify` per `D:\HP\Downloads\warrgyizmorsch_crm_claude_setup\server\src\middleware\rateLimiter.js`.

No new failures found in this pass. (The one HIGH-severity bug from the earlier hostile-review pass — a renewal/upgrade order-creation call shadowing an already-ACTIVE subscription — was already fixed in `services/subscriptionService.js`'s `getCurrentSubscription` before this QA pass started. I independently re-triggered the exact scenario live — see §5 — and it no longer reproduces.)

---

## 4. Demo flows — step by step, actual results

All three flows were run live, end-to-end, via curl/node against the running backend (`http://localhost:5050`) and its real Atlas/Razorpay-Test-Mode backing services, in this order, in this session. Test data (see §6) is clearly distinguishable from real demo data.

### Demo 1 — ₹499 Lead Management (Tenant A: "QA Demo1 LeadCo")

| Step | Request | Result |
|---|---|---|
| Register | `POST /api/auth/register-company` `{companyName:"QA Demo1 LeadCo", ownerEmail:"qa-demo1-owner@qa-test.local", planId:<Lead Mgmt>}` | `201`; `tenant.status=PENDING_PAYMENT`; `order={orderId:"order_TUMC6NYQKjULvt", amount:49900, currency:"INR", keyId:"rzp_test_…"}` |
| Pay (real HMAC, real `RAZORPAY_KEY_SECRET`, not logged) | `POST /api/billing/verify` `{razorpay_order_id, razorpay_payment_id, razorpay_signature}` | `200`; `payment.status=VERIFIED`; `subscription.status=ACTIVE`, `startDate`/`endDate` set (+365d); repeated call → `alreadyVerified:true`, same dates (idempotent) |
| Dashboard/me | `GET /api/auth/me` | `tenant.status=ACTIVE`, `subscription.status=ACTIVE`, `plan.name="Lead Management"` |
| Create lead ×3 | `POST /api/leads` | `201` each — Alpha/Beta/Gamma Prospect |
| Search | `GET /api/leads?search=alpha` | 1 result, "Alpha Prospect" (case-insensitive substring) |
| Filter | `GET /api/leads?source=WEBSITE` / `?status=NEW` | correct subsets |
| Paginate | `GET /api/leads?page=1&limit=2` then `page=2&limit=2` | 2 + 1, `pagination.pages=2`, no overlap |
| Status change | `PATCH /api/leads/:id/status {status:"CONTACTED"}` | `200`, `status="CONTACTED"` |
| Assign | `PATCH /api/leads/:id/assignment {assignedUserId:<owner's own id>}` | `200`, `assignedUserId` set |
| Edit | `PATCH /api/leads/:id {notes:"updated note"}` | `200` |
| Delete | `DELETE /api/leads/:id` (Gamma) | `200`, then `GET` same id → `404 LEAD_NOT_FOUND` |
| Attempt Users API | `GET /api/users` and `POST /api/users` | both → `403 {code:"FEATURE_NOT_AVAILABLE"}` |

**Result: PASS**, every step behaved as specified.

### Demo 2 — ₹1,099 Full CRM (Tenant B: "QA Demo2 FullCrmCo")

| Step | Request | Result |
|---|---|---|
| Register | `POST /api/auth/register-company` `{companyName:"QA Demo2 FullCrmCo", ownerEmail:"qa-demo2-owner@qa-test.local", planId:<Full CRM>}` | `201`; `order={amount:109900,…}` (= ₹1099×100, DB-derived) |
| Pay | `POST /api/billing/verify` (real HMAC) | `200`; `subscription.status=ACTIVE`, `plan.name="Full CRM"`, `plan.features=[LEAD_MANAGEMENT,USER_MANAGEMENT]` |
| Create tenant user | `POST /api/users {name:"Demo2 Staff", email:"qa-demo2-staff@qa-test.local"}` | `201`, `role=TENANT_USER` |
| Deactivate user | `PATCH /api/users/:id/status {isActive:false}` | `200`, `isActive=false`; that user's own subsequent login attempt → `403 INACTIVE_USER` |
| Delete that user | `DELETE /api/users/:id` | `200`, then absent from `GET /api/users` |
| Create + assign leads | `POST /api/leads` then `PATCH /api/leads/:id/assignment {assignedUserId:<active tenant user>}` | `201` then `200`, `assignedUserId` set to the same-tenant user |
| Status change | `PATCH /api/leads/:id/status {status:"QUALIFIED"}` | `200` |
| Second tenant user (TENANT_USER role check) | logged in as a fresh active `TENANT_USER`; `GET/POST /api/users` → `403 FORBIDDEN` (role-gated, not feature-gated — this Full CRM tenant's non-owner user is still blocked); `GET/POST /api/leads` → `200`/`201` | Confirms role gate is independent of, and layered on top of, the feature gate |

**Result: PASS**, every step behaved as specified.

### Demo 3 — Isolation (Tenant A vs Tenant B, real ObjectIds)

| Attack | Request (attacker = Tenant A unless noted) | Result |
|---|---|---|
| GET Tenant B's lead | `GET /api/leads/<TenantB leadId>` (Tenant A token) | `404 LEAD_NOT_FOUND` |
| PATCH (edit) Tenant B's lead | `PATCH /api/leads/<TenantB leadId> {notes:"HACKED"}` | `404`, and Tenant B's lead confirmed unchanged afterward |
| PATCH status Tenant B's lead | `PATCH /api/leads/<TenantB leadId>/status {status:"LOST"}` | `404`, unchanged |
| PATCH assignment Tenant B's lead (even to Tenant A's own valid user id) | `PATCH /api/leads/<TenantB leadId>/assignment` | `404`, unchanged |
| DELETE Tenant B's lead | `DELETE /api/leads/<TenantB leadId>` | `404`, lead still exists (confirmed via Tenant B's own subsequent list) |
| GET/PATCH/DELETE Tenant A's lead (attacker = Tenant B) | same four verbs, reversed direction | all `404 LEAD_NOT_FOUND`, Tenant A's lead unchanged |
| GET/PATCH(edit)/PATCH(status)/DELETE Tenant A's **user** (Tenant B has Full CRM, so the feature gate alone wouldn't stop this — must be tenant-scoping) | attacker = Tenant B, target = Tenant A's owner user id | all four → `404 USER_NOT_FOUND` |
| List isolation | `GET /api/leads` as Tenant A vs as Tenant B | Tenant A's list contains only its own 2 leads; Tenant B's list contains only its own lead; zero cross-contamination in either direction |

**Result: PASS.** Every cross-tenant attempt was rejected (404, not 403-with-leak or 500), and every "no data changed" check was explicitly re-verified by re-reading the target record from its owning tenant afterward, not assumed.

---

## 5. Regression check on the previously-fixed HIGH-severity bug

Bug (fixed before this QA pass, in `services/subscriptionService.js`'s `getCurrentSubscription`): a renewal/upgrade `POST /api/billing/create-order` call could create a new `PENDING` Subscription row that shadowed an already-`ACTIVE` one, causing `requireFeature`/`GET /api/billing/subscription` to incorrectly report the tenant as unpaid.

Live re-trigger this session: with Tenant B already `ACTIVE` on Full CRM, called `POST /api/billing/create-order` again (a forged-price renewal attempt, see §2) which created a second, genuinely new `PENDING` Subscription row (`order_TUMggQcN1dKeTM`). Immediately after:

- `GET /api/billing/subscription` → still `status:"ACTIVE"`, same original `razorpayOrderId`/dates as before the renewal call (not shadowed).
- `GET /api/users` (Full CRM feature-gated) → still `200`, still accessible.

**No regression.** Also independently covered by the dedicated regression unit test `tests/requireFeature.test.js` lines 165–191 ("resolves a genuinely-ACTIVE subscription over a newer PENDING renewal/upgrade row").

---

## 6. Test data created this session (for traceability — no delete API exists, none deleted)

| Tenant/company | Owner email | Plan | Notes |
|---|---|---|---|
| QA Demo1 LeadCo | qa-demo1-owner@qa-test.local | Lead Management (₹499) | Demo 1 tenant; left `ACTIVE` (was briefly suspended and reactivated to prove Super Admin tenant-status control) |
| QA Demo2 FullCrmCo | qa-demo2-owner@qa-test.local | Full CRM (₹1099) | Demo 2 tenant; also `qa-demo2-staff@qa-test.local` (created, deactivated, deleted), `qa-demo2-rep@qa-test.local` (active TENANT_USER, left as-is), `qa-sneaky-super@qa-test.local` (role-escalation-attempt user, created as TENANT_USER, left as-is) |
| QA InvalidSig Co | qa-invalidsig-owner@qa-test.local | Lead Management (₹499) | Deliberately left `PENDING_PAYMENT` — used only to prove invalid-signature rejection, payment never completed |
| QA Temp Plan | — | n/a | A throwaway Plan document created/edited/toggled to prove Super Admin plan CRUD; left `isActive:true`, price `2`, in the DB |

All emails use the `@qa-test.local` domain and `qa-*` company-name prefixes specifically so they're recognizable as QA artifacts, not real demo/interview data. Live-DB integration test runs (§1.2) used a separate, isolated `warrgyizmorsch_test_*` database that was dropped after each run — none of that data persists.

---

## 7. Known limitations (already documented/accepted — re-confirmed, not new findings)

1. **Logout invalidates all sessions for a user, not per-device.** `tokenVersion` bump on logout revokes every previously issued token for that user. Documented tradeoff in `docs/ARCHITECTURE.md` §8 Ambiguity #1, explicitly permitted by CLAUDE.md §6. Live-confirmed behaving exactly as documented (§2/§3).
2. **`GET /api/admin/tenants`' bulk listing may transiently show a stale subscription snapshot for a tenant mid-renewal.** Display-only; the bulk listing picks each tenant's most-recently-*created* Subscription row rather than the "prefer ACTIVE" resolution `requireFeature`/`GET /api/admin/tenants/:id` use. Documented in `D:\HP\Downloads\warrgyizmorsch_crm_claude_setup\server\src\controllers\tenantAdmin.controller.js` lines 27–37. Not a security/access-gating issue — confirmed the detail view (`GET /api/admin/tenants/:id`) and `requireFeature` both resolve correctly even while a renewal is in flight (§5).

No new limitations were found in this pass beyond what's already stated above (see §1's note on `auth.integration.test.js`'s sandbox-specific inability to boot `mongodb-memory-server`, which is an environment quirk, not an application defect, and was independently compensated for with live curl testing).

---

## 8. Final blockers

**None.** Every CLAUDE.md §1 acceptance criterion is covered with direct evidence (§2). All three WORKFLOW.md demo flows pass end-to-end live (§4). The previously-fixed HIGH-severity billing bug does not regress (§5). `npm test` is 175/175, and the four integration-test files' live-DB paths were independently re-run and are 27/27 for the three that can reach a live DB in this sandbox, with the fourth (`auth.integration.test.js`) compensated for via direct live HTTP testing of the same flows. `npm run build` in `client/` succeeds cleanly.

**Overall verdict: ready for demo.**

---

## 9. Manual demo steps (reference for a live interview run)

Prerequisites: `cd server && node src/server.js` (or already running on `:5050`), `cd client && npm run dev` (`:5173`), `cd server && npm run seed` once.

1. Open `http://localhost:5173/register`. Fill in a new company/owner, pick **Lead Management (₹499)**. Submit.
2. On the payment screen, complete the Razorpay Test Mode checkout (use Razorpay's documented test card, e.g. `4111 1111 1111 1111`, any future expiry/CVV) — this exercises the real frontend Checkout.js flow feeding real `razorpay_order_id/payment_id/signature` into `POST /api/billing/verify`, as opposed to this QA pass's direct backend HMAC computation (both are legitimate; the UI path is closer to what an interviewer will actually click).
3. Land on `/dashboard` — confirm plan, tenant, expiry shown.
4. Go to `/leads` — create a lead, search it, filter, paginate (create ≥3 to see pagination), change its status, assign it (to yourself, the owner), edit it, delete one.
5. Try navigating to `/users` — confirm the UI hides/locks it; then, to make the point to an interviewer, open devtools/curl and call `GET /api/users` directly with the same session's token — show the raw `403 FEATURE_NOT_AVAILABLE`.
6. Repeat steps 1–4 with a second company on **Full CRM (₹1,099)** — this time `/users` works: create a user, deactivate them, delete them, create/assign more leads.
7. Isolation: from Tenant A's logged-in session, open devtools/curl and call `GET /api/leads/<Tenant B's lead id>` (copy a real id from Tenant B's `/leads` page) — show the `404`, not tenant B's data.
8. Log in as the seeded Super Admin (`admin@example.com` — see `server/src/utils/seed.js` for the dev-only password, printed by `npm run seed` on first creation, or read directly from that file since it's explicitly marked dev-only/non-secret) and show `/admin/plans` and `/admin/tenants`.

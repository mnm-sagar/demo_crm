# Warrgyizmorsch CRM — Architecture

Status: planning only, no application code exists yet. This document is
the source-of-truth implementation plan for `backend-core` onward. It
adds no requirements beyond `CLAUDE.md` §1–9; where CLAUDE.md is
ambiguous, the resolution is called out explicitly under
[Ambiguities Resolved](#ambiguities-resolved).

---

## 1. System Diagram

```text
                              ┌───────────────────────┐
                              │        Browser         │
                              │  React (Vite) SPA      │
                              │  Authorization: Bearer  │
                              └───────────┬────────────┘
                                          │ HTTPS/JSON
                                          ▼
                         ┌────────────────────────────────┐
                         │        Express API (server)      │
                         │  Helmet, CORS, rate limiter       │
                         │                                    │
                         │  /api/auth/*     (public + auth)  │
                         │  /api/billing/*  (auth)           │
                         │  /api/users/*    (auth, tenant)   │
                         │  /api/leads/*    (auth, tenant)   │
                         │  /api/plans      (public read)    │
                         │  /api/admin/*    (auth, super)    │
                         └───────────┬────────────┬─────────┘
                                     │            │
                     tenant-scoped   │            │  server-to-server
                     Mongoose        │            │  HTTPS (secret key)
                                     ▼            ▼
                         ┌───────────────────┐  ┌──────────────────┐
                         │   MongoDB (repl.   │  │   Razorpay API    │
                         │   set, for txns)   │  │   (Test Mode)      │
                         │                    │  └──────────────────┘
                         │ users, tenants,    │
                         │ plans, subscrip-   │
                         │ tions, payments,   │
                         │ leads              │
                         └───────────────────┘
```

Request pipeline for every tenant-owned route (CLAUDE.md §4):

```text
HTTP Request
  → authenticateJWT        (verify token, load req.tokenPayload)
  → loadAuthenticatedUser  (re-fetch User from DB by id)
  → ensureActiveUser       (reject isActive=false)
  → resolveTenantContext   (req.tenant = Tenant doc from user.tenantId)
  → requireRole(...)       (role allow-list)
  → requireFeature(...)    (load Subscription+Plan, check feature)
  → validateRequest        (Zod/Joi schema)
  → controller/service     (uses req.user.tenantId only)
  → tenant-scoped DB query
  → response envelope
```

---

## 2. Models & Relationships

```text
Tenant 1───1 User(owner)          Tenant.ownerId → User._id
Tenant 1───N User(members)        User.tenantId  → Tenant._id
Tenant 1───N Lead                 Lead.tenantId  → Tenant._id
Tenant 1───N Subscription         Subscription.tenantId → Tenant._id
Tenant 1───N Payment               Payment.tenantId → Tenant._id
Plan   1───N Subscription         Subscription.planId → Plan._id
Plan   1───N Payment               Payment.planId → Plan._id
User   1───N Lead (assignedUserId) Lead.assignedUserId → User._id (nullable, same tenant only)
Subscription 1───1 Payment(latest) via razorpayOrderId/razorpayPaymentId
```

Fields follow CLAUDE.md §3 exactly (User, Tenant, Plan, Subscription,
Payment, Lead). Additions needed for the flows in §6–§8, kept minimal:

- `User.tokenVersion: Number` (default 0) — see [Auth Flow](#3-auth-flow).
- `Tenant.status: PENDING_PAYMENT | ACTIVE | SUSPENDED` (default
  `PENDING_PAYMENT`) — mirrors CLAUDE.md §7's stated state machine
  (`PENDING_PAYMENT → ACTIVE`); `SUSPENDED` reserved for Super Admin
  deactivation (§9, `PATCH /api/admin/tenants/:id/status`).
- `Subscription.razorpayOrderId` is the idempotency key for
  verification (unique index).

Indexes (CLAUDE.md §3, plus what the tenant-isolation rule requires):

```text
User:          { tenantId: 1, email: 1 } unique-ish (email globally unique across app; see note)
Tenant:        { ownerId: 1 }
Lead:          { tenantId: 1, createdAt: -1 }
Lead:          { tenantId: 1, status: 1 }
Lead:          { tenantId: 1, assignedUserId: 1 }
Subscription:  { tenantId: 1, status: 1 }
Subscription:  { razorpayOrderId: 1 } unique
Payment:       { razorpayOrderId: 1 }
Payment:       { razorpayPaymentId: 1 } unique, sparse
```

Note: `User.email` is treated as globally unique (one login identity per
person, including Super Admin), not merely unique-per-tenant — this
matches `POST /api/auth/login` in §9 taking no tenant selector. See
[Ambiguities Resolved](#ambiguities-resolved) #6.

---

## 3. Auth Flow

```text
POST /api/auth/register-company
  validate body + planId
  BEGIN mongoose session/transaction
    create Tenant   { status: PENDING_PAYMENT }
    create User     { role: TENANT_OWNER, tenantId: tenant._id }
    set Tenant.ownerId = user._id
    create Subscription { status: PENDING, tenantId, planId, startDate: null, endDate: null }
  COMMIT
  create Razorpay order for the plan's DB price (see Payment Flow)
  persist Payment { status: CREATED, razorpayOrderId, amount: plan.price }
  issue JWT for the new owner (role=TENANT_OWNER, tenantId, tokenVersion)
  return { token, order: { orderId, amount, currency, keyId }, tenant, user }

POST /api/auth/login
  find User by email (any role)
  reject if !user.isActive
  compare password (bcrypt)
  issue JWT { sub: user._id, role, tenantId, tokenVersion }

GET /api/auth/me
  authenticateJWT → loadAuthenticatedUser → return { user, tenant, subscription summary }

POST /api/auth/logout
  authenticateJWT
  User.tokenVersion += 1   (atomic $inc)
  → all previously issued access tokens for this user fail
    authenticateJWT's tokenVersion check immediately
```

JWT payload: `{ sub, role, tenantId, tokenVersion, iat, exp }`.
`tenantId` in the token is convenience only — every middleware re-derives
tenant scope by reloading the User from the DB, so a forged/stale
`tenantId` claim can never widen access (`authenticateJWT` verifies
signature; `loadAuthenticatedUser` re-fetches the row; a mismatch
between token `tokenVersion` and DB `tokenVersion` is rejected).
`JWT_EXPIRES_IN=15m` (per `server/.env.example`) bounds the blast radius of a
leaked token; there is no refresh-token flow in scope (see
[Ambiguities Resolved](#ambiguities-resolved) #1).

Role middleware order matters: `requireRole` runs before
`requireFeature`, because a role check ("is this even a
TENANT_OWNER/TENANT_USER") is cheaper and more fundamental than a
feature/subscription check, and a `SUPER_ADMIN` must never fall through
to tenant-scoped feature logic at all — Super Admin routes live under
`/api/admin/*` and never pass through `requireFeature`.

---

## 4. Payment Flow (Razorpay Test Mode)

```text
Client                    Server                         Razorpay
  │  select plan             │                                │
  │─────────────────────────▶│                                │
  │                          │ load Plan by id from DB         │
  │                          │ amount = plan.price (paise)     │
  │                          │───create order────────────────▶│
  │                          │◀──────────────── order──────────│
  │                          │ persist Payment{CREATED},       │
  │                          │ Subscription.razorpayOrderId    │
  │◀── orderId, amount, keyId┤                                │
  │  open Razorpay Checkout  │                                │
  │──────────────────────────────────────────────────────────▶│
  │◀──────────── razorpay_order_id/payment_id/signature───────│
  │  POST /api/billing/verify │                                │
  │─────────────────────────▶│                                │
  │                          │ HMAC-SHA256(order_id+"|"+payment_id,
  │                          │             RAZORPAY_KEY_SECRET)
  │                          │ compare to signature (constant-time)
  │                          │ reject if mismatch → Payment stays
  │                          │ FAILED, Subscription stays PENDING
  │                          │ if valid AND Payment.status != VERIFIED (idempotency guard):
  │                          │   Payment.status = VERIFIED
  │                          │   Subscription.status = ACTIVE
  │                          │   Subscription.startDate = now
  │                          │   Subscription.endDate = now + plan.validityDays
  │                          │   Tenant.status = ACTIVE
  │◀── 200 {subscription}────┤                                │
```

Security rules enforced here (CLAUDE.md §8, §13):
- Order amount is always `plan.price` read from MongoDB at order-creation
  time — the client never supplies an amount.
- `RAZORPAY_KEY_SECRET` never leaves the server; only `RAZORPAY_KEY_ID` is
  returned to the browser.
- `POST /api/billing/verify` is idempotent: it looks up `Payment` by
  `razorpayOrderId`, and if that payment is already `VERIFIED` it returns
  the current subscription state without re-activating or duplicating
  anything (Razorpay may call/retry, and users may double-submit).
- A tenant is never marked `ACTIVE` — and no `requireFeature` check ever
  passes — on a frontend-reported "success" without a valid signature.
- `POST /api/billing/create-order` (authenticated, for renewals/upgrades
  after the tenant already exists) follows the identical
  create→persist→verify path; it does not duplicate logic — both routes
  call the same `billingService.createOrderForPlan(tenantId, planId)` and
  `billingService.verifyAndActivate(...)`.

---

## 5. Tenant Isolation Rules

Non-negotiable, server-authoritative (CLAUDE.md §1, §4, and
`multitenancy-security` agent, which holds veto power over completion):

1. `tenantId` is **never** read from `req.body`, `req.query`,
   `req.params`, or headers. The only legitimate source is
   `req.user.tenantId`, set by `resolveTenantContext` from the
   DB-reloaded, JWT-authenticated user.
2. Every tenant-owned Mongoose query includes `tenantId` in the filter,
   including single-document reads:
   `Lead.findOne({ _id, tenantId: req.user.tenantId })`, never
   `Lead.findById(_id)` followed by a manual comparison.
3. Update/delete/assign/status-change operations use a single atomic
   `findOneAndUpdate({ _id, tenantId }, ...)` / `deleteOne({ _id, tenantId })`
   — never find-by-id then write, which introduces a TOCTOU gap.
4. Lead assignment (`assignedUserId`) is only valid if the target User
   also has `tenantId === req.user.tenantId`; the assignment handler
   re-verifies this at write time, not just at UI-render time.
5. List endpoints always inject `tenantId` as the first filter clause
   before layering search/filter/pagination params from the query
   string.
6. `SUPER_ADMIN` routes (`/api/admin/*`) are structurally separate
   (separate router + separate `requireRole('SUPER_ADMIN')` guard) so
   they can never accidentally inherit a tenant filter, and tenant
   roles can never reach them (`requireRole` rejects before any handler
   code runs).
7. `requireFeature(feature)` re-derives the tenant's active Subscription
   from the DB on every request (no caching of plan/feature state in the
   JWT) — a downgraded/expired/cancelled subscription takes effect on
   the very next request.

---

## 6. API Map

Matches CLAUDE.md §9 verbatim, with the middleware chain noted per group.

```text
Auth (public unless noted)
  POST   /api/auth/register-company     public
  POST   /api/auth/login                public
  POST   /api/auth/logout               auth
  GET    /api/auth/me                   auth

Plans
  GET    /api/plans                     public (active plans only, for pricing page)
  POST   /api/admin/plans               auth + requireRole(SUPER_ADMIN)
  PATCH  /api/admin/plans/:id           auth + requireRole(SUPER_ADMIN)
  PATCH  /api/admin/plans/:id/status    auth + requireRole(SUPER_ADMIN)

Tenants (Super Admin)
  GET    /api/admin/tenants             auth + requireRole(SUPER_ADMIN)
  GET    /api/admin/tenants/:id         auth + requireRole(SUPER_ADMIN)
  PATCH  /api/admin/tenants/:id/status  auth + requireRole(SUPER_ADMIN)
  GET    /api/admin/payments            auth + requireRole(SUPER_ADMIN)
                                         -> platform-wide payment ledger across
                                         EVERY tenant, newest first, paginated;
                                         optional ?tenantId= narrows it. The
                                         admin Payments screen shows all rows by
                                         default and uses the tenant dropdown
                                         purely as a filter. The query-string
                                         tenantId is a display filter, NOT tenant
                                         context (see rule 6 below): the caller is
                                         a SUPER_ADMIN with tenantId: null who is
                                         already authorised to read every row it
                                         can narrow to.
  GET    /api/admin/stats               auth + requireRole(SUPER_ADMIN)
                                         -> { totalTenants, totalUsers, activeSubscriptions }
                                         (multitenancy-security addition, per the
                                         original brief's Super Admin overview
                                         requirement; activeSubscriptions counts
                                         DISTINCT tenants with a genuinely
                                         ACTIVE+unexpired subscription, not raw rows)

Billing
  POST   /api/billing/create-order      auth + requireRole(TENANT_OWNER)
  POST   /api/billing/verify            auth  (owner identity from JWT; see §Ambiguities #2)
  GET    /api/billing/subscription      auth + resolveTenantContext (any tenant role)
  GET    /api/billing/payments          auth + requireRole(TENANT_OWNER)

Tenant Users                            auth + resolveTenantContext
                                         + requireRole(TENANT_OWNER, TENANT_USER)
                                         + requireFeature(USER_MANAGEMENT)
                                         + requirePermission(<per route, below>)
                                         (see Ambiguities Resolved #5 revised.
                                         TENANT_OWNER always passes the
                                         permission step unconditionally; a
                                         TENANT_USER needs the specific
                                         permission granted to them)
  GET    /api/users                       USERS_READ
  POST   /api/users                       USERS_CREATE
  GET    /api/users/:id                   USERS_READ
  PATCH  /api/users/:id                   USERS_UPDATE
  PATCH  /api/users/:id/status            USERS_UPDATE
  DELETE /api/users/:id                   USERS_DELETE

Leads — one base chain + a per-route permission:

                                         auth + resolveTenantContext
                                         + requireRole(TENANT_OWNER, TENANT_USER)
                                         + requireFeature(LEAD_MANAGEMENT)
                                         + requirePermission(<per route, below>)
  GET    /api/leads                       LEADS_READ
  POST   /api/leads                       LEADS_CREATE
  GET    /api/leads/:id                   LEADS_READ
  PATCH  /api/leads/:id                   LEADS_UPDATE
  DELETE /api/leads/:id                   LEADS_DELETE
  PATCH  /api/leads/:id/assignment        LEADS_ASSIGN
  PATCH  /api/leads/:id/status            LEADS_UPDATE

  On top of the operation gate above, leads.controller.js applies a ROW
  scope to every handler (list/get/edit/status/delete/assignment):
    TENANT_OWNER                    -> whole tenant
    TENANT_USER + LEADS_READ_ALL    -> whole tenant
    TENANT_USER without it          -> assignedUserId === req.user._id
  merged into the SAME atomic tenant-scoped query as the tenantId check.
  See Ambiguities Resolved #7 revised.
```

---

## 7. Frontend Route Structure

```text
/login                      public
/register                   public  → on submit, holds JWT + order in memory, then:
/payment                    auth (owner, tenant may be PENDING_PAYMENT) → Razorpay checkout → verify → redirect /dashboard

/dashboard                  ProtectedRoute

/leads                      ProtectedRoute + FeatureRoute(LEAD_MANAGEMENT, LEADS_READ)
/leads/new                  ProtectedRoute + FeatureRoute(LEAD_MANAGEMENT, LEADS_CREATE)
/leads/:id                  ProtectedRoute + FeatureRoute(LEAD_MANAGEMENT, LEADS_READ)

/users                      ProtectedRoute + FeatureRoute(USER_MANAGEMENT, USERS_READ)
/users/new                  ProtectedRoute + FeatureRoute(USER_MANAGEMENT, USERS_CREATE)
/users/:id                  ProtectedRoute + FeatureRoute(USER_MANAGEMENT, USERS_READ)

/admin/plans                ProtectedRoute + RoleRoute(SUPER_ADMIN)
/admin/tenants               ProtectedRoute + RoleRoute(SUPER_ADMIN)
/admin/payments              ProtectedRoute + RoleRoute(SUPER_ADMIN)  (read-only view over Payment records)
```

`ProtectedRoute`/`RoleRoute`/`FeatureRoute` gate navigation only; every
route they hide is independently enforced by backend middleware. A
locked-module UI state (e.g. "Users" greyed out for a Lead Management
tenant) is derived from `GET /api/auth/me`'s subscription/plan summary,
not from client-side guessing.

Note `/users` is no longer `RoleRoute(TENANT_OWNER)`: an Owner can now
grant `USERS_*` permissions to a `TENANT_USER` (§8 #5 revised), so the
guard is the per-user permission, not the role. The permission checks
here mirror the backend's route→permission map above via
`utils/format.js`'s `hasPermission` (a `TENANT_OWNER` always passes) —
UX only, and per-action controls (a hidden "Delete" button) follow the
same map. The frontend owns the permission checkbox matrix itself,
rendered from the mirrored `PERMISSION_GROUPS` constant.

---

## 8. Ambiguities Resolved

CLAUDE.md is authoritative; these are gaps it leaves open, resolved with
the simplest implementation that still satisfies every stated acceptance
criterion. No new requirements are introduced.

1. **Logout mechanism.** §6 allows "keep logout practical" and mentions
   `tokenVersion` as optional. Resolution: implement `tokenVersion`
   (default). Logout does `User.tokenVersion += 1`; `authenticateJWT`
   rejects any token whose `tokenVersion` claim doesn't match the DB
   value. No token blocklist/Redis needed. Tradeoff (documented in
   README): logout invalidates *all* sessions for that user, not just
   the current device — acceptable for a one-day scope and explicitly
   permitted by §6's "explain the tradeoff in README" instruction.

2. **Where Razorpay order creation happens in onboarding.** §7's
   pseudocode creates the Razorpay order inline inside
   `register-company`; §9 separately lists `POST /api/billing/create-order`.
   Resolution: `register-company` performs the *initial* order creation
   (as §7 specifies) and returns a JWT for the new owner in the same
   response, so the owner is authenticated immediately even though
   `Tenant.status` is still `PENDING_PAYMENT`. `POST /api/billing/create-order`
   is reused later by an already-active tenant for renewals/upgrades.
   Both paths call one shared `billingService.createOrderForPlan(...)`
   to avoid duplicated logic.

3. **"Authenticate / identify onboarding context" for `POST /api/billing/verify`
   (§8).** Because `register-company` already issues a JWT, verification
   is just a normal `authenticateJWT`-guarded request — no separate
   onboarding-token mechanism is needed.

4. **Can a Tenant Owner create another Tenant Owner?** Not addressed.
   Resolution: exactly one `TENANT_OWNER` per tenant, fixed at
   registration (`Tenant.ownerId`). `POST /api/users` may only create
   `role: TENANT_USER`; attempts to create `TENANT_OWNER` or
   `SUPER_ADMIN` via that endpoint are rejected with 403, in line with
   §1's "Do not allow a tenant user to create/modify a Super Admin"
   principle extended to the owner role itself, which keeps tenant
   admin structure simple.

5. **`User.permissions: [string]` (§3).** ~~No further requirement
   elaborates a granular permission system. Resolution: keep the field
   for forward-compatibility but do not build a permissions engine —
   role (`SUPER_ADMIN`/`TENANT_OWNER`/`TENANT_USER`) plus
   `requireFeature` are the sole authorization axes in scope, per "do
   not over-engineer" (§0).~~ ~~**Revised by multitenancy-security**: a
   minimal single `MANAGE_LEADS` permission gating the Leads chain only;
   User Management stays `TENANT_OWNER`-only.~~ **Revised again, per
   direct confirmation with the requester — module-wise CRUD permission
   matrix.** The original assignment brief (not just CLAUDE.md's summary
   of it) explicitly requires "Role/permission-based authorization
   middleware" and lets a Tenant Owner "assign allowed
   roles/permissions" to tenant users. A single coarse module toggle
   does not express that; the model is now one permission per
   (module, action) pair (`utils/constants.js`):

   ```text
   LEAD_MANAGEMENT   LEADS_READ  LEADS_CREATE  LEADS_UPDATE
                     LEADS_DELETE  LEADS_ASSIGN  LEADS_READ_ALL
   USER_MANAGEMENT   USERS_READ  USERS_CREATE  USERS_UPDATE  USERS_DELETE
   ```

   `PERMISSION_GROUPS` (same file) exports these grouped by module, with
   a `module` key matching a `FEATURES` value, so the frontend can render
   a checkbox matrix without hardcoding anything — mirrored in
   `client/src/utils/constants.js` exactly as `ROLES`/`FEATURES` already
   are. No new endpoint was added for it: mirroring a constant is the
   established pattern here, and the values are already returned per-user
   on `GET /api/auth/me`.

   Enforcement layering (unchanged in principle, and the reason a
   permission is never an escalation vector):
   `requireFeature` (plan-level) always runs FIRST, then
   `requirePermission` (user-level) per route. A permission can only ever
   *narrow* a `TENANT_USER` within what the tenant's plan already
   includes — granting `USERS_CREATE` to a Lead-Management-only tenant's
   user still yields `403 FEATURE_NOT_AVAILABLE`. `TENANT_OWNER` bypasses
   `requirePermission` entirely and unconditionally.
   `middleware/requirePermission.js` itself did not change: it is generic
   and takes whichever permission a route names.

   Consequences of the redesign:
   - **User Management is no longer `TENANT_OWNER`-only.** The role gate
     widened to both tenant roles so an Owner can delegate individual
     operations; an ungranted `TENANT_USER` is now rejected `403
     PERMISSION_DENIED` at `requirePermission` instead of `403 FORBIDDEN`
     at `requireRole` — equally before any controller logic runs.
   - **`POST`/`DELETE`/`PATCH .../assignment` on Leads are no longer
     role-gated** for the same reason (see #7 revised).
   - **Only a `TENANT_OWNER` may set or modify the `permissions` field**,
     on create or update (`users.controller.js`'s
     `assertPermissionsGrantAllowed`, `403 PERMISSION_GRANT_DENIED`).
     This is the self-escalation boundary: `PATCH /api/users/:id` is now
     reachable by a `TENANT_USER` holding `USERS_UPDATE` **for their own
     id**, so without it they could grant themselves the whole matrix.
     It is an explicit rejection rather than a silent strip, so the
     attempt is auditable; it fires before the target lookup, so the
     response is identical whatever id is named. `createUser` still
     hardcodes `role: TENANT_USER` (the validator has no `role` field),
     so a granted user can never mint an owner or a Super Admin, and
     `assertNotOwner` still protects the owner account on
     PATCH/status/DELETE.
   - **`POST /api/users` defaults `permissions` to
     `[LEADS_READ, LEADS_UPDATE]`** when omitted
     (`DEFAULT_TENANT_USER_PERMISSIONS`) — least privilege, and exactly
     the effective behavior of the superseded `MANAGE_LEADS`. An explicit
     array, including `[]`, is respected verbatim. Unknown permission
     strings are `422` at validation, never silently stored.
   - **Live data was backfilled** (one-off, not migration
     infrastructure): `['MANAGE_LEADS'] -> ['LEADS_READ','LEADS_UPDATE']`
     — 15 documents modified, all `TENANT_USER`; the 57 rows already
     holding `[]` were left untouched. `MANAGE_LEADS` no longer exists as
     a constant and no longer validates.

6. **Is `User.email` unique per-tenant or globally?** §9's `/login` takes
   no tenant selector, implying one global identity space. Resolution:
   global uniqueness on `User.email`.

7. **TENANT_USER visibility into leads not assigned to them.** ~~Not
   restricted anywhere in §1/§9. Resolution: `TENANT_USER` sees all
   tenant leads (same list as `TENANT_OWNER`), scoped only by
   `tenantId` — adding an "assigned-to-me" visibility restriction would
   be inventing a requirement not in the acceptance criteria.~~
   **Revised by the leads agent, per direct confirmation with the
   requester**: that reading was wrong. A `TENANT_USER` only ever sees
   and works leads the Owner has assigned to them.

   **Revised again alongside #5 (module-wise CRUD matrix).** The
   restriction stands, but the two axes are now cleanly separated:

   - **Operation axis** (`requirePermission`, per route): which of
     read/create/update/delete/assign a caller may perform at all.
     Create/delete/assignment are NO LONGER role-gated — they are
     permission-gated, so an Owner can delegate them. An ungranted
     `TENANT_USER` gets `403 PERMISSION_DENIED` instead of the previous
     `403 FORBIDDEN`; both reject before any controller logic runs.
   - **Row axis** (`leads.controller.js`'s `assignedToSelfFilter`): which
     rows those operations may touch.
     `TENANT_OWNER` -> whole tenant.
     `TENANT_USER` with `LEADS_READ_ALL` -> whole tenant.
     `TENANT_USER` without it -> `assignedUserId === req.user._id`.

   The row scope is **not** limited to reads despite the permission's
   name — it is threaded into *every* handler, `deleteLead` and
   `assignLead` included (both previously needed no scope because they
   were owner-only). So `LEADS_DELETE` without `LEADS_READ_ALL` means
   "may delete leads assigned to me", not "may delete any lead in the
   tenant"; likewise `LEADS_ASSIGN` cannot be used to quietly reassign a
   teammate's lead to yourself (which would otherwise be a self-widening
   loop into read/update/delete on it). Every scope is merged into the
   SAME atomic Mongo query as the `tenantId` check
   (`utils/tenantScope.js`'s `extraFilter` parameter) — never a
   read-then-reject. A row outside the caller's scope is `404
   LEAD_NOT_FOUND`, indistinguishable from "doesn't exist" and from
   "belongs to another tenant".

   `LEADS_READ_ALL` widens **within one tenant only**: the `tenantId`
   clause is unconditional in every query and is never derived from the
   caller's permissions. A Tenant B user holding every permission in the
   matrix still gets `404` on every Tenant A id (covered by
   `tests/leads.integration.test.js`'s hostile suite).

   `POST /api/leads` creates the lead UNASSIGNED (`createLeadSchema` has
   no `assignedUserId`), so a `TENANT_USER` with `LEADS_CREATE` but not
   `LEADS_READ_ALL` does not see the lead they just created until someone
   with `LEADS_ASSIGN` assigns it to them — creating is not owning.

8. **Subscription expiry detection.** No cron/scheduler is specified.
   Resolution: lazy evaluation — `requireFeature` and
   `GET /api/billing/subscription` check `status === ACTIVE && endDate > now`
   on every request, and opportunistically flip a stale row to
   `EXPIRED` when observed. No background job needed for a one-day
   scope.

9. **MongoDB transactions require a replica set.** §0/§7 recommend
   transactions for `register-company`. Standalone `mongod` doesn't
   support them. Resolution: `backend-core` documents (README) running
   Mongo as a single-node replica set locally
   (`mongod --replSet rs0` + `rs.initiate()`, or Atlas, which is a
   replica set by default) so the registration transaction is real; see
   [Risks](#9-major-risks) #1 for the fallback if that's not available
   in the grading environment.

10. **JWT transport.** Not specified as cookie vs. header. Resolution:
    `Authorization: Bearer <token>` header, token held client-side
    (memory, not persisted longer than needed); avoids CSRF-protection
    scope creep. Mitigated by the 15-minute expiry and `tokenVersion`
    invalidation from #1.

11. **Rate limiting scope** (§2 "where appropriate", §13 checklist).
    Resolution: apply `express-rate-limit` only to `/api/auth/*` and
    `/api/billing/verify` (brute-force and payment-abuse vectors), not
    globally — keeps the middleware pipeline light for the rest of the
    API.

12. **Super Admin account creation.** Only via the seed script (§15);
    there is intentionally no public API that can create or elevate a
    user to `SUPER_ADMIN`. `register-company` hardcodes
    `role: TENANT_OWNER`.

---

## 9. Implementation Order & Dependencies

```text
architect (this doc)
   │
   ▼
backend-core            Express app, Mongo connection, all 6 models + indexes,
                         error middleware, response envelope, validators, seed,
                         health endpoint. Nothing else depends on partial work here.
   │
   ├──▶ auth-rbac              register-company, login, logout, /me,
   │                           authenticateJWT/loadAuthenticatedUser/ensureActiveUser,
   │                           requireRole
   │
   ├──▶ multitenancy-security  resolveTenantContext, requireFeature,
   │    (needs auth-rbac's     tenant-scoped query helpers, cross-tenant test suite
   │     req.user in place)    — BLOCKS leads/users route wiring below
   │
   ├──▶ billing-razorpay       Plan/Subscription/Payment services, order create,
   │    (needs auth-rbac for   signature verify, activation — BLOCKS demo payment flow
   │     JWT on register)
   │
   └──▶ leads                 Lead CRUD/search/filter/pagination/assignment/status
        (needs multitenancy-  — also needs a minimal Users list (from auth-rbac/
         security's           backend-core) to validate same-tenant assignment
         requireFeature +
         tenant helpers)
                    │
                    ▼
                frontend        (needs stable API contracts from all of the above)
                    │
                    ▼
                integration     (wires frontend to real backend, fixes contract drift)
                    │
                    ▼
                security-review (hostile tests; veto power alongside multitenancy-security)
                    │
                    ▼
                test-qa         (docs/QA_REPORT.md, final acceptance matrix)
                    │
                    ▼
                demo-polish     (no new features, no security weakening)
```

Notes on parallelization (matches WORKFLOW.md "Parallelization Rules"):
- `auth-rbac`, `multitenancy-security`, `billing-razorpay`, and `leads`
  all sit on top of `backend-core`'s models, but they are **not** safe
  to fully parallelize with each other: `multitenancy-security`'s
  `requireFeature`/`resolveTenantContext` middleware is a hard
  prerequisite for wiring the real `leads` and `users` routes (they can
  be developed against stub middleware but not merged/wired until
  those land), and `billing-razorpay`'s subscription activation is what
  `requireFeature` reads. Recommended real sequence: `backend-core` →
  `auth-rbac` → `multitenancy-security` → (`billing-razorpay` and
  `leads` in parallel, since leads only needs `requireFeature` to
  exist, not billing internals) → `frontend`.
- User management (§9's `/api/users/*`) can be built by `auth-rbac` or
  `backend-core` as WORKFLOW.md Step 7 allows; it has the same
  dependency shape as `leads` (needs `multitenancy-security`'s
  middleware) and no dependency on `billing-razorpay` beyond the
  `USER_MANAGEMENT` feature flag existing on a Plan.
- Never parallelize two agents editing `auth`, tenant middleware,
  subscription middleware, or the shared models simultaneously — this
  is the single most dangerous parallel setup per WORKFLOW.md.

---

## 10. Major Risks

1. **MongoDB transactions need a replica set.** If the grading/dev
   environment runs standalone `mongod`, `register-company`'s
   multi-document transaction will throw. Mitigation: README must
   document enabling a single-node replica set; `backend-core` should
   additionally keep the transaction body small and idempotent enough
   that a non-transactional fallback (sequential writes with a
   best-effort compensating delete on failure) is a contained change if
   needed.

2. **Razorpay Test Mode requires real (test) API keys.** Order creation
   and signature verification cannot be exercised at all without
   `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` in `.env`. Mitigation: get
   test keys early (before `billing-razorpay` starts), and have
   `billing-razorpay` write a signature-verification unit test that
   doesn't require live network access (HMAC math against fixed
   fixtures) so payment-integrity logic is provable even if live
   checkout can't be demoed in a given environment.

3. **Tenant isolation regressions from careless route handlers.** The
   single highest-risk pattern in this codebase is "find by `_id`, then
   check tenant, then write" instead of an atomic tenant-scoped
   filter — it's an easy mistake for `leads` and `auth-rbac`'s user
   management to both make independently. Mitigation: `multitenancy-security`
   ships a shared query helper (e.g. `tenantScoped(Model, tenantId)`)
   that `leads` and user management are required to use, plus the
   cross-tenant test suite runs before those agents are considered
   done.

4. **Feature-gate bypass via stale JWT claims.** If any handler trusts
   `req.tokenPayload.tenantId` or a cached plan/feature flag instead of
   re-reading `User`/`Subscription` from the DB, a downgraded or
   suspended tenant keeps access until token expiry. Mitigation:
   `resolveTenantContext` and `requireFeature` always hit the DB; no
   plan/feature data is ever embedded in the JWT.

5. **Idempotency gap in payment verification.** A retried or
   double-submitted `POST /api/billing/verify` (Razorpay webhooks,
   network retries, or a user re-clicking) could double-activate or
   extend a subscription if the handler isn't guarded. Mitigation:
   uniqueness on `Subscription.razorpayOrderId` / `Payment.razorpayPaymentId`
   plus an explicit `if already VERIFIED, return current state`
   short-circuit, with a test for repeated verification.

6. **One-day time-box vs. scope.** §21's own phase plan is optimistic
   for Super Admin plan CRUD, full pagination/search/filter UI, *and*
   a polished demo. Mitigation: WORKFLOW.md's priority order (tenant
   isolation > auth/RBAC > feature gating > Razorpay verification >
   leads > users > frontend polish) is the tie-breaker if time runs
   short — this is already encoded in WORKFLOW.md §"Time Management"
   and should not be re-litigated mid-implementation.

7. **Password/secret hygiene across many agents.** With multiple
   specialist agents touching `.env`-adjacent code, there's risk of an
   agent hardcoding a Razorpay/JWT secret for convenience during
   testing. Mitigation: `server/.env.example` and `client/.env.example`
   stay the only committed templates, and `security-review` explicitly
   checks for committed secrets before sign-off (already in its attack
   list).

---

## 11. Immediate Next Step

Hand off to `backend-core`: scaffold `server/` (Express app, Mongo
connection with replica-set-aware `MONGO_URI`, the 6 Mongoose models
from §3 with the indexes above, central error handler + response
envelope from CLAUDE.md §17, request validation scaffolding, seed script
per CLAUDE.md §15, and a `GET /health` endpoint). No route business
logic beyond health check — that belongs to `auth-rbac`,
`multitenancy-security`, `billing-razorpay`, and `leads`. Do not start
`client/` scaffolding yet (WORKFLOW.md Step 2 explicitly precedes
frontend).

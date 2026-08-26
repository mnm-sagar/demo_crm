# Warrgyizmorsch Multi-Tenant SaaS CRM --- Claude Code Project Instructions

## 0. Mission

Build the assignment as a production-minded, focused MERN multi-tenant
SaaS CRM within the one-day constraint.

Primary objective:

-   Demonstrate strong backend architecture and tenant isolation.
-   Implement JWT authentication and RBAC.
-   Implement Super Admin, Tenant Owner, and Tenant User flows.
-   Implement database-backed plans/features and subscription gating.
-   Implement Razorpay Test Mode with backend signature verification.
-   Implement tenant-scoped user and lead management.
-   Keep the code understandable, testable, and easy to demo.

Do not over-engineer features that are not required by the assignment.

------------------------------------------------------------------------

## 1. Non-Negotiable Acceptance Criteria

The implementation is complete only when all of these work:

### Authentication

-   Registration/company onboarding creates a Tenant and Tenant Owner.
-   Login returns JWT.
-   Passwords are hashed with bcrypt/argon2.
-   Logout invalidates the session/token strategy used by the app.
-   JWT payload contains user identity and role; tenant context is never
    accepted from arbitrary client input.
-   Authentication middleware rejects missing/invalid credentials.

### Roles

-   `SUPER_ADMIN`
-   `TENANT_OWNER`
-   `TENANT_USER`

Authorization must be enforced on the server.

### Multi-Tenancy

Every tenant-owned document contains `tenantId`.

The authenticated user's tenant must be derived from server-side
identity:

`JWT -> authenticated user -> user.tenantId -> tenant-scoped query`

Never trust:

-   `tenantId` from request body
-   `tenantId` from query string
-   `tenantId` from URL params
-   hidden frontend fields
-   localStorage tenant identifiers

For every tenant-owned read/write:

1.  Authenticate.
2.  Resolve user.
3.  Resolve tenant from authenticated user.
4.  Check subscription/module access.
5.  Apply `tenantId` to the database query.
6.  Perform authorization.
7.  Return only scoped data.

A Tenant A user must never be able to read, update, delete, assign, or
infer Tenant B records.

### Plans

Plans are stored in MongoDB.

Required default plans:

  -------------------------------------------------------------------------
  Plan                           Price             Validity Access
  --------------- -------------------- -------------------- ---------------
  Lead Management                 ₹499               1 year Lead Management

  Full CRM                      ₹1,099               1 year Full CRM + Lead
                                                            Management +
                                                            User Management
  -------------------------------------------------------------------------

Super Admin can:

-   create/update plans if implemented
-   activate/deactivate plans
-   manage plan features

Backend APIs must check active subscription and feature access.

A ₹499 subscriber cannot call Full CRM-only APIs even if the frontend
hides those screens.

### Razorpay

Use Razorpay Test Mode.

Required flow:

1.  Select plan.
2.  Backend creates Razorpay order.
3.  Frontend opens Razorpay checkout.
4.  Razorpay returns payment/order/signature data.
5.  Backend verifies the signature using the Razorpay secret.
6.  Only after successful verification:
    -   mark payment successful
    -   activate/update subscription
    -   set start/end dates
7.  Never activate a subscription based only on frontend success.

Never expose Razorpay secret keys to the frontend.

### User Management

Tenant Owner with Full CRM access can:

-   create users
-   edit users
-   activate/deactivate users
-   delete users
-   assign allowed roles/permissions

Users are tenant-scoped.

Do not allow a tenant user to create/modify a Super Admin.

### Leads

Lead fields:

-   name
-   email
-   phone
-   company
-   source
-   status
-   assignedUser
-   notes
-   createdAt
-   updatedAt
-   tenantId

Required:

-   create
-   list
-   search
-   filter
-   pagination
-   edit
-   delete
-   assignment
-   status change

------------------------------------------------------------------------

## 2. Recommended Architecture

Use a monorepo:

``` text
crm/
├── CLAUDE.md
├── .env.example
├── README.md
├── .gitignore
├── package.json
├── client/
│   ├── src/
│   │   ├── api/
│   │   ├── components/
│   │   ├── layouts/
│   │   ├── pages/
│   │   ├── routes/
│   │   ├── hooks/
│   │   ├── context/
│   │   └── utils/
│   └── ...
├── server/
│   ├── src/
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── routes/
│   │   ├── services/
│   │   ├── utils/
│   │   ├── validators/
│   │   ├── app.js
│   │   └── server.js
│   └── tests/
└── .claude/
    ├── agents/
    └── commands/
```

Suggested stack:

### Backend

-   Node.js
-   Express
-   MongoDB
-   Mongoose
-   JWT
-   bcrypt or argon2
-   Zod/Joi/express-validator
-   Razorpay SDK
-   Helmet
-   CORS
-   rate limiting where appropriate
-   centralized error handling

### Frontend

-   React
-   Vite
-   React Router
-   Axios/fetch
-   TanStack Query if time permits
-   a lightweight component/UI approach

Avoid introducing unnecessary libraries.

------------------------------------------------------------------------

## 3. Data Model

### User

``` text
_id
name
email
passwordHash
role: SUPER_ADMIN | TENANT_OWNER | TENANT_USER
tenantId: ObjectId | null
permissions: [string]
isActive
createdAt
updatedAt
```

Super Admin may have `tenantId = null`.

### Tenant

``` text
_id
name
ownerId
isActive
createdAt
updatedAt
```

### Plan

``` text
_id
name
price
currency
validityDays
features: [string]
isActive
createdAt
updatedAt
```

Recommended feature constants:

``` text
LEAD_MANAGEMENT
USER_MANAGEMENT
```

### Subscription

``` text
_id
tenantId
planId
status: ACTIVE | EXPIRED | CANCELLED | PENDING
startDate
endDate
razorpayOrderId
razorpayPaymentId
createdAt
updatedAt
```

### Payment

``` text
_id
tenantId
planId
razorpayOrderId
razorpayPaymentId
razorpaySignature
amount
currency
status
verifiedAt
createdAt
```

### Lead

``` text
_id
tenantId
name
email
phone
company
source
status
assignedUserId
notes
createdAt
updatedAt
```

Indexes to consider:

-   `User: tenantId + email`
-   `Lead: tenantId + createdAt`
-   `Lead: tenantId + status`
-   `Lead: tenantId + assignedUserId`
-   `Subscription: tenantId + status`

------------------------------------------------------------------------

## 4. Backend Request Pipeline

For tenant APIs, prefer this order:

``` text
HTTP Request
   ↓
authenticateJWT
   ↓
loadAuthenticatedUser
   ↓
ensureActiveUser
   ↓
resolveTenantContext
   ↓
requireRole(...)
   ↓
requireFeature(...)
   ↓
validateRequest
   ↓
controller/service
   ↓
tenant-scoped DB query
   ↓
response
```

Do not put authorization only in React.

### Tenant isolation rule

Bad:

``` js
Lead.findById(req.params.id)
```

Good:

``` js
Lead.findOne({
  _id: req.params.id,
  tenantId: req.user.tenantId
})
```

For list APIs:

``` js
Lead.find({
  tenantId: req.user.tenantId,
  ...
})
```

For update/delete, the tenant constraint must be part of the lookup
itself.

Never:

1.  find by `_id`
2.  then compare tenant
3.  then update

Prefer an atomic tenant-scoped lookup/update.

------------------------------------------------------------------------

## 5. Subscription / Feature Middleware

Create one reusable middleware:

``` text
requireFeature("LEAD_MANAGEMENT")
requireFeature("USER_MANAGEMENT")
```

It should:

1.  Reject unauthenticated users.
2.  Resolve the user's tenant.
3.  Load the active subscription.
4.  Reject missing/expired subscriptions.
5.  Load the associated plan.
6.  Check whether the plan contains the requested feature.
7.  Attach subscription/plan context to `req`.

Frontend gating is only UX.

Backend gating is security.

Example:

``` text
TENANT_OWNER + LEAD_MANAGEMENT plan
    → leads: allowed
    → users: forbidden

TENANT_OWNER + FULL_CRM plan
    → leads: allowed
    → users: allowed
```

------------------------------------------------------------------------

## 6. Authentication Design

Prefer short-lived access JWTs.

For a one-day assignment, keep logout practical and explain the tradeoff
in README.

Recommended simple approach:

-   access token contains user ID, role, and optionally tenant ID
-   server always re-loads the user from DB
-   check `isActive`
-   check tenant membership from DB
-   optionally maintain a `tokenVersion` on User so logout/password
    changes can invalidate old tokens

Do not use JWT claims as the sole source of authorization truth.

------------------------------------------------------------------------

## 7. Company Registration / Onboarding

Use one backend transaction where MongoDB transactions are available:

``` text
POST /api/auth/register-company

request:
  companyName
  ownerName
  ownerEmail
  password
  planId

server:
  validate plan
  create tenant
  create tenant owner
  create pending subscription/payment context
  create Razorpay order
  return order + public checkout information
```

Important:

-   Do not activate the subscription before payment verification.
-   If payment fails, tenant/owner can remain pending/inactive depending
    on the chosen implementation.
-   Do not create duplicate tenants for repeated payment callbacks.
-   Payment verification must be idempotent.

Recommended state:

``` text
Tenant:
  PENDING_PAYMENT → ACTIVE

Subscription:
  PENDING → ACTIVE
```

------------------------------------------------------------------------

## 8. Razorpay Flow

Backend:

``` text
POST /api/billing/create-order
    ↓
authenticate
    ↓
resolve tenant
    ↓
validate plan
    ↓
create Razorpay order
    ↓
persist payment/order
    ↓
return orderId + amount + keyId
```

Frontend:

``` text
open Razorpay Checkout
```

Backend verification:

``` text
POST /api/billing/verify
    ↓
authenticate / identify onboarding context
    ↓
validate order/payment fields
    ↓
verify HMAC signature with secret
    ↓
verify amount/order/plan mapping
    ↓
idempotently mark payment successful
    ↓
activate subscription
    ↓
activate tenant
```

Never trust a client-provided plan price.

The server must derive the amount from the database plan.

------------------------------------------------------------------------

## 9. API Surface

Keep routes predictable.

### Auth

``` text
POST /api/auth/register-company
POST /api/auth/login
POST /api/auth/logout
GET  /api/auth/me
```

### Plans / Super Admin

``` text
GET    /api/plans
POST   /api/admin/plans
PATCH  /api/admin/plans/:id
PATCH  /api/admin/plans/:id/status
```

### Tenants / Super Admin

``` text
GET /api/admin/tenants
GET /api/admin/tenants/:id
PATCH /api/admin/tenants/:id/status
```

### Billing

``` text
POST /api/billing/create-order
POST /api/billing/verify
GET  /api/billing/subscription
GET  /api/billing/payments
```

### Tenant Users

``` text
GET    /api/users
POST   /api/users
GET    /api/users/:id
PATCH  /api/users/:id
PATCH  /api/users/:id/status
DELETE /api/users/:id
```

Protect with `USER_MANAGEMENT`.

### Leads

``` text
GET    /api/leads
POST   /api/leads
GET    /api/leads/:id
PATCH  /api/leads/:id
DELETE /api/leads/:id
PATCH  /api/leads/:id/assignment
PATCH  /api/leads/:id/status
```

Protect with `LEAD_MANAGEMENT`.

------------------------------------------------------------------------

## 10. Super Admin

Super Admin is platform-level, not tenant-level.

Super Admin can:

-   manage plans
-   manage plan features/status
-   view tenants
-   view subscription/payment state
-   activate/deactivate tenants if needed

Do not allow Super Admin's platform APIs to accidentally inherit a
tenant filter.

Conversely, never allow tenant roles to call Super Admin APIs.

------------------------------------------------------------------------

## 11. Frontend Structure

Pages:

``` text
/login
/register
/payment

/dashboard

/leads
/leads/new
/leads/:id

/users
/users/new
/users/:id

/admin/plans
/admin/tenants
/admin/payments
```

Route guards:

``` text
ProtectedRoute
RoleRoute
FeatureRoute
```

But remember:

> Route guards are not security boundaries.

The backend remains authoritative.

### Dashboard

Show:

-   current company
-   current user
-   current plan
-   subscription expiry
-   available modules
-   quick lead stats

Do not spend excessive time building analytics.

------------------------------------------------------------------------

## 12. UI Scope

Build a clean functional UI rather than a visually elaborate one.

Minimum demo flow:

``` text
Register Company
    ↓
Choose Plan
    ↓
Razorpay Test Checkout
    ↓
Payment Verified
    ↓
Dashboard
    ↓
Leads
    ↓
Create / Search / Filter / Paginate / Edit / Assign / Status
```

For Full CRM:

``` text
Dashboard
    ↓
Users
    ↓
Create / Edit / Activate / Deactivate / Delete
```

For Lead Management plan:

``` text
Dashboard
    ↓
Leads available
Users module visibly locked/hidden
Backend users API returns 403
```

------------------------------------------------------------------------

## 13. Security Checklist

Before declaring complete:

-   [ ] Passwords never stored in plaintext.
-   [ ] JWT secret comes from environment variables.
-   [ ] Razorpay secret comes from environment variables.
-   [ ] Razorpay key ID only is exposed to browser.
-   [ ] Request validation exists.
-   [ ] Mongo queries are tenant scoped.
-   [ ] Object-level authorization exists.
-   [ ] Role middleware exists.
-   [ ] Feature middleware exists.
-   [ ] Inactive users are rejected.
-   [ ] Inactive/expired subscriptions are rejected.
-   [ ] Plan price comes from DB.
-   [ ] Payment signature is verified on backend.
-   [ ] Payment verification is idempotent.
-   [ ] Error responses do not leak secrets.
-   [ ] CORS is configured.
-   [ ] Helmet/security headers are configured.
-   [ ] No secrets committed to git.

------------------------------------------------------------------------

## 14. Testing Strategy

Write focused tests for the highest-risk logic.

### Authentication

-   valid login
-   invalid password
-   inactive user rejection
-   unauthorized request

### Tenant Isolation --- highest priority

Test:

``` text
Tenant A creates Lead A
Tenant B creates Lead B

Tenant A GET /leads
→ only Lead A

Tenant A GET /leads/:tenantBLeadId
→ 404 or 403

Tenant A PATCH /leads/:tenantBLeadId
→ rejected

Tenant A DELETE /leads/:tenantBLeadId
→ rejected
```

Repeat equivalent tests for users.

### Feature gating

``` text
Lead plan:
  GET /leads → 200
  POST /leads → 201
  GET /users → 403

Full CRM:
  GET /leads → 200
  GET /users → 200
```

### Billing

-   order creation uses DB price
-   invalid signature rejected
-   wrong amount rejected
-   successful payment activates subscription
-   repeated verification does not duplicate activation

------------------------------------------------------------------------

## 15. Seed Data

Create a seed script with:

### Super Admin

``` text
email: admin@example.com
password: change-me
role: SUPER_ADMIN
```

### Plans

``` text
Lead Management
499
365 days
LEAD_MANAGEMENT

Full CRM
1099
365 days
LEAD_MANAGEMENT, USER_MANAGEMENT
```

Never use real credentials.

------------------------------------------------------------------------

## 16. Environment Variables

Create `.env.example`:

``` text
NODE_ENV=development
PORT=5000
MONGO_URI=
JWT_SECRET=
JWT_EXPIRES_IN=15m

RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=

CLIENT_URL=http://localhost:5173
```

The real `.env` must never be committed.

------------------------------------------------------------------------

## 17. Error Contract

Use a consistent API shape:

``` json
{
  "success": false,
  "message": "Human readable message",
  "code": "FORBIDDEN"
}
```

Successful response:

``` json
{
  "success": true,
  "data": {}
}
```

Do not expose stack traces in production.

------------------------------------------------------------------------

## 18. Coding Rules for Claude

Before changing code:

1.  Inspect the existing structure.
2.  Find the source of truth for the relevant feature.
3.  Reuse existing utilities.
4.  Do not create duplicate auth/tenant/permission logic.
5.  Make the smallest coherent change.
6.  Run relevant tests/lint/type checks.
7.  Fix failures before moving on.
8.  Do not rewrite working code merely for style.

Never claim a feature works without testing the critical path.

When a requirement is ambiguous, choose the simplest implementation that
satisfies the assignment and document the decision.

------------------------------------------------------------------------

## 19. Agent Orchestration

Use the agents in `.claude/agents/`.

Recommended sequence:

``` text
1. architect
2. backend-core
3. auth-rbac
4. multitenancy-security
5. billing-razorpay
6. leads
7. frontend
8. integration
9. security-review
10. test-qa
11. demo-polish
```

Do not run all agents blindly in parallel.

Parallelize only independent work after the architecture is stable.

### Dependencies

``` text
architect
   ↓
backend-core
   ├── auth-rbac
   ├── multitenancy-security
   ├── billing-razorpay
   └── leads
          ↓
       frontend
          ↓
      integration
          ↓
   security-review
          ↓
        test-qa
          ↓
     demo-polish
```

------------------------------------------------------------------------

## 20. Definition of Done

The project is ready only if:

-   `npm install` works.
-   client and server start.
-   MongoDB connects.
-   seed works.
-   company registration works.
-   Razorpay test order works.
-   backend payment verification works.
-   subscription activation works.
-   login works.
-   tenant dashboard works.
-   lead CRUD works.
-   lead assignment/status works.
-   Full CRM user management works.
-   Lead-only plan cannot access user APIs.
-   cross-tenant access tests fail safely.
-   Super Admin can manage plans.
-   no secrets are committed.
-   README contains setup, architecture, API overview, test credentials,
    and demo steps.

------------------------------------------------------------------------

## 21. One-Day Execution Strategy

Optimize for demonstrability and correctness.

### Phase 1 --- Foundation

-   repo setup
-   Mongo connection
-   models
-   error handling
-   auth
-   seed

### Phase 2 --- Security

-   RBAC
-   tenant context
-   feature middleware
-   tenant-scoped queries

### Phase 3 --- Business Features

-   plans
-   subscriptions
-   Razorpay
-   leads
-   users

### Phase 4 --- Frontend

-   login/register
-   payment
-   dashboard
-   leads
-   users
-   admin

### Phase 5 --- Verification

-   cross-tenant tests
-   plan gating
-   payment verification
-   happy-path demo
-   README

If time becomes tight, prioritize:

1.  tenant isolation
2.  auth/RBAC
3.  backend feature gating
4.  Razorpay verification
5.  lead management
6.  user management
7.  frontend polish

Do not sacrifice tenant isolation for UI polish.

------------------------------------------------------------------------

## 22. Git/Checkpoint Strategy

Use small commits:

``` text
chore: initialize monorepo
feat: add database models
feat: implement authentication
feat: add tenant isolation
feat: add plan and feature gating
feat: add razorpay test billing
feat: add lead management
feat: add user management
feat: add frontend flows
test: add tenant isolation coverage
test: add subscription access coverage
docs: add setup and demo guide
```

Each checkpoint should leave the repository runnable.

------------------------------------------------------------------------

## 23. Final Review Prompt

Before finishing, perform a hostile review:

> Assume Tenant A has a valid JWT and knows Tenant B's Mongo ObjectIds.
> Try every tenant-owned GET, POST, PATCH, DELETE, assignment, and
> status endpoint with Tenant B IDs. Confirm that every attempt is
> rejected or scoped to Tenant A.

Then:

> Assume a Lead Management subscriber knows the Full CRM API endpoints.
> Call them directly with Postman/curl. Confirm the backend returns 403
> and no data is modified.

Then:

> Assume a malicious client changes the plan price in the browser.
> Confirm the server still charges the database plan price.

Then:

> Assume Razorpay checkout says success but the signature is invalid.
> Confirm the subscription remains inactive.

Fix any failure before declaring the assignment complete.

------------------------------------------------------------------------

## 24. Claude Behavior

Act as a senior engineer, not a code generator.

Prefer:

-   simple architecture
-   explicit authorization
-   reusable middleware
-   small services
-   predictable APIs
-   strong tests around security
-   readable code
-   working demo flows

Avoid:

-   speculative microservices
-   unnecessary abstractions
-   overbuilt dashboards
-   fake payment verification
-   client-only authorization
-   accepting tenantId from the client
-   large refactors unrelated to the assignment

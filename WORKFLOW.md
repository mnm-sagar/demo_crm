# Claude Code Workflow --- Warrgyizmorsch CRM

## Operating principle

Use one primary Claude Code session as the orchestrator. Agents are
specialists, not independent project owners.

The orchestrator owns: - requirements - sequencing - integration - final
acceptance

Specialists own narrow implementation areas.

------------------------------------------------------------------------

## Step 0 --- Initialize

Ask Claude to:

1.  inspect the repository
2.  read `CLAUDE.md`
3.  identify existing files
4.  create a task list
5.  do not code until architecture is understood

Suggested command/prompt:

> Read CLAUDE.md and inspect the entire repository. Do not implement
> features yet. Produce a concise architecture plan, dependency graph,
> and prioritized task list for the assignment.

------------------------------------------------------------------------

## Step 1 --- Architecture

Run `architect`.

Output: - architecture - model relationships - API map - implementation
order - risks

Then approve the plan before implementation.

------------------------------------------------------------------------

## Step 2 --- Backend Foundation

Run `backend-core`.

Do not start frontend yet.

Verify: - Mongo connection - models - seed - server - errors -
validation

Checkpoint:

``` text
chore: backend foundation
```

------------------------------------------------------------------------

## Step 3 --- Authentication + RBAC

Run `auth-rbac`.

Verify: - register company - login - JWT - logout - active user - roles

Checkpoint:

``` text
feat: authentication and rbac
```

------------------------------------------------------------------------

## Step 4 --- Tenant Security

Run `multitenancy-security`.

This is the highest-priority security phase.

Verify: - tenant context - scoped queries - feature middleware -
cross-tenant attacks

Do not proceed if tenant isolation is broken.

Checkpoint:

``` text
feat: tenant isolation and feature gating
```

------------------------------------------------------------------------

## Step 5 --- Billing

Run `billing-razorpay`.

Verify:

``` text
plan
 ↓
order
 ↓
checkout
 ↓
payment
 ↓
signature verification
 ↓
subscription activation
```

Checkpoint:

``` text
feat: razorpay subscription billing
```

------------------------------------------------------------------------

## Step 6 --- Leads

Run `leads`.

Verify all required lead operations.

Checkpoint:

``` text
feat: lead management
```

------------------------------------------------------------------------

## Step 7 --- Users

User management can be implemented by the backend-core/auth agent or the
orchestrator if it was not completed earlier.

Verify Full CRM-only access.

Checkpoint:

``` text
feat: tenant user management
```

------------------------------------------------------------------------

## Step 8 --- Frontend

Run `frontend`.

Build only the screens required for the demo.

Checkpoint:

``` text
feat: crm frontend
```

------------------------------------------------------------------------

## Step 9 --- Integration

Run `integration`.

Run the complete demo manually.

Fix API contract mismatches.

Checkpoint:

``` text
feat: integrate end-to-end flows
```

------------------------------------------------------------------------

## Step 10 --- Security Review

Run `security-review`.

Do not treat this as optional.

Use direct HTTP testing/Postman/curl if useful.

Required attacks:

``` text
Tenant A → Tenant B lead
Tenant A → Tenant B user
Lead plan → users API
forged plan price
invalid Razorpay signature
duplicate payment verification
inactive user
expired subscription
```

------------------------------------------------------------------------

## Step 11 --- QA

Run `test-qa`.

All critical tests must pass.

Checkpoint:

``` text
test: complete assignment coverage
```

------------------------------------------------------------------------

## Step 12 --- Demo Polish

Run `demo-polish`.

Then manually execute:

### Demo 1 --- Lead Management plan

-   register
-   select ₹499
-   complete Razorpay test payment
-   dashboard
-   create lead
-   search
-   filter
-   paginate
-   assign
-   change status
-   attempt users API
-   show 403

### Demo 2 --- Full CRM

-   register second tenant
-   select ₹1,099
-   payment
-   create tenant user
-   deactivate user
-   create leads
-   assign leads

### Demo 3 --- Isolation

Use Tenant A credentials to request Tenant B's known lead/user IDs.

Expected: - rejected - no data changed

------------------------------------------------------------------------

# Time Management

For a one-day assignment, use this priority order:

## P0 --- Must work

1.  MongoDB
2.  authentication
3.  roles
4.  tenant isolation
5.  plans
6.  subscription
7.  Razorpay backend verification
8.  leads
9.  feature gating

## P1

10. user management
11. frontend
12. Super Admin UI

## P2

13. UI polish
14. optional analytics
15. optional extras

Never let P2 work delay P0 security.

------------------------------------------------------------------------

# Claude Prompting Pattern

For every agent, use:

``` text
You are the [AGENT] specialist.

Read CLAUDE.md first.
Inspect the current implementation.
Do not duplicate existing logic.

Your task:
[task]

Constraints:
- preserve existing architecture
- keep changes focused
- add tests for security-sensitive behavior
- run relevant tests
- report files changed and remaining risks

Before coding:
- inspect relevant files
- state your implementation plan briefly

After coding:
- run tests
- summarize what changed
- report anything not completed
```

------------------------------------------------------------------------

# Parallelization Rules

Safe to parallelize after backend contracts are stable:

-   lead frontend UI
-   admin frontend UI
-   documentation

Do not parallelize conflicting backend changes to: - auth - tenant
middleware - subscription middleware - shared models

The most dangerous parallel setup is multiple agents independently
changing authorization logic.

------------------------------------------------------------------------

# Final Release Gate

The orchestrator must answer YES to every item:

-   [ ] App starts
-   [ ] Mongo connects
-   [ ] Company registration works
-   [ ] Tenant and owner are created
-   [ ] Login works
-   [ ] JWT authentication works
-   [ ] Roles work
-   [ ] Tenant isolation passes hostile tests
-   [ ] Plans are DB-driven
-   [ ] Feature gating is backend-enforced
-   [ ] ₹499 plan cannot access user management
-   [ ] ₹1,099 plan can access user management
-   [ ] Razorpay order uses DB price
-   [ ] Razorpay signature is verified server-side
-   [ ] Successful payment activates subscription
-   [ ] Invalid payment does not activate subscription
-   [ ] Duplicate payment verification is safe
-   [ ] Leads CRUD works
-   [ ] Search/filter/pagination works
-   [ ] Assignment is tenant-safe
-   [ ] Status change works
-   [ ] User management works
-   [ ] Super Admin plan management works
-   [ ] No secrets committed
-   [ ] README setup works
-   [ ] Demo can be completed without touching source code

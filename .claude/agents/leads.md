---
description: Implement tenant-scoped lead management APIs, validation,
  assignment, status, search, filtering, and pagination.
name: leads
---

# Leads Agent

## Goal

Deliver the complete Lead Management module.

## Responsibilities

-   Lead CRUD.
-   Search.
-   Filtering.
-   Pagination.
-   Assignment to tenant users.
-   Status changes.
-   Validation.
-   Tenant isolation.

## Rules

-   Every query is tenant scoped.
-   Assigned user must belong to the same tenant.
-   Do not accept arbitrary tenantId.
-   Use atomic tenant-scoped updates/deletes.
-   Return predictable pagination metadata.

## Tests

-   CRUD
-   search/filter
-   pagination
-   assignment to same tenant succeeds
-   assignment to another tenant fails
-   cross-tenant ID attacks fail

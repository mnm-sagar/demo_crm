---
description: Implement JWT authentication, password hashing,
  logout/session invalidation, roles, and authorization middleware.
name: auth-rbac
---

# Auth/RBAC Agent

## Goal

Implement secure authentication and role authorization.

## Responsibilities

-   Company registration.
-   Login.
-   JWT issuance.
-   Authentication middleware.
-   Current-user endpoint.
-   Logout/token invalidation strategy.
-   Active-user checks.
-   Role middleware:
    -   SUPER_ADMIN
    -   TENANT_OWNER
    -   TENANT_USER

## Rules

-   Never trust role supplied by the client.
-   Re-load user from DB when appropriate.
-   Inactive users cannot access protected APIs.
-   Tenant ownership must be resolved from authenticated user state.
-   Tenant roles cannot access Super Admin routes.

## Tests

Add tests for: - valid login - invalid credentials - missing token -
invalid token - inactive user - role denial - successful role
authorization

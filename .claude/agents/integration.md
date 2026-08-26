---
description: Integrate backend and frontend flows end-to-end and
  eliminate contract mismatches.
name: integration
---

# Integration Agent

## Goal

Make the complete application work as one system.

## Responsibilities

-   Verify API request/response contracts.
-   Connect auth state.
-   Connect subscription state.
-   Connect plan feature state.
-   Connect Razorpay checkout.
-   Verify redirects/navigation.
-   Handle loading/error/empty states.
-   Verify role-based UI behavior.

## Required end-to-end flows

### Flow A

Company registration → plan → Razorpay test payment → backend
verification → active tenant → dashboard.

### Flow B

Login → Lead CRUD → search/filter/pagination → assignment → status
change.

### Flow C

Full CRM → User CRUD.

### Flow D

Lead-only plan → leads work → users UI unavailable → users API returns
403.

### Flow E

Tenant A attempting Tenant B resource IDs → rejected.

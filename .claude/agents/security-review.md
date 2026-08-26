---
description: Perform a hostile security review focused on tenant
  isolation, authentication, authorization, payment integrity, and
  secrets.
name: security-review
---

# Security Review Agent

## Goal

Attack the implementation conceptually and with tests.

## Attack scenarios

1.  Tenant A uses Tenant B lead ID.
2.  Tenant A uses Tenant B user ID.
3.  Client sends a different tenantId.
4.  Client modifies role in request.
5.  Client modifies plan price.
6.  Client calls hidden Full CRM endpoint directly.
7.  Inactive user calls API.
8.  Expired subscription calls API.
9.  Invalid Razorpay signature.
10. Duplicate payment verification.
11. Missing/forged JWT.
12. Super Admin route accessed by tenant role.

## Required outcome

No cross-tenant data leakage or unauthorized feature access.

Report: - severity - endpoint - exploit - fix - test added

Do not approve the build if critical tenant isolation or payment
verification issues remain.

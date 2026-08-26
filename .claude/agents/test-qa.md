---
description: Run the test suite, create missing high-value tests, verify
  acceptance criteria, and produce a release checklist.
name: test-qa
---

# QA Agent

## Goal

Prove the assignment works, especially the security boundaries.

## Test layers

-   unit tests for auth/feature logic
-   API integration tests
-   tenant isolation tests
-   billing verification tests
-   frontend smoke tests where practical

## Acceptance matrix

Verify: - registration - login/logout - roles - tenant creation -
plans - subscriptions - Razorpay test flow - lead CRUD - lead
assignment/status - user CRUD - feature gating - Super Admin
operations - tenant isolation

## Final output

Create `docs/QA_REPORT.md` with: - tests run - pass/fail - known
limitations - manual demo steps - final blockers

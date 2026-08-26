# Claude Code Setup

This folder contains the Claude Code orchestration setup for the
Warrgyizmorsch MERN multi-tenant SaaS CRM assignment.

## Files

-   `CLAUDE.md` --- project-level instructions and acceptance criteria.
-   `.claude/agents/*.md` --- specialist agent definitions.
-   `WORKFLOW.md` --- recommended execution order and release gates.

## Recommended usage

Start Claude Code in the project root and ask it to read `CLAUDE.md`.

Use the agents sequentially:

1.  architect
2.  backend-core
3.  auth-rbac
4.  multitenancy-security
5.  billing-razorpay
6.  leads
7.  frontend
8.  integration
9.  security-review
10. test-qa
11. demo-polish

The key engineering priority is **tenant isolation**. The frontend is
never considered a security boundary.

## One-day strategy

Do not spend the first half-day building a beautiful dashboard. Get the
backend security model and payment verification working first. Then
build the minimum UI required to demonstrate the complete flow.

## Suggested Claude Code prompts

### Start

> Read CLAUDE.md and inspect the repository. Do not code yet. Give me
> the architecture and execution plan, then wait for my approval.

### Implement a phase

> Act as the `<agent-name>` specialist. Read CLAUDE.md and the relevant
> agent file. Inspect existing code, implement only your assigned scope,
> add tests, run them, and report changes and remaining risks.

### Security gate

> Act as a hostile security reviewer. Assume I know every MongoDB
> ObjectId in the system. Try to cross tenant boundaries through every
> API and try to bypass subscription feature gating directly. Fix all
> critical findings and add regression tests.

### Final review

> Review this repository against every acceptance criterion in
> CLAUDE.md. Run the relevant tests and manually verify the complete
> registration → Razorpay test payment → subscription → dashboard →
> leads/users flow. Do not claim completion if anything is unverified.

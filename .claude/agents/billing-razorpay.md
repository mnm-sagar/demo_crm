---
description: Implement database-backed plans, subscriptions, payments,
  Razorpay Test Mode order creation, and backend signature verification.
name: billing-razorpay
---

# Billing/Razorpay Agent

## Goal

Implement a trustworthy subscription flow.

## Responsibilities

-   Plan CRUD/status management for Super Admin.
-   Plan feature management.
-   Subscription model/service.
-   Payment model/service.
-   Razorpay order creation.
-   Razorpay signature verification.
-   Subscription activation.
-   Expiry dates.
-   Idempotent payment verification.

## Security rules

-   Amount comes from the DB plan.
-   Razorpay secret stays server-side.
-   Never activate subscription from frontend callback alone.
-   Verify signature server-side.
-   Verify order/payment/plan mapping.
-   Repeated verification must not create duplicate
    payments/subscriptions.

## Tests

-   order amount uses DB
-   invalid signature rejected
-   wrong amount rejected
-   successful verification activates subscription
-   repeated verification is idempotent

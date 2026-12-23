# Versioned Console steps

A route alone cannot identify which surface a user saw. A Welcome dialog can
open over Billing, and a checkout can finish in a different session. The
Dashboard sends the route template and the surface separately.

## Usage and delivery

Use `useConsoleStep()` inside the analytics provider for explicit actions.
Wait for the [provider](src/components/ProductAnalyticsPreferences.tsx) to
confirm usage and return a revision for this member, organization and creator.
Keep the callback with its original request. It retains the initiating route
and expires when the decision, account or organization changes.

The [API contract](../api/console-steps.md) supplies the revision. Deploy
that API first. A cached preference may allow pageviews while explicit
steps wait for a fresh response. The [shared schema](../shared/console-steps.ts)
checks the action, surface and route before queueing.

## Intent and outcomes

Mark controls with `data-console-explicit` to skip delegated clicks.
Create an `attempt_id` with `crypto.randomUUID()` for each submission.
Pass the same value to its result and generate a new value on manual retry.
If consent changes before completion, a click can remain unmatched.

Use `writeClipboard` when the caller distinguishes browser denial from a
failed write. `copyToClipboard` remains available for boolean callers.
Keep raw URLs, clipboard text, credentials and errors out of payloads.

## Visibility

Use `useVisiblePanel(step, key)` to wait for a visible panel outside an
open modal. Intersection alone cannot detect a dialog rendered in a portal.
For confirmation pages, `useVisibleExposure` also accepts a click before
the first intersection callback. Consecutive renders with the same key
produce one exposure.

## Review checklist

- [ ] Verify that switching accounts or changing usage preferences drops stale results.
- [ ] Check Welcome offers, dismissals, card setup and save retries.
- [ ] Check SDK, prompt and Console paths, including denied clipboard access.
- [ ] Check plan comparison, confirmation and checkout returns across wallet polls.

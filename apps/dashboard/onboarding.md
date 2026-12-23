# New-user onboarding

An owner whose organization has no Boxes, running or stopped, enters Quickstart on every
sign-in. Everyone else enters Boxes. `/dashboard/welcome` redirects to Quickstart for
older links.

The Boxes page also forwards to Quickstart when a fresh count confirms the organization has no Boxes.
The navigation marks Boxes as current there. Owners can change the default organization name in Settings.

## Welcome dialog

Console opens one dialog for owners on entry, on any page; members never see it. It has
no close button. Clicking outside the card or pressing Escape closes it.

**First visit in a browser.** The dialog welcomes the owner and offers the seven current
use cases as optional single-choice tiles.

- **Use case:** a choice is saved through `PUT /organizations/:id/onboarding`, on the
  primary button or when the dialog closes. The save keeps any note already stored.
- **Terms:** a notice links the Terms of Service and Privacy Policy. It records no
  consent; registration owns that record.
- **Analytics:** Privacy Preferences controls usage. The dialog follows the effective
  choice for the member and organization creator.

Closing records completion under `boxlite:welcome:<user>:<organization>` in local
storage, so the welcome does not return in that browser. With a use case picked, completion
waits for the save; if it fails, the welcome returns on the next load.

**No card on file.** With billing configured and no card in the wallet, every page load
asks for one in two steps. Step 1 notes Stripe's temporary $0.50 verification hold.

- **Eligible trial:** the dialog names every paid plan with a trial, for example "Try
  Starter or Team free for 3 days". Trial lengths come from the eligibility API.
- **Plan choice:** step 2 lists each plan by name, cheapest first. One line states the
  chosen plan's terms, such as "Free for 3 days, then $5.00/mo. Renews monthly until you
  cancel in Billing."
- **No trial:** the dialog makes no trial claim, and **Add payment method** runs the
  shared `useConnectCard` setup.

**Start free trial** sends the plan confirmation's upgrade request and redirects to
Stripe. Stripe's card-setup page shows no price, so the terms line is the disclosure
before the card is taken. Billing finishes the subscription when Stripe returns there.

With a card already on file, the plan applies at once. Closing hides the prompt until the
next page load; every refresh asks again until the wallet reports a card.

### Welcome analytics

With a scoped grant, the [dialog tracker](src/components/first-run/useWelcomeAnalytics.ts)
records `console_onboarding_step` with `tracking_version=2`, `surface=welcome_dialog`
and the current route template. Filter `visit_kind` for `first` or `reminder`.

| Action | When it fires |
| --- | --- |
| `welcome_viewed` | Once per visible opening. A grant made while open records the current view with `exposure_source=consent_granted`. |
| `welcome_offer_viewed` | Once per distinct button, eligibility and plan list per opening. The button and any associated offer must intersect the viewport in browsers with IntersectionObserver. |
| `welcome_use_case_changed` | A selection, change or deselection. Just exploring is `exploring`, deselection is `none`. |
| `welcome_plan_selected` | A plan click, including an explicit click on the default. Unrecognized catalog names, including Go, map to `unknown`. |
| `welcome_cta_clicked` | Before saving or requesting a trial or card setup. Trial clicks include the target and whether the choice was explicit. |
| `welcome_dismissed` | Escape or a click outside. A successful primary action closes without a dismissal event. |
| `welcome_use_case_save_result` | The save resolves or fails. The trigger identifies a primary action or dismissal. |

For trial exposure, require `cta=start_trial` and `eligibility=eligible`.
A selected use case can finish saving after dismissal. A failed save stops the trial request.
After a checkout failure, retrying or dismissing saves a changed selection once.
An unchanged selection already saved for this opening needs no second write.
Each manual trial or card attempt has a fresh UUID, shared with its related save result.
An offer or click alone gives no evidence of a successful subscription.

Plans, card setup and promo codes stay in Billing. The plan confirmation states the trial
and first charge whenever the owner is eligible, and always returns to Billing. A
card-setup return resumes the confirmed upgrade from Billing.

### Billing analytics

Filter by `tracking_version=2`. A visible plan comparison emits `plans_viewed`. The two
existing `console_control_click` actions, `select_plan` and `confirm_plan_change`, carry
tier and offer context. Other billing actions below use `console_billing_step`.

| Entry | Expected sequence |
| --- | --- |
| Plans | Select a plan, view the confirmation, confirm or cancel. A direct link begins at confirmation. |
| Welcome | The trial or card CTA starts the attempt. Skip the separate confirmation click. |
| Wallet | `add_card_clicked` starts card setup. A blocked popup and a later fallback click are separate handoffs. |

Only `plan_change_viewed` with `state=ready` represents an actionable confirmation.
A modal covering the panel or a hidden document defers exposure. Pending trial eligibility
uses `offer=unknown`. A current Starter (legacy) reports `starter_legacy`. Retired plans
are excluded from `offered_plans`.
`plan_change_cancelled` exits this page. The existing subscription stays unchanged.
An unresolved offer or a card state unavailable on the current surface is `unknown`.
A negotiated current plan without a comparable catalog price follows the direction of the requested endpoint.

Match `billing_request_result` and `checkout_handoff` by `attempt_id`. A manual retry starts a
new attempt. Only the original owner, organization and matching grant can continue the
analytics trail on return within the tab's 30-minute window. A valid return emits one
`plan_resume_started` and one `plan_resume_result` across wallet polls. A second request
uses `phase=resume`. The subscription can proceed independently of analytics consent.

The client starts authenticated keepalive delivery before leaving the page. Delivery is
best effort. Missing return events leave the outcome unknown. A checkout handoff, request
acceptance or scheduled downgrade provides no evidence of a completed payment, card
verification or active trial. Reconcile those outcomes against server records.

## Quickstart and prompt drafts

Quickstart offers SDK/CLI examples, console templates, and a prompt for a local coding agent.
Console creation uses the selected image, resource defaults, and startup command.
The PostgreSQL + pgvector template generates `POSTGRES_PASSWORD` in the Box environment.

1. Prompt text autosaves after one second and on blur, scoped to the organization and user; refresh restores it.
2. **Prepare prompt** saves a handoff snapshot; **Copy prompt** then writes locally without waiting for a network request.
3. Editing the request requires preparation again and invalidates the old copy confirmation and its retries.
4. Failed copy acknowledgements can be retried independently; each retry stays bound to the handoff actually copied.

Credentials are added only in the browser and never persisted in the handoff.
Switching user or organization clears displayed credentials and isolates late key-creation responses.
A successful copy does not establish deployment.

## Deployment

Deploy the additive migration and onboarding API before the dashboard.
See the [API persistence contract](../api/onboarding.md) for authorization,
validation, revision conflicts, and retention.

Regenerate both cloud API clients whenever the onboarding DTOs or controller change,
using the repository's pinned OpenAPI generator.

### Quickstart analytics

Filter `console_onboarding_step` by `tracking_version=2` and `surface=quickstart`.
Use `quickstart_mode_viewed` for the first visible panel and each visible transition.
A Console link reports `deep_link`. Selecting a method again records a click with
`previous_mode` and `selection` and leaves the exposure count unchanged.
A hidden tab, a covered panel or a panel below the viewport waits until visible.

Pair each enabled operation with its result by `attempt_id`. Each manual retry starts a new pair.
Scope changes can leave an unmatched click. Count a failure only from an explicit result.

| Intent | Outcome | Interpretation |
| --- | --- | --- |
| `quickstart_code_copied`, `quickstart_prompt_copied` | `quickstart_copy_result` | The browser accepted, denied or failed the clipboard write. A later receipt retry is independent. |
| `quickstart_prompt_prepared` | `quickstart_prepare_result` | Draft flush and handoff preparation finished. A restored draft has unknown origin until edited or replaced by a preset. |
| `quickstart_template_create_click` | `quickstart_create_result` | The request was accepted or failed. Include Python even when the user leaves the default selected. |

A returned Box ID, including a recoverable startup timeout, counts as accepted even if the later detail read fails.
Use server records for first Box creation. Copying an example or key provides no evidence of local execution.
Analytics receives only allowlisted metadata. Clipboard text, prompt contents, credentials, Box names and raw errors stay out of these events.

## SDK Quickstart previews

The SDK/CLI path continues from running a command to serving a small HTTP page
on port 3000. Python, Node, Go, Rust, C, CLI and REST all use the same three-part
program: create a Box with inbound networking enabled, execute a command, then
start a Python HTTP server in the guest and print its public preview URL.
The URL is public and does not require the API key. The script exits without
stopping or deleting the Box; users manage their resources in Boxes. Cloud idle
auto-stop still applies (15 minutes by default), so the URL is not guaranteed
to remain available indefinitely.

Save the three displayed parts in order in the named file, or use **Copy full
example**, then run the file once. Each section and the full example come from
the same template. The server source is included in the program, so users do
not need a second file or additional guest packages. See the
[installation command contract](README.md#sdk-and-cli-quickstart-readability).
CLI and REST discover the organization route through `/v1/me`;
these examples require curl and jq. Piped API keys bypass terminal echo controls;
an empty CLI tunnel response fails instead of printing an unusable preview URL.
Python, Node, Go, Rust and C pass a socket address to their tunnel SDK.
The CLI and REST API take a port.

Templates live in `src/lib/quickstart/templates`. Explicit step markers delimit
creation, execution and preview. Keep the Box and server running after the
local program exits. Dev acceptance tests should check the public page after
process exit, then remove only their own test resources independently.

Template validation rejects unknown template references and missing step sections
before returning copyable code. Boundary tests exercise both failures using the
real registry and template assets, preventing incomplete programs from reaching users.

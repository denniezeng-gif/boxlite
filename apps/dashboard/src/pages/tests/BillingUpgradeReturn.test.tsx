// @vitest-environment jsdom
/* Copyright 2026 BoxLite AI · SPDX-License-Identifier: AGPL-3.0 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BoxliteError } from '@/api/errors'
import { ConsoleTrackerFixture } from '@/components/tests/ConsoleTrackerFixture'
import { RoutePath } from '@/enums/RoutePath'
import { WelcomeDialog } from '@/components/first-run/WelcomeDialog'
import Billing from '../Billing'
import BillingPlanChange from '../BillingPlanChange'

const api = vi.hoisted(() => ({
  getOrganizationCheckoutUrl: vi.fn(),
  getOrganizationOnboarding: vi.fn(),
  getOrganizationPlan: vi.fn(),
  getOrganizationWallet: vi.fn(),
  getPlanTrialEligibility: vi.fn(),
  getUsagePrices: vi.fn(),
  listAllPaymentMethods: vi.fn(),
  listPlans: vi.fn(),
  post: vi.fn(),
  upgradePlan: vi.fn(),
  downgradePlan: vi.fn(),
  getOrganizationBillingPortalUrl: vi.fn(),
}))
const viewer = vi.hoisted(() => ({ organizationId: 'org-1', userId: 'user-1', role: 'owner' }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }))
vi.mock('@/hooks/useApi', () => ({
  useApi: () => ({
    billingApi: api,
    axiosInstance: { post: api.post },
    getOrganizationOnboarding: api.getOrganizationOnboarding,
  }),
}))
vi.mock('@/hooks/useOrganizations', () => ({
  useOrganizations: () => ({ organizations: [], refreshOrganizations: vi.fn() }),
}))
vi.mock('@/hooks/useConfig', () => ({ useConfig: () => ({ billingApiUrl: 'https://billing.example.test' }) }))
vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ user: { profile: { sub: viewer.userId, email_verified: true } } }),
}))
vi.mock('@/hooks/useSelectedOrganization', () => ({
  useSelectedOrganization: () => {
    const member = { organizationId: viewer.organizationId, userId: viewer.userId, role: viewer.role }
    return {
      selectedOrganization: { id: viewer.organizationId, name: 'Acme' },
      authenticatedUserOrganizationMember: member,
      organizationMembers: [member],
      organizationMembersStatus: 'ready',
    }
  },
}))

const pro = {
  id: 'pro',
  name: 'Pro',
  priceMonthlyCents: 14_900,
  includedQuotaCents: 25_000,
  concurrencyLimit: 100,
  selfServe: true,
}
const wallet = { name: 'Acme', balanceCents: 0, ongoingBalanceCents: 0, creditCardConnected: false }
const setupUrl = 'https://checkout.stripe.com/c/pay/cs_test_setup'
const authenticationUrl = 'https://invoice.stripe.com/i/test_authentication'
let location: URL, host: HTMLDivElement, root: Root | undefined, client: QueryClient

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.resetAllMocks()
  Object.assign(viewer, { organizationId: 'org-1', userId: 'user-1', role: 'owner' })
  sessionStorage.clear()
  localStorage.clear()
  api.getOrganizationCheckoutUrl.mockResolvedValue(setupUrl)
  api.getOrganizationOnboarding.mockResolvedValue({ useCase: 'exploring', note: '' })
  api.getOrganizationPlan.mockResolvedValue(null)
  api.getOrganizationWallet.mockResolvedValue(wallet)
  api.getPlanTrialEligibility.mockResolvedValue([{ name: pro.name, eligible: true, durationSeconds: 259_200 }])
  api.listAllPaymentMethods.mockResolvedValue([])
  api.listPlans.mockResolvedValue([pro])
  api.post.mockResolvedValue({})
  api.getUsagePrices.mockResolvedValue({ schemaVersion: 1, currency: 'USD', prices: [] })
  api.downgradePlan.mockResolvedValue(undefined)
  api.getOrganizationBillingPortalUrl.mockResolvedValue(null)
  api.upgradePlan.mockResolvedValueOnce(setupUrl).mockResolvedValue(undefined)
  location = new URL(window.location.href)
  vi.stubGlobal(
    'window',
    new Proxy(window, {
      get: (target, key) => (key === 'location' ? location : Reflect.get(target, key, target)),
    }),
  )
  host = document.createElement('div')
  document.body.append(host)
})

async function unmount() {
  if (!root) return
  await act(async () => root!.unmount())
  root = undefined
  client.clear()
}

afterEach(async () => {
  await unmount()
  host.remove()
  sessionStorage.clear()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// A document navigation drops the React tree and its queries but keeps the tab's session storage.
async function visit(path: string, grant?: string | null) {
  await unmount()
  location = new URL(path, 'https://console.example.test')
  root = createRoot(host)
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  await renderPage(path, grant)
}
async function renderPage(path: string, grant?: string | null) {
  await act(async () =>
    root!.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[path]}>
            <ConsoleTrackerFixture grant={grant} organizationId={viewer.organizationId}>
              <Routes>
                <Route path={RoutePath.QUICKSTART} element={<WelcomeDialog />} />
                <Route path={RoutePath.BILLING_PLAN_CHANGE} element={<BillingPlanChange />} />
                <Route path={RoutePath.BILLING} element={<Billing />} />
              </Routes>
            </ConsoleTrackerFixture>
          </MemoryRouter>
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
}

async function eventually(assert: () => void, timeout = 1000) {
  await vi.waitFor(
    async () => {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
      assert()
    },
    { timeout },
  )
}

function steps() {
  return api.post.mock.calls.map(([, body]) => body).filter((e) => e.tracking_version === 2)
}
async function confirmPlan(expectedUrl = setupUrl) {
  await visit(`${RoutePath.BILLING_PLAN}/pro`)
  const subscribe = () => [...host.querySelectorAll('button')].find((button) => button.textContent === 'Subscribe')
  await eventually(() => expect(subscribe()?.disabled).toBe(false))
  await eventually(() => expect(client.isFetching()).toBe(0))
  await act(async () => subscribe()!.click())
  await eventually(() => expect(location.href).toBe(expectedUrl))
  expect(api.upgradePlan).toHaveBeenCalledExactlyOnceWith('org-1', 'pro')
}

async function returnToBilling() {
  await visit(RoutePath.BILLING)
  await eventually(() => {
    expect(host.querySelector('h1')?.textContent).toBe('Billing')
    expect(client.isFetching()).toBe(0)
    expect(client.isMutating()).toBe(0)
  }, 5000)
}

function connectCard() {
  api.getOrganizationWallet.mockResolvedValue({ ...wallet, creditCardConnected: true })
}

it('submits the confirmed plan once after card setup, including across a Billing reload', async () => {
  await confirmPlan()
  connectCard()
  await returnToBilling()
  await eventually(() =>
    expect(api.upgradePlan.mock.calls).toEqual([
      ['org-1', 'pro'],
      ['org-1', 'pro'],
    ]),
  )
  await returnToBilling()
  expect(api.upgradePlan).toHaveBeenCalledTimes(2)
  expect(steps().map((s) => s.action)).toEqual([
    'plan_change_viewed',
    'confirm_plan_change',
    'billing_request_result',
    'checkout_handoff',
    'plan_resume_started',
    'billing_request_result',
    'plan_resume_result',
  ])
  const [view, click, request, handoff, start, resumed, done] = steps()
  expect(view).toMatchObject({
    state: 'ready',
    entry: 'direct',
    offer: expect.stringMatching(/^(trial|unknown)$/),
    direction: 'subscribe',
    card_state: 'unbound',
  })
  expect(click).toMatchObject({ event: 'console_control_click', attempt_id: expect.any(String), offer: 'trial' })
  expect(request).toMatchObject({ phase: 'initial', result: 'redirect_required' })
  expect(handoff).toMatchObject({ delivery: 'same_tab', pending_saved: 'yes' })
  expect(start.card_state).toBe('unbound')
  expect(resumed).toMatchObject({ phase: 'resume', result: 'accepted', card_state: 'bound' })
  expect(done.result).toBe('accepted')
  const requests = api.post.mock.calls.filter(
    ([, s]) => s.action === 'checkout_handoff' || s.action === 'billing_request_result',
  )
  for (const [, , config] of requests)
    expect(config).toMatchObject({ adapter: 'fetch', fetchOptions: { keepalive: true } })
  expect(
    steps()
      .slice(1)
      .every((s) => s.attempt_id === click.attempt_id),
  ).toBe(true)
  expect(JSON.stringify(steps())).not.toMatch(/stripe|cs_test|Acme|user-1|pro"/)
})

it('leaves a canceled card setup closed when a card is later added independently', async () => {
  await confirmPlan()
  await returnToBilling()
  expect(steps().at(-1)?.result).toBe('card_pending')
  connectCard()
  await returnToBilling()
  expect(api.upgradePlan).toHaveBeenCalledTimes(1)
}, 10_000)

it('abandons the upgrade when Back restores its confirmation page', async () => {
  await confirmPlan()
  await act(async () => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
  })
  const cancel = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Cancel')!
  expect(cancel.disabled).toBe(false)
  connectCard()
  await act(async () => cancel.click())
  await eventually(() => expect(host.querySelector('h1')?.textContent).toBe('Billing'))
  expect(steps().at(-1)?.action).toBe('plan_change_cancelled')
  expect(api.upgradePlan).toHaveBeenCalledTimes(1)
})

it('does not submit an expired checkout on a later Billing visit', async () => {
  await confirmPlan()
  connectCard()
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 24 * 60 * 60 * 1000)
  await returnToBilling()
  expect(api.upgradePlan).toHaveBeenCalledTimes(1)
})

it('waits for the saved card to become visible before submitting the plan', async () => {
  await confirmPlan()
  let cardConnected = false
  const walletRead = vi.fn(() => Promise.resolve({ ...wallet, creditCardConnected: cardConnected }))
  api.getOrganizationWallet.mockImplementation(walletRead)
  await visit(RoutePath.BILLING)
  await eventually(() => expect(walletRead).toHaveBeenCalled())
  expect(api.upgradePlan).toHaveBeenCalledTimes(1)
  expect(host.querySelector('[role="status"]')?.textContent).toMatch(/checking/i)
  cardConnected = true
  await eventually(() => expect(api.upgradePlan).toHaveBeenCalledTimes(2), 5000)
  expect(api.upgradePlan).toHaveBeenLastCalledWith('org-1', 'pro')
}, 10_000)

it('skips an upgrade when the confirmed plan is already active on return', async () => {
  await confirmPlan()
  connectCard()
  api.getOrganizationPlan.mockResolvedValue({
    planId: pro.id,
    planName: pro.name,
    status: 'active',
    cycleFrom: new Date('2026-11-01'),
    cycleTo: new Date('2026-12-01'),
    includedQuotaCents: 25_000,
    quotaConsumedCents: 0,
    quotaRemainingCents: 25_000,
  })
  await returnToBilling()
  expect(steps().at(-1)?.result).toBe('already_active')
  expect(api.upgradePlan).toHaveBeenCalledTimes(1)
})

it('follows the resumed payment authentication URL without submitting again on its return', async () => {
  api.upgradePlan.mockResolvedValueOnce(authenticationUrl)
  await confirmPlan()
  connectCard()
  await visit(RoutePath.BILLING)
  await eventually(() => expect(location.href).toBe(authenticationUrl))
  expect(steps().at(-1)?.result).toBe('redirected_again')
  await returnToBilling()
  expect(api.upgradePlan).toHaveBeenCalledTimes(2)
})

it('keeps an existing-card payment authentication separate from card setup', async () => {
  connectCard()
  api.upgradePlan.mockReset().mockResolvedValueOnce(authenticationUrl)
  await confirmPlan(authenticationUrl)
  await returnToBilling()
  expect(api.upgradePlan).toHaveBeenCalledTimes(1)
})

it.each([
  ['getOrganizationPlan', 1],
  ['upgradePlan', 2],
] as const)('shows a %s failure and leaves any further submission to the owner', async (operation, expectedCalls) => {
  await confirmPlan()
  connectCard()
  api[operation].mockRejectedValueOnce(new BoxliteError('Billing request failed'))
  await returnToBilling()
  await eventually(() => expect(toast.error).toHaveBeenCalled())
  expect(steps().at(-1)).toMatchObject({ action: 'plan_resume_result', result: 'failed', error_stage: 'resume' })
  await returnToBilling()
  expect(api.upgradePlan).toHaveBeenCalledTimes(expectedCalls)
})

it.each([
  ['organizationId', 'org-2'],
  ['userId', 'user-2'],
  ['role', 'member'],
] as const)('does not submit across a change in %s', async (field, value) => {
  await confirmPlan()
  connectCard()
  viewer[field] = value
  await returnToBilling()
  expect(steps().some((s) => s.surface === 'billing_return')).toBe(false)
  expect(api.upgradePlan).toHaveBeenCalledTimes(1)
})

it('opens ordinary Billing with a connected card without submitting an upgrade', async () => {
  connectCard()
  await returnToBilling()
  expect(api.upgradePlan).not.toHaveBeenCalled()
})

it('states the trial terms when the owner is eligible for the plan', async () => {
  await visit(`${RoutePath.BILLING_PLAN}/pro`)
  await eventually(() => expect(host.textContent).toContain('you pay $0 in subscription fees for 3 days'))
  expect(host.textContent).toContain('renews monthly at $149.00')
})

it('states only the plan effect when no trial applies', async () => {
  api.getPlanTrialEligibility.mockResolvedValue([{ name: pro.name, eligible: false, durationSeconds: 0 }])
  await visit(`${RoutePath.BILLING_PLAN}/pro`)
  await eventually(() => expect(host.textContent).toContain('Subscribe'))
  await eventually(() => expect(client.isFetching()).toBe(0))
  expect(host.textContent).not.toContain('subscription fees')
})

const starter = { ...pro, name: 'Starter', priceMonthlyCents: 1000 }
const team = { ...pro, id: 'team', name: 'Team', priceMonthlyCents: 10000 }
const paid = {
  planId: 'team',
  planName: 'Team',
  status: 'active',
  cycleFrom: new Date('2026-11-01'),
  cycleTo: new Date('2026-12-01'),
  quotaRemainingCents: 100,
  quotaConsumedCents: 30,
  includedQuotaCents: 130,
}
async function press(label: string) {
  const find = () => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)
  await eventually(() => expect(find()?.disabled).toBe(false))
  await act(async () => find()?.click())
}

it('carries Plans attribution from Starter through a bound card upgrade', async () => {
  connectCard()
  api.listPlans.mockResolvedValue([starter, team])
  api.getOrganizationPlan.mockResolvedValue({ ...paid, planId: starter.id, planName: starter.name })
  api.upgradePlan.mockReset().mockResolvedValue(undefined)
  await visit(RoutePath.BILLING + '?tab=plans')
  await press('Upgrade →')
  await press('Confirm upgrade')
  await eventually(() => expect(steps().at(-1)?.result).toBe('accepted'))
  expect(steps().map((s) => s.action)).toEqual([
    'plans_viewed',
    'select_plan',
    'plan_change_viewed',
    'confirm_plan_change',
    'billing_request_result',
  ])
  expect(steps()[0]).toMatchObject({ current_plan: 'starter', offered_plans: ['starter', 'team'] })
  expect(steps()[1]).toMatchObject({ direction: 'upgrade', target_plan: 'team', event: 'console_control_click' })
  expect(steps().every((s) => s.entry === 'plans')).toBe(true)
  expect(
    api.post.mock.calls.filter(([, s]) => s.action === 'select_plan' || s.action === 'confirm_plan_change'),
  ).toHaveLength(2)
})

it('distinguishes a legacy subscription and lists only currently offered tiers', async () => {
  const legacy = { ...starter, id: 'legacy', name: 'Starter (legacy)', selfServe: false, priceMonthlyCents: 500 }
  const free = { ...pro, id: 'free', name: 'PAYG', priceMonthlyCents: 0 }
  const go = { ...pro, id: 'go', name: 'Go', priceMonthlyCents: 500 }
  api.listPlans.mockResolvedValue([legacy, free, go, starter, team])
  api.getOrganizationPlan.mockResolvedValue({ ...paid, planId: legacy.id, planName: legacy.name })
  await visit(RoutePath.BILLING + '?tab=plans')
  await eventually(() =>
    expect(steps()[0]).toMatchObject({
      action: 'plans_viewed',
      current_plan: 'starter_legacy',
      offered_plans: ['payg', 'unknown', 'starter', 'team'],
    }),
  )
  expect(JSON.stringify(steps())).not.toContain('Go')
})

it('waits for a covering dialog to close before counting a ready confirmation', async () => {
  const dialog = document.createElement('div')
  dialog.setAttribute('role', 'dialog')
  dialog.dataset.state = 'open'
  document.body.append(dialog)
  try {
    await visit(RoutePath.BILLING_PLAN + '/pro')
    await eventually(() => expect(host.textContent).toContain('subscription fees'))
    expect(steps()).toEqual([])
    dialog.remove()
    await eventually(() => expect(steps().map((s) => s.state)).toEqual(['ready']))
    await press('Cancel')
    expect(steps().filter((s) => s.state === 'ready')).toHaveLength(1)
  } finally {
    dialog.remove()
  }
})

it('does not count a covered confirmation if the viewer leaves it', async () => {
  const dialog = document.createElement('div')
  dialog.setAttribute('role', 'dialog')
  dialog.dataset.state = 'open'
  document.body.append(dialog)
  try {
    await visit(RoutePath.BILLING_PLAN + '/pro')
    await eventually(() => expect(host.textContent).toContain('subscription fees'))
    await unmount()
  } finally {
    dialog.remove()
  }
  expect(steps()).toEqual([])
})

it('counts a background confirmation only once after it becomes visible', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  await visit(RoutePath.BILLING_PLAN + '/pro')
  await eventually(() => expect(host.textContent).toContain('subscription fees'))
  expect(steps()).toEqual([])
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  document.dispatchEvent(new Event('visibilitychange'))
  expect(steps().map((s) => s.state)).toEqual(['ready'])
})

it('keeps an absent eligibility decision unknown on selection and confirmation', async () => {
  api.listPlans.mockResolvedValue([starter])
  api.getPlanTrialEligibility.mockResolvedValue([])
  await visit(RoutePath.BILLING + '?tab=plans')
  await eventually(() => expect(host.textContent).toContain('Upgrade →'))
  await eventually(() => expect(client.isFetching()).toBe(0))
  await press('Upgrade →')
  await eventually(() => expect(host.textContent).toContain('Subscribe'))
  await eventually(() => expect(client.isFetching()).toBe(0))
  await press('Subscribe')
  expect(
    steps()
      .filter((s) => s.action === 'select_plan' || s.action === 'confirm_plan_change')
      .map((s) => s.offer),
  ).toEqual(['unknown', 'unknown'])
})

it('counts the visible page once even when trial eligibility has not resolved and no button is clicked', async () => {
  const eligibility = Promise.withResolvers<unknown[]>()
  api.getPlanTrialEligibility.mockReturnValue(eligibility.promise)
  await visit(RoutePath.BILLING_PLAN + '/pro')
  await eventually(() => expect(steps()[0]).toMatchObject({ state: 'ready', offer: 'unknown' }))
  await act(async () => eligibility.resolve([]))
  await eventually(() => expect(client.isFetching()).toBe(0))
  expect(steps()).toHaveLength(1)
})

it('reports a scheduled downgrade without a checkout', async () => {
  api.listPlans.mockResolvedValue([starter, team])
  api.getOrganizationPlan.mockResolvedValue(paid)
  await visit(RoutePath.BILLING_PLAN + '/pro')
  await press('Confirm downgrade')
  await eventually(() => expect(steps().at(-1)?.result).toBe('scheduled'))
  expect(steps().at(-1)).toMatchObject({
    entry: 'direct',
    phase: 'initial',
    direction: 'downgrade',
    target_plan: 'starter',
  })
})

it.each(['owner_only', 'invalid', 'already_queued', 'load_failed'])(
  'reports the %s state without a confirmation',
  async (state) => {
    if (state === 'owner_only') viewer.role = 'member'
    if (state === 'invalid') api.listPlans.mockResolvedValue([team])
    if (state === 'already_queued') {
      api.listPlans.mockResolvedValue([starter, team])
      api.getOrganizationPlan.mockResolvedValue({ ...paid, pendingPlanId: 'pro' })
    }
    if (state === 'load_failed') api.listPlans.mockRejectedValue(new Error('private error'))
    await visit(RoutePath.BILLING_PLAN + '/pro')
    await eventually(() => expect(steps().map((s) => s.state)).toEqual([state]))
    expect(api.upgradePlan).not.toHaveBeenCalled()
  },
)

it.each(['new_tab', 'popup_blocked', 'failed'])(
  'records Wallet checkout %s and only records an actual fallback click',
  async (delivery) => {
    const popup = { location: { href: '' }, close: vi.fn() }
    vi.spyOn(window, 'open').mockReturnValue(delivery === 'popup_blocked' ? null : (popup as unknown as Window))
    if (delivery === 'failed') api.getOrganizationCheckoutUrl.mockRejectedValue(new Error('private error'))
    await visit(RoutePath.BILLING + '?tab=wallet')
    await press('Add payment method')
    await eventually(() => expect(steps()).toHaveLength(delivery === 'failed' ? 2 : 3))
    expect(steps()[0]).toMatchObject({ entry: 'wallet', action: 'add_card_clicked' })
    expect(steps()[1]).toMatchObject({
      operation: 'add_card',
      result: delivery === 'failed' ? 'failed' : 'redirect_required',
    })
    if (delivery !== 'failed') expect(steps()[2].delivery).toBe(delivery)
    if (delivery === 'popup_blocked') {
      const el = document.createElement('div')
      const fallback = createRoot(el)
      try {
        await act(async () => fallback.render(vi.mocked(toast.info).mock.calls[0][1]?.action as React.ReactNode))
        const link = el.querySelector('a')
        link?.addEventListener('click', (event) => event.preventDefault())
        await act(async () => link?.click())
        expect(
          steps()
            .map((s) => s.delivery)
            .filter(Boolean),
        ).toEqual(['popup_blocked', 'fallback_click'])
      } finally {
        await act(async () => fallback.unmount())
      }
    }
    expect(new Set(steps().map((s) => s.attempt_id)).size).toBe(1)
    expect(JSON.stringify(steps())).not.toMatch(/stripe|private error/)
  },
)

it.each([null, '2026-01-10T00:00:00Z'])(
  'resumes the business operation but drops analytics for a changed grant %s',
  async (grant) => {
    await confirmPlan()
    connectCard()
    await visit(RoutePath.BILLING, grant)
    await eventually(() => expect(api.upgradePlan).toHaveBeenCalledTimes(2))
    expect(steps().filter((s) => s.surface === 'billing_return')).toEqual([])
  },
)

it('stops an expired attempt during the wallet check', async () => {
  await confirmPlan()
  const now = Date.now()
  api.getOrganizationWallet.mockImplementation(async () => {
    await Promise.resolve()
    vi.spyOn(Date, 'now').mockReturnValue(now + 31 * 60000)
    return { ...wallet, creditCardConnected: true }
  })
  await returnToBilling()
  expect(steps().at(-1)?.result).toBe('expired_during_check')
  expect(api.upgradePlan).toHaveBeenCalledOnce()
})

it('does not count a card setup without saved state as a resumed upgrade', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key) => {
    if (key === 'boxlite.billing.pendingUpgrade') throw new Error('storage denied')
  })
  await confirmPlan()
  expect(steps().at(-1)).toMatchObject({ action: 'checkout_handoff', pending_saved: 'no' })
  connectCard()
  await returnToBilling()
  expect(steps().filter((s) => s.surface === 'billing_return')).toHaveLength(0)
})
it('records one failed request per confirmation and assigns a new attempt to a retry', async () => {
  api.upgradePlan.mockReset().mockRejectedValueOnce(new Error('private error')).mockResolvedValueOnce(undefined)
  await visit(RoutePath.BILLING_PLAN + '/pro')
  await press('Subscribe')
  await eventually(() => expect(steps().at(-1)?.result).toBe('failed'))
  await press('Subscribe')
  await eventually(() => expect(steps().at(-1)?.result).toBe('accepted'))
  const results = steps().filter((s) => s.action === 'billing_request_result')
  expect(results).toHaveLength(2)
  expect(results[0].error_stage).toBe('checkout')
  expect(results[1].attempt_id).not.toBe(results[0].attempt_id)
  expect(JSON.stringify(steps())).not.toContain('private error')
})

it('pairs the default Welcome trial with its automatic return without a confirm click', async () => {
  api.listPlans.mockResolvedValue([starter])
  api.getPlanTrialEligibility.mockResolvedValue([{ name: starter.name, eligible: true, durationSeconds: 259200 }])
  await visit(RoutePath.QUICKSTART)
  const primary = () =>
    [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Start free trial')
  await eventually(() => expect(primary()?.disabled).toBe(false))
  await act(async () => primary()?.click())
  await eventually(() => expect(location.href).toBe(setupUrl))
  connectCard()
  await returnToBilling()
  const events = steps().filter((s) => s.attempt_id)
  expect(events.map((s) => s.action)).toEqual([
    'welcome_cta_clicked',
    'billing_request_result',
    'checkout_handoff',
    'plan_resume_started',
    'billing_request_result',
    'plan_resume_result',
  ])
  expect(events[0]).toMatchObject({ target_plan: 'starter', choice_source: 'default' })
  expect(events.slice(1).every((s) => s.entry === 'welcome' && s.attempt_id === events[0].attempt_id)).toBe(true)
  expect(events.at(-1).result).toBe('accepted')
})
it('counts the visible confirmation before an early click while eligibility is unknown', async () => {
  const eligibility = Promise.withResolvers<unknown[]>()
  api.getPlanTrialEligibility.mockReturnValue(eligibility.promise)
  connectCard()
  api.upgradePlan.mockReset().mockResolvedValue(undefined)
  await visit(RoutePath.BILLING_PLAN + '/pro')
  await press('Subscribe')
  expect(
    steps()
      .slice(0, 2)
      .map((s) => [s.action, s.offer]),
  ).toEqual([
    ['plan_change_viewed', 'unknown'],
    ['confirm_plan_change', 'unknown'],
  ])
  await act(async () => eligibility.resolve([]))
  await eventually(() => expect(steps().some((s) => s.result === 'accepted')).toBe(true))
  expect(steps().filter((s) => s.action === 'plan_change_viewed')).toHaveLength(1)
})

it.each([true, false])('checks a delayed consent response after resuming, matching grant %s', async (matching) => {
  await confirmPlan()
  connectCard()
  await visit(RoutePath.BILLING, 'loading')
  await eventually(() => expect(host.querySelector('h1')?.textContent).toBe('Billing'))
  expect(api.upgradePlan).toHaveBeenCalledTimes(2)
  const returned = () => steps().filter((s) => s.surface === 'billing_return')
  expect(returned()).toHaveLength(0)
  await renderPage(RoutePath.BILLING, matching ? new Date(0).toISOString() : null)
  expect(returned().map((s) => s.action)).toEqual(
    matching ? ['plan_resume_started', 'billing_request_result', 'plan_resume_result'] : [],
  )
  expect(api.upgradePlan).toHaveBeenCalledTimes(2)
})
it('continues checkout even if analytics delivery is rejected', async () => {
  api.post.mockRejectedValue(new Error('collector offline'))
  await confirmPlan()
  expect(steps().at(-1)).toMatchObject({ action: 'checkout_handoff', pending_saved: 'yes' })
})

it('does not interrupt checkout if the collector throws synchronously', async () => {
  api.post.mockImplementation(() => {
    throw new Error('unavailable')
  })
  await confirmPlan()
  expect(steps().at(-1)).toMatchObject({ action: 'checkout_handoff', pending_saved: 'yes' })
})

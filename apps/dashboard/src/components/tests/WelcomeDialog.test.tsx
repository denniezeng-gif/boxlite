// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ProductAnalyticsProvider } from '../ProductAnalyticsPreferences'
import { WelcomeDialog } from '../first-run/WelcomeDialog'

const state = vi.hoisted(() => ({
  role: 'owner' as string,
  org: 'org',
  usage: true,
  http: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
  fetching: false,
  failed: false,
  save: vi.fn(),
  saved: vi.fn(),
  connectCard: vi.fn(),
  navigate: vi.fn(),
  billingApiUrl: undefined as string | undefined,
  wallet: undefined as { creditCardConnected: boolean } | undefined,
  offers: [] as { name: string; eligible: boolean; durationSeconds: number }[],
  upgrade: vi.fn(),
  remember: vi.fn(),
  forget: vi.fn(),
  toast: vi.fn(),
  location: { href: 'https://console.example.test/dashboard/quickstart' },
}))
const starter = { id: 'starter', name: 'Starter', priceMonthlyCents: 2_000, selfServe: true }
const team = { id: 'team', name: 'Team', priceMonthlyCents: 9_900, selfServe: true }
vi.mock('@/hooks/useApi', () => ({
  useApi: () => ({
    axiosInstance: state.http,
    saveOrganizationOnboarding: state.save,
    getOrganizationOnboarding: state.saved,
  }),
}))
vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { profile: { sub: 'user' } } }),
}))
vi.mock('react-router-dom', async (actual) => ({
  ...(await actual<typeof import('react-router-dom')>()),
  useNavigate: () => state.navigate,
  useLocation: () => ({ pathname: '/dashboard/billing', search: '?tab=wallet', key: 'billing' }),
}))
vi.mock('@/hooks/useConfig', () => ({
  useConfig: () => ({
    billingApiUrl: state.billingApiUrl,
    posthog: { apiKey: 'phc_test', host: 'https://example.invalid' },
  }),
}))
vi.mock('@/hooks/useSelectedOrganization', () => ({
  useSelectedOrganization: () => ({
    selectedOrganization: { id: state.org, name: 'Default org' },
    authenticatedUserOrganizationMember: { userId: 'user', role: state.role },
  }),
}))
vi.mock('@/hooks/useConnectCard', () => ({ useConnectCard: () => ({ connectCard: state.connectCard }) }))
vi.mock('@/hooks/queries/billingQueries', () => ({
  useOwnerWalletQuery: () => ({ data: state.wallet }),
  useOwnerTrialEligibilityQuery: () => ({
    data: state.offers,
    isSuccess: !state.failed,
    isFetching: state.fetching,
    isError: state.failed,
  }),
}))
vi.mock('@/hooks/useConsoleIdentity', () => ({ useConsoleIdentity: vi.fn() }))
vi.mock('@/hooks/useTagManager', () => ({ useTagManager: vi.fn() }))
vi.mock('@/hooks/useConsoleRecording', () => ({ useConsoleRecording: vi.fn() }))
vi.mock('@/hooks/mutations/useUpgradePlanMutation', () => ({
  useUpgradePlanMutation: () => ({ mutateAsync: state.upgrade }),
}))
vi.mock('@/lib/pending-plan-upgrade', () => ({
  rememberPlanUpgrade: state.remember,
  clearPendingPlanUpgrade: state.forget,
}))
vi.mock('sonner', () => ({ toast: { success: state.toast, info: state.toast, error: state.toast } }))
vi.mock('@/hooks/queries/usePlansQuery', () => ({ usePlansQuery: () => ({ data: [team, starter] }) }))

let root: Root
let host: HTMLDivElement
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  Object.assign(state, { org: 'org', role: 'owner', billingApiUrl: undefined, wallet: undefined, offers: [] })
  state.usage = true
  state.fetching = false
  state.failed = false
  state.http.get.mockReset().mockImplementation(async () => ({
    data: {
      allowed: null,
      usage: state.usage,
      usageRevision: state.usage ? 'rev1' : 'rev2',
      recordingEnabled: false,
      reportsEnabled: false,
    },
  }))
  state.http.post.mockReset().mockResolvedValue({})
  state.save.mockReset().mockResolvedValue(undefined)
  state.saved.mockReset().mockResolvedValue(null)
  state.connectCard.mockReset()
  state.navigate.mockReset()
  state.upgrade.mockReset().mockResolvedValue('https://checkout.stripe.com/c/pay/cs_test_setup')
  state.remember.mockReset().mockReturnValue(true)
  state.forget.mockReset().mockReturnValue(true)
  state.toast.mockReset()
  state.location.href = 'https://console.example.test/dashboard/quickstart'
  vi.stubGlobal(
    'window',
    new Proxy(window, {
      get: (target, key) => (key === 'location' ? state.location : Reflect.get(target, key, target)),
    }),
  )
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  await act(async () => root.unmount())
  document.body.innerHTML = ''
})
let client: QueryClient
const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5))
  })
async function mount() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await renderDialog()
}
async function renderDialog() {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <ProductAnalyticsProvider>
          <WelcomeDialog />
        </ProductAnalyticsProvider>
      </QueryClientProvider>,
    ),
  )
  await flush()
}
async function remount() {
  await act(async () => root.unmount())
  root = createRoot(host)
  await mount()
}
function billingWithoutCard() {
  state.billingApiUrl = 'https://billing.example'
  state.wallet = { creditCardConnected: false }
}
const dialog = () => document.querySelector('[role="dialog"]')
function openDialog() {
  const element = dialog()
  if (!element) throw new Error('Expected an open Welcome dialog')
  return element
}
/** Dismisses the dialog the way Radix does for a click outside the card. */
async function clickOutside() {
  // Radix starts listening for outside clicks one tick after the dialog opens.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  await act(async () => {
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}
async function click(label: string) {
  const target = Array.from(document.querySelectorAll<HTMLElement>('button')).find(
    (element) => element.getAttribute('aria-label') === label || element.textContent?.trim() === label,
  )
  if (!target) throw new Error(`Missing control "${label}"`)
  await act(async () => target.click())
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

it('welcomes an owner once, and a click outside closes it without saving a use case', async () => {
  await mount()
  expect(dialog()?.textContent).toContain('Welcome to BoxLite')
  expect(openDialog().querySelector('#welcome-product-analytics')).toBeNull()
  expect(openDialog().querySelector('[data-slot="dialog-close"]')).toBeNull()
  expect(openDialog().textContent).not.toContain('Not now')
  await clickOutside()
  expect(dialog()).toBeNull()
  expect(state.save).not.toHaveBeenCalled()
  expect(actions()).toEqual(['welcome_viewed', 'welcome_offer_viewed', 'welcome_dismissed'])
  expect(activity()[2]).toMatchObject({ has_use_case: false, cta: 'get_started' })
  expect(JSON.parse(localStorage.getItem('boxlite:welcome:user:org') ?? '{}').completedAt).toBeGreaterThan(0)
  await remount()
  expect(dialog()).toBeNull()
})

it('saves the chosen use case through the onboarding API when the owner gets started', async () => {
  await mount()
  await click('Coding agent')
  await click('Get started')
  expect(state.save).toHaveBeenCalledExactlyOnceWith('org', { useCase: 'coding-agent', note: '' })
  expect(dialog()).toBeNull()
})

it('keeps a picked use case when the owner clicks outside instead of getting started', async () => {
  await mount()
  await click('Run tests or CI')
  await clickOutside()
  expect(dialog()).toBeNull()
  expect(state.save).toHaveBeenCalledExactlyOnceWith('org', { useCase: 'code-execution', note: '' })
  expect(actions().slice(-2)).toEqual(['welcome_dismissed', 'welcome_use_case_save_result'])
  expect(activity().at(-1)).toMatchObject({ trigger: 'dismiss', selection: 'code-execution', result: 'success' })
})

it('gets started without a use case and saves nothing', async () => {
  await mount()
  await click('Get started')
  expect(actions()).toEqual(['welcome_viewed', 'welcome_offer_viewed', 'welcome_cta_clicked'])
  expect(activity()[2]).toMatchObject({ cta: 'get_started', eligibility: 'not_applicable', has_use_case: false })
  expect(state.save).not.toHaveBeenCalled()
  expect(dialog()).toBeNull()
})

it('links the Terms of Service and Privacy Policy on the first visit', async () => {
  await mount()
  const hrefs = Array.from(openDialog().querySelectorAll('a')).map((link) => link.getAttribute('href'))
  expect(hrefs).toEqual(expect.arrayContaining(['https://boxlite.ai/legal/terms', 'https://boxlite.ai/legal/privacy']))
})

it('keeps the dialog open with an error when saving the use case fails', async () => {
  state.save.mockRejectedValue(new Error('offline'))
  await mount()
  await click('Coding agent')
  await click('Get started')
  expect(dialog()?.querySelector('[role="alert"]')?.textContent).toContain('Could not save your answer')
  expect(localStorage.getItem('boxlite:welcome:user:org')).toBeNull()
})

it('keeps the note an earlier Welcome saved when the owner picks a use case', async () => {
  state.saved.mockResolvedValue({ useCase: 'browser-agent', note: 'Internal eval harness' })
  await mount()
  await click('Coding agent')
  await click('Get started')
  expect(state.save).toHaveBeenCalledExactlyOnceWith('org', { useCase: 'coding-agent', note: 'Internal eval harness' })
})

it('brings the welcome back when a use case saved on an outside click fails', async () => {
  state.save.mockRejectedValue(new Error('offline'))
  await mount()
  await click('Coding agent')
  await clickOutside()
  expect(dialog()).toBeNull()
  expect(activity().at(-1)).toMatchObject({
    action: 'welcome_use_case_save_result',
    trigger: 'dismiss',
    result: 'failed',
    error_stage: 'save',
  })
  expect(localStorage.getItem('boxlite:welcome:user:org')).toBeNull()
  await remount()
  expect(dialog()?.textContent).toContain('Welcome to BoxLite')
})

it('stays hidden for members who are not owners, even without a card', async () => {
  state.role = 'member'
  billingWithoutCard()
  await mount()
  expect(activity()).toEqual([])
  expect(dialog()).toBeNull()
})

it('offers every eligible trial plan, cheapest chosen first, and opens the picked plan’s confirmation', async () => {
  billingWithoutCard()
  state.offers = [
    { name: 'Team', eligible: true, durationSeconds: 259_200 },
    { name: 'Starter', eligible: true, durationSeconds: 259_200 },
  ]
  await mount()
  expect(openDialog().textContent).toContain('Add a payment method to try Starter or Team free for 3 days.')
  expect(openDialog().textContent).toContain('$0.50 hold')
  const plans = () =>
    Array.from(openDialog().querySelectorAll('[aria-label="Trial plan"] [role="radio"]')).map((plan) => [
      plan.textContent,
      plan.getAttribute('aria-checked'),
    ])
  expect(plans()).toEqual([
    ['Starter', 'true'],
    ['Team', 'false'],
  ])
  expect(openDialog().textContent).toContain(
    'Free for 3 days, then $20.00/mo. Renews monthly until you cancel in Billing.',
  )
  expect(actions()).toEqual(['welcome_viewed', 'welcome_offer_viewed'])
  expect(activity()[1]).toMatchObject({
    offered_plans: ['starter', 'team'],
    default_plan: 'starter',
    eligibility: 'eligible',
    cta: 'start_trial',
  })
  await click('Team')
  expect(openDialog().textContent).toContain('Free for 3 days, then $99.00/mo.')
  await click('Start free trial')
  expect(actions().slice(2)).toEqual([
    'welcome_plan_selected',
    'welcome_cta_clicked',
    'billing_request_result',
    'checkout_handoff',
  ])
  expect(activity()[2]).toMatchObject({ previous_plan: 'starter', target_plan: 'team' })
  expect(activity()[3]).toMatchObject({
    target_plan: 'team',
    choice_source: 'explicit',
    attempt_id: expect.any(String),
  })
  expect(JSON.stringify(activity())).not.toContain('stripe.com')
  expect(state.upgrade).toHaveBeenCalledExactlyOnceWith({ organizationId: 'org', planId: 'team' })
  expect(state.remember).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ userId: 'user', organizationId: 'org', planId: 'team' }),
  )
  const id = activity()[3].attempt_id
  expect(state.remember.mock.calls[0][0].analytics.step).toMatchObject({
    entry: 'welcome',
    attempt_id: id,
    target_plan: 'team',
  })
  expect(activity()[4]).toMatchObject({ attempt_id: id, phase: 'initial', result: 'redirect_required' })
  expect(activity()[5]).toMatchObject({ attempt_id: id, delivery: 'same_tab', pending_saved: 'yes' })
  expect(state.location.href).toBe('https://checkout.stripe.com/c/pay/cs_test_setup')
  expect(state.connectCard).not.toHaveBeenCalled()
  expect(state.navigate).not.toHaveBeenCalled()
})

it('names the single eligible plan in the title on later visits', async () => {
  billingWithoutCard()
  state.offers = [{ name: 'Starter', eligible: true, durationSeconds: 259_200 }]
  localStorage.setItem('boxlite:welcome:user:org', JSON.stringify({ completedAt: 1 }))
  await mount()
  expect(openDialog().querySelector('h2')?.textContent).toBe('Try Starter free for 3 days')
  state.upgrade.mockResolvedValue(undefined) // A card already on file applies the plan at once.
  await click('Start free trial')
  expect(state.upgrade).toHaveBeenCalledExactlyOnceWith({ organizationId: 'org', planId: 'starter' })
  expect(actions()).toEqual(['welcome_viewed', 'welcome_offer_viewed', 'welcome_cta_clicked', 'billing_request_result'])
  expect(activity()[3]).toMatchObject({ result: 'accepted', attempt_id: activity()[2].attempt_id })
  expect(activity()[0].visit_kind).toBe('reminder')
  expect(activity()[2]).toMatchObject({
    target_plan: 'starter',
    choice_source: 'default',
    attempt_id: expect.any(String),
  })
  expect(state.toast).toHaveBeenCalledWith('Trial started')
  expect(state.navigate).toHaveBeenCalledExactlyOnceWith('/dashboard/billing')
  expect(dialog()).toBeNull()
  // An earlier plan choice left for Billing must not resume after this trial.
  expect(state.forget).toHaveBeenCalledExactlyOnceWith()
  expect(state.forget.mock.invocationCallOrder[0]).toBeLessThan(state.upgrade.mock.invocationCallOrder[0])
})

it('asks for a card on every page load until one is added, without repeating the welcome', async () => {
  billingWithoutCard()
  localStorage.setItem('boxlite:welcome:user:org', JSON.stringify({ completedAt: 1 }))
  await mount()
  expect(openDialog().textContent).toContain('Add a payment method')
  expect(openDialog().textContent).not.toContain('What are you building?')
  await clickOutside()
  expect(dialog()).toBeNull()
  await remount() // A refresh mounts Console again.
  expect(dialog()).not.toBeNull()
  state.wallet = { creditCardConnected: true }
  await remount()
  expect(dialog()).toBeNull()
})

it('makes no trial claim and opens card setup when no trial applies', async () => {
  billingWithoutCard()
  state.offers = [{ name: 'Starter', eligible: false, durationSeconds: 259_200 }]
  localStorage.setItem('boxlite:welcome:user:org', JSON.stringify({ completedAt: 1 }))
  await mount()
  expect(openDialog().textContent).not.toMatch(/trial/i)
  await click('Add payment method')
  expect(state.connectCard).toHaveBeenCalledTimes(1)
  expect(state.navigate).not.toHaveBeenCalled()
})

it('keeps the catalog name for an unrecognized trial plan', async () => {
  billingWithoutCard()
  starter.name = 'Go'
  try {
    state.offers = [{ name: 'Go', eligible: true, durationSeconds: 259_200 }]
    localStorage.setItem('boxlite:welcome:user:org', JSON.stringify({ completedAt: 1 }))
    await mount()
    expect(openDialog().querySelector('h2')?.textContent).toBe('Try Go free for 3 days')
    expect(activity()[1]).toMatchObject({ offered_plans: ['unknown'], default_plan: 'unknown' })
    await click('Go')
    await click('Start free trial')
    const [picked, clickEvent, result] = activity().slice(2)
    expect(picked).toMatchObject({ action: 'welcome_plan_selected', previous_plan: 'unknown', target_plan: 'unknown' })
    expect(clickEvent).toMatchObject({
      action: 'welcome_cta_clicked',
      target_plan: 'unknown',
      choice_source: 'explicit',
      attempt_id: expect.any(String),
    })
    expect(result).toMatchObject({
      action: 'billing_request_result',
      target_plan: 'unknown',
      attempt_id: clickEvent.attempt_id,
    })
    expect(JSON.stringify(activity())).not.toContain('Go')
  } finally {
    starter.name = 'Starter'
  }
})

it('groups unrecognized trial tiers without exposing catalog names', async () => {
  billingWithoutCard()
  starter.name = 'Private A'
  team.name = 'Private B'
  try {
    state.offers = [starter, team].map(({ name }) => ({ name, eligible: true, durationSeconds: 3600 }))
    await mount()
    expect(activity()[1]).toMatchObject({ offered_plans: ['unknown'], default_plan: 'unknown' })
    expect(JSON.stringify(activity())).not.toContain('Private')
  } finally {
    starter.name = 'Starter'
    team.name = 'Team'
  }
})

const activity = () => state.http.post.mock.calls.map(([, body]) => body).filter((e) => e.event !== '$pageview')
const actions = () => activity().map((e) => e.action)

it('records the dialog over Billing, use case changes and a save without a dismissal', async () => {
  billingWithoutCard()
  await mount()
  await renderDialog()
  await click('Just exploring')
  await click('Just exploring')
  await click('Coding agent')
  await click('Run tests or CI')
  await click('Add payment method')
  expect(actions()).toEqual([
    'welcome_viewed',
    'welcome_offer_viewed',
    ...Array(4).fill('welcome_use_case_changed'),
    'welcome_cta_clicked',
    'welcome_use_case_save_result',
  ])
  for (const event of activity()) {
    expect(event).toMatchObject({
      page: '/dashboard/billing',
      tracking_version: 2,
      surface: 'welcome_dialog',
      visit_kind: 'first',
      event: 'console_onboarding_step',
    })
    expect(event).not.toHaveProperty('billingTab')
  }
  expect(activity()[0].exposure_source).toBe('opened')
  expect(activity()[1]).toMatchObject({
    cta: 'add_card',
    eligibility: 'ineligible',
    offered_plans: [],
    default_plan: null,
  })
  expect(
    activity()
      .slice(2, 6)
      .map((e) => e.selection),
  ).toEqual(['exploring', 'none', 'coding-agent', 'code-execution'])
  const [cta, save] = activity().slice(-2)
  expect(cta).toMatchObject({ cta: 'add_card', has_use_case: true, attempt_id: expect.any(String) })
  expect(save).toMatchObject({
    selection: 'code-execution',
    trigger: 'cta',
    result: 'success',
    attempt_id: cta.attempt_id,
  })
})
it('tracks only one exposure per offer across loading, eligibility, errors and refetches', async () => {
  billingWithoutCard()
  state.fetching = true
  state.offers = [{ name: 'Starter', eligible: true, durationSeconds: 3600 }]
  await mount()
  state.fetching = false
  await renderDialog()
  state.failed = true
  await renderDialog()
  state.failed = false
  await renderDialog()
  expect(actions()).toEqual(['welcome_viewed', ...Array(3).fill('welcome_offer_viewed')])
  expect(
    activity()
      .slice(1)
      .map((e) => [e.cta, e.eligibility]),
  ).toEqual([
    ['add_card', 'loading'],
    ['start_trial', 'eligible'],
    ['add_card', 'error'],
  ])
})

it('keeps a failed CTA save separate from a retry and never sends notes or raw errors', async () => {
  billingWithoutCard()
  state.offers = [{ name: 'Starter', eligible: true, durationSeconds: 3600 }]
  state.saved.mockResolvedValue({ note: 'private-note' })
  state.save.mockRejectedValueOnce(new Error('private-error'))
  await mount()
  await click('Coding agent')
  await click('Start free trial')
  expect(state.upgrade).not.toHaveBeenCalled()
  await click('Start free trial')
  expect(state.upgrade).toHaveBeenCalledTimes(1)
  expect(actions().slice(3)).toEqual([
    'welcome_cta_clicked',
    'welcome_use_case_save_result',
    'welcome_cta_clicked',
    'welcome_use_case_save_result',
    'billing_request_result',
    'checkout_handoff',
  ])
  const [first, failed, retry, success] = activity().slice(3)
  expect(failed).toMatchObject({ trigger: 'cta', result: 'failed', error_stage: 'save', attempt_id: first.attempt_id })
  expect(success).toMatchObject({ trigger: 'cta', result: 'success', attempt_id: retry.attempt_id })
  expect(first.attempt_id).not.toBe(retry.attempt_id)
  expect(JSON.stringify(activity())).not.toMatch(/private-note|private-error/)
})

it('counts Escape once and treats the next unbound visit as a reminder', async () => {
  billingWithoutCard()
  await mount()
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  expect(dialog()).toBeNull()
  await remount()
  expect(actions()).toEqual([
    'welcome_viewed',
    'welcome_offer_viewed',
    'welcome_dismissed',
    'welcome_viewed',
    'welcome_offer_viewed',
  ])
  expect(activity()[3].visit_kind).toBe('reminder')
})

it('exposes only the current offer on consent and stops after withdrawal', async () => {
  state.usage = false
  billingWithoutCard()
  await mount()
  await click('Just exploring')
  state.offers = [{ name: 'Team', eligible: true, durationSeconds: 3600 }]
  await renderDialog()
  expect(state.http.post).not.toHaveBeenCalled()
  const setUsage = async (usage: boolean) => {
    state.usage = usage
    await act(async () => client.invalidateQueries({ queryKey: ['product-analytics'] }))
    await flush()
  }
  await setUsage(true)
  expect(actions()).toEqual(['welcome_viewed', 'welcome_offer_viewed'])
  expect(activity()[0].exposure_source).toBe('consent_granted')
  expect(activity()[1].offered_plans).toEqual(['team'])
  await setUsage(false)
  await clickOutside()
  expect(state.save).toHaveBeenCalledTimes(1)
  expect(activity()).toHaveLength(2)
})

it('waits until the tab is visible and ignores a second visibility change', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  await mount()
  expect(activity()).toEqual([])
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  document.dispatchEvent(new Event('visibilitychange'))
  await flush()
  expect(actions()).toEqual(['welcome_viewed', 'welcome_offer_viewed'])
})

it('keeps the pinned CTA out of offer counts until the trial choices enter the viewport', async () => {
  let intersect: (target: Element, visible: boolean) => void = () => {
    throw new Error('Missing visibility observer')
  }
  const targets = new Set<Element>()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
        intersect = (target, visible) =>
          callback([{ target, isIntersecting: visible, intersectionRatio: visible ? 0.5 : 0 }])
      }
      observe(element: Element) {
        targets.add(element)
      }
      disconnect() {
        targets.clear()
      }
    },
  )
  billingWithoutCard()
  state.offers = [{ name: 'Starter', eligible: true, durationSeconds: 3600 }]
  await mount()
  const [cta, plans] = Array.from(targets)
  expect(cta.textContent).toContain('Start free trial')
  expect(plans.getAttribute('aria-label')).toBe('Trial plan')
  intersect(cta, true)
  expect(actions()).toEqual(['welcome_viewed'])
  intersect(plans, true)
  intersect(plans, false)
  intersect(plans, true)
  expect(actions()).toEqual(['welcome_viewed', 'welcome_offer_viewed'])
})
it('does not attribute a pending save or a dismissal to the next organization', async () => {
  const pending = Promise.withResolvers<void>()
  state.save.mockReturnValueOnce(pending.promise)
  await mount()
  await click('Coding agent')
  await click('Get started')
  expect(actions().at(-1)).toBe('welcome_cta_clicked')
  expect(state.save).toHaveBeenCalledTimes(1)
  state.org = 'other'
  await renderDialog()
  await act(async () => pending.resolve())
  await flush()
  expect(actions()).toEqual([
    'welcome_viewed',
    'welcome_offer_viewed',
    'welcome_use_case_changed',
    'welcome_cta_clicked',
    'welcome_viewed',
    'welcome_offer_viewed',
  ])
  expect(state.http.post.mock.calls.at(-1)?.[0]).toBe('/analytics/organizations/other/console-events')
})

it('lets an owner decline analytics and still complete onboarding', async () => {
  state.usage = false
  await mount()
  await click('Just exploring')
  await click('Get started')
  expect(dialog()).toBeNull()
  expect(state.save).toHaveBeenCalledTimes(1)
  expect(state.http.post).not.toHaveBeenCalled()
})

it.each(['retry', 'dismiss', 'unchanged'])(
  'saves only changed selections after checkout fails on %s',
  async (ending) => {
    billingWithoutCard()
    state.offers = [{ name: 'Starter', eligible: true, durationSeconds: 3600 }]
    state.upgrade.mockRejectedValueOnce(new Error('declined'))
    await mount()
    await click('Coding agent')
    await click('Start free trial')
    expect(state.save).toHaveBeenCalledTimes(1)
    expect(state.toast).toHaveBeenCalledWith('Could not start the trial', expect.any(Object))
    if (ending !== 'unchanged') await click('Just exploring')
    if (ending === 'dismiss') await clickOutside()
    else await click('Start free trial')
    const expected = ending === 'unchanged' ? ['coding-agent'] : ['coding-agent', 'exploring']
    expect(state.save.mock.calls.map(([, body]) => body.useCase)).toEqual(expected)
    expect(
      activity()
        .filter((s) => s.action === 'welcome_use_case_save_result')
        .map((s) => s.selection),
    ).toEqual(expected)
  },
)

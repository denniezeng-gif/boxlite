// @vitest-environment jsdom
/* Copyright 2026 BoxLite AI · SPDX-License-Identifier: AGPL-3.0 */
import { act } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FirstBoxQuickstart } from '../first-run/FirstBoxOnboarding'
import { ConsoleTrackerFixture } from './ConsoleTrackerFixture'

const mocks = vi.hoisted(() => ({
  orgId: 'org-1',
  post: vi.fn().mockResolvedValue({}),
  draft: null as null | { text: string; revision: number },
  saveDraft: vi.fn(async (_org, text, revision) => ({ text, revision: revision + 1 })),
  handoff: vi.fn().mockResolvedValue({}),
  markCopied: vi.fn(async () => ({})),
  copy: vi.fn(async () => true),
  createApiKey: vi.fn(),
  listBoxes: vi.fn(),
  hasPermission: vi.fn(() => true),
}))

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'dark' }) }))
vi.mock('../first-run/ConsoleTemplatePicker', () => ({ ConsoleTemplatePicker: () => null }))

vi.mock('@/hooks/useApi', () => ({
  useApi: () => ({
    axiosInstance: { post: mocks.post },
    savePromptDraft: mocks.saveDraft,
    preparePromptHandoff: mocks.handoff,
    markPromptCopied: mocks.markCopied,
    apiKeyApi: { createApiKey: mocks.createApiKey },
    boxApi: { listBoxesPaginated: mocks.listBoxes },
  }),
}))
vi.mock('@/hooks/useConfig', () => ({
  useConfig: () => ({ apiUrl: 'https://api.test', oidc: { issuer: 'https://auth.test' } }),
}))
vi.mock('@/hooks/useSelectedOrganization', () => ({
  useSelectedOrganization: () => ({
    selectedOrganization: { id: mocks.orgId, name: 'Org' },
    organizationMembers: [{ id: 'member-1' }],
    refreshOrganizationMembers: vi.fn(),
    authenticatedUserHasPermission: mocks.hasPermission,
  }),
}))
vi.mock('react-oidc-context', () => ({ useAuth: () => ({ user: { profile: { sub: 'user-1' } } }) }))
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ setQueryData: vi.fn() }),
  useQuery: ({ queryKey }) =>
    queryKey[0] === 'quickstart-prompt' ? { data: mocks.draft, isSuccess: true } : { data: [] },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

let root: Root
let host: HTMLDivElement
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  mocks.draft = null
  sessionStorage.clear()
  mocks.createApiKey.mockResolvedValue({ data: { name: 'test', value: 'blk_live_theOnlyCopy' } })
  mocks.listBoxes.mockResolvedValue({ data: { items: [] } })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: mocks.copy } })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  Reflect.deleteProperty(navigator, 'clipboard')
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})
async function mount(organizationId = 'org-1') {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/dashboard/quickstart']}>
        <ConsoleTrackerFixture organizationId={organizationId}>
          <FirstBoxQuickstart />
        </ConsoleTrackerFixture>
      </MemoryRouter>,
    ),
  )
}
function steps() {
  return mocks.post.mock.calls.map(([, body]) => body).filter((body) => body.event === 'console_onboarding_step')
}
function button(label: string, section = host as Element) {
  const match = [...section.querySelectorAll('button')].find(
    (el) =>
      el.textContent?.trim() === label ||
      el.getAttribute('aria-label') === label ||
      el.querySelector('[data-replay-label]')?.textContent === label,
  )
  if (!match) throw new Error('Missing button: ' + label)
  return match
}
async function click(label: string, section?: Element) {
  await act(async () => button(label, section).click())
}
function section(index: number) {
  const match = host.querySelectorAll('h2')[index].closest('section')
  if (!match) throw new Error('Missing section')
  return match
}

it('counts SDK copies after the clipboard settles, including denial, key and code', async () => {
  await mount()
  await click('Copy', section(1))
  expect(steps().at(-1)).toMatchObject({
    mode: 'sdk_cli',
    copy_target: 'install',
    language: 'python',
    result: 'success',
  })
  const beforeTab = mocks.post.mock.calls.length
  await act(async () => {
    const cli = button('CLI')
    cli.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    cli.click()
  })
  expect(mocks.post.mock.calls.slice(beforeTab).map(([, body]) => body)).toMatchObject([
    {
      event: 'console_onboarding_step',
      action: 'quickstart_sdk_tab_selected',
      selection: 'cli',
      surface: 'quickstart',
      tracking_version: 2,
    },
  ])
  await click('Create key')
  mocks.copy.mockRejectedValueOnce(new DOMException('secret', 'NotAllowedError'))
  await click('Copy', section(0))
  expect(steps().at(-1)).toMatchObject({
    copy_target: 'key',
    result: 'blocked',
    language: 'cli',
    error_kind: 'permission',
  })
  await click('Copy full example')
  expect(steps().at(-1)).toMatchObject({ copy_target: 'code', result: 'success', language: 'cli' })
  expect(steps().filter((s) => s.action === 'quickstart_sdk_tab_selected')).toHaveLength(1)
  const copies = steps().filter((s) => s.action === 'quickstart_code_copied' || s.action === 'quickstart_copy_result')
  expect(copies).toHaveLength(6)
  for (const index of [0, 2, 4]) expect(copies[index + 1].attempt_id).toBe(copies[index].attempt_id)
  expect(JSON.stringify(steps())).not.toMatch(/blk_live|secret|boxlite create|pip install/)
})

it('pairs a denied clipboard lookup with one blocked result', async () => {
  await mount()
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    get() {
      throw new DOMException('private detail', 'SecurityError')
    },
  })
  await click('Copy', section(1))
  const copies = steps().filter((step) => step.attempt_id)
  expect(copies).toMatchObject([
    { action: 'quickstart_code_copied' },
    { action: 'quickstart_copy_result', result: 'blocked', error_kind: 'permission', copy_target: 'install' },
  ])
  expect(copies[1].attempt_id).toBe(copies[0].attempt_id)
  expect(JSON.stringify(copies)).not.toContain('private detail')
})

it('does not forward a pending clipboard result across grants', async () => {
  await mount()
  const pending = Promise.withResolvers<boolean>()
  mocks.copy.mockReturnValueOnce(pending.promise)
  await click('Copy', section(1))
  expect(steps().at(-1).action).toBe('quickstart_code_copied')
  await mount('org-2')
  await act(async () => pending.resolve(true))
  expect(steps().filter((s) => s.action === 'quickstart_copy_result')).toHaveLength(0)
})

it('pairs prepare retries and keeps successful copy separate from confirmation and preview', async () => {
  await mount()
  await click('Deploy from prompt')
  await click('Personal website')
  mocks.handoff.mockRejectedValueOnce(new Error('private error'))
  await click('Prepare prompt')
  await click('Prepare prompt')
  expect(mocks.handoff.mock.calls[0][2]).toBe(mocks.handoff.mock.calls[1][2])
  expect(mocks.copy).not.toHaveBeenCalled()
  mocks.markCopied.mockRejectedValueOnce(new Error('ack offline'))
  await click('Copy prompt')
  await click('Retry confirmation')
  const summary = host.querySelector('summary')
  if (!summary) throw new Error('Missing prompt preview')
  await act(async () => summary.click())
  expect(mocks.copy).toHaveBeenCalledTimes(1)
  const operations = steps().filter((s) => s.attempt_id)
  expect(operations.map((s) => s.action)).toEqual([
    'quickstart_prompt_prepared',
    'quickstart_prepare_result',
    'quickstart_prompt_prepared',
    'quickstart_prepare_result',
    'quickstart_prompt_copied',
    'quickstart_copy_result',
  ])
  expect(operations[1]).toMatchObject({ input_kind: 'preset', result: 'failed', error_stage: 'prepare' })
  expect(operations[3]).toMatchObject({ input_kind: 'preset', result: 'success' })
  expect(operations[5]).toMatchObject({ mode: 'prompt', copy_target: 'prompt', result: 'success' })
  for (const index of [0, 2, 4]) expect(operations[index + 1].attempt_id).toBe(operations[index].attempt_id)
  expect(new Set(operations.map((s) => s.attempt_id)).size).toBe(3)
  expect(JSON.stringify(steps())).not.toMatch(/private error|ack offline|blk_live|portfolio/)
})

it('distinguishes restored and edited requests and reports clipboard failure', async () => {
  mocks.draft = { text: 'confidential draft', revision: 1 }
  await mount()
  await click('Deploy from prompt')
  await click('Prepare prompt')
  expect(steps().at(-1)).toMatchObject({ input_kind: 'unknown', result: 'success' })
  const textarea = host.querySelector('textarea')
  if (!textarea) throw new Error('Missing application request')
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
      textarea,
      'edited confidential draft',
    )
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click('Prepare prompt')
  expect(steps().at(-1)).toMatchObject({ input_kind: 'custom', result: 'success' })
  mocks.copy.mockRejectedValueOnce(new Error('unavailable'))
  await click('Copy prompt')
  expect(steps().at(-1)).toMatchObject({ action: 'quickstart_copy_result', result: 'failed', error_stage: 'clipboard' })
  expect(mocks.markCopied).not.toHaveBeenCalled()
  expect(JSON.stringify(steps())).not.toContain('confidential')
})

it('waits until the active panel enters the viewport and ignores later scrolls', async () => {
  let intersect: (visible: boolean) => void = () => {
    throw new Error('Expected a panel observer')
  }
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: Array<{ isIntersecting: boolean; intersectionRatio: number }>) => void) {
        intersect = (isIntersecting) => callback([{ isIntersecting, intersectionRatio: isIntersecting ? 1 : 0 }])
      }
      observe() {}
      disconnect() {}
    },
  )
  await mount()
  intersect(false)
  expect(steps()).toEqual([])
  intersect(true)
  intersect(false)
  intersect(true)
  expect(steps()).toEqual([
    expect.objectContaining({ action: 'quickstart_mode_viewed', mode: 'sdk_cli', source: 'default' }),
  ])
})

import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { matchPath, useLocation } from 'react-router-dom'
import {
  consoleActions,
  consoleControls,
  consolePages,
  validOnboardingInteraction,
  type ConsoleInteraction,
} from '../../../shared/console-analytics'
import { parseConsoleStep, type ConsoleStep } from '../../../shared/console-steps'
import { billingTab } from '@/lib/billing-tab'
import { RoutePath } from '@/enums/RoutePath'
import { useConfig } from './useConfig'
import { useApi } from './useApi'

const explicitInteractions = new EventTarget()
type ExplicitInteraction = { action: string; selection?: string; control: 'tab' }
const routes = [
  ...consolePages.filter((route) => !route.includes(':')),
  ...consolePages.filter((route) => route.includes(':')),
]
export const consolePage = (path: string) => routes.find((route) => matchPath(route, path))

function recordExplicitInteraction(detail: ExplicitInteraction) {
  explicitInteractions.dispatchEvent(new CustomEvent('interaction', { detail }))
}

export function recordConsoleTabSelection(action: string, selection?: string) {
  recordExplicitInteraction({ action, selection, control: 'tab' })
}

/** Record only transitions and interactions that occur during an active grant. */
export function useConsoleAnalytics(
  organizationId: string,
  enabledFrom: string | null | undefined,
  { revision }: { revision: string | null | undefined } = { revision: enabledFrom },
) {
  const api = useApi()
  const { billingApiUrl } = useConfig()
  const { pathname, search, key } = useLocation()
  const pending = useRef(0)
  const waiting = useRef<Array<() => void>>([])
  const lastView = useRef<{ key: string; at: Date; sent: boolean } | undefined>(undefined)

  const page = consolePage(pathname)
  const grant = useMemo(
    () => ({
      organizationId,
      enabledFrom,
      revision,
      submit: undefined as ((body: ConsoleInteraction) => void) | undefined,
    }),
    [organizationId, enabledFrom, revision],
  )
  const recordStep = useCallback(
    (input: ConsoleStep, occurredAt = new Date().toISOString()) => {
      if (!grant.submit || !grant.revision || !page) return
      const step = parseConsoleStep(page, input)
      if (step) grant.submit({ ...step, page, occurredAt, tracking_version: 2 })
    },
    [grant, page],
  )

  // Navigation shares the backlog, but queued events belong to one consent grant.
  useLayoutEffect(() => {
    const queue = waiting.current
    return () => {
      queue.length = 0
    }
  }, [organizationId, enabledFrom, revision])

  useLayoutEffect(() => {
    if (!grant.enabledFrom || !grant.organizationId) return
    const endpoint = '/analytics/organizations/' + encodeURIComponent(grant.organizationId) + '/console-events'
    grant.submit = (body) => {
      // Start navigation-sensitive steps immediately. Keep the authenticated client and never await delivery.
      const urgent =
        body.tracking_version === 2 &&
        (body.event !== 'console_onboarding_step' || body.action === 'welcome_cta_clicked')
      const post = async () => {
        pending.current++
        try {
          await api.axiosInstance.post(endpoint, body, {
            timeout: 2000,
            ...(urgent && { adapter: 'fetch', fetchOptions: { keepalive: true } }),
          })
        } catch {
          /* A failed collector must not interrupt checkout. */
        } finally {
          pending.current--
          waiting.current.shift()?.()
        }
      }
      if (urgent || pending.current < 2) void post()
      else if (waiting.current.length < 16) waiting.current.push(post)
    }
    return () => {
      grant.submit = undefined
    }
  }, [grant, api])

  useLayoutEffect(() => {
    const viewKey = JSON.stringify([organizationId, key, pathname])
    if (lastView.current?.key !== viewKey) lastView.current = { key: viewKey, at: new Date(), sent: false }
    const view = lastView.current
    if (enabledFrom === null) view.sent = true
    if (!page || !enabledFrom || !organizationId) return
    const send = (event: ConsoleInteraction['event'], at: Date, properties: Partial<ConsoleInteraction> = {}) => {
      const body: ConsoleInteraction = {
        event,
        page,
        occurredAt: at.toISOString(),
        ...(page === RoutePath.BILLING && billingApiUrl && { billingTab: billingTab(new URLSearchParams(search)) }),
        ...properties,
      }
      grant.submit?.(body)
    }
    if (!view.sent && view.at.getTime() >= Date.parse(enabledFrom)) {
      view.sent = true
      send('$pageview', view.at)
    }
    const sendOnboarding = (action: string | undefined, control?: string, selection?: string) => {
      if (!validOnboardingInteraction({ page, action, control, selection })) return false
      send('console_onboarding_step', new Date(), { action, control, selection })
      return true
    }
    const click = (event: MouseEvent) => {
      if (
        !(event.target instanceof Element) ||
        event.target.closest('[data-analytics-preferences],[data-console-explicit],.xterm,[contenteditable="true"]')
      )
        return
      const target = event.target.closest('button,a[href],[role="button"],[role="menuitem"],[role="tab"]')
      if (!target) return
      const control = target.getAttribute('role') ?? target.tagName.toLowerCase()
      if (!consoleControls.includes(control) || (control === 'tab' && target.closest('[data-console-tab-selections]')))
        return
      const action = target.getAttribute('data-console-action') ?? undefined
      const selection = target.getAttribute('data-console-selection') ?? undefined
      if (sendOnboarding(action, control, selection)) return
      const destination =
        target instanceof HTMLAnchorElement && target.origin === window.location.origin
          ? consolePage(target.pathname)
          : undefined
      send('console_control_click', new Date(), {
        control,
        ...(action && consoleActions.includes(action) && { action }),
        destination,
      })
    }
    const record = (event: Event) => {
      const { detail } = event as CustomEvent<ExplicitInteraction>
      const { action, control, selection } = detail
      if (!sendOnboarding(action, control, selection) && consoleActions.includes(action)) {
        send('console_control_click', new Date(), { control, action })
      }
    }
    explicitInteractions.addEventListener('interaction', record)
    document.addEventListener('click', click, true)
    return () => {
      explicitInteractions.removeEventListener('interaction', record)
      document.removeEventListener('click', click, true)
    }
  }, [grant, enabledFrom, billingApiUrl, key, organizationId, pathname, search, page])
  // On a full checkout return, the wallet can resolve before the grant query.
  // Only release events for the original grant. Never delay the business operation.
  const resume = useMemo(() => {
    if (!organizationId || page !== RoutePath.BILLING) return
    const queue: Array<() => void> = []
    const channel = {
      grant: undefined as string | null | undefined,
      send: undefined as typeof recordStep | undefined,
      record(original: string, step: ConsoleStep) {
        const at = new Date().toISOString()
        const emit = () => {
          if (original && original === channel.grant) channel.send?.(step, at)
        }
        if (channel.grant === undefined && queue.length < 4) queue.push(emit)
        else emit()
      },
      queue,
    }
    return channel
  }, [organizationId, page])
  useLayoutEffect(() => {
    if (!resume) return
    resume.send = recordStep
    resume.grant = revision
    if (revision !== undefined) resume.queue.splice(0).forEach((emit) => emit())
    return () => {
      resume.send = undefined
    }
  }, [resume, recordStep, revision])
  return { recordStep, revision, resume: resume?.record }
}

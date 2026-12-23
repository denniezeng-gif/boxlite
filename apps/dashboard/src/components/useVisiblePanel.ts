/* Copyright 2026 BoxLite AI · SPDX-License-Identifier: AGPL-3.0 */
import { useCallback, useEffect, useRef } from 'react'
import { useConsoleStep } from './ProductAnalyticsPreferences'
import type { ConsoleStep } from '../../../shared/console-steps'

type View = Extract<ConsoleStep, { action: 'quickstart_mode_viewed' | 'plans_viewed' | 'plan_change_viewed' }>

export function useVisiblePanel(step: View | null, view: object | string) {
  return useVisibleExposure(step, view).panel
}

/** An early click confirms visibility before IntersectionObserver delivers its first entry. */
export function useVisibleExposure(step: View | null, view: object | string) {
  const record = useConsoleStep()
  const panel = useRef<HTMLDivElement>(null)
  const seen = useRef<object | string | null>(null)
  const expose = useCallback(() => {
    const node = panel.current
    if (!step || !record || seen.current === view || document.hidden || !node?.isConnected) return
    if (
      node.closest('[hidden],[inert],[aria-hidden="true"]') ||
      document.querySelector('[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]')
    )
      return
    seen.current = view
    record(step)
  }, [record, step, view])
  useEffect(() => {
    const node = panel.current
    if (!step || !record || !node || seen.current === view) return
    let visible = typeof IntersectionObserver === 'undefined'
    let active = true
    const stop = () => {
      active = false
      observer?.disconnect()
      mutations.disconnect()
      document.removeEventListener('visibilitychange', check)
    }
    const check = () => {
      if (!active || !visible) return
      expose()
      if (seen.current === view) stop()
    }
    // Intersection alone cannot tell that a portalled Welcome dialog covers the panel.
    const observer = visible
      ? null
      : new IntersectionObserver(
          (entries) => {
            visible = (entries.at(-1)?.intersectionRatio ?? 0) > 0
            check()
          },
          { threshold: Number.EPSILON },
        )
    const mutations = new MutationObserver(check)
    mutations.observe(document.body, {
      subtree: true,
      childList: true,
      attributeFilter: ['hidden', 'aria-hidden', 'inert', 'data-state'],
    })
    observer?.observe(node)
    document.addEventListener('visibilitychange', check)
    queueMicrotask(check)
    return stop
  }, [expose, record, view, step])

  return { panel, expose }
}

/* Copyright 2026 BoxLite AI · SPDX-License-Identifier: AGPL-3.0 */
import { useEffect, useRef, useState } from 'react'
import { useConsoleUsageRevision, useConsoleStep } from '@/components/ProductAnalyticsPreferences'
import { planTierIndex } from '@/components/billing/planBenefits'
import type { FirstRunUseCase } from '@/lib/first-run'
import type { ConsoleStep } from '../../../../shared/console-steps'

type Offer = Extract<ConsoleStep, { action: 'welcome_offer_viewed' }>
type Trial = { plan: { name: string; id: string } }
type WelcomeState = {
  open: boolean
  firstVisit: boolean
  hasUseCase: boolean
  cta: Offer['cta']
  eligibility: Offer['eligibility']
  trials: Trial[]
  trial?: Trial
  chosenPlanId: string | null
}

// Keep unrecognized catalog names and IDs out of analytics, including newly offered plans.
function tier(name: string): Offer['offered_plans'][number] {
  const index = planTierIndex(name)
  return index === 1 ? 'starter' : index === 2 ? 'team' : 'unknown'
}

export function useWelcomeAnalytics({
  open,
  firstVisit,
  hasUseCase,
  cta,
  eligibility,
  trials,
  trial,
  chosenPlanId,
}: WelcomeState) {
  const record = useConsoleStep()
  const grant = useConsoleUsageRevision()
  const [primary, setPrimary] = useState<HTMLButtonElement | null>(null)
  const [benefits, setBenefits] = useState<HTMLElement | null>(null)
  const opening = useRef<{ wasDisabled: boolean; viewed: boolean; offers: Set<string> } | null>(null)
  const base = {
    event: 'console_onboarding_step',
    surface: 'welcome_dialog',
    visit_kind: firstVisit ? 'first' : 'reminder',
  } as const
  const target = trial && tier(trial.plan.name)

  useEffect(() => {
    if (!open || !primary) {
      opening.current = null
      return
    }
    // The wallet and trial catalog can resolve in either order, or refresh to an earlier state.
    const view = (opening.current ??= { wasDisabled: false, viewed: false, offers: new Set<string>() })
    // An unresolved initial scope is not a previous opt-out.
    if (grant === null) view.wasDisabled = true
    if (!record || !grant) return
    const offered_plans = [...new Set(trials.map((option) => tier(option.plan.name)))]
    const offer = { cta, eligibility, offered_plans, default_plan: offered_plans[0] ?? null } as const
    const key = JSON.stringify(offer)
    if (view.offers.has(key)) return
    // The footer stays on screen while the owner scrolls to the trial choices.
    const visible = new Set<Element>()
    const targets = benefits ? [primary, benefits] : [primary]
    let active = true
    const expose = () => {
      if (!active || document.hidden || !primary.isConnected) return
      if (!view.viewed) {
        record({
          ...base,
          action: 'welcome_viewed',
          exposure_source: view.wasDisabled ? 'consent_granted' : 'opened',
        })
        view.viewed = true
      }
      if (primary.disabled || view.offers.has(key)) return
      if (cta !== 'get_started' && !benefits) return
      if (observer && !targets.every((target) => visible.has(target))) return
      record({ ...base, action: 'welcome_offer_viewed', ...offer })
      view.offers.add(key)
    }
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            for (const entry of entries) {
              if (entry.isIntersecting && entry.intersectionRatio > 0) visible.add(entry.target)
              else visible.delete(entry.target)
            }
            expose()
          })
    for (const target of targets) observer?.observe(target)
    expose()
    document.addEventListener('visibilitychange', expose)
    return () => {
      active = false
      observer?.disconnect()
      document.removeEventListener('visibilitychange', expose)
    }
  })

  function selectPlan(name: string) {
    if (target) record?.({ ...base, action: 'welcome_plan_selected', target_plan: tier(name), previous_plan: target })
  }

  function submit() {
    if (!record) return
    const click = { ...base, action: 'welcome_cta_clicked', cta, eligibility, has_use_case: hasUseCase } as const
    if (cta === 'get_started') {
      record(click)
      return
    }
    const attempt_id = globalThis.crypto?.randomUUID?.()
    if (!attempt_id) return
    if (cta === 'add_card') record({ ...click, attempt_id })
    else if (target)
      record({
        ...click,
        attempt_id,
        target_plan: target,
        choice_source: chosenPlanId === trial?.plan.id ? 'explicit' : 'default',
      })
    return attempt_id
  }

  function saving(selection: FirstRunUseCase, trigger: 'cta' | 'dismiss', attempt?: string) {
    if (!record) return
    const attempt_id = attempt ?? globalThis.crypto?.randomUUID?.()
    if (!attempt_id) return
    return (result: 'success' | 'failed') =>
      record({
        ...base,
        action: 'welcome_use_case_save_result',
        selection,
        trigger,
        attempt_id,
        result,
        ...(result === 'failed' && { error_stage: 'save' as const }),
      })
  }

  return {
    targetPlan: target,
    setPrimary,
    setBenefits,
    selectPlan,
    submit,
    saving,
    selectUseCase: (selection: FirstRunUseCase | null) =>
      record?.({ ...base, action: 'welcome_use_case_changed', selection: selection ?? 'none' }),
    dismiss: () => record?.({ ...base, action: 'welcome_dismissed', has_use_case: hasUseCase, cta }),
  }
}

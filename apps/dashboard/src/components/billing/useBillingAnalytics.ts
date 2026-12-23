/* Copyright 2026 BoxLite AI · SPDX-License-Identifier: AGPL-3.0 */
import { useContext } from 'react'
import { ConsoleStepContext, useConsoleStep } from '../ProductAnalyticsPreferences'
import { isLegacyStarter, planTierIndex } from './planBenefits'
import type { ConsoleStep } from '../../../../shared/console-steps'
import type { PendingPlanUpgrade } from '@/lib/pending-plan-upgrade'

type Step<A> = Extract<ConsoleStep, { action: A }>
type RecordStep = (step: ConsoleStep) => void
type Details = Pick<Step<'select_plan'>, 'current_plan' | 'target_plan' | 'direction' | 'offer' | 'card_state'>
const event = 'console_billing_step'
const control = { event: 'console_control_click', control: 'button' } as const
const initial = { event, phase: 'initial' } as const
export function tier(name = '') {
  if (isLegacyStarter({ name })) return 'starter_legacy'
  return offeredTier(name)
}
export function offeredTier(name: string) {
  const index = planTierIndex(name)
  return index === 0 ? 'payg' : index === 1 ? 'starter' : index === 2 ? 'team' : 'unknown'
}
export function currentTier(plan?: { status: string; planName: string } | null) {
  return plan === undefined ? 'unknown' : !plan || plan.status === 'canceled' ? 'payg' : tier(plan.planName)
}

function request(record: RecordStep, base: Omit<Step<'billing_request_result'>, 'action' | 'result'>) {
  let finished = false
  return {
    result(result: Step<'billing_request_result'>['result'], error_stage?: 'wallet' | 'checkout' | 'resume') {
      if (finished) return
      finished = true
      record({ ...base, action: 'billing_request_result', result, ...(error_stage && { error_stage }) })
    },
    handoff(delivery: Step<'checkout_handoff'>['delivery'], saved?: boolean) {
      const pending_saved = saved === undefined ? 'not_applicable' : saved ? 'yes' : 'no'
      record({ ...base, action: 'checkout_handoff', delivery, pending_saved })
    },
  }
}

export function useBillingAnalytics() {
  const record = useConsoleStep()
  const grant = useContext(ConsoleStepContext)?.revision
  function change(entry: 'welcome' | 'plans' | 'direct', details: Details, attempt?: string) {
    if (!record || !grant) return
    const attempt_id = entry === 'welcome' ? attempt : globalThis.crypto?.randomUUID?.()
    if (!attempt_id) return
    const base = { event, entry, ...details, attempt_id } as const
    if (entry !== 'welcome') record({ ...base, ...control, surface: 'plan_change', action: 'confirm_plan_change' })
    const surface = entry === 'welcome' ? 'welcome_dialog' : 'plan_change'
    return {
      ...request(record, { ...base, ...initial, operation: 'change_plan', surface }),
      analytics: { grant, step: { ...base, surface: 'billing_return', action: 'plan_resume_started' } } as const,
    }
  }
  function card(entry: 'welcome' | 'wallet', attempt?: string) {
    if (!record) return
    const attempt_id = entry === 'welcome' ? attempt : globalThis.crypto?.randomUUID?.()
    if (!attempt_id) return
    if (entry === 'wallet') record({ event, entry, surface: 'wallet', action: 'add_card_clicked', attempt_id })
    const surface = entry === 'wallet' ? 'wallet' : 'welcome_dialog'
    return request(record, { ...initial, entry, surface, operation: 'add_card', attempt_id })
  }
  return { record, change, card }
}

export function resumeBilling(
  analytics: PendingPlanUpgrade['analytics'],
  send?: (grant: string, step: ConsoleStep) => void,
) {
  if (!analytics?.grant || !send || !analytics.step) return
  const { grant, step } = analytics
  const { action, ...details } = step
  if (action !== 'plan_resume_started') return
  const record: RecordStep = (input) => send(grant, input)
  record(step)
  const connected = { ...details, card_state: 'bound' } as const
  let ended = false
  return {
    ...request(record, { ...connected, operation: 'change_plan', phase: 'resume' }),
    finish(result: Step<'plan_resume_result'>['result'], bound: boolean) {
      if (ended) return
      ended = true
      record({
        ...(bound ? connected : step),
        action: 'plan_resume_result',
        result,
        ...(result === 'failed' && { error_stage: 'resume' as const }),
      })
    },
  }
}

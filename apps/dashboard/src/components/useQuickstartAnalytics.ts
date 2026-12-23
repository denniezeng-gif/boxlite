/* Copyright 2026 BoxLite AI · SPDX-License-Identifier: AGPL-3.0 */
import { useVisiblePanel } from './useVisiblePanel'
import { useState } from 'react'
import { useConsoleStep } from './ProductAnalyticsPreferences'
import { onboardingInteractions } from '../../../shared/console-analytics'
import type { ConsoleStep } from '../../../shared/console-steps'
import type { ClipboardResult } from '@/lib/copy-text'

const base = { event: 'console_onboarding_step', surface: 'quickstart' } as const
const click = { ...base, control: 'button' } as const
const languages = onboardingInteractions.quickstart_sdk_tab_selected.selections
const templates = onboardingInteractions.quickstart_template_selected.selections
type Method = 'sdk' | 'console' | 'prompt'
type View = Extract<ConsoleStep, { action: 'quickstart_mode_viewed' }>
export type InputKind = Extract<ConsoleStep, { action: 'quickstart_prepare_result' }>['input_kind']

function modeFor(method: Method) {
  return method === 'sdk' ? 'sdk_cli' : method
}

export function useQuickstartMethod(consoleLink: boolean) {
  const record = useConsoleStep()
  const [view, setView] = useState<{ method: Method; source: View['source'] }>(
    consoleLink ? { method: 'console', source: 'deep_link' } : { method: 'sdk', source: 'default' },
  )
  const panel = useVisiblePanel(
    { ...base, action: 'quickstart_mode_viewed', mode: modeFor(view.method), source: view.source },
    view,
  )
  function select(method: Method) {
    record?.({
      ...click,
      action: 'quickstart_deploy_mode_selected',
      selection: modeFor(method),
      previous_mode: modeFor(view.method),
    })
    if (view.method !== method) setView({ method, source: 'switch' })
  }
  return { method: view.method, panel, select }
}

// Each completion keeps the initiating grant and metadata, even if the UI changes during the request.
export function useQuickstartAnalytics() {
  const record = useConsoleStep()
  function tab(id: string) {
    const selection = languages.find((value) => value === id)
    if (selection) record?.({ ...base, action: 'quickstart_sdk_tab_selected', control: 'tab', selection })
  }
  function templateSelected(id: string) {
    const selection = templates.find((value) => value === id)
    if (selection) record?.({ ...click, action: 'quickstart_template_selected', selection })
  }
  function create(id: string) {
    const template = templates.find((value) => value === id)
    const attempt_id = record && globalThis.crypto?.randomUUID?.()
    if (!record || !template || !attempt_id) return
    record({ ...click, action: 'quickstart_template_create_click', template, attempt_id })
    return (result: 'accepted' | 'failed') =>
      record({
        ...base,
        action: 'quickstart_create_result',
        template,
        attempt_id,
        result,
        ...(result === 'failed' && { error_stage: 'create' as const }),
      })
  }
  function prepare(input_kind: InputKind) {
    const attempt_id = record && globalThis.crypto?.randomUUID?.()
    if (!record || !attempt_id) return
    record({ ...click, action: 'quickstart_prompt_prepared', attempt_id })
    return (result: 'success' | 'failed') =>
      record({
        ...base,
        action: 'quickstart_prepare_result',
        input_kind,
        attempt_id,
        result,
        ...(result === 'failed' && { error_stage: 'prepare' as const }),
      })
  }
  function copy(copy_target: 'install' | 'code' | 'key' | 'prompt', id?: string) {
    const language = languages.find((value) => value === id)
    const prompt = copy_target === 'prompt'
    const attempt_id = record && globalThis.crypto?.randomUUID?.()
    if (!record || !attempt_id || (!prompt && !language)) return
    record({ ...click, action: prompt ? 'quickstart_prompt_copied' : 'quickstart_code_copied', attempt_id })
    return (result: ClipboardResult) =>
      record({
        ...base,
        action: 'quickstart_copy_result',
        attempt_id,
        result,
        copy_target,
        ...(prompt ? { mode: 'prompt' as const } : { mode: 'sdk_cli' as const, language }),
        ...(result !== 'success' && { error_stage: 'clipboard' as const }),
        ...(result === 'blocked' && { error_kind: 'permission' as const }),
      })
  }
  return { tab, templateSelected, create, prepare, copy }
}

/* Copyright 2026 BoxLite AI · SPDX-License-Identifier: AGPL-3.0 */

import { useUpgradePlanMutation } from '@/hooks/mutations/useUpgradePlanMutation'
import { useApi } from '@/hooks/useApi'
import { useSelectedOrganization } from '@/hooks/useSelectedOrganization'
import { handleApiError } from '@/lib/error-handling'
import { clearPendingPlanUpgrade, type PendingPlanUpgrade } from '@/lib/pending-plan-upgrade'
import { OrganizationUserRoleEnum } from '@boxlite-ai/api-client'
import { useContext, useEffect, useRef } from 'react'
import { ConsoleStepContext } from '../ProductAnalyticsPreferences'
import { resumeBilling } from './useBillingAnalytics'
import { useAuth } from 'react-oidc-context'
import { toast } from 'sonner'

export function PlanUpgradeReturn({ selection, onFinish }: { selection: PendingPlanUpgrade; onFinish: () => void }) {
  const { user } = useAuth()
  const { selectedOrganization, organizationMembersStatus, authenticatedUserOrganizationMember } =
    useSelectedOrganization()
  const { billingApi } = useApi()
  const { mutateAsync: upgrade } = useUpgradePlanMutation()
  const organizationId = selectedOrganization?.id
  const userId = user?.profile.sub
  const send = useContext(ConsoleStepContext)?.resume
  const started = useRef<ReturnType<typeof resumeBilling>>(undefined)
  const isOwner = authenticatedUserOrganizationMember?.role === OrganizationUserRoleEnum.OWNER

  useEffect(() => {
    if (!userId || !organizationId || organizationMembersStatus === 'loading') return
    let active = true
    async function resume() {
      const { planId } = selection
      let report: ReturnType<typeof resumeBilling>
      let bound = false
      let submitted = false
      const expired = () => selection.expiresAt <= Date.now()
      try {
        if (
          organizationId !== selection.organizationId ||
          userId !== selection.userId ||
          organizationMembersStatus !== 'ready' ||
          !isOwner ||
          selection.expiresAt <= Date.now()
        ) {
          return
        }

        report = started.current ??= resumeBilling(selection.analytics, send)
        let wallet = await billingApi.getOrganizationWallet(organizationId)
        // The browser can return before card verification reaches the wallet.
        for (let attempt = 0; active && !expired() && !wallet.creditCardConnected && attempt < 2; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 1000))
          if (!active || expired()) break
          wallet = await billingApi.getOrganizationWallet(organizationId)
        }
        if (!active) return
        bound = !!wallet.creditCardConnected
        if (expired()) return report?.finish('expired_during_check', bound)
        if (!bound) return report?.finish('card_pending', false)
        const plan = await billingApi.getOrganizationPlan(organizationId)
        if (!active) return
        if (expired()) return report?.finish('expired_during_check', true)
        if (plan?.planId === planId && plan.status !== 'canceled') return report?.finish('already_active', true)
        if (!clearPendingPlanUpgrade(selection)) return report?.finish('failed', true)
        submitted = true

        const url = await upgrade({ organizationId, planId })
        if (!active) return
        report?.result(url ? 'redirect_required' : 'accepted')
        if (url) report?.handoff('same_tab')
        report?.finish(url ? 'redirected_again' : 'accepted', true)
        if (url) window.location.href = url
        else toast.success('Plan upgraded successfully')
      } catch (error) {
        if (!active) return
        if (submitted) report?.result('failed', 'resume')
        report?.finish('failed', bound)
        handleApiError(error, 'Could not complete the plan upgrade')
      } finally {
        if (active) {
          clearPendingPlanUpgrade(selection)
          onFinish()
        }
      }
    }
    void resume()
    return () => {
      active = false
    }
  }, [billingApi, isOwner, onFinish, organizationId, organizationMembersStatus, selection, upgrade, userId, send])

  return (
    <div className="page-container py-6" role="status">
      Checking your plan upgrade…
    </div>
  )
}

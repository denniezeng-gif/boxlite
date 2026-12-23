/* Copyright 2026 BoxLite AI · SPDX-License-Identifier: AGPL-3.0 */
import { useBillingAnalytics } from '@/components/billing/useBillingAnalytics'
import { createElement } from 'react'
import { toast } from 'sonner'
import { clearPendingPlanUpgrade } from '@/lib/pending-plan-upgrade'
import { useFetchOwnerCheckoutUrlQuery, useIsOwnerCheckoutUrlFetching } from './queries/billingQueries'

export function useConnectCard(entry: 'wallet' | 'welcome' = 'wallet') {
  const { card } = useBillingAnalytics()
  const fetchCheckoutUrl = useFetchOwnerCheckoutUrlQuery()
  const isPending = useIsOwnerCheckoutUrlFetching()

  async function connectCard(attempt?: string) {
    const report = card(entry, attempt)
    clearPendingPlanUpgrade()
    let newWindow: Window | null = null
    try {
      newWindow = window.open('', '_blank')
      const url = await fetchCheckoutUrl()
      report?.result('redirect_required')
      if (newWindow) {
        newWindow.location.href = url
        report?.handoff('new_tab')
      } else {
        report?.handoff('popup_blocked')
        toast.info('Continue on Stripe', {
          description: 'Your browser blocked the new tab.',
          action: createElement(
            'a',
            {
              href: url,
              'data-console-explicit': true,
              onClick: () => report?.handoff('fallback_click'),
              target: '_blank',
              rel: 'noopener noreferrer',
              className: 'font-medium underline underline-offset-4',
            },
            'Open Stripe',
          ),
          duration: Infinity,
          closeButton: true,
        })
      }
    } catch (error) {
      report?.result('failed', 'checkout')
      newWindow?.close()
      toast.error('Failed to fetch checkout url', {
        description: String(error),
      })
    }
  }

  return { connectCard, isPending }
}

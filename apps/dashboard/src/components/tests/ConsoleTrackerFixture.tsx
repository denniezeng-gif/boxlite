/* Copyright 2026 BoxLite AI. SPDX-License-Identifier: AGPL-3.0 */
import { ConsoleStepContext } from '../ProductAnalyticsPreferences'
import type { ReactNode } from 'react'
import { useConsoleAnalytics } from '@/hooks/useConsoleAnalytics'

export function ConsoleTrackerFixture({
  children,
  organizationId = 'org-1',
  grant = new Date(0).toISOString(),
}: {
  children: ReactNode
  organizationId?: string
  grant?: string | null
}) {
  const record = useConsoleAnalytics(organizationId, grant === 'loading' ? undefined : grant)
  return <ConsoleStepContext.Provider value={record}>{children}</ConsoleStepContext.Provider>
}

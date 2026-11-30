import 'server-only'

import { getApplicationSummary } from '@/app/actions/applications'
import { getGeneralManagerDashboard, getLeadWorkspaceSummary } from '@/app/actions/leads'
import type { BusinessReportData } from './business-pdf'

export async function getBusinessReportData(now = new Date()): Promise<BusinessReportData | null> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  const [operations, leads, applications] = await Promise.all([
    getGeneralManagerDashboard(start.toISOString(), end.toISOString()),
    getLeadWorkspaceSummary({}),
    getApplicationSummary(),
  ])
  if (!operations || !leads || !applications) return null

  return {
    generatedAt: now.toISOString(), periodStart: start.toISOString(), periodEnd: end.toISOString(),
    activeCustomers: Number(operations.active_customers ?? 0), activeCards: Number(operations.active_cards ?? 0),
    gallonsSold: Number(operations.gallons_sold ?? 0), spending: Number(operations.spending ?? 0), savings: Number(operations.savings ?? 0),
    leads: {
      total: leads.total, new: leads.status_counts.new,
      active: leads.status_counts.on_the_process + leads.status_counts.follow_up,
      successful: leads.status_counts.successful, lost: leads.status_counts.deal_lost,
    },
    applications: {
      total: applications.pending + applications.underReview + applications.needsDocuments + applications.approved + applications.denied,
      pending: applications.pending, underReview: applications.underReview, needsDocuments: applications.needsDocuments,
      approved: applications.approved, denied: applications.denied,
    },
    topLocations: operations.top_locations ?? [], spendByState: operations.spend_by_state ?? [],
  }
}

'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { createClient, requireRoles } from '@/lib/supabase/server'
import { ApplicationStatus } from '@/types/database.types'
import {
  APPLICATION_SAFE_SELECT,
  type ApplicationForReview,
  type ApplicationSafe,
  withoutSensitiveApplicationFields,
} from '@/lib/application-access'
import {
  applicationReviewSchema,
  applicationSubmissionSchema,
  type ApplicationSubmission,
} from '@/lib/validation/applications'
import { revalidatePath } from 'next/cache'
import { escapeEmailHtml, sendApplicationEmail } from '@/lib/email/resend'

const APPLICATION_ROLES = ['owner', 'admin', 'general_manager', 'sales_manager'] as const

export async function getApplications(): Promise<ApplicationSafe[]> {
  const { error: accessError } = await requireRoles(APPLICATION_ROLES)
  if (accessError) {
    return []
  }

  const { data, error } = await createAdminClient()
    .from('applications')
    .select(APPLICATION_SAFE_SELECT)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Error fetching applications:', error)
    return []
  }

  return data as unknown as ApplicationSafe[]
}

export type ApplicationPage = {
  applications: ApplicationSafe[]
  total: number
  page: number
  pageSize: number
}

export type ApplicationSummary = {
  pending: number
  underReview: number
  needsDocuments: number
  approved: number
  denied: number
  approvedThisMonth: number
}

export async function getApplicationPage({
  page = 1,
  pageSize = 25,
  search,
  status,
}: {
  page?: number
  pageSize?: number
  search?: string
  status?: ApplicationStatus
}): Promise<ApplicationPage> {
  const safePage = Math.max(1, Math.floor(page))
  const safePageSize = Math.min(100, Math.max(10, Math.floor(pageSize)))
  const { error: accessError } = await requireRoles(APPLICATION_ROLES)
  if (accessError) return { applications: [], total: 0, page: safePage, pageSize: safePageSize }

  const first = (safePage - 1) * safePageSize
  let query = createAdminClient()
    .from('applications')
    .select(APPLICATION_SAFE_SELECT, { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })

  if (status) query = query.eq('status', status)
  const safeSearch = sanitizeApplicationSearch(search)
  if (safeSearch) {
    const pattern = `%${safeSearch}%`
    query = query.or(`company_legal_name.ilike.${pattern},doing_business_as.ilike.${pattern},first_name.ilike.${pattern},last_name.ilike.${pattern},email.ilike.${pattern}`)
  }

  const { data, count, error } = await query.range(first, first + safePageSize - 1)
  if (error) {
    console.error('getApplicationPage:', error)
    return { applications: [], total: 0, page: safePage, pageSize: safePageSize }
  }

  return { applications: data as unknown as ApplicationSafe[], total: count ?? 0, page: safePage, pageSize: safePageSize }
}

export async function getApplicationSummary(): Promise<ApplicationSummary | null> {
  const { error: accessError } = await requireRoles(APPLICATION_ROLES)
  if (accessError) return null

  const admin = createAdminClient()
  const monthStart = new Date()
  monthStart.setUTCDate(1)
  monthStart.setUTCHours(0, 0, 0, 0)
  const statuses: ApplicationStatus[] = ['pending', 'under_review', 'needs_documents', 'approved', 'denied']
  const [approvedThisMonth, ...statusResults] = await Promise.all([
    admin.from('applications').select('id', { count: 'exact', head: true }).eq('status', 'approved').gte('reviewed_at', monthStart.toISOString()),
    ...statuses.map((status) => admin.from('applications').select('id', { count: 'exact', head: true }).eq('status', status)),
  ])
  const failed = [approvedThisMonth, ...statusResults].find((result) => result.error || result.count == null)
  if (failed) {
    console.error('getApplicationSummary:', failed.error ?? 'Missing exact count')
    return null
  }

  const counts = Object.fromEntries(statuses.map((status, index) => [status, statusResults[index].count ?? 0]))
  return {
    pending: counts.pending,
    underReview: counts.under_review,
    needsDocuments: counts.needs_documents,
    approved: counts.approved,
    denied: counts.denied,
    approvedThisMonth: approvedThisMonth.count ?? 0,
  }
}

function sanitizeApplicationSearch(search?: string) {
  return search?.trim().replace(/[^\p{L}\p{N}@+\-\s]/gu, ' ').replace(/\s+/g, ' ').slice(0, 100) || undefined
}

export async function getApplication(id: string): Promise<ApplicationForReview | null> {
  const { error: accessError, profile } = await requireRoles(APPLICATION_ROLES)
  if (accessError || !profile) {
    return null
  }

  const canReviewSensitiveFields = ['owner', 'admin', 'general_manager'].includes(profile.role)
  const { data, error } = await createAdminClient()
    .from('applications')
    .select(canReviewSensitiveFields ? '*' : APPLICATION_SAFE_SELECT)
    .eq('id', id)
    .single()

  if (error) {
    console.error('Error fetching application:', error)
    return null
  }

  if (canReviewSensitiveFields) return data as unknown as ApplicationForReview
  return withoutSensitiveApplicationFields(data as unknown as ApplicationSafe)
}

export async function getDashboardStats() {
  const supabase = await createClient()

  const { error: accessError } = await requireRoles(APPLICATION_ROLES)
  if (accessError) {
    return { total: 0, pending: 0, approved: 0, denied: 0 }
  }

  const { data, error } = await supabase
    .from('applications')
    .select('status')

  if (error) {
    console.error('Error fetching stats:', error)
    return {
      total: 0,
      pending: 0,
      approved: 0,
      denied: 0,
    }
  }

  return {
    total: data.length,
    pending: data.filter((a) => a.status === 'pending').length,
    approved: data.filter((a) => a.status === 'approved').length,
    denied: data.filter((a) => a.status === 'denied').length,
  }
}

export async function updateApplicationStatus(id: string, status: ApplicationStatus, denialReason?: string) {
  const { error: accessError } = await requireRoles(APPLICATION_ROLES)
  if (accessError) return { error: accessError }

  const parsed = applicationReviewSchema.safeParse({ id, status, denialReason })
  if (!parsed.success) return { error: 'Invalid application review decision.' }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized' }

  const updateData: Record<string, string | null> = { status: parsed.data.status }

  if (parsed.data.status === 'approved' || parsed.data.status === 'denied') {
    updateData.reviewed_at = new Date().toISOString()
    updateData.reviewed_by = user.id
  }
  if (parsed.data.status === 'denied') {
    updateData.denial_reason = parsed.data.denialReason!
  } else if (parsed.data.status === 'approved') {
    updateData.denial_reason = null
  }

  const { error } = await supabase
    .from('applications')
    .update(updateData)
    .eq('id', id)

  if (error) {
    if (error.code === '23514') {
      return { error: 'This application changed after you opened it. Refresh and review its current status.' }
    }
    console.error(`Error updating application to ${parsed.data.status}:`, error)
    return { error: error.message }
  }

  revalidatePath('/crm/applications')
  revalidatePath(`/crm/applications/${id}`)
  revalidatePath('/crm/dashboard')

  if (parsed.data.status === 'under_review') return { success: true }

  const admin = createAdminClient()
  const { data: application } = await admin.from('applications')
    .select('company_legal_name, first_name, email').eq('id', id).maybeSingle()
  if (!application) return { success: true, warning: 'Status updated, but the applicant email could not be prepared.' }

  const approved = parsed.data.status === 'approved'
  const safeName = escapeEmailHtml(application.first_name)
  const safeCompany = escapeEmailHtml(application.company_legal_name)
  const safeReason = parsed.data.denialReason ? escapeEmailHtml(parsed.data.denialReason) : ''
  const delivery = await sendApplicationEmail({
    to: application.email,
    subject: approved ? 'Your BESH application was approved' : 'Update on your BESH application',
    html: approved
      ? `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#171717;max-width:600px;margin:auto"><h1 style="font-size:22px">Application approved</h1><p>Hi ${safeName},</p><p>The fuel card application for ${safeCompany} has been approved.</p><p>Our team will contact you with the next onboarding steps.</p></div>`
      : `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#171717;max-width:600px;margin:auto"><h1 style="font-size:22px">Application update</h1><p>Hi ${safeName},</p><p>We are unable to approve the fuel card application for ${safeCompany}.</p><p><strong>Reason:</strong> ${safeReason}</p><p>Contact our team if you have questions about this decision.</p></div>`,
  })
  await admin.from('activity_logs').insert({
    entity_type: 'application', entity_id: id, action: `application_${parsed.data.status}`,
    description: `Application ${parsed.data.status === 'approved' ? 'approved' : 'denied'}`,
    metadata: { email_sent: delivery.sent }, created_by: user.id,
  })
  return delivery.sent ? { success: true } : { success: true, warning: `${delivery.error} The status was updated.` }
}

export async function reviewApplicationAction(id: string, status: ApplicationStatus, formData: FormData) {
  const denialReason = status === 'denied' ? String(formData.get('denialReason') ?? '').trim() || undefined : undefined
  return updateApplicationStatus(id, status, denialReason)
}

export async function createApplication(data: ApplicationSubmission) {
  const supabase = await createClient()

  // Get current user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { data: applicantProfile, error: profileError } = await supabase
    .from('profiles')
    .select('role,is_active')
    .eq('auth_user_id', user.id)
    .maybeSingle()
  if (profileError || !applicantProfile?.is_active) return { error: 'Account access is unavailable.' }
  if (applicantProfile.role !== 'driver') {
    return { error: 'CRM and company portal accounts cannot submit customer applications.' }
  }

  const parsed = applicationSubmissionSchema.safeParse(data)
  if (!parsed.success) {
    return { error: 'Please review the form and complete every required field.' }
  }

  // Insert the application, linking it to the current user
  const { data: createdApp, error } = await supabase
    .from('applications')
    .insert([{ ...parsed.data, auth_user_id: user.id, status: 'pending' }])
    .select(APPLICATION_SAFE_SELECT)
    .single()

  if (error) {
    console.error('Error creating application:', error)
    return { error: error.message }
  }

  revalidatePath('/crm/applications')
  revalidatePath('/crm/dashboard')
  return { success: true, application: createdApp as unknown as ApplicationSafe }
}

'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireRoles } from '@/lib/supabase/server'

const queue = '/crm/fuel-cards/requests'
const roles = ['owner', 'general_manager'] as const
const operations = z.enum(['issue', 'replace_lost', 'replace_stolen', 'reissue_damaged', 'remove'])
const uuid = z.string().uuid()

function notice(message: string): never {
  redirect(`${queue}?notice=${encodeURIComponent(message)}`)
}

export async function submitFuelCardRequest(form: FormData) {
  const { profile, error } = await requireRoles(roles)
  if (error || !profile) notice('You do not have access to card requests.')
  const input = z.object({
    operation: operations,
    target: uuid,
    details: z.string().trim().min(1).max(500),
  }).safeParse({ operation: form.get('operation'), target: form.get('target'), details: form.get('details') })
  if (!input.success) notice('Choose a valid target and enter the request details.')
  const { operation, target, details } = input.data
  const db = createAdminClient()
  let customerId: string | null = null
  let cardId: string | null = null
  let last4: string | null = null
  if (operation === 'issue') {
    const { data } = await db.from('customers').select('id').eq('id', target).maybeSingle()
    if (!data) notice('Customer unavailable.')
    customerId = data.id
  } else {
    const { data } = await db.from('fuel_cards').select('id,customer_id,card_last4')
      .eq('provider', 'wex_efs').eq('id', target).maybeSingle()
    if (!data) notice('WEX card unavailable.')
    cardId = data.id
    customerId = data.customer_id
    last4 = data.card_last4
  }
  const { error: writeError } = await db.from('fuel_card_requests').insert({
    operation, details, customer_id: customerId, fuel_card_id: cardId, card_last4: last4,
    requested_by: profile.auth_user_id,
  })
  if (writeError?.code === '23505') notice('A matching request is already open.')
  if (writeError) notice('Could not save the card request.')
  revalidatePath(queue)
  notice('Card request submitted.')
}

export async function updateFuelCardRequest(form: FormData) {
  const { profile, error } = await requireRoles(roles)
  if (error || !profile) notice('You do not have access to card requests.')
  const input = z.object({
    id: uuid,
    action: z.enum(['claim', 'complete', 'cancel']),
    reference: z.string().trim().max(100),
  }).safeParse({ id: form.get('id'), action: form.get('action'), reference: form.get('reference') ?? '' })
  if (!input.success) notice('Invalid request update.')
  const { id, action, reference } = input.data
  const actor = profile.auth_user_id
  const now = new Date().toISOString()
  const db = createAdminClient()
  let query = db.from('fuel_card_requests').update(action === 'claim'
    ? { status: 'in_progress', claimed_by: actor, claimed_at: now }
    : { status: action === 'complete' ? 'completed' : 'cancelled', closed_by: actor, closed_at: now, provider_reference: action === 'complete' ? reference || null : null }
  ).eq('id', id)
  if (action === 'claim' || action === 'cancel') {
    if (action === 'claim') query = query.eq('status', 'requested')
    else query = query.or(`status.eq.requested,and(status.eq.in_progress,claimed_by.eq.${actor})`)
  } else {
    query = query.eq('status', 'in_progress').eq('claimed_by', actor)
  }
  const { data, error: writeError } = await query.select('id').maybeSingle()
  if (writeError) notice('Could not update the card request.')
  if (!data) notice('The request changed or is assigned to another operator.')
  revalidatePath(queue)
  notice(action === 'claim' ? 'Request claimed.' : action === 'complete' ? 'Request completed.' : 'Request cancelled.')
}

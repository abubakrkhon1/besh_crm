'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient, requireRoles } from '@/lib/supabase/server'
import {
  billingIssuer,
  billingRoles,
  filters,
  reportArgs,
} from '@/lib/reports/billing/data'

export async function issueInvoice(form: FormData) {
  const { error: access } = await requireRoles(billingRoles)
  if (access) redirect('/access-denied')
  const parsed = filters.safeParse({
    customer: form.get('customer'),
    start: form.get('start'),
    end: form.get('end'),
    unit: form.get('unit'),
  })
  if (!parsed.success) redirect('/crm/reports/billing?error=filters')
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(parsed.data))
    if (value !== null) params.set(key, value)
  const due = z.iso.date().safeParse(form.get('due'))
  if (!due.success) redirect('/crm/reports/billing?' + params + '&error=due')
  const { data, error } = await (
    await createClient()
  ).rpc('issue_fleet_invoice', {
    ...reportArgs(parsed.data),
    p_revision: form.get('revision'),
    p_due: due.data,
    p_issuer: billingIssuer(),
  })
  if (error) params.set('error', 'issue')
  else params.set('issued', String(data))
  revalidatePath('/crm/reports/billing')
  redirect('/crm/reports/billing?' + params)
}

import { SettingsWorkspace } from '@/components/crm/SettingsWorkspace'
import { createClient, getCurrentProfile } from '@/lib/supabase/server'
import { notFound } from 'next/navigation'

export default async function SettingsPage() {
  const profile = await getCurrentProfile()
  if (!profile) notFound()
  const { data: latestCustomer } = await (await createClient()).from('customers').select('last_synced_at').not('last_synced_at', 'is', null).order('last_synced_at', { ascending: false }).limit(1).maybeSingle()
  return <SettingsWorkspace profile={profile} latestWexSync={latestCustomer?.last_synced_at ?? null} />
}

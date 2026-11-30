import type { createAdminClient } from './admin'

// Mobile routes use the service role and must enforce the profile check that
// RLS normally applies to driver reads.
export async function hasActiveDriverProfile(db: ReturnType<typeof createAdminClient>, userId: string) {
  const { data, error } = await db.from('profiles').select('id')
    .eq('auth_user_id', userId).eq('role', 'driver').eq('is_active', true).maybeSingle()
  return !error && data !== null
}

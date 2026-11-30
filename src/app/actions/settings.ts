'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient, CRM_ROLES, requireRoles } from '@/lib/supabase/server'

const profileSettingsSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name.').max(120),
  department: z.string().trim().max(120).optional(),
})

export type ProfileSettingsResult = { ok: boolean; message: string; fieldErrors?: { fullName?: string[]; department?: string[] } }

export async function updateProfileSettings(input: unknown): Promise<ProfileSettingsResult> {
  const parsed = profileSettingsSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: 'Review the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors }
  const { error: accessError, profile } = await requireRoles(CRM_ROLES)
  if (accessError || !profile) return { ok: false, message: accessError ?? 'Unauthorized' }

  const { error } = await (await createClient()).from('profiles').update({
    full_name: parsed.data.fullName,
    department: parsed.data.department || null,
    updated_at: new Date().toISOString(),
  }).eq('id', profile.id)
  if (error) return { ok: false, message: 'Your profile settings could not be saved.' }

  revalidatePath('/crm/settings')
  revalidatePath('/crm', 'layout')
  return { ok: true, message: 'Profile settings saved.' }
}

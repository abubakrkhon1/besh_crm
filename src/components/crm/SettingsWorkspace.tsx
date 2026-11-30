'use client'

import { useState, useTransition } from 'react'
import { useTheme } from 'next-themes'
import { Building2, CheckCircle2, Cloud, LoaderCircle, LockKeyhole, Monitor, Moon, Save, Sun, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { updateProfileSettings, type ProfileSettingsResult } from '@/app/actions/settings'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { LocalDateTime } from '@/components/ui/local-date-time'
import { cn } from '@/lib/utils'
import type { Profile } from '@/types/database.types'

const initialResult: ProfileSettingsResult = { ok: true, message: '' }

export function SettingsWorkspace({ profile, latestWexSync }: { profile: Profile; latestWexSync: string | null }) {
  const { theme, setTheme } = useTheme()
  const [pending, startTransition] = useTransition()
  const [result, setResult] = useState(initialResult)

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setResult(initialResult)
    startTransition(async () => {
      const next = await updateProfileSettings({ fullName: form.get('fullName'), department: form.get('department') })
      setResult(next)
      if (next.ok) toast.success(next.message)
    })
  }

  return <div className="flex animate-fade-in flex-col gap-4 pb-12">
    <div><h1 className="text-2xl font-semibold tracking-tight">Settings</h1><p className="mt-1 text-sm text-muted-foreground">Manage your CRM profile, appearance, and workspace information.</p></div>

    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <main className="flex min-w-0 flex-col gap-4">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><UserRound className="size-4 text-primary" />Profile</CardTitle><CardDescription>Information shown to other CRM users and in activity history.</CardDescription></CardHeader>
          <CardContent>
            <form onSubmit={submit}>
              <FieldGroup>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field data-invalid={Boolean(result.fieldErrors?.fullName)}><FieldLabel htmlFor="settings-full-name">Full name</FieldLabel><Input id="settings-full-name" name="fullName" defaultValue={profile.full_name ?? ''} maxLength={120} required /><FieldError>{result.fieldErrors?.fullName?.[0]}</FieldError></Field>
                  <Field><FieldLabel htmlFor="settings-email">Email</FieldLabel><Input id="settings-email" value={profile.email ?? ''} readOnly disabled /><p className="text-xs text-muted-foreground">Email is managed by your sign-in account.</p></Field>
                  <Field data-invalid={Boolean(result.fieldErrors?.department)}><FieldLabel htmlFor="settings-department">Department</FieldLabel><Input id="settings-department" name="department" defaultValue={profile.department ?? ''} maxLength={120} placeholder="Operations, Sales, Accounting…" /><FieldError>{result.fieldErrors?.department?.[0]}</FieldError></Field>
                  <Field><FieldLabel htmlFor="settings-role">Role</FieldLabel><Input id="settings-role" value={label(profile.role)} readOnly disabled /><p className="text-xs text-muted-foreground">Role changes require an administrator.</p></Field>
                </div>
                {!result.ok && <p role="alert" className="text-sm text-destructive">{result.message}</p>}
                <div><Button type="submit" disabled={pending}>{pending ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <Save data-icon="inline-start" />}{pending ? 'Saving…' : 'Save profile'}</Button></div>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Monitor className="size-4 text-primary" />Appearance</CardTitle><CardDescription>Choose how the CRM appears on this device.</CardDescription></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            {[{ value: 'light', label: 'Light', icon: Sun }, { value: 'dark', label: 'Dark', icon: Moon }, { value: 'system', label: 'System', icon: Monitor }].map((option) => <button key={option.value} type="button" onClick={() => setTheme(option.value)} className={cn('flex items-center gap-3 rounded-lg border p-4 text-left transition-colors hover:bg-muted/50', theme === option.value && 'border-primary bg-primary/5 ring-1 ring-primary')}><option.icon className="size-5 text-muted-foreground" /><span className="font-medium">{option.label}</span>{theme === option.value && <CheckCircle2 className="ml-auto size-4 text-primary" />}</button>)}
          </CardContent>
        </Card>
      </main>

      <aside className="flex min-w-0 flex-col gap-4">
        <Card><CardHeader><CardTitle className="flex items-center gap-2"><Building2 className="size-4 text-primary" />Workspace</CardTitle></CardHeader><CardContent className="space-y-3 text-sm"><SettingRow label="Workspace" value="BESH CRM" /><SettingRow label="Environment" value="Fuel Operations" /><SettingRow label="Account" value={profile.is_active ? 'Active' : 'Inactive'} /></CardContent></Card>
        <Card><CardHeader><CardTitle className="flex items-center gap-2"><Cloud className="size-4 text-primary" />WEX / EFS</CardTitle><CardDescription>Provider synchronization status.</CardDescription></CardHeader><CardContent className="space-y-3"><div className="flex items-center justify-between"><span className="text-sm text-muted-foreground">Connection</span><Badge variant="outline" className={latestWexSync ? 'border-status-success-foreground/20 bg-status-success text-status-success-foreground' : undefined}>{latestWexSync ? 'Synchronized' : 'Awaiting sync'}</Badge></div><div><p className="text-xs text-muted-foreground">Latest customer sync</p><p className="mt-1 text-sm font-medium">{latestWexSync ? <LocalDateTime value={latestWexSync} /> : 'No synchronized customers'}</p></div></CardContent></Card>
        <Card><CardHeader><CardTitle className="flex items-center gap-2"><LockKeyhole className="size-4 text-primary" />Account security</CardTitle></CardHeader><CardContent><p className="text-sm text-muted-foreground">Authentication, passwords, and session security are managed through your secure sign-in account.</p></CardContent></Card>
      </aside>
    </div>
  </div>
}

function SettingRow({ label: name, value }: { label: string; value: string }) { return <div className="flex items-center justify-between gap-3"><span className="text-muted-foreground">{name}</span><span className="font-medium">{value}</span></div> }
function label(value: string) { return value.replaceAll('_', ' ').replace(/\b\w/g, (character) => character.toUpperCase()) }

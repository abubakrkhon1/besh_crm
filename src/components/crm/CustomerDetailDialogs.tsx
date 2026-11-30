'use client'

import { CreditCard, Mail, Phone, RefreshCw, UserRound } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { LocalDateTime } from '@/components/ui/local-date-time'

const triggerClass = 'h-auto w-full justify-between px-0 py-0 text-xs font-medium text-primary hover:bg-transparent hover:underline'

export function CustomerCreditDetailsDialog({ creditLimit, currentBalance, monthlySpend, lifetimeSpend, status }: {
  creditLimit: number
  currentBalance: number
  monthlySpend: number
  lifetimeSpend: number
  status: string
}) {
  const availableCredit = Math.max(0, creditLimit - currentBalance)
  const utilization = creditLimit > 0 ? Math.round((currentBalance / creditLimit) * 100) : 0
  return <Dialog>
    <DialogTrigger render={<Button type="button" variant="ghost" className={triggerClass} />}>View full credit details <span>›</span></DialogTrigger>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader><DialogTitle>Credit details</DialogTitle><DialogDescription>Current synchronized credit and spending information for this customer.</DialogDescription></DialogHeader>
      <div className="grid gap-3 sm:grid-cols-2">
        <Detail label="Credit limit" value={money(creditLimit)} />
        <Detail label="Current balance" value={money(currentBalance)} />
        <Detail label="Available credit" value={money(availableCredit)} />
        <Detail label="Credit utilization" value={`${utilization}%`} />
        <Detail label="Monthly spend" value={money(monthlySpend)} />
        <Detail label="Lifetime spend" value={money(lifetimeSpend)} />
      </div>
      <div className="flex items-center justify-between rounded-lg border p-3 text-sm"><span className="text-muted-foreground">Account status</span><Badge variant="outline" className="capitalize">{status}</Badge></div>
    </DialogContent>
  </Dialog>
}

export type CustomerSyncEvent = { id: string; label: string; detail: string; synchronizedAt: string }

export function CustomerSyncHistoryDialog({ carrierId, events }: { carrierId: string | null; events: CustomerSyncEvent[] }) {
  return <Dialog>
    <DialogTrigger render={<Button type="button" variant="ghost" className={triggerClass} />}>View sync history <span>›</span></DialogTrigger>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader><DialogTitle>Synchronization history</DialogTitle><DialogDescription>Recent WEX synchronization activity associated with this customer.</DialogDescription></DialogHeader>
      <div className="flex items-center justify-between rounded-lg border p-3 text-sm"><span className="text-muted-foreground">WEX carrier ID</span><span className="font-mono font-medium">{carrierId ?? 'Not available'}</span></div>
      <div className="max-h-80 space-y-1 overflow-y-auto">
        {events.length ? events.map((event) => <div key={event.id} className="flex gap-3 border-b py-3 last:border-0">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><RefreshCw className="size-4" /></span>
          <div className="min-w-0 flex-1"><p className="text-sm font-medium">{event.label}</p><p className="truncate text-xs text-muted-foreground">{event.detail}</p></div>
          <LocalDateTime value={event.synchronizedAt} variant="compact" className="shrink-0 text-xs text-muted-foreground" />
        </div>) : <p className="py-8 text-center text-sm text-muted-foreground">No synchronization records are available.</p>}
      </div>
    </DialogContent>
  </Dialog>
}

export function CustomerContactDetailsDialog({ name, email, phone, portalAdminEmail }: {
  name: string | null
  email: string | null
  phone: string | null
  portalAdminEmail: string | null
}) {
  return <Dialog>
    <DialogTrigger render={<Button type="button" variant="ghost" className={triggerClass} />}>View contact details <span>›</span></DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>Contact details</DialogTitle><DialogDescription>Primary customer and portal contact information.</DialogDescription></DialogHeader>
      <div className="space-y-3">
        <ContactRow icon={<UserRound />} label="Primary contact" value={name} />
        <ContactRow icon={<Mail />} label="Email" value={email} href={email ? `mailto:${email}` : undefined} />
        <ContactRow icon={<Phone />} label="Phone" value={phone} href={phone ? `tel:${phone}` : undefined} />
        <ContactRow icon={<CreditCard />} label="Portal administrator" value={portalAdminEmail} href={portalAdminEmail ? `mailto:${portalAdminEmail}` : undefined} />
      </div>
    </DialogContent>
  </Dialog>
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{value}</p></div>
}

function ContactRow({ icon, label, value, href }: { icon: React.ReactNode; label: string; value: string | null; href?: string }) {
  const content = value ?? 'Not provided'
  return <div className="flex items-center gap-3 rounded-lg border p-3"><span className="text-muted-foreground [&_svg]:size-4">{icon}</span><div className="min-w-0 flex-1"><p className="text-xs text-muted-foreground">{label}</p>{href ? <a href={href} className="truncate text-sm font-medium text-primary hover:underline">{content}</a> : <p className="truncate text-sm font-medium">{content}</p>}</div></div>
}

function money(value: number) { return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(value) }

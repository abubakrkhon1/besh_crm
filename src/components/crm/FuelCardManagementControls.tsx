'use client'

import { useState, useTransition } from 'react'
import { Gauge, KeyRound, LoaderCircle, Snowflake, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { changeFuelCardPin, changeFuelCardStatus, setFuelCardLimits } from '@/app/actions/card-management'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogMedia, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldSet, FieldLegend } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

function nullableWholeNumber(value: FormDataEntryValue | null) {
  const text = String(value ?? '').trim()
  return text ? Number(text) : null
}

export function FuelCardStatusControl({ cardId, status }: { cardId: string; status: string }) {
  const normalized = status.trim().toUpperCase()
  const action = normalized === 'INACTIVE' ? 'unfreeze' : 'freeze'
  const supported = normalized === 'ACTIVE' || normalized === 'INACTIVE'
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()

  function submit() {
    startTransition(async () => {
      const result = await changeFuelCardStatus({ fuelCardId: cardId, action, idempotencyKey: crypto.randomUUID() })
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      setOpen(false)
    })
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button type="button" variant="outline" size="lg" disabled={!supported} title={supported ? undefined : 'Only active or inactive WEX cards can use this action.'} />}>
        <Snowflake data-icon="inline-start" />
        {action === 'unfreeze' ? 'Unfreeze card' : 'Freeze card'}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia><Snowflake /></AlertDialogMedia>
          <AlertDialogTitle>{action === 'freeze' ? 'Freeze this card?' : 'Reactivate this card?'}</AlertDialogTitle>
          <AlertDialogDescription>
            {action === 'freeze'
              ? 'WEX will mark the card inactive and new purchases should be declined until it is reactivated.'
              : 'WEX will mark the card active again, allowing purchases under its current policy.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction type="button" variant={action === 'freeze' ? 'destructive' : 'default'} disabled={pending} onClick={submit}>
            {pending && <LoaderCircle data-icon="inline-start" className="animate-spin" />}
            {pending ? 'Updating WEX…' : action === 'freeze' ? 'Freeze card' : 'Reactivate card'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function FuelCardLimitsDialog({
  cardId,
  current,
}: {
  cardId: string
  current: {
    dailyAmount: number | null
    weeklyAmount: number | null
    monthlyAmount: number | null
    dailyTransactions: number | null
    weeklyTransactions: number | null
    monthlyTransactions: number | null
  }
}) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string>()
  const [pending, startTransition] = useTransition()

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(undefined)
    const form = new FormData(event.currentTarget)
    startTransition(async () => {
      const result = await setFuelCardLimits({
        fuelCardId: cardId, idempotencyKey: crypto.randomUUID(),
        dailyAmount: nullableWholeNumber(form.get('dailyAmount')),
        weeklyAmount: nullableWholeNumber(form.get('weeklyAmount')),
        monthlyAmount: nullableWholeNumber(form.get('monthlyAmount')),
        dailyTransactions: nullableWholeNumber(form.get('dailyTransactions')),
        weeklyTransactions: nullableWholeNumber(form.get('weeklyTransactions')),
        monthlyTransactions: nullableWholeNumber(form.get('monthlyTransactions')),
      })
      if (!result.ok) {
        setError(result.message)
        return
      }
      toast.success(result.message)
      setOpen(false)
    })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) setError(undefined) }}>
      <DialogTrigger render={<Button type="button" variant="outline" size="lg" />}>
        <Gauge data-icon="inline-start" />
        Edit limits
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-hidden sm:max-w-lg">
        <form onSubmit={submit} className="flex max-h-[calc(100dvh-4rem)] min-h-0 flex-col">
          <DialogHeader className="shrink-0">
            <DialogTitle>Set card spending limits</DialogTitle>
            <DialogDescription>These limits are sent to WEX and saved locally only after WEX confirms them.</DialogDescription>
          </DialogHeader>
          <FieldGroup className="min-h-0 overflow-y-auto py-5 pr-1">
            <Alert>
              <TriangleAlert />
              <AlertTitle>WEX account capability required</AlertTitle>
              <AlertDescription>The current WEX contract must have Refreshing Limits / Velocity Limits enabled. If it is not enabled, this request will make no local changes.</AlertDescription>
            </Alert>
            <FieldSet>
              <FieldLegend>Dollar limits</FieldLegend>
              <div className="grid gap-4 sm:grid-cols-3">
                <LimitField name="dailyAmount" label="Daily" value={current.dailyAmount} prefix="$" />
                <LimitField name="weeklyAmount" label="Weekly" value={current.weeklyAmount} prefix="$" />
                <LimitField name="monthlyAmount" label="Monthly" value={current.monthlyAmount} prefix="$" />
              </div>
            </FieldSet>
            <FieldSet>
              <FieldLegend>Transaction-count limits</FieldLegend>
              <div className="grid gap-4 sm:grid-cols-3">
                <LimitField name="dailyTransactions" label="Daily" value={current.dailyTransactions} />
                <LimitField name="weeklyTransactions" label="Weekly" value={current.weeklyTransactions} />
                <LimitField name="monthlyTransactions" label="Monthly" value={current.monthlyTransactions} />
              </div>
            </FieldSet>
            <FieldDescription>Leave a field blank to send no explicit value for that period. Amounts must be whole dollars because this WEX interface accepts integers.</FieldDescription>
            {error && <FieldError>{error}</FieldError>}
          </FieldGroup>
          <DialogFooter className="shrink-0">
            <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>
              {pending && <LoaderCircle data-icon="inline-start" className="animate-spin" />}
              {pending ? 'Checking with WEX…' : 'Save limits'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function LimitField({ name, label, value, prefix }: { name: string; label: string; value: number | null; prefix?: string }) {
  return (
    <Field>
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <div className="relative">
        {prefix && <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">{prefix}</span>}
        <Input id={name} name={name} type="number" inputMode="numeric" min="0" max="1000000" step="1" defaultValue={value ?? ''} className={prefix ? 'pl-7' : undefined} />
      </div>
    </Field>
  )
}

export function CardSecurityActions({ cardId }: { cardId: string }) {
  const [pinOpen, setPinOpen] = useState(false)
  const [error, setError] = useState<string>(); const [pending, startTransition] = useTransition()
  function pinSubmit(event: React.FormEvent<HTMLFormElement>) { event.preventDefault(); const pin = String(new FormData(event.currentTarget).get('pin') ?? ''); startTransition(async () => { const result = await changeFuelCardPin({ fuelCardId: cardId, pin, idempotencyKey: crypto.randomUUID() }); if (!result.ok) return setError(result.message); toast.success(result.message); setPinOpen(false) }) }
  return <>
    <Dialog open={pinOpen} onOpenChange={(v) => { setPinOpen(v); setError(undefined) }}><DialogTrigger render={<Button type="button" variant="outline" size="lg" />}><KeyRound data-icon="inline-start" />Change PIN</DialogTrigger><DialogContent><form onSubmit={pinSubmit}><DialogHeader><DialogTitle>Change card PIN</DialogTitle><DialogDescription>The PIN is sent directly to WEX and is never stored or logged by the CRM.</DialogDescription></DialogHeader><FieldGroup className="py-5"><Field><FieldLabel htmlFor="newCardPin">New PIN</FieldLabel><Input id="newCardPin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{4,12}" minLength={4} maxLength={12} autoComplete="new-password" required /></Field>{error && <FieldError>{error}</FieldError>}</FieldGroup><DialogFooter><Button type="button" variant="outline" onClick={() => setPinOpen(false)}>Cancel</Button><Button type="submit" disabled={pending}>Change PIN</Button></DialogFooter></form></DialogContent></Dialog>
  </>
}

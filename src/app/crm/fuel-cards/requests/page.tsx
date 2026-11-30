import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, ClipboardList } from 'lucide-react'
import { z } from 'zod'
import { submitFuelCardRequest, updateFuelCardRequest } from '@/app/actions/fuel-card-requests'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { LocalDateTime } from '@/components/ui/local-date-time'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { createClient, requireRoles } from '@/lib/supabase/server'
import { RequestButton } from './RequestButton'

const labels: Record<string, string> = {
  issue: 'Issue a new card', replace_lost: 'Replace lost card', replace_stolen: 'Replace stolen card',
  reissue_damaged: 'Reissue damaged card', remove: 'Remove card',
}
const statuses: Record<string, string> = {
  requested: 'Requested', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled',
}

export default async function FuelCardRequestsPage({
  searchParams,
}: { searchParams: Promise<{ card?: string; notice?: string; history?: string }> }) {
  const { profile, error } = await requireRoles(['owner', 'general_manager'])
  if (error || !profile) notFound()
  const params = await searchParams
  const cardId = z.string().uuid().safeParse(params.card)
  const history = params.history === '1'
  const db = await createClient()
  const requests = db.from('fuel_card_requests')
    .select('id,operation,status,customer_id,fuel_card_id,card_last4,details,provider_reference,claimed_by,requested_at')
    .in('status', history ? ['completed', 'cancelled'] : ['requested', 'in_progress'])
    .order('requested_at', { ascending: history ? false : true })
  const [queue, customers, target] = await Promise.all([
    history ? requests.limit(100) : requests,
    db.from('customers').select('id,company_name,contact_name').order('company_name'),
    cardId.success ? db.from('fuel_cards').select('id,card_last4').eq('provider', 'wex_efs').eq('id', cardId.data).maybeSingle() : null,
  ])
  const card = target?.data
  if (params.card && !card) notFound()
  const names = new Map(customers.data?.map(customer => [customer.id, customer.company_name ?? customer.contact_name ?? 'Unnamed customer']))

  const rows = queue.data ?? []
  const awaiting = rows.filter(row => row.status === 'requested').length
  const queueUrl = '/crm/fuel-cards/requests'
  const viewParams = new URLSearchParams()
  if (card) viewParams.set('card', card.id)
  const openUrl = viewParams.size ? `${queueUrl}?${viewParams}` : queueUrl
  viewParams.set('history', '1')
  const historyUrl = `${queueUrl}?${viewParams}`

  return <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 md:p-6">
    <div className="flex flex-col items-start gap-3">
      <Link href={card ? `/crm/fuel-cards/${card.id}` : '/crm/fuel-cards'}
        className={buttonVariants({ variant: 'outline', size: 'sm' })}>
        <ArrowLeft data-icon="inline-start" />{card ? 'Back to card' : 'Back to Fuel Cards'}
      </Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Card requests</h1>
        <p className="mt-1 text-sm text-muted-foreground">Track issuance, replacements, reissues, and removals handled in the WEX portal.</p>
      </div>
    </div>
    {typeof params.notice === 'string' && <Alert role="status"><AlertDescription>{params.notice.slice(0, 160)}</AlertDescription></Alert>}
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]">
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{card ? `Request changes for card •••• ${card.card_last4 ?? 'Unknown'}` : 'Request a new card'}</CardTitle>
        <CardDescription>Add the details the WEX operator will need to process this request.</CardDescription>
      </CardHeader>
      <CardContent>
        {queue.error || customers.error ? <p>Card requests are unavailable.</p> : <form action={submitFuelCardRequest} className="flex max-w-xl flex-col items-start gap-4">
          <FieldGroup>
            {card ? <>
              <input type="hidden" name="target" value={card.id} />
              <Field>
                <FieldLabel htmlFor="request-operation">Operation</FieldLabel>
                <NativeSelect id="request-operation" name="operation" className="w-full">
                  {Object.entries(labels).filter(([value]) => value !== 'issue').map(([value, label]) =>
                    <NativeSelectOption key={value} value={value}>{label}</NativeSelectOption>)}
                </NativeSelect>
              </Field>
            </> : <>
              <input type="hidden" name="operation" value="issue" />
              <Field>
                <FieldLabel htmlFor="request-customer">Customer</FieldLabel>
                <NativeSelect id="request-customer" name="target" required defaultValue="" className="w-full">
                  <NativeSelectOption value="" disabled>Select a customer</NativeSelectOption>
                  {[...names].map(([id, name]) => <NativeSelectOption key={id} value={id}>{name}</NativeSelectOption>)}
                </NativeSelect>
              </Field>
            </>}
            <Field>
              <FieldLabel htmlFor="request-details">{card ? 'Reason and instructions' : 'Driver or unit and card type'}</FieldLabel>
              <Textarea id="request-details" name="details" maxLength={500} rows={4} required
                placeholder={card ? 'Explain what happened and what needs to change.' : 'Example: Unit 24, diesel card for the assigned driver.'} />
              <FieldDescription>Leave out full card numbers and PINs.</FieldDescription>
            </Field>
          </FieldGroup>
          <RequestButton className="w-full">Submit request</RequestButton>
        </form>}
      </CardContent>
    </Card>
    <section aria-labelledby="request-list-title" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="request-list-title" className="text-lg font-semibold">{history ? 'Request history' : 'Open requests'}</h2>
          {!history && !queue.error && <p className="mt-1 text-sm text-muted-foreground">{awaiting} awaiting claim · {rows.length - awaiting} in progress</p>}
        </div>
        <nav aria-label="Request views" className="flex gap-2">
          <Link href={openUrl} aria-current={history ? undefined : 'page'} className={buttonVariants({ variant: history ? 'outline' : 'default', size: 'sm' })}>Open</Link>
          <Link href={historyUrl} aria-current={history ? 'page' : undefined} className={buttonVariants({ variant: history ? 'default' : 'outline', size: 'sm' })}>History</Link>
        </nav>
      </div>
      {queue.error ? <Alert variant="destructive"><AlertDescription>Could not load requests. Refresh the page to try again.</AlertDescription></Alert> : !rows.length && <Card>
        <CardHeader>
          <ClipboardList className="mb-2 size-6 text-muted-foreground" aria-hidden />
          <CardTitle>{history ? 'No closed requests yet' : 'You’re all caught up'}</CardTitle>
          <CardDescription>{history ? 'Completed and cancelled requests will appear here.' : 'New requests will appear here when submitted.'}</CardDescription>
        </CardHeader>
      </Card>}
    {rows.map(row => {
      const claimedHere = row.claimed_by === profile.auth_user_id
      return <Card key={row.id}>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">{labels[row.operation]} <Badge variant="secondary">{statuses[row.status]}</Badge></CardTitle>
          <CardDescription>
            {names.get(row.customer_id) ?? 'Unassigned customer'}
            {row.fuel_card_id && <> · <Link className="underline" href={`/crm/fuel-cards/${row.fuel_card_id}`}>Card •••• {row.card_last4 ?? 'Unknown'}</Link></>}
            {' · '}<LocalDateTime value={row.requested_at} />
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col items-start gap-3">
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{row.details}</p>
          {row.provider_reference && <p>WEX reference {row.provider_reference}</p>}
          {row.status === 'in_progress' && !claimedHere && <p className="text-muted-foreground">Claimed by another operator.</p>}
          {(row.status === 'requested' || (row.status === 'in_progress' && claimedHere)) &&
            <form action={updateFuelCardRequest} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="id" value={row.id} />
              {row.status === 'requested' ? <RequestButton name="action" value="claim">Claim request</RequestButton> : <>
                <Field>
                  <FieldLabel htmlFor={`reference-${row.id}`}>WEX reference (optional)</FieldLabel>
                  <Input id={`reference-${row.id}`} name="reference" maxLength={100} />
                </Field>
                <RequestButton name="action" value="complete">Mark completed in WEX</RequestButton>
              </>}
              <RequestButton name="action" value="cancel" variant="outline">Cancel request</RequestButton>
            </form>}
        </CardContent>
      </Card>
    })}
    </section>
    </div>
  </div>
}

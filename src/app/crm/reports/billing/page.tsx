import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient, requireRoles } from '@/lib/supabase/server'
import {
  billingRoles,
  filters,
  reportArgs,
  groups,
  dollars,
  total,
  unitName,
  type BillingReport,
} from '@/lib/reports/billing/data'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardContent, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { BillingFilters } from './BillingFilters'
import { MetricCard } from '@/components/crm/ui/MetricCard'
import {
  ReceiptText,
  Wallet,
  Banknote,
  Fuel,
  FileText,
  Eye,
} from 'lucide-react'
import {
  Table,
  TableBody,
  TableRow,
  TableHead,
  TableHeader,
  TableCell,
} from '@/components/ui/table'
import { buttonVariants } from '@/components/ui/button'
import { issueInvoice } from './actions'

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>
}) {
  if ((await requireRoles(billingRoles)).error) redirect('/access-denied')
  const q = await searchParams
  const db = await createClient()
  const customers: {
    id: string
    company_name: string | null
    contact_name: string | null
  }[] = []
  let loadError = false
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await db
      .from('customers')
      .select('id,company_name,contact_name')
      .order('company_name')
      .order('id')
      .range(offset, offset + 499)
    if (error) {
      loadError = true
      break
    }
    customers.push(...data)
    if (data.length < 500) break
  }
  const today = new Date().toISOString().slice(0, 10)
  const start = q.start ?? today.slice(0, 7) + '-01',
    end = q.end ?? today
  const parsed = filters.safeParse({
    customer: q.customer,
    start,
    end,
    unit: q.unit ?? null,
  })
  const params = new URLSearchParams()
  let report: BillingReport | null = null
  let history: { id: number; due_date: string; issued_at: string }[] = []
  let units: (string | null)[] = []
  if (parsed.success) {
    for (const [key, value] of Object.entries(parsed.data))
      if (value !== null) params.set(key, value)
    const [result, invoices, company] = await Promise.all([
      db.rpc('fleet_billing_report', reportArgs(parsed.data)),
      db
        .from('fleet_invoices')
        .select('id,due_date,issued_at')
        .eq('customer_id', parsed.data.customer)
        .order('id', { ascending: false })
        .limit(50),
      parsed.data.unit !== null
        ? db.rpc(
          'fleet_billing_report',
          reportArgs({ ...parsed.data, unit: null }),
        )
        : Promise.resolve(null),
    ])
    loadError ||= !!result.error || !!invoices.error
    report = result.data
    units = groups(
      ((company?.data ?? result.data) as BillingReport | null)?.charges ?? [],
    ).map(([unit]) => unit)
    if (
      parsed.data.unit !== null &&
      !units.some((u) => (u ?? '') === parsed.data.unit)
    )
      units.push(parsed.data.unit)
    history = invoices.data ?? []
  }
  const all = new URLSearchParams(params)
  all.delete('unit')
  const charges = report?.charges ?? []
  const available = charges.filter((c) => c.invoice === null)
  const billed = charges.filter((c) => c.invoice !== null)
  const unsupported = charges.some((c) => c.currency.toUpperCase() !== 'USD')
  return (
    <main className="flex flex-col gap-5 pb-12">
      <Link href="/crm/reports" className="text-sm text-muted-foreground">
        ← Reports
      </Link>
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Fleet billing</h1>
        <p className="text-sm text-muted-foreground">
          Review company and unit spending, prepare reports, and issue invoices.
        </p>
      </header>
      <Card>
        <CardHeader>
          <CardTitle>Report filters</CardTitle>
        </CardHeader>
        <CardContent>
          <BillingFilters
            key={params.toString()}
            customers={customers}
            customer={q.customer ?? ''}
            start={start}
            end={end}
            unit={q.unit ?? null}
            units={units}
          />
        </CardContent>
      </Card>
      {(loadError || q.error || (q.customer && !parsed.success)) && (
        <p role="alert" className="text-destructive">
          {loadError
            ? 'Billing data could not be loaded. Check the database migration and retry.'
            : q.error === 'issue'
              ? 'Invoice could not be issued. Review the refreshed charges and due date before retrying.'
              : 'Check the company and date range.'}
        </p>
      )}
      {q.issued && history.some((i) => String(i.id) === q.issued) && (
        <p role="status">
          Invoice issued.{' '}
          <a
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
            href={'/api/reports/billing?invoice=' + q.issued}
          >
            Open INV-{q.issued} PDF
          </a>
        </p>
      )}
      {report && (
        <>
          {!unsupported && (
            <section
              aria-label="Billing totals"
              className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
            >
              <MetricCard
                title="Period spend"
                value={dollars(total(charges))}
                icon={<Wallet />}
              />
              <MetricCard
                title="Already billed"
                value={dollars(total(billed))}
                icon={<ReceiptText />}
              />
              <MetricCard
                title="Available to invoice"
                value={dollars(total(available))}
                icon={<Banknote />}
              />
              <MetricCard
                title="Transactions"
                value={charges.length.toLocaleString()}
                icon={<Fuel />}
              />
            </section>
          )}
          <Card>
            <CardHeader>
              <CardTitle>{report.customer.name}</CardTitle>
              <p className="text-sm text-muted-foreground">
                {report.unit === null ? 'Whole company' : unitName(report.unit)}{' '}
                · {report.start} – {report.end}
              </p>
            </CardHeader>
            <CardContent className="grid gap-4">
              {charges.length > 0 && !unsupported && (
                <div className="flex flex-wrap items-end gap-2 border-b pb-4">
                  <a
                    className={buttonVariants({ variant: 'default' })}
                    target="_blank"
                    rel="noopener noreferrer"
                    href={'/api/reports/billing?' + params}
                  >
                    <FileText />
                    Services report
                  </a>
                  {available.length > 0 && (
                    <>
                      <a
                        className={buttonVariants({ variant: 'default' })}
                        target="_blank"
                        rel="noopener noreferrer"
                        href={'/api/reports/billing?document=preview&' + params}
                      >
                        <Eye />
                        Preview invoice
                      </a>
                      <form
                        action={issueInvoice}
                        className="flex flex-wrap items-end gap-2 sm:ml-auto"
                      >
                        {Array.from(params).map(([key, value]) => (
                          <input
                            key={key}
                            type="hidden"
                            name={key}
                            value={value}
                          />
                        ))}
                        <input
                          name="revision"
                          type="hidden"
                          value={report.revision}
                        />
                        <label className="grid gap-1 text-xs font-medium">
                          Due date
                          <Input type="date" name="due" min={today} required />
                        </label>
                        <Button type="submit">
                          Issue invoice · {dollars(total(available))}
                        </Button>
                      </form>
                    </>
                  )}
                </div>
              )}
              {history.length > 0 && (
                <details className="rounded-lg border px-4 py-2">
                  <summary className="cursor-pointer text-sm font-medium">
                    Recent company invoices ({history.length})
                  </summary>
                  {history.map((i) => (
                    <div
                      className="flex flex-wrap justify-between gap-2 border-t py-2 text-sm"
                      key={i.id}
                    >
                      <a
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline"
                        href={'/api/reports/billing?invoice=' + i.id}
                      >
                        INV-{i.id} · Invoice PDF
                      </a>
                      <a
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline"
                        href={
                          '/api/reports/billing?document=services&invoice=' +
                          i.id
                        }
                      >
                        Services PDF
                      </a>
                      <span>
                        Issued {i.issued_at.slice(0, 10)} · Due {i.due_date}
                      </span>
                    </div>
                  ))}
                </details>
              )}
              {unsupported && (
                <p role="alert">
                  This selection includes non-USD charges. Select a USD unit to
                  prepare billing documents.
                </p>
              )}
              {!charges.length ? (
                <p className="py-6 text-sm text-muted-foreground">
                  No posted charges for this scope and period.
                </p>
              ) : report.unit === null ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      {[
                        'Unit',
                        'Transactions',
                        'Period spend',
                        'Unbilled',
                        '',
                      ].map((h) => (
                        <TableHead key={h}>{h}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {groups(charges).map(([unit, rows]) => {
                      const selection = new URLSearchParams(all)
                      selection.set('unit', unit ?? '')
                      const usd = rows.every(
                        (r) => r.currency.toUpperCase() === 'USD',
                      )
                      return (
                        <TableRow key={unit ?? ''}>
                          <TableCell className="font-medium">
                            {unitName(unit)}
                          </TableCell>
                          <TableCell>{rows.length}</TableCell>
                          <TableCell>
                            {usd ? dollars(total(rows)) : 'Multiple / non-USD'}
                          </TableCell>
                          <TableCell>
                            {usd
                              ? dollars(
                                total(rows.filter((c) => c.invoice === null)),
                              )
                              : '—'}
                          </TableCell>
                          <TableCell>
                            <Link
                              className="text-primary underline"
                              href={'/crm/reports/billing?' + selection}
                            >
                              View unit
                            </Link>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              ) : (
                <>
                  <div className="flex justify-between">
                    <h2 className="font-semibold">Unit transactions</h2>
                    <Link
                      href={'/crm/reports/billing?' + all}
                      className="text-sm text-primary underline"
                    >
                      View whole company
                    </Link>
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {[
                          'Date',
                          'Merchant',
                          'Card',
                          'Amount',
                          'Billing status',
                        ].map((h) => (
                          <TableHead key={h}>{h}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {charges
                        .slice()
                        .reverse()
                        .slice(0, 50)
                        .map((c) => (
                          <TableRow key={c.id}>
                            <TableCell>{c.date.slice(0, 10)}</TableCell>
                            <TableCell>{c.merchant || '—'}</TableCell>
                            <TableCell>
                              {c.card ? '•••• ' + c.card : '—'}
                            </TableCell>
                            <TableCell>
                              {c.currency.toUpperCase() === 'USD'
                                ? dollars(c.amount)
                                : c.amount + ' ' + c.currency}
                            </TableCell>
                            <TableCell>
                              {c.invoice ? 'INV-' + c.invoice : 'Unbilled'}
                            </TableCell>
                          </TableRow>
                        ))}
                    </TableBody>
                  </Table>
                  {charges.length > 50 && (
                    <p className="text-sm text-muted-foreground">
                      Showing the latest 50 of {charges.length} transactions.
                      The Services report includes the full period.
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </main>
  )
}

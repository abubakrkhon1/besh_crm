import { createClient, requireRoles } from '@/lib/supabase/server'
import {
  billingRoles,
  filters,
  reportArgs,
  type BillingReport,
} from '@/lib/reports/billing/data'
import { invoicePdf, servicesPdf } from '@/lib/reports/billing/pdf'

export async function GET(request: Request) {
  const { error: access } = await requireRoles(billingRoles)
  if (access)
    return new Response(access, {
      status: access === 'Unauthorized' ? 401 : 403,
    })
  const db = await createClient()
  const query = new URL(request.url).searchParams
  const id = query.get('invoice')
  let bytes: Uint8Array, filename: string
  if (id !== null) {
    if (!/^[1-9]\d{0,17}$/.test(id))
      return new Response('Invalid invoice', { status: 400 })
    const { data, error } = await db
      .from('fleet_invoices')
      .select('issued_at,due_date,snapshot')
      .eq('id', id)
      .maybeSingle()
    if (error) return new Response('Invoice unavailable', { status: 503 })
    if (!data) return new Response('Invoice not found', { status: 404 })
    if (query.get('document') === 'services') {
      bytes = await servicesPdf(data.snapshot)
      filename = 'INV-' + id + '-Services'
    } else {
      bytes = await invoicePdf(
        data.snapshot,
        'INV-' + id,
        data.issued_at,
        data.due_date,
      )
      filename = 'INV-' + id
    }
  } else {
    const parsed = filters.safeParse({
      customer: query.get('customer'),
      start: query.get('start'),
      end: query.get('end'),
      unit: query.get('unit'),
    })
    if (!parsed.success)
      return new Response('Invalid report filters', { status: 400 })
    const { data, error } = await db.rpc(
      'fleet_billing_report',
      reportArgs(parsed.data),
    )
    if (error || !data)
      return new Response('Report unavailable', { status: 503 })
    const report = data as BillingReport
    if (report.charges.some((c) => c.currency.toUpperCase() !== 'USD'))
      return new Response('Only USD is supported', { status: 422 })
    if (query.get('document') === 'preview') {
      report.charges = report.charges.filter((c) => c.invoice === null)
      if (!report.charges.length)
        return new Response('No unbilled charges', { status: 409 })
      bytes = await invoicePdf(report, 'DRAFT', new Date().toISOString(), '')
    } else {
      bytes = await servicesPdf(report)
    }
    filename =
      query.get('document') === 'preview'
        ? 'Invoice-preview'
        : 'Services-' + parsed.data.customer + '-' + report.end
  }
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="' + filename + '.pdf"',
      'Cache-Control': 'private, no-store',
    },
  })
}

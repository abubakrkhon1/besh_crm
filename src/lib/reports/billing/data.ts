import { z } from 'zod'
import type { WexTransactionLineItem } from '@/lib/integrations/wex/types'

export const billingRoles = ['owner', 'admin', 'general_manager'] as const
export const filters = z
  .object({
    customer: z.uuid(),
    start: z.iso.date(),
    end: z.iso.date(),
    unit: z.string().nullable(),
  })
  .refine((f) => f.start <= f.end, 'End date must follow start date.')

export type Charge = {
  id: string
  unit: string | null
  date: string
  driver: string
  card: string | null
  merchant: string | null
  city: string | null
  state: string | null
  items: WexTransactionLineItem[]
  amount: number
  savings: number
  fees: number
  gallons: number | null
  currency: string
  invoice: number | null
}
export function billingIssuer() {
  return {
    name: process.env.BILLING_ISSUER_NAME || 'BESH CRM',
    address: process.env.BILLING_ISSUER_ADDRESS || '',
    email: process.env.BILLING_ISSUER_EMAIL || '',
  }
}
export type BillingReport = {
  issuer?: ReturnType<typeof billingIssuer>
  customer: {
    name: string
    address?: string | null
    reference: string
    phone: string | null
    email: string | null
  }
  start: string
  end: string
  unit: string | null
  charges: Charge[]
  revision: string
}
export function reportArgs(f: z.infer<typeof filters>) {
  return {
    p_customer: f.customer,
    p_start: f.start,
    p_end: f.end,
    p_unit: f.unit,
  }
}
export function total(
  rows: Charge[],
  field: 'amount' | 'savings' | 'fees' = 'amount',
) {
  return (
    rows.reduce((cents, row) => cents + Math.round(row[field] * 100), 0) / 100
  )
}
export const dollars = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
export const unitName = (unit: string | null) =>
  unit ? 'Unit ' + unit : 'Unassigned'
export function groups(rows: Charge[]) {
  const result = new Map<string | null, Charge[]>()
  for (const row of rows) {
    const group = result.get(row.unit)
    if (group) group.push(row)
    else result.set(row.unit, [row])
  }
  return [...result].sort(([a], [b]) =>
    (a ?? '').localeCompare(b ?? '', 'en', { numeric: true }),
  )
}

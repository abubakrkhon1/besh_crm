'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'

type Props = {
  customers: {
    id: string
    company_name: string | null
    contact_name: string | null
  }[]
  customer: string
  start: string
  end: string
  unit: string | null
  units: (string | null)[]
}

export function BillingFilters({
  customers,
  customer,
  start,
  end,
  unit,
  units,
}: Props) {
  const router = useRouter()
  const [selected, setSelected] = useState(customer)
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const params = new URLSearchParams({
          customer: String(form.get('customer')),
          start: String(form.get('start')),
          end: String(form.get('end')),
        })
        const scope = form.get('scope')
        if (
          form.get('customer') === customer &&
          typeof scope === 'string' &&
          scope.startsWith('unit:')
        )
          params.set('unit', scope.slice(5))
        router.push('/crm/reports/billing?' + params)
      }}
    >
      <label className="grid gap-1 text-xs font-medium">
        Company
        <NativeSelect
          name="customer"
          value={selected}
          onChange={(e) => {
            setSelected(e.target.value)
            e.target.form?.requestSubmit()
          }}
          required
        >
          <option value="">Select company</option>
          {customers.map((c) => (
            <option value={c.id} key={c.id}>
              {c.company_name || c.contact_name || c.id}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label className="grid gap-1 text-xs font-medium">
        From (UTC)
        <Input name="start" type="date" defaultValue={start} required />
      </label>
      <label className="grid gap-1 text-xs font-medium">
        Through (UTC)
        <Input name="end" type="date" defaultValue={end} required />
      </label>
      <label className="grid gap-1 text-xs font-medium">
        Billing scope
        <NativeSelect
          key={selected}
          name="scope"
          onChange={(e) => e.target.form?.requestSubmit()}
          defaultValue={
            selected === customer && unit !== null ? 'unit:' + unit : 'all'
          }
        >
          <option value="all">Whole company</option>
          {selected === customer &&
            units.map((u) => (
              <option key={u ?? ''} value={'unit:' + (u ?? '')}>
                {u ? 'Unit ' + u : 'Unassigned'}
              </option>
            ))}
        </NativeSelect>
      </label>
      <Button type="submit">Apply filters</Button>
    </form>
  )
}

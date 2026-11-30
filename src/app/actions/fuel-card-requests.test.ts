import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireRoles: vi.fn(),
  createAdminClient: vi.fn(),
  revalidatePath: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({ requireRoles: mocks.requireRoles }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: mocks.createAdminClient }))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(new URL(url, 'https://example.test').searchParams.get('notice') ?? '')
  },
}))

import { submitFuelCardRequest, updateFuelCardRequest } from './fuel-card-requests'

const target = '39ff60f0-80e3-4a31-ab5b-b5f2319f057f'
const actor = 'cfaa71a4-8aa8-4157-8ac2-c398625cf747'
const customerId = 'bdbff70e-e2ba-4356-9e55-618044c295b9'

function form(fields: Record<string, string>) {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

describe('manual fuel card requests', () => {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(),
    insert: vi.fn(),
  }
  const db = { from: vi.fn().mockReturnValue(query) }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireRoles.mockResolvedValue({ profile: { auth_user_id: actor }, error: null })
    mocks.createAdminClient.mockReturnValue(db)
    query.maybeSingle.mockResolvedValue({ data: { id: target, customer_id: customerId, card_last4: '7616' } })
    query.insert.mockResolvedValue({ error: null })
  })

  it.each(['issue', 'replace_lost', 'replace_stolen', 'reissue_damaged', 'remove'])('queues %s with its CRM target', async operation => {
    await expect(submitFuelCardRequest(form({ operation, target, details: 'Test request' }))).rejects.toThrow('Card request submitted.')
    expect(query.insert).toHaveBeenCalledWith(expect.objectContaining({
      operation,
      customer_id: operation === 'issue' ? target : customerId,
      fuel_card_id: operation === 'issue' ? null : target,
      card_last4: operation === 'issue' ? null : '7616',
      requested_by: actor,
    }))
  })

  it('rejects users outside the card-management roles before using the admin client', async () => {
    mocks.requireRoles.mockResolvedValue({ profile: null, error: 'Forbidden' })
    await expect(submitFuelCardRequest(form({ operation: 'remove', target, details: 'Test request' }))).rejects.toThrow('You do not have access')
    expect(mocks.createAdminClient).not.toHaveBeenCalled()
  })

  it('reports a duplicate open request', async () => {
    query.insert.mockResolvedValue({ error: { code: '23505' } })
    await expect(submitFuelCardRequest(form({ operation: 'issue', target, details: 'Test request' }))).rejects.toThrow('already open')
  })

  it('claims only a requested row', async () => {
    await expect(updateFuelCardRequest(form({ id: target, action: 'claim' }))).rejects.toThrow('Request claimed.')
    expect(query.eq).toHaveBeenCalledWith('status', 'requested')
    expect(query.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'in_progress', claimed_by: actor }))
  })

  it('records a WEX reference and restricts completion to the claimant', async () => {
    await expect(updateFuelCardRequest(form({ id: target, action: 'complete', reference: 'REF-001' }))).rejects.toThrow('Request completed.')
    expect(query.eq).toHaveBeenCalledWith('status', 'in_progress')
    expect(query.eq).toHaveBeenCalledWith('claimed_by', actor)
    expect(query.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed', closed_by: actor, provider_reference: 'REF-001' }))
  })

  it('restricts cancellation to unclaimed requests or the claimant', async () => {
    query.maybeSingle.mockResolvedValue({ data: null, error: null })
    await expect(updateFuelCardRequest(form({ id: target, action: 'cancel' }))).rejects.toThrow('assigned to another operator')
    expect(query.or).toHaveBeenCalledWith(`status.eq.requested,and(status.eq.in_progress,claimed_by.eq.${actor})`)
  })
})

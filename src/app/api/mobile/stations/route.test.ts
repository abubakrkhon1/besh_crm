import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: mocks.createAdminClient }))

import { GET } from './route'

function query<T>(result: { data: T; error: null }) {
  const builder: Record<string, any> = {}
  for (const method of ['select', 'eq', 'gte', 'lte', 'order', 'limit']) builder[method] = vi.fn(() => builder)
  builder.maybeSingle = vi.fn(async () => result)
  builder.then = (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve)
  return builder
}

describe('mobile verified provider stations', () => {
  beforeEach(() => vi.clearAllMocks())

  it('requires an active driver profile before loading mobile data', async () => {
    const profile = query({ data: null, error: null })
    const admin = {
      auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'auth-a' } }, error: null })) },
      from: vi.fn(() => profile),
    }
    mocks.createAdminClient.mockReturnValue(admin)
    const response = await GET(new Request('https://crm.example/api/mobile/stations?south=30&west=-88&north=31&east=-87', {
      headers: { authorization: 'Bearer valid-token' },
    }))
    expect(response.status).toBe(403)
    expect(admin.from.mock.calls).toEqual([['profiles']])
    expect(profile.eq.mock.calls).toEqual([['auth_user_id', 'auth-a'], ['role', 'driver'], ['is_active', true]])
  })

  it('returns only the verified-location query with provider file prices', async () => {
    const driverQuery = query({ data: { id: 'driver-a', status: 'active', onboarding_status: 'active', customers: { status: 'active' } }, error: null })
    const stationQuery = query({ data: [{
      id: 'd2562168-9d7f-45ec-86fe-f5ac75df8b07', provider: 'loves', provider_location_id: '206',
      city: 'Loxley', state: 'AL',
      latitude: 30.6544, longitude: -87.7594,
      fuel_location_prices: [{ pump_price_per_gallon: 4.199, provider_price_per_gallon: 3.899, effective_date: '2026-11-08' }],
    }], error: null })
    const admin = {
      auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'auth-a' } }, error: null })) },
      from: vi.fn((table: string) => {
        if (table === 'profiles') return query({ data: { id: 'profile-a' }, error: null })
        return table === 'drivers' ? driverQuery : stationQuery
      }),
    }
    mocks.createAdminClient.mockReturnValue(admin)

    const result = await GET(new Request('https://crm.example/api/mobile/stations?south=30&west=-88&north=31&east=-87', {
      headers: { authorization: 'Bearer valid-token' },
    }))

    expect(result.status).toBe(200)
    expect(stationQuery.eq.mock.calls).toEqual(expect.arrayContaining([
      ['location_status', 'active'],
      ['google_verification_status', 'verified'],
      ['missing_from_latest_import', false],
    ]))
    await expect(result.json()).resolves.toMatchObject({
      ok: true,
      stations: [{ provider: 'loves', providerLocationId: '206', diesel: { pumpPrice: 4.199, beshPrice: 3.899, savings: 0.3 } }],
    })
  })

  it('rejects overly large map requests before database access', async () => {
    const result = await GET(new Request('https://crm.example/api/mobile/stations?south=20&west=-120&north=40&east=-80', {
      headers: { authorization: 'Bearer valid-token' },
    }))
    expect(result.status).toBe(400)
    expect(mocks.createAdminClient).not.toHaveBeenCalled()
  })
})

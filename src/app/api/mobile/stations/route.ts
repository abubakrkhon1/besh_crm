import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { hasActiveDriverProfile } from '../../../../lib/supabase/active-driver'

export const dynamic = 'force-dynamic'

function response(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status, headers: { 'Cache-Control': 'no-store' } })
}

function coordinate(search: URLSearchParams, name: string, min: number, max: number) {
  const value = Number(search.get(name))
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`Invalid ${name} coordinate.`)
  return value
}

export async function GET(request: Request) {
  const authorization = request.headers.get('authorization')
  if (!authorization?.startsWith('Bearer ')) return response('Authentication is required.', 401)
  const token = authorization.slice(7).trim()
  if (!token || token.length > 4_096) return response('Authentication is required.', 401)

  let bounds: { south: number; west: number; north: number; east: number }
  try {
    const search = new URL(request.url).searchParams
    bounds = {
      south: coordinate(search, 'south', -90, 90),
      west: coordinate(search, 'west', -180, 180),
      north: coordinate(search, 'north', -90, 90),
      east: coordinate(search, 'east', -180, 180),
    }
    if (bounds.south >= bounds.north || bounds.west >= bounds.east || (bounds.north - bounds.south) * (bounds.east - bounds.west) > 4) {
      return response('The requested map area is invalid or too large.', 400)
    }
  } catch (caught) {
    return response(caught instanceof Error ? caught.message : 'Invalid map bounds.', 400)
  }

  const admin = createAdminClient()
  const { data: authData, error: authError } = await admin.auth.getUser(token)
  if (authError || !authData.user) return response('Session is invalid or expired.', 401)
  if (!await hasActiveDriverProfile(admin, authData.user.id)) return response('Driver mobile access is not active.', 403)
  const { data: driver, error: driverError } = await admin.from('drivers')
    .select('id,status,onboarding_status,customers(status)')
    .eq('auth_user_id', authData.user.id)
    .maybeSingle()
  const customer = Array.isArray(driver?.customers) ? driver.customers[0] : driver?.customers
  if (driverError) return response('Driver account could not be loaded.', 500)
  if (!driver || driver.status !== 'active' || driver.onboarding_status !== 'active' || customer?.status !== 'active') {
    return response('Driver mobile access is not active.', 403)
  }

  const { data, error } = await admin.from('fuel_locations')
    .select('id,provider,provider_location_id,city,state,latitude,longitude,fuel_location_prices(pump_price_per_gallon,provider_price_per_gallon,effective_date)')
    .eq('location_status', 'active')
    .eq('google_verification_status', 'verified')
    .eq('missing_from_latest_import', false)
    .gte('latitude', bounds.south)
    .lte('latitude', bounds.north)
    .gte('longitude', bounds.west)
    .lte('longitude', bounds.east)
    .order('effective_date', { referencedTable: 'fuel_location_prices', ascending: false })
    .limit(1, { referencedTable: 'fuel_location_prices' })
    .limit(500)
  if (error) {
    console.error('Mobile station lookup failed.', { code: error.code })
    return response('Station prices could not be loaded.', 500)
  }

  const stations = (data ?? []).flatMap((location: any) => {
    const price = location.fuel_location_prices?.[0]
    if (!price) return []
    const pumpPrice = Number(price.pump_price_per_gallon)
    const beshPrice = Number(price.provider_price_per_gallon)
    return [{
      id: location.id,
      provider: location.provider,
      providerLocationId: location.provider_location_id,
      name: null,
      address: `${location.city}, ${location.state}`,
      latitude: Number(location.latitude),
      longitude: Number(location.longitude),
      diesel: {
        pumpPrice,
        beshPrice,
        savings: Math.round((pumpPrice - beshPrice) * 1_000) / 1_000,
        effectiveDate: price.effective_date,
      },
    }]
  })
  return NextResponse.json({ ok: true, stations }, {
    headers: { 'Cache-Control': 'no-store' },
  })
}

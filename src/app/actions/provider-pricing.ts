'use server'

import { createHash } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { createClient, requireRoles } from '@/lib/supabase/server'
import { inspectProviderWorkbook, lovesPriceMapping, parseProviderWorkbook } from '@/lib/provider-pricing/workbook'
import { priceProviders, providerMappingFields, type PriceProvider, type ProviderPriceMapping, type ProviderWorkbookInspection } from '@/lib/provider-pricing/types'

const MAX_FILE_BYTES = 10 * 1024 * 1024
const PRICING_ROLES = ['owner', 'admin', 'general_manager'] as const

export type ProviderPricePreview = {
  ok: boolean
  message: string
  fileHash?: string
  provider?: PriceProvider
  mappingId?: string | null
  effectiveDate?: string
  totalRows?: number
  validRows?: number
  rejectedRows?: number
  newLocations?: number
  existingLocations?: number
    reviewLocations?: number
  errors?: Array<{ row: number; message: string }>
  sample?: Array<{
    sourceRowNumber: number
    providerLocationId: string
    city: string
    state: string
    pumpPrice: number
    providerPrice: number
  }>
}

export type ProviderWorkbookInspectionResult = {
  ok: boolean
  message: string
  fileHash?: string
  inspection?: ProviderWorkbookInspection
}

export type ProviderPriceImportResult = {
  ok: boolean
  message: string
  importedRows?: number
  rejectedRows?: number
  newLocations?: number
  reviewLocations?: number
}

export type ProviderPricingDashboard = {
  imports: Array<{
    id: string
    provider: PriceProvider
    original_filename: string
    effective_date: string
    status: string
    received_rows: number
    imported_rows: number
    rejected_rows: number
    new_locations: number
    review_locations: number
    created_at: string
  }>
  locations: Array<{
    id: string
    provider: PriceProvider
    provider_location_id: string
    city: string
    state: string
    location_status: string
    customer_price_per_gallon: number | null
    missing_from_latest_import: boolean
    latest_pump_price: number | null
    latest_besh_price: number | null
    latest_effective_date: string | null
    savings_per_gallon: number | null
    google_verification_status: string
  }>
  verificationCounts: Record<string, number>
  error: string | null
}

function providerOf(value: FormDataEntryValue | null): PriceProvider | null {
  const provider = String(value ?? '') as PriceProvider
  return priceProviders.includes(provider) ? provider : null
}

async function uploadedFile(formData: FormData) {
  const file = formData.get('file')
  if (!(file instanceof File) || file.size === 0) throw new Error('Choose an Excel workbook to upload.')
  if (!file.name.toLowerCase().endsWith('.xlsx')) throw new Error('Upload an .xlsx Excel workbook.')
  if (file.size > MAX_FILE_BYTES) throw new Error('The workbook must be 10 MB or smaller.')
  const bytes = await file.arrayBuffer()
  return { file, bytes, hash: createHash('sha256').update(new Uint8Array(bytes)).digest('hex') }
}

async function activeMapping(db: any, provider: PriceProvider) {
  const { data, error } = await db
    .from('provider_price_file_mappings')
    .select('id, worksheet_name, column_mapping')
    .eq('provider', provider)
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) {
    console.error('activeMapping:', error)
    if (error.code === '42P01' || error.code === 'PGRST205') {
      throw new Error('Apply the provider station pricing migration before previewing workbooks.')
    }
    throw new Error(`The provider mapping could not be loaded: ${error.message}`)
  }
  const mapping: ProviderPriceMapping = data
    ? { worksheet: data.worksheet_name, columns: data.column_mapping }
    : lovesPriceMapping
  return { id: data?.id ?? null, mapping }
}

function mappingFromFormData(formData: FormData): ProviderPriceMapping {
  let value: unknown
  try {
    value = JSON.parse(String(formData.get('mapping') ?? ''))
  } catch {
    throw new Error('The column mapping is invalid. Map the workbook columns again.')
  }
  if (!value || typeof value !== 'object') throw new Error('The column mapping is invalid.')
  const candidate = value as { worksheet?: unknown; columns?: Record<string, unknown> }
  if (typeof candidate.worksheet !== 'string' || !candidate.worksheet.trim() || !candidate.columns) {
    throw new Error('Choose a worksheet and map its columns.')
  }
  const columns: Record<string, string | undefined> = {}
  for (const field of providerMappingFields) {
    const header = candidate.columns[field]
    if (header != null && typeof header !== 'string') throw new Error('The column mapping is invalid.')
    columns[field] = typeof header === 'string' && header.trim() ? header.trim() : undefined
  }
  for (const required of ['providerLocationId', 'city', 'state', 'latitude', 'longitude', 'pumpPrice', 'providerPrice', 'effectiveDate'] as const) {
    if (!columns[required]) throw new Error(`Map the required “${required}” field before previewing.`)
  }
  const requiredValues = ['providerLocationId', 'city', 'state', 'latitude', 'longitude', 'pumpPrice', 'providerPrice', 'effectiveDate']
    .map((field) => columns[field])
  if (new Set(requiredValues).size !== requiredValues.length) throw new Error('Each required field must use a different workbook column.')
  return { worksheet: candidate.worksheet.trim(), columns: columns as ProviderPriceMapping['columns'] }
}

async function saveActiveMapping(db: any, provider: PriceProvider, mapping: ProviderPriceMapping) {
  const { data: current, error: loadError } = await db.from('provider_price_file_mappings')
    .select('id').eq('provider', provider).eq('is_active', true).order('updated_at', { ascending: false }).limit(1).maybeSingle()
  if (loadError) throw new Error(`The provider mapping could not be loaded: ${loadError.message}`)
  if (current) {
    const { data, error } = await db.from('provider_price_file_mappings').update({
      worksheet_name: mapping.worksheet,
      column_mapping: mapping.columns,
      updated_at: new Date().toISOString(),
    }).eq('id', current.id).select('id').single()
    if (error) throw new Error(`The provider mapping could not be saved: ${error.message}`)
    return data.id as string
  }
  const { data, error } = await db.from('provider_price_file_mappings').insert({
    provider,
    name: `${provider} configurable mapping`,
    worksheet_name: mapping.worksheet,
    column_mapping: mapping.columns,
    is_active: true,
  }).select('id').single()
  if (error) throw new Error(`The provider mapping could not be saved: ${error.message}`)
  return data.id as string
}

export async function inspectProviderPriceWorkbook(formData: FormData): Promise<ProviderWorkbookInspectionResult> {
  const { error } = await requireRoles(PRICING_ROLES)
  if (error) return { ok: false, message: 'You do not have permission to import provider pricing.' }
  const provider = providerOf(formData.get('provider'))
  if (!provider) return { ok: false, message: 'Choose a supported provider.' }
  try {
    const { file, bytes, hash } = await uploadedFile(formData)
    const db = await createClient() as any
    const { mapping } = await activeMapping(db, provider)
    const inspection = await inspectProviderWorkbook(bytes, mapping)
    return { ok: true, message: `${file.name} is ready to map.`, fileHash: hash, inspection }
  } catch (caught) {
    console.error('inspectProviderPriceWorkbook:', caught)
    return { ok: false, message: caught instanceof Error ? caught.message : 'The workbook could not be read.' }
  }
}

export async function previewProviderPriceWorkbook(formData: FormData): Promise<ProviderPricePreview> {
  const { error } = await requireRoles(PRICING_ROLES)
  if (error) return { ok: false, message: 'You do not have permission to import provider pricing.' }
  const provider = providerOf(formData.get('provider'))
  if (!provider) return { ok: false, message: 'Choose a supported provider.' }

  try {
    const { file, bytes, hash } = await uploadedFile(formData)
    const db = await createClient() as any
    const mapping = mappingFromFormData(formData)
    const parsed = await parseProviderWorkbook(bytes, mapping)
    if (parsed.effectiveDates.length !== 1) {
      return { ok: false, message: 'A daily workbook must contain exactly one effective date.' }
    }
    const { data: duplicate, error: duplicateError } = await db
      .from('provider_price_imports')
      .select('id')
      .eq('provider', provider)
      .eq('file_sha256', hash)
      .maybeSingle()
    if (duplicateError) {
      console.error('previewProviderPriceWorkbook duplicate check:', duplicateError)
      if (duplicateError.code === '42P01' || duplicateError.code === 'PGRST205') {
        throw new Error('Apply the provider station pricing migration before previewing workbooks.')
      }
      throw new Error('Previous imports could not be checked.')
    }
    if (duplicate) return { ok: false, message: 'This exact workbook has already been imported.' }

    const existing = new Set<string>()
    for (let start = 0; start < parsed.rows.length; start += 150) {
      const identifiers = parsed.rows.slice(start, start + 150).map((row) => row.providerLocationId)
      const { data, error: locationsError } = await db
        .from('fuel_locations')
        .select('provider_location_id')
        .eq('provider', provider)
        .in('provider_location_id', identifiers)
      if (locationsError) throw new Error('Existing locations could not be matched.')
      for (const location of data ?? []) existing.add(location.provider_location_id)
    }

    const newLocations = parsed.rows.filter((row) => !existing.has(row.providerLocationId)).length

    return {
      ok: true,
      message: `${file.name} is ready for review.`,
      fileHash: hash,
      provider,
      mappingId: null,
      effectiveDate: parsed.effectiveDates[0],
      totalRows: parsed.rows.length + parsed.errors.length,
      validRows: parsed.rows.length,
      rejectedRows: parsed.errors.length,
      newLocations,
      existingLocations: parsed.rows.length - newLocations,
      reviewLocations: 0,
      errors: parsed.errors.slice(0, 50),
      sample: parsed.rows.slice(0, 12).map(({ sourceRowNumber, providerLocationId, city, state, pumpPrice, providerPrice }) => ({
        sourceRowNumber, providerLocationId, city, state, pumpPrice, providerPrice,
      })),
    }
  } catch (caught) {
    console.error('previewProviderPriceWorkbook:', caught)
    return { ok: false, message: caught instanceof Error ? caught.message : 'The workbook could not be read.' }
  }
}

export async function importProviderPriceWorkbook(formData: FormData): Promise<ProviderPriceImportResult> {
  const { error } = await requireRoles(PRICING_ROLES)
  if (error) return { ok: false, message: 'You do not have permission to import provider pricing.' }
  const provider = providerOf(formData.get('provider'))
  if (!provider) return { ok: false, message: 'Choose a supported provider.' }

  try {
    const { file, bytes, hash } = await uploadedFile(formData)
    const expectedHash = String(formData.get('expectedHash') ?? '')
    if (!expectedHash || expectedHash !== hash) throw new Error('The selected workbook changed after preview. Preview it again.')
    const db = await createClient() as any
    const mapping = mappingFromFormData(formData)
    const parsed = await parseProviderWorkbook(bytes, mapping)
    if (parsed.effectiveDates.length !== 1) throw new Error('A daily workbook must contain exactly one effective date.')
    if (parsed.errors.length && formData.get('acceptPartial') !== 'true') {
      throw new Error('This workbook has rejected rows. Confirm that you want to import only the valid rows.')
    }

    const mappingId = await saveActiveMapping(db, provider, mapping)
    const { data, error: importError } = await db.rpc('import_provider_station_prices', {
      p_provider: provider,
      p_mapping_id: mappingId,
      p_original_filename: file.name,
      p_file_sha256: hash,
      p_rows: parsed.rows,
      p_rejected_rows: parsed.errors,
    })
    if (importError) {
      if (importError.code === '23505') throw new Error('This workbook has already been imported.')
      throw new Error(importError.message || 'The provider prices could not be imported.')
    }

    revalidatePath('/crm/savings-pricing')
    return {
      ok: true,
      message: `Imported ${data.importedRows.toLocaleString()} diesel prices.`,
      importedRows: data.importedRows,
      rejectedRows: data.rejectedRows,
      newLocations: data.newLocations,
      reviewLocations: data.reviewLocations,
    }
  } catch (caught) {
    console.error('importProviderPriceWorkbook:', caught)
    return { ok: false, message: caught instanceof Error ? caught.message : 'The workbook could not be imported.' }
  }
}

export async function getProviderPricingDashboard(): Promise<ProviderPricingDashboard> {
  const { error } = await requireRoles(PRICING_ROLES)
  if (error) return { imports: [], locations: [], verificationCounts: {}, error: 'You do not have permission to view provider pricing.' }
  const db = await createClient() as any
  const [importsResult, locationsResult] = await Promise.all([
    db.from('provider_price_imports').select('*').order('created_at', { ascending: false }).limit(20),
    db.from('fuel_locations')
      .select('id, provider, provider_location_id, city, state, location_status, customer_price_per_gallon, missing_from_latest_import, google_verification_status, fuel_location_prices(pump_price_per_gallon, provider_price_per_gallon, effective_date)')
      .order('provider')
      .order('state')
      .order('city')
      .order('effective_date', { referencedTable: 'fuel_location_prices', ascending: false })
      .limit(1, { referencedTable: 'fuel_location_prices' })
      .limit(5000),
  ])
  if (importsResult.error || locationsResult.error) {
    const missingTable = importsResult.error?.code === '42P01' || locationsResult.error?.code === '42P01'
    return { imports: [], locations: [], verificationCounts: {}, error: missingTable ? 'Apply the provider-pricing database migration to enable imports.' : 'Provider pricing could not be loaded.' }
  }
  const locations = (locationsResult.data ?? []).map((location: any) => {
    const prices = [...(location.fuel_location_prices ?? [])].sort((a, b) => b.effective_date.localeCompare(a.effective_date))
    const latest = prices[0]
    const pump = latest ? Number(latest.pump_price_per_gallon) : null
    const beshPrice = latest ? Number(latest.provider_price_per_gallon) : null
    return {
      ...location,
      customer_price_per_gallon: beshPrice,
      latest_pump_price: pump,
      latest_besh_price: beshPrice,
      latest_effective_date: latest?.effective_date ?? null,
      savings_per_gallon: pump == null || beshPrice == null ? null : Math.round((pump - beshPrice) * 1000) / 1000,
    }
  })
  const verificationCounts = locations.reduce((counts: Record<string, number>, location: any) => {
    const status = location.google_verification_status ?? 'unverified'
    counts[status] = (counts[status] ?? 0) + 1
    return counts
  }, {})
  return { imports: importsResult.data ?? [], locations, verificationCounts, error: null }
}

type GooglePlace = {
  id?: string
  displayName?: { text?: string }
  location?: { latitude?: number; longitude?: number }
}

function distanceMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const radians = (degrees: number) => degrees * Math.PI / 180
  const dLat = radians(b.latitude - a.latitude)
  const dLon = radians(b.longitude - a.longitude)
  const lat1 = radians(a.latitude)
  const lat2 = radians(b.latitude)
  const value = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value))
}

function placeMatchesProvider(provider: PriceProvider, name: string) {
  if (provider === 'loves') return /love'?s/i.test(name)
  if (provider === 'pilot') return /\bpilot\b/i.test(name)
  return /flying\s*j/i.test(name)
}

export async function verifyProviderLocationsWithGoogle(input?: { provider?: PriceProvider; locationId?: string }) {
  const { error } = await requireRoles(PRICING_ROLES)
  if (error) return { ok: false, message: 'You do not have permission to verify locations.', verified: 0, reviewed: 0, failed: 0 }
  const apiKey = process.env.GOOGLE_MAPS_API_KEY
  if (!apiKey) return { ok: false, message: 'Set GOOGLE_MAPS_API_KEY on the CRM server before verifying locations.', verified: 0, reviewed: 0, failed: 0 }
  if (input?.locationId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.locationId)) {
    return { ok: false, message: 'The selected location is invalid.', verified: 0, reviewed: 0, failed: 0 }
  }
  const db = await createClient() as any
  let query = db.from('fuel_locations')
    .select('id,provider,provider_location_id,city,state,latitude,longitude')
    .eq('missing_from_latest_import', false)
    .order('updated_at', { ascending: true })
  if (input?.locationId) query = query.eq('id', input.locationId).limit(1)
  else query = query.in('google_verification_status', ['unverified', 'pending', 'error']).limit(20)
  if (input?.provider) query = query.eq('provider', input.provider)
  const { data: locations, error: locationsError } = await query
  if (locationsError) return { ok: false, message: `Locations could not be loaded: ${locationsError.message}`, verified: 0, reviewed: 0, failed: 0 }
  if (!locations?.length) return { ok: false, message: 'The selected location was not found or is missing from the latest provider file.', verified: 0, reviewed: 0, failed: 0 }

  let verified = 0
  let failed = 0
  let lastError = ''
  for (const location of locations ?? []) {
    try {
      const response = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'places.id,places.displayName,places.location',
        },
        body: JSON.stringify({
          includedTypes: ['gas_station'],
          maxResultCount: 10,
          rankPreference: 'DISTANCE',
          locationRestriction: { circle: { center: { latitude: Number(location.latitude), longitude: Number(location.longitude) }, radius: 1_000 } },
        }),
      })
      if (!response.ok) throw new Error(`Google Places returned ${response.status}`)
      const payload = await response.json() as { places?: GooglePlace[] }
      const origin = { latitude: Number(location.latitude), longitude: Number(location.longitude) }
      const matched = (payload.places ?? []).map((place) => ({
        place,
        distance: place.location?.latitude != null && place.location.longitude != null
          ? distanceMeters(origin, { latitude: place.location.latitude, longitude: place.location.longitude })
          : Number.POSITIVE_INFINITY,
      })).find(({ place, distance }) => distance <= 750 && placeMatchesProvider(location.provider, place.displayName?.text ?? ''))
      const status = matched ? 'verified' : 'mismatch'
      const { error: updateError } = await db.from('fuel_locations').update({
        google_verification_status: status,
        google_place_id: matched?.place.id ?? null,
        google_verified_at: new Date().toISOString(),
        google_verification_error: matched ? null : 'No matching provider gas station was found within 750 meters.',
        updated_at: new Date().toISOString(),
      }).eq('id', location.id)
      if (updateError) throw new Error(updateError.message)
      if (matched) verified += 1
    } catch (caught) {
      failed += 1
      lastError = caught instanceof Error ? caught.message.slice(0, 500) : 'Google verification failed.'
      await db.from('fuel_locations').update({
        google_verification_status: 'error',
        google_verification_error: lastError,
        google_verified_at: new Date().toISOString(),
      }).eq('id', location.id)
    }
  }
  revalidatePath('/crm/savings-pricing')
  return {
    ok: failed === 0,
    message: input?.locationId
      ? verified
        ? `${locations[0].provider_location_id} in ${locations[0].city}, ${locations[0].state} matched Google Maps.`
        : lastError || `${locations[0].provider_location_id} did not match Google Maps.`
      : `Reviewed ${locations.length} locations; ${verified} matched Google Maps${failed ? ` and ${failed} failed` : ''}.`,
    verified,
    reviewed: locations.length,
    failed,
  }
}

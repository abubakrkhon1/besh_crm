import { NextResponse } from 'next/server'
import { getBusinessReportData } from '@/lib/reports/business-report-data'
import { createBusinessOverviewPdf } from '@/lib/reports/business-pdf'
import { requireRoles } from '@/lib/supabase/server'

const REPORT_ROLES = ['owner', 'admin', 'general_manager'] as const

export async function GET() {
  const { error } = await requireRoles(REPORT_ROLES)
  if (error) return NextResponse.json({ error }, { status: error === 'Unauthorized' ? 401 : 403 })
  const data = await getBusinessReportData()
  if (!data) return NextResponse.json({ error: 'Business report data is unavailable.' }, { status: 503 })
  const pdf = createBusinessOverviewPdf(data)
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="besh-business-overview-${data.generatedAt.slice(0, 10)}.pdf"`,
      'Cache-Control': 'private, no-store, max-age=0',
    },
  })
}

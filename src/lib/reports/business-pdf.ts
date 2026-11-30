export type BusinessReportData = {
  generatedAt: string
  periodStart: string
  periodEnd: string
  activeCustomers: number
  activeCards: number
  gallonsSold: number
  spending: number
  savings: number
  leads: { total: number; new: number; active: number; successful: number; lost: number }
  applications: { total: number; pending: number; underReview: number; needsDocuments: number; approved: number; denied: number }
  topLocations: Array<{ name: string; gallons: number; spending: number }>
  spendByState: Array<{ state: string; amount: number }>
}

type Page = { commands: string[] }
const W = 612
const H = 792

export function createBusinessOverviewPdf(data: BusinessReportData) {
  const pages: Page[] = [{ commands: [] }, { commands: [] }]
  executivePage(pages[0], data)
  detailPage(pages[1], data)
  return buildPdf(pages)
}

function executivePage(page: Page, data: BusinessReportData) {
  header(page, 'Business Overview', data)
  text(page, 42, 92, 'Executive summary', 17, true, '#172033')
  text(page, 42, 114, `Current-month activity and current operational pipelines as of ${dateTime(data.generatedAt)}.`, 9, false, '#667085')

  const metrics = [
    ['Active customers', integer(data.activeCustomers)], ['Active cards', integer(data.activeCards)],
    ['Monthly spend', money(data.spending)], ['Monthly savings', money(data.savings)],
    ['Gallons sold', decimal(data.gallonsSold)], ['Total leads', integer(data.leads.total)],
  ]
  metrics.forEach(([label, value], index) => metric(page, 42 + (index % 3) * 176, 139 + Math.floor(index / 3) * 86, label, value))

  sectionTitle(page, 42, 330, 'Operational pipelines')
  pipeline(page, 42, 360, 'Lead pipeline', data.leads.total, [
    ['New', data.leads.new, '#2563EB'], ['Active', data.leads.active, '#F97316'],
    ['Successful', data.leads.successful, '#14B8A6'], ['Lost', data.leads.lost, '#DC2626'],
  ])
  pipeline(page, 318, 360, 'Application pipeline', data.applications.total, [
    ['Pending', data.applications.pending, '#F97316'], ['Under review', data.applications.underReview, '#2563EB'],
    ['Needs documents', data.applications.needsDocuments, '#8B5CF6'], ['Approved', data.applications.approved, '#14B8A6'],
    ['Denied', data.applications.denied, '#DC2626'],
  ])

  sectionTitle(page, 42, 590, 'Top fuel locations')
  const top = data.topLocations.slice(0, 4)
  if (!top.length) text(page, 42, 620, 'No fuel activity was recorded in this reporting period.', 10, false, '#667085')
  top.forEach((location, index) => {
    const y = 620 + index * 28
    text(page, 42, y, `${index + 1}`, 9, true, '#2563EB')
    text(page, 64, y, truncate(location.name, 42), 9, true, '#172033')
    text(page, 405, y, `${decimal(location.gallons)} gal`, 9, false, '#667085')
    text(page, 525, y, money(location.spending), 9, true, '#172033', 'right')
    line(page, 42, y + 15, 570, y + 15, '#E6EAF0')
  })
  footer(page, 1, data)
}

function detailPage(page: Page, data: BusinessReportData) {
  header(page, 'Business Overview', data)
  sectionTitle(page, 42, 94, 'Spend by state')
  text(page, 42, 116, 'Current-month posted fuel transaction spend.', 9, false, '#667085')
  rect(page, 42, 140, 528, 28, '#F2F4F7')
  text(page, 54, 157, 'State', 9, true, '#344054')
  text(page, 420, 157, 'Share', 9, true, '#344054')
  text(page, 558, 157, 'Spend', 9, true, '#344054', 'right')
  const states = data.spendByState.slice(0, 12)
  states.forEach((state, index) => {
    const y = 188 + index * 30
    const share = data.spending ? state.amount / data.spending : 0
    text(page, 54, y, state.state || 'Other', 9, true, '#172033')
    rect(page, 180, y - 9, 220, 7, '#E6EAF0')
    rect(page, 180, y - 9, Math.max(0, 220 * share), 7, '#2563EB')
    text(page, 420, y, `${Math.round(share * 100)}%`, 9, false, '#667085')
    text(page, 558, y, money(state.amount), 9, true, '#172033', 'right')
    line(page, 42, y + 12, 570, y + 12, '#E6EAF0')
  })
  if (!states.length) text(page, 54, 190, 'No state-level spend is available for this period.', 10, false, '#667085')

  const notesY = Math.max(580, 198 + states.length * 30)
  sectionTitle(page, 42, notesY, 'Report scope')
  const notes = [
    'Financial activity includes posted WEX / EFS transactions during the current calendar month.',
    'Customer and fuel-card totals represent currently active CRM records.',
    'Lead and application pipelines represent all current CRM records and are not date-filtered.',
    'Amounts are based on the latest synchronized provider and CRM data available when generated.',
  ]
  notes.forEach((note, index) => text(page, 54, notesY + 28 + index * 22, `- ${note}`, 9, false, '#475467'))
  footer(page, 2, data)
}

function header(page: Page, title: string, data: BusinessReportData) {
  rect(page, 0, 0, W, 68, '#172033')
  rect(page, 42, 19, 30, 30, '#2563EB')
  text(page, 50, 39, 'B', 16, true, '#FFFFFF')
  text(page, 84, 31, 'BESH CRM', 14, true, '#FFFFFF')
  text(page, 84, 47, 'Fuel Operations', 8, false, '#C7D0E0')
  text(page, 570, 31, title, 11, true, '#FFFFFF', 'right')
  text(page, 570, 47, `${shortDate(data.periodStart)} - ${shortDate(new Date(Date.parse(data.periodEnd) - 1).toISOString())}`, 8, false, '#C7D0E0', 'right')
}

function metric(page: Page, x: number, y: number, label: string, value: string) {
  rect(page, x, y, 160, 70, '#FFFFFF', '#DDE3EA')
  text(page, x + 12, y + 22, label, 8, false, '#667085')
  text(page, x + 12, y + 48, value, 17, true, '#172033')
}

function pipeline(page: Page, x: number, y: number, title: string, total: number, rows: Array<[string, number, string]>) {
  text(page, x, y, title, 11, true, '#172033')
  text(page, x + 244, y, integer(total), 11, true, '#172033', 'right')
  rows.forEach(([label, value, color], index) => {
    const rowY = y + 30 + index * 31
    const share = total ? value / total : 0
    text(page, x, rowY, label, 8, false, '#475467')
    text(page, x + 244, rowY, `${integer(value)} (${Math.round(share * 100)}%)`, 8, true, '#344054', 'right')
    rect(page, x, rowY + 8, 244, 6, '#E6EAF0')
    rect(page, x, rowY + 8, 244 * share, 6, color)
  })
}

function sectionTitle(page: Page, x: number, y: number, value: string) { text(page, x, y, value, 14, true, '#172033'); line(page, x, y + 11, 570, y + 11, '#DDE3EA') }
function footer(page: Page, number: number, data: BusinessReportData) { line(page, 42, 754, 570, 754, '#DDE3EA'); text(page, 42, 772, `Generated ${dateTime(data.generatedAt)}`, 8, false, '#667085'); text(page, 570, 772, `Page ${number} of 2`, 8, false, '#667085', 'right') }

function text(page: Page, x: number, y: number, value: string, size = 10, bold = false, color = '#000000', align: 'left' | 'right' = 'left') {
  const safe = ascii(value)
  const width = safe.length * size * (bold ? 0.55 : 0.5)
  const tx = align === 'right' ? x - width : x
  page.commands.push(`${rgb(color)} rg BT /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${n(tx)} ${n(H - y)} Tm (${escapePdf(safe)}) Tj ET`)
}
function rect(page: Page, x: number, y: number, width: number, height: number, fill: string, stroke?: string) { page.commands.push(`${rgb(fill)} rg${stroke ? ` ${rgb(stroke)} RG 0.7 w` : ''} ${n(x)} ${n(H - y - height)} ${n(width)} ${n(height)} re ${stroke ? 'B' : 'f'}`) }
function line(page: Page, x1: number, y1: number, x2: number, y2: number, color: string) { page.commands.push(`${rgb(color)} RG 0.7 w ${n(x1)} ${n(H - y1)} m ${n(x2)} ${n(H - y2)} l S`) }
function rgb(hex: string) { const value = hex.replace('#', ''); return [0, 2, 4].map((offset) => n(parseInt(value.slice(offset, offset + 2), 16) / 255)).join(' ') }
function n(value: number) { return Number(value.toFixed(3)).toString() }
function ascii(value: string) { return value.normalize('NFKD').replace(/[^\x20-\x7E]/g, '-').replace(/\s+/g, ' ') }
function escapePdf(value: string) { return value.replace(/([\\()])/g, '\\$1') }
function truncate(value: string, length: number) { return value.length > length ? `${value.slice(0, length - 3)}...` : value }
function money(value: number) { return `$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }
function integer(value: number) { return Number(value || 0).toLocaleString('en-US') }
function decimal(value: number) { return Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 1 }) }
function shortDate(value: string) { return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(value)) }
function dateTime(value: string) { return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short', timeZone: 'America/New_York' }).format(new Date(value)) }

function buildPdf(pages: Page[]) {
  const objects: string[] = []
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  const kids = pages.map((_, index) => `${5 + index * 2} 0 R`).join(' ')
  objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'
  pages.forEach((page, index) => {
    const pageId = 5 + index * 2
    const contentId = pageId + 1
    const stream = page.commands.join('\n')
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`
    objects[contentId] = `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`
  })
  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'
  const offsets = [0]
  for (let id = 1; id < objects.length; id++) { offsets[id] = Buffer.byteLength(pdf, 'binary'); pdf += `${id} 0 obj\n${objects[id]}\nendobj\n` }
  const xref = Buffer.byteLength(pdf, 'binary')
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`
  for (let id = 1; id < objects.length; id++) pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(pdf, 'binary')
}

import { redirect } from 'next/navigation'
import { BarChart3, BriefcaseBusiness, CreditCard, Download, FileCheck2, FileText, Fuel, MapPinned, Tags, Users } from 'lucide-react'
import { getBusinessReportData } from '@/lib/reports/business-report-data'
import { getCurrentProfile } from '@/lib/supabase/server'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { LocalDateTime } from '@/components/ui/local-date-time'

export default async function ReportsPage() {
  const profile = await getCurrentProfile()
  if (!profile || !['owner', 'admin', 'general_manager'].includes(profile.role)) redirect('/access-denied')
  const report = await getBusinessReportData()

  return <div className="flex animate-fade-in flex-col gap-4 pb-12">
    <section className="relative overflow-hidden rounded-xl bg-[#172033] px-5 py-5 text-white shadow-sm sm:px-6">
      <div className="absolute -right-16 -top-24 size-64 rounded-full bg-primary/20 blur-3xl" aria-hidden="true" />
      <div className="absolute -bottom-24 left-1/3 size-56 rounded-full bg-chart-2/10 blur-3xl" aria-hidden="true" />
      <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3.5"><span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary text-lg font-bold shadow-md shadow-primary/20">B</span><div className="min-w-0"><p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-300">BESH CRM · Fuel Operations</p><h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">Business Overview</h1><p className="mt-1 text-sm text-slate-300">Executive reporting across fuel activity, customers, cards, leads, and applications.</p></div></div>
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center">
          {report && <div className="rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-sm backdrop-blur-sm"><p className="text-[10px] uppercase tracking-wider text-slate-400">Reporting period</p><p className="mt-0.5 font-medium">{date(report.periodStart)} - {date(new Date(Date.parse(report.periodEnd) - 1).toISOString())}</p></div>}
          <Button render={<a href="/api/reports/business-overview" />} nativeButton={false} size="lg" aria-disabled={!report} className={!report ? 'pointer-events-none bg-white text-slate-900 opacity-50' : 'bg-white text-slate-900 hover:bg-slate-100'}><Download data-icon="inline-start" />Download PDF</Button>
        </div>
      </div>
    </section>

    <Card><CardHeader><CardTitle>Fleet spending and invoices</CardTitle><CardDescription>Review spending by company or unit and issue an invoice for unbilled charges.</CardDescription></CardHeader><CardContent><Button render={<a href="/crm/reports/billing" />} nativeButton={false}>Open fleet billing</Button></CardContent></Card>

    {!report ? <Card><CardContent className="p-10 text-center text-sm text-muted-foreground">Report data is currently unavailable.</CardContent></Card> : <>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Executive metrics">
        <Metric title="Active customers" value={report.activeCustomers.toLocaleString()} detail="Currently active" icon={<Users />} tone="blue" />
        <Metric title="Active cards" value={report.activeCards.toLocaleString()} detail="Currently active" icon={<CreditCard />} tone="violet" />
        <Metric title="Monthly spend" value={money(report.spending)} detail="Posted transactions" icon={<BarChart3 />} tone="orange" />
        <Metric title="Monthly savings" value={money(report.savings)} detail="Current month" icon={<Tags />} tone="green" />
        <Metric title="Gallons sold" value={report.gallonsSold.toLocaleString(undefined, { maximumFractionDigits: 1 })} detail="Current month" icon={<Fuel />} tone="teal" />
      </section>

      <section className="grid min-w-0 gap-4 xl:grid-cols-2">
        <PipelineCard title="Lead pipeline" description="Current status across all leads." icon={<BriefcaseBusiness />} total={report.leads.total} rows={[{ label: 'New', value: report.leads.new, color: 'bg-chart-1' }, { label: 'Active', value: report.leads.active, color: 'bg-chart-4' }, { label: 'Successful', value: report.leads.successful, color: 'bg-chart-2' }, { label: 'Lost', value: report.leads.lost, color: 'bg-destructive' }]} />
        <PipelineCard title="Application pipeline" description="Current underwriting and decision status." icon={<FileCheck2 />} total={report.applications.total} rows={[{ label: 'Pending', value: report.applications.pending, color: 'bg-chart-4' }, { label: 'Under review', value: report.applications.underReview, color: 'bg-chart-1' }, { label: 'Needs documents', value: report.applications.needsDocuments, color: 'bg-chart-3' }, { label: 'Approved', value: report.applications.approved, color: 'bg-chart-2' }, { label: 'Denied', value: report.applications.denied, color: 'bg-destructive' }]} />
      </section>

      <section className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(20rem,0.85fr)]">
        <Card className="overflow-hidden py-0"><CardHeader className="border-b py-4"><CardTitle className="flex items-center gap-2"><Fuel className="size-4 text-primary" />Top fuel locations</CardTitle><CardDescription>Locations ranked by gallons sold during the current month.</CardDescription></CardHeader><CardContent className="px-0 pb-0">
          {report.topLocations.length ? report.topLocations.slice(0, 5).map((location, index) => <div key={`${location.name}-${index}`} className="grid grid-cols-[2rem_minmax(0,1fr)_auto_auto] items-center gap-3 border-b px-4 py-3.5 last:border-0"><span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">{index + 1}</span><p className="truncate text-sm font-semibold" title={location.name}>{location.name}</p><span className="hidden text-xs tabular-nums text-muted-foreground sm:block">{location.gallons.toLocaleString(undefined, { maximumFractionDigits: 1 })} gal</span><span className="text-sm font-semibold tabular-nums">{money(location.spending)}</span></div>) : <p className="p-10 text-center text-sm text-muted-foreground">No fuel locations in this period.</p>}
        </CardContent></Card>

        <Card><CardHeader><CardTitle className="flex items-center gap-2"><MapPinned className="size-4 text-primary" />Spend by state</CardTitle><CardDescription>Posted transaction spend for the current month.</CardDescription></CardHeader><CardContent className="flex flex-col gap-3">
          {report.spendByState.slice(0, 7).map((state) => { const share = report.spending ? state.amount / report.spending : 0; return <div key={state.state} className="space-y-1.5"><div className="flex items-center justify-between gap-3 text-xs"><span className="font-medium">{state.state || 'Other'}</span><span className="tabular-nums text-muted-foreground">{Math.round(share * 100)}% · <strong className="font-semibold text-foreground">{money(state.amount)}</strong></span></div><div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, share * 100)}%` }} /></div></div> })}
          {!report.spendByState.length && <p className="py-8 text-center text-sm text-muted-foreground">No geographic spend data in this period.</p>}
        </CardContent></Card>
      </section>

      <Card size="sm" className="border-primary/15 bg-primary/[0.025]"><CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-start gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><FileText className="size-4" /></span><div><p className="text-sm font-semibold">PDF report ready</p><p className="text-xs text-muted-foreground">Includes executive metrics, pipeline charts, top locations, spend by state, and report methodology.</p></div></div><p className="shrink-0 text-xs text-muted-foreground">Data refreshed <LocalDateTime value={report.generatedAt} /></p></CardContent></Card>
    </>}
  </div>
}

type MetricTone = 'blue' | 'violet' | 'orange' | 'green' | 'teal'
const metricTone: Record<MetricTone, string> = { blue: 'bg-chart-1/10 text-chart-1', violet: 'bg-chart-3/10 text-chart-3', orange: 'bg-chart-4/10 text-chart-4', green: 'bg-success/10 text-success', teal: 'bg-chart-2/10 text-chart-2' }

function Metric({ title, value, detail, icon, tone }: { title: string; value: string; detail: string; icon: React.ReactNode; tone: MetricTone }) { return <Card size="sm" className="min-w-0 shadow-sm transition-shadow hover:shadow-md"><CardHeader className="grid-cols-[minmax(0,1fr)_auto] px-4"><CardTitle className="truncate text-[13px]">{title}</CardTitle><span className={`flex size-9 items-center justify-center rounded-lg [&_svg]:size-4 ${metricTone[tone]}`}>{icon}</span></CardHeader><CardContent className="px-4"><p className="truncate text-2xl font-bold tracking-tight tabular-nums">{value}</p><p className="mt-1.5 text-xs text-muted-foreground">{detail}</p></CardContent></Card> }

function PipelineCard({ title, description, icon, total, rows }: { title: string; description: string; icon: React.ReactNode; total: number; rows: Array<{ label: string; value: number; color: string }> }) { return <Card><CardHeader className="grid-cols-[minmax(0,1fr)_auto]"><div><CardTitle className="flex items-center gap-2"><span className="text-primary [&_svg]:size-4">{icon}</span>{title}</CardTitle><CardDescription>{description}</CardDescription></div><div className="text-right"><p className="text-2xl font-bold tabular-nums">{total.toLocaleString()}</p><p className="text-[10px] uppercase tracking-wider text-muted-foreground">Total</p></div></CardHeader><CardContent className="flex flex-col gap-3.5">{rows.map((row) => { const share = total ? row.value / total : 0; return <div key={row.label} className="space-y-1.5"><div className="flex items-center justify-between text-xs"><span className="font-medium">{row.label}</span><span className="tabular-nums text-muted-foreground">{row.value.toLocaleString()} ({Math.round(share * 100)}%)</span></div><div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${row.color}`} style={{ width: `${Math.min(100, share * 100)}%` }} /></div></div>})}</CardContent></Card> }

function money(value: number) { return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value) }
function date(value: string) { return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(value)) }

'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, LoaderCircle, Play, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { updateApplicationStatus } from '@/app/actions/applications'
import { RequestDocumentsDialog } from '@/components/crm/RequestDocumentsDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import type { ApplicationStatus } from '@/types/database.types'

const workflowCopy: Record<ApplicationStatus, { label: string; description: string }> = {
  pending: { label: 'Pending', description: 'This application is waiting for a reviewer to begin.' },
  under_review: { label: 'Under Review', description: 'The application is being evaluated and is ready for a decision or document request.' },
  needs_documents: { label: 'Needs Documents', description: 'The applicant must provide the requested documents before review can continue.' },
  approved: { label: 'Approved', description: 'The application was approved and is ready for customer onboarding.' },
  denied: { label: 'Denied', description: 'The application was denied. This final decision is recorded in the application history.' },
}

export function ApplicationWorkflowPanel({ applicationId, status, onStatusChange, showActions = true }: {
  applicationId: string
  status: ApplicationStatus
  onStatusChange?: (status: ApplicationStatus) => void
  showActions?: boolean
}) {
  const completed = status === 'approved' || status === 'denied'
  const copy = workflowCopy[status]

  return (
    <Card className="border-primary/20 bg-primary/[0.025]">
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle>Application workflow</CardTitle>
          <Badge variant={completed ? status === 'approved' ? 'default' : 'destructive' : 'secondary'}>{copy.label}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">{copy.description}</p>
      </CardHeader>
      {showActions && <CardContent className="space-y-3">
        <ApplicationWorkflowActions applicationId={applicationId} status={status} onStatusChange={onStatusChange} />
        {!completed && status !== 'under_review' && <p className="text-xs text-muted-foreground">Approval and denial become available after review starts.</p>}
      </CardContent>}
    </Card>
  )
}

export function ApplicationWorkflowActions({ applicationId, status, onStatusChange, className = '' }: {
  applicationId: string
  status: ApplicationStatus
  onStatusChange?: (status: ApplicationStatus) => void
  className?: string
}) {
  const router = useRouter()
  const [denialReason, setDenialReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const completed = status === 'approved' || status === 'denied'

  const changeStatus = (nextStatus: ApplicationStatus, reason?: string) => {
    setError(null)
    startTransition(async () => {
      const result = await updateApplicationStatus(applicationId, nextStatus, reason)
      if (!result.success) {
        setError(result.error ?? 'Unable to update the application status.')
        return
      }
      onStatusChange?.(nextStatus)
      if (result.warning) toast.warning(result.warning)
      else toast.success(nextStatus === 'under_review' ? 'Application moved to Under Review.' : nextStatus === 'approved' ? 'Application approved and applicant notified.' : 'Application denied and applicant notified.')
      setDenialReason('')
      router.refresh()
    })
  }

  if (completed) return null

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2 [&_[data-slot=button]]:h-10 [&_[data-slot=button]]:shrink-0">
            {(status === 'pending' || status === 'needs_documents') && (
              <Button type="button" onClick={() => changeStatus('under_review')} disabled={pending}>
                {pending ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <Play data-icon="inline-start" />}
                {status === 'pending' ? 'Start review' : 'Resume review'}
              </Button>
            )}
            <RequestDocumentsDialog applicationId={applicationId} disabled={pending} onCompleted={() => onStatusChange?.('needs_documents')} />
            {status === 'under_review' && (
              <>
                <AlertDialog>
                  <AlertDialogTrigger render={<Button type="button" disabled={pending} />}> <CheckCircle2 data-icon="inline-start" />Approve</AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader><AlertDialogTitle>Approve application?</AlertDialogTitle><AlertDialogDescription>The applicant will receive an approval email, and the application will become read-only.</AlertDialogDescription></AlertDialogHeader>
                    <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => changeStatus('approved')}>Approve and notify</AlertDialogAction></AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
                <AlertDialog>
                  <AlertDialogTrigger render={<Button type="button" variant="destructive" disabled={pending} />}><XCircle data-icon="inline-start" />Deny</AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader><AlertDialogTitle>Deny application?</AlertDialogTitle><AlertDialogDescription>The reason will be included in the applicant email. This decision cannot currently be reversed.</AlertDialogDescription></AlertDialogHeader>
                    <label className="block text-sm font-medium">Reason for denial<Textarea value={denialReason} onChange={(event) => setDenialReason(event.target.value)} className="mt-2" maxLength={2000} required /></label>
                    <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction disabled={!denialReason.trim()} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => changeStatus('denied', denialReason.trim())}>Deny and notify</AlertDialogAction></AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            )}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </div>
  )
}

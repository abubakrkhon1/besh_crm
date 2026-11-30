'use client'

import type { ComponentProps } from 'react'
import { useFormStatus } from 'react-dom'
import { LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function RequestButton({ children, ...props }: ComponentProps<typeof Button>) {
  const { pending, data } = useFormStatus()
  const submitted = pending && (!props.name || data?.get(props.name) === props.value)
  return <Button {...props} type="submit" disabled={pending || props.disabled}>
    {submitted && <LoaderCircle data-icon="inline-start" className="animate-spin" aria-hidden />}
    {submitted ? 'Saving…' : children}
  </Button>
}

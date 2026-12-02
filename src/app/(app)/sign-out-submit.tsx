"use client"

import { Loader2Icon, LogOutIcon } from "lucide-react"
import { useFormStatus } from "react-dom"

import { Button } from "@/components/ui/button"

export function SignOutSubmit() {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" variant="ghost" size="icon" title="Sign out" aria-label="Sign out" disabled={pending}>
      {pending ? <Loader2Icon className="animate-spin" /> : <LogOutIcon />}
    </Button>
  )
}

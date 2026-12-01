"use client"

import { MailCheckIcon } from "lucide-react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useActionState } from "react"

import { FormError } from "@/components/form-field"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

import { resendConfirmationAction } from "../actions"

export function CheckEmail() {
  const email = useSearchParams().get("email") ?? ""
  const [state, action, pending] = useActionState(resendConfirmationAction, {})

  return (
    <Card>
      <CardHeader>
        <MailCheckIcon className="mb-2 size-8 text-muted-foreground" />
        <CardTitle className="text-xl">Confirm your email</CardTitle>
        <CardDescription>
          We sent a confirmation link to <span className="font-medium text-foreground">{email || "your email"}</span>.
          Open it to activate your account, then log in.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <FormError message={state.error} />
        {state.success && <p className="text-sm text-emerald-700">{state.success}</p>}
        {email && (
          <form action={action}>
            <input type="hidden" name="email" value={email} />
            <Button type="submit" variant="outline" className="h-10 w-full" disabled={pending}>
              {pending ? "Sending…" : "Send the link again"}
            </Button>
          </form>
        )}
        <Button render={<Link href="/login" />} nativeButton={false} variant="ghost" className="h-10 w-full">
          Back to log in
        </Button>
      </CardContent>
    </Card>
  )
}

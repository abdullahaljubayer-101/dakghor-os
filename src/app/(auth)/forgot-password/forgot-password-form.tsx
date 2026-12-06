"use client"

import { MailCheckIcon } from "lucide-react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useActionState } from "react"

import { FormError, FormField } from "@/components/form-field"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

import { forgotPasswordAction } from "../actions"

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState(forgotPasswordAction, {})
  const expired = useSearchParams().get("expired")

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Forgot your password?</CardTitle>
        <CardDescription>Enter your email and we&apos;ll send you a link to set a new one.</CardDescription>
      </CardHeader>
      <CardContent>
        {state.success ? (
          <div className="grid gap-4">
            <div className="flex gap-3 rounded-md bg-emerald-50 px-3 py-3 text-sm text-emerald-800">
              <MailCheckIcon className="mt-0.5 size-4 shrink-0" />
              <p>{state.success} The link works for one hour. Check your spam folder if you don&apos;t see it.</p>
            </div>
            <Link href="/login" className="text-center text-sm font-medium underline-offset-4 hover:underline">
              Back to log in
            </Link>
          </div>
        ) : (
          <form action={action} className="grid gap-4">
            <FormError
              message={
                state.error ??
                (expired
                  ? "That link has expired, was already used, or was opened in a different browser. Ask for a new one below."
                  : undefined)
              }
            />
            <FormField id="email" label="Email" type="email" autoComplete="email" required error={state.fieldErrors?.email} />
            <Button type="submit" size="lg" className="h-10" disabled={pending}>
              {pending ? "Sending…" : "Send reset link"}
            </Button>
            <p className="text-center text-sm text-muted-foreground">
              Remembered it?{" "}
              <Link href="/login" className="font-medium text-foreground underline-offset-4 hover:underline">
                Log in
              </Link>
            </p>
          </form>
        )}
      </CardContent>
    </Card>
  )
}

"use client"

import { useActionState } from "react"

import { FormError, FormField } from "@/components/form-field"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

import { resetPasswordAction } from "../actions"

export function ResetPasswordForm() {
  const [state, action, pending] = useActionState(resetPasswordAction, {})

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Set a new password</CardTitle>
        <CardDescription>Choose a password with at least 8 characters.</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="grid gap-4">
          <FormError message={state.error} />
          <FormField
            id="password"
            label="New password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={72}
            error={state.fieldErrors?.password}
          />
          <FormField
            id="confirmPassword"
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            required
            error={state.fieldErrors?.confirmPassword}
          />
          <Button type="submit" size="lg" className="h-10" disabled={pending}>
            {pending ? "Saving…" : "Save new password"}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

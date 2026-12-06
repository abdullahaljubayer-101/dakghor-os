"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useActionState } from "react"

import { FormError, FormField } from "@/components/form-field"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

import { loginAction } from "../actions"

export function LoginForm() {
  const searchParams = useSearchParams()
  const linkError = searchParams.get("error") ?? undefined
  const notice = searchParams.get("notice")
  const [state, action, pending] = useActionState(loginAction, {})

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Log in</CardTitle>
        <CardDescription>Welcome back. Manage your orders in one place.</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="grid gap-4">
          <FormError message={state.error ?? linkError} />
          {notice && !state.error && (
            <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
              {notice}
            </p>
          )}
          <FormField id="email" label="Email" type="email" autoComplete="email" required error={state.fieldErrors?.email} />
          <FormField
            id="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            required
            error={state.fieldErrors?.password}
          />
          <Link
            href="/forgot-password"
            className="-mt-2 justify-self-end text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Forgot password?
          </Link>
          <Button type="submit" size="lg" className="h-10" disabled={pending}>
            {pending ? "Logging in…" : "Log in"}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            New here?{" "}
            <Link href="/register" className="font-medium text-foreground underline-offset-4 hover:underline">
              Create an account
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  )
}

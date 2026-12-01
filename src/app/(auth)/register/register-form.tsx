"use client"

import { ArrowLeftIcon } from "lucide-react"
import Link from "next/link"
import { useActionState, useState, type FormEvent } from "react"

import { FormError, FormField } from "@/components/form-field"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"

import { registerAction } from "../actions"

const STEPS = [
  { title: "Your company", description: "What's the name of your business?" },
  { title: "About you", description: "The owner of this account." },
  { title: "Set a password", description: "You'll use it with your email to log in." },
] as const

const STEP_FIELDS = [["companyName"], ["ownerName", "email"], ["password", "confirmPassword"]]

export function RegisterForm() {
  const [state, action, pending] = useActionState(registerAction, {})
  const [step, setStep] = useState(0)
  const [values, setValues] = useState({ companyName: "", ownerName: "", email: "", password: "", confirmPassword: "" })

  // If the server rejects a field from an earlier step, jump back to it (once per server response).
  const [seenState, setSeenState] = useState(state)
  if (state !== seenState) {
    setSeenState(state)
    const errs = state.fieldErrors
    const first = errs ? STEP_FIELDS.findIndex((fields) => fields.some((f) => errs[f])) : -1
    if (first >= 0) setStep(first)
  }

  const set = (key: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((v) => ({ ...v, [key]: e.target.value }))

  function next(e: FormEvent<HTMLFormElement>) {
    if (step < STEPS.length - 1) {
      e.preventDefault()
      if (e.currentTarget.reportValidity()) setStep((s) => s + 1)
    }
  }

  const err = state.fieldErrors ?? {}

  return (
    <Card>
      <CardHeader>
        <div className="mb-2 flex gap-1.5" aria-hidden>
          {STEPS.map((_, i) => (
            <span key={i} className={cn("h-1 flex-1 rounded-full bg-muted", i <= step && "bg-foreground")} />
          ))}
        </div>
        <p className="text-xs font-medium text-muted-foreground">
          Step {step + 1} of {STEPS.length}
        </p>
        <CardTitle className="text-xl">{STEPS[step].title}</CardTitle>
        <CardDescription>{STEPS[step].description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} onSubmit={next} className="grid gap-4">
          <FormError message={state.error} />

          {/* Every value is submitted on the last step; earlier steps stay mounted but hidden. */}
          <div className={cn("grid gap-4", step !== 0 && "hidden")}>
            <FormField
              id="companyName"
              label="Company name"
              placeholder="e.g. Lumpy Bumpy"
              autoComplete="organization"
              required
              maxLength={120}
              value={values.companyName}
              onChange={set("companyName")}
              error={err.companyName}
            />
          </div>
          <div className={cn("grid gap-4", step !== 1 && "hidden")}>
            <FormField
              id="ownerName"
              label="Your name"
              autoComplete="name"
              required={step >= 1}
              maxLength={120}
              value={values.ownerName}
              onChange={set("ownerName")}
              error={err.ownerName}
            />
            <FormField
              id="email"
              label="Email"
              type="email"
              autoComplete="email"
              required={step >= 1}
              value={values.email}
              onChange={set("email")}
              error={err.email}
            />
          </div>
          <div className={cn("grid gap-4", step !== 2 && "hidden")}>
            <FormField
              id="password"
              label="Password"
              type="password"
              autoComplete="new-password"
              required={step >= 2}
              minLength={8}
              maxLength={72}
              value={values.password}
              onChange={set("password")}
              error={err.password}
              hint="At least 8 characters."
            />
            <FormField
              id="confirmPassword"
              label="Confirm password"
              type="password"
              autoComplete="new-password"
              required={step >= 2}
              value={values.confirmPassword}
              onChange={set("confirmPassword")}
              error={err.confirmPassword}
            />
          </div>

          <div className="flex gap-2">
            {step > 0 && (
              <Button type="button" variant="outline" size="lg" className="h-10" onClick={() => setStep((s) => s - 1)}>
                <ArrowLeftIcon />
                Back
              </Button>
            )}
            <Button type="submit" size="lg" className="h-10 flex-1" disabled={pending}>
              {step < STEPS.length - 1 ? "Continue" : pending ? "Creating account…" : "Create account"}
            </Button>
          </div>
          <p className="text-center text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link href="/login" className="font-medium text-foreground underline-offset-4 hover:underline">
              Log in
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  )
}

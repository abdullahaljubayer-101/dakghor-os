"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { z } from "zod"

import { createClient } from "@/lib/supabase/server"
import { fieldErrors, passwordSchema, type FormState } from "@/lib/validation"

async function siteOrigin() {
  const h = await headers()
  const host = h.get("x-forwarded-host") ?? h.get("host")
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https")
  return `${proto}://${host}`
}

const registerSchema = z
  .object({
    companyName: z.string().trim().min(1, "Enter your company name.").max(120),
    ownerName: z.string().trim().min(1, "Enter your name.").max(120),
    email: z.email("Enter a valid email address.").trim().toLowerCase(),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  })

export async function registerAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = registerSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) }
  const { companyName, ownerName, email, password } = parsed.data

  const supabase = await createClient()
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { company_name: companyName, owner_name: ownerName },
      emailRedirectTo: `${await siteOrigin()}/auth/confirm?next=/orders`,
    },
  })
  if (error) return { error: error.message }
  // Supabase hides whether an email is already registered: an empty identities list means it is.
  if (data.user && data.user.identities?.length === 0) {
    return { error: "An account with this email already exists. Log in instead." }
  }
  redirect(`/check-email?email=${encodeURIComponent(email)}`)
}

const loginSchema = z.object({
  email: z.email("Enter a valid email address.").trim().toLowerCase(),
  password: z.string().min(1, "Enter your password."),
})

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword(parsed.data)
  if (error) {
    if (error.code === "email_not_confirmed") {
      return { error: "Confirm your email first. Check your inbox for the link we sent." }
    }
    return { error: "Wrong email or password." }
  }
  redirect("/dashboard")
}

export async function resendConfirmationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = z.email().safeParse(formData.get("email"))
  if (!email.success) return { error: "Missing email address." }
  const supabase = await createClient()
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: email.data,
    options: { emailRedirectTo: `${await siteOrigin()}/auth/confirm?next=/orders` },
  })
  return error ? { error: error.message } : { success: "Sent again. Check your inbox (and spam folder)." }
}

export async function signOutAction() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect("/login")
}

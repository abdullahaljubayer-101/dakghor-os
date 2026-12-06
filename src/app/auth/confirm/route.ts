import type { EmailOtpType } from "@supabase/supabase-js"
import { NextResponse, type NextRequest } from "next/server"

import { createClient } from "@/lib/supabase/server"

/** Landing page for email links (sign-up confirmation and email change). */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl
  const tokenHash = searchParams.get("token_hash")
  const type = searchParams.get("type") as EmailOtpType | null
  const code = searchParams.get("code")
  const nextParam = searchParams.get("next") ?? "/dashboard"
  const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/dashboard"

  const toLogin = (message: string, kind: "error" | "notice" = "error") => {
    const url = new URL("/login", origin)
    url.searchParams.set(kind, message)
    return NextResponse.redirect(url)
  }

  // Supabase sends expired or reused links back here with an error description.
  if (searchParams.get("error_description") && next === "/reset-password") {
    return NextResponse.redirect(new URL("/forgot-password?expired=1", origin))
  }
  if (searchParams.get("error_description")) {
    return toLogin("That link is invalid or has expired. Log in, or use \"Send the link again\".")
  }

  const isReset = next === "/reset-password"
  const resetFailed = () => {
    const url = new URL("/forgot-password?expired=1", origin)
    return NextResponse.redirect(url)
  }

  const supabase = await createClient()
  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
    if (error) return toLogin("That link is invalid or has expired. Log in, or use \"Send the link again\".")
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    // A reset link only works in the browser that asked for it (and only once): send them to ask again.
    if (error && isReset) return resetFailed()
    // Supabase already confirmed the email before redirecting here. Signing in automatically only works in the
    // browser that registered, so on another device we just ask for a normal log in.
    if (error) return toLogin("Your email is confirmed. Log in to continue.", "notice")
  } else {
    return toLogin("This link is incomplete.")
  }

  return NextResponse.redirect(new URL(next, origin))
}

import type { Metadata } from "next"

import { ResetPasswordForm } from "./reset-password-form"

export const metadata: Metadata = { title: "Set a new password" }

/** Opened from the reset email: /auth/confirm signs the user in, then sends them here. */
export default function ResetPasswordPage() {
  return <ResetPasswordForm />
}

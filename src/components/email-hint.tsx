"use client"

import { suggestEmail } from "@/lib/email-check"

/** Under an email field: warns about a typing mistake, and corrects it with one click. */
export function EmailHint({ email, onUse }: { email: string; onUse: (email: string) => void }) {
  const meant = suggestEmail(email)
  if (!meant) return null
  return (
    <p role="status" className="text-xs text-amber-700">
      Did you mean{" "}
      <button type="button" className="font-medium underline underline-offset-2" onClick={() => onUse(meant)}>
        {meant}
      </button>
      ?
    </p>
  )
}

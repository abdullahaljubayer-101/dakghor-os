"use client"

import { useSearchParams } from "next/navigation"
import { useEffect } from "react"
import { toast } from "sonner"

const NOTICES: Record<string, string> = {
  "password-changed": "Password changed. You're signed in.",
}

/** Shows a one-time toast for ?notice=... (e.g. after a password reset), then cleans the address. */
export function NoticeToast() {
  const notice = useSearchParams().get("notice")
  useEffect(() => {
    if (!notice || !NOTICES[notice]) return
    toast.success(NOTICES[notice])
    const url = new URL(location.href)
    url.searchParams.delete("notice")
    history.replaceState(null, "", url)
  }, [notice])
  return null
}

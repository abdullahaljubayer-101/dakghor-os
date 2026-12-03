import { Suspense } from "react"

import { requireBusiness } from "@/lib/dal"

import { signOutAction } from "../(auth)/actions"
import { NavLinks, NavLinksView } from "./nav-links"
import { SignOutSubmit } from "./sign-out-submit"

export async function BusinessName() {
  const { business } = await requireBusiness()
  return <span className="block truncate text-xs text-muted-foreground">{business.name}</span>
}

export function AppNav({ className }: { className?: string }) {
  return (
    <Suspense fallback={<NavLinksView className={className} pathname={null} />}>
      <NavLinks className={className} />
    </Suspense>
  )
}

export function SignOutButton() {
  return (
    <form action={signOutAction}>
      <SignOutSubmit />
    </form>
  )
}

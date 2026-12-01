import { LogOutIcon } from "lucide-react"
import { Suspense } from "react"

import { Button } from "@/components/ui/button"
import { requireBusiness } from "@/lib/dal"

import { signOutAction } from "../(auth)/actions"
import { NavLinks, NavLinksView } from "./nav-links"

export async function BusinessName() {
  const { business } = await requireBusiness()
  return <span className="truncate text-sm font-semibold">{business.name}</span>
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
      <Button type="submit" variant="ghost" size="icon" title="Sign out" aria-label="Sign out">
        <LogOutIcon />
      </Button>
    </form>
  )
}

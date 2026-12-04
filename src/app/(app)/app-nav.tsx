import { requireBusiness } from "@/lib/dal"

import { signOutAction } from "../(auth)/actions"
import { SignOutSubmit } from "./sign-out-submit"

/** Logo, app name and the business name. */
export function Brand({ businessName }: { businessName?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-foreground text-sm font-semibold text-background">
        D
      </span>
      <div className="min-w-0 leading-tight">
        <p className="text-sm font-semibold">DakghorOS</p>
        <div className="truncate text-xs text-muted-foreground">{businessName}</div>
      </div>
    </div>
  )
}

export async function BusinessName() {
  const { business } = await requireBusiness()
  return <span className="block truncate">{business.name}</span>
}

/** Who is signed in, with sign out. */
export async function AccountBlock() {
  const { user, business } = await requireBusiness()
  return (
    <div className="flex items-center gap-2.5 rounded-md px-2 py-1.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold uppercase">
        {(business.owner_name || user.email || "?").slice(0, 1)}
      </span>
      <div className="min-w-0 flex-1 leading-tight">
        <p className="truncate text-sm font-medium">{business.owner_name}</p>
        <p className="truncate text-xs text-muted-foreground">{user.email}</p>
      </div>
      <SignOutButton />
    </div>
  )
}

export function SignOutButton() {
  return (
    <form action={signOutAction}>
      <SignOutSubmit />
    </form>
  )
}

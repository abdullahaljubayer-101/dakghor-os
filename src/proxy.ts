import { NextResponse, type NextRequest } from "next/server"

import { updateSession } from "@/lib/supabase/proxy"

const STOP_HOST = (process.env.NEXT_PUBLIC_STOP_LINK_HOST ?? "").trim().toLowerCase()

export async function proxy(request: NextRequest) {
  // The short address in marketing SMS only opens the stop page. Anything else there goes to the shop.
  if (STOP_HOST && request.headers.get("host")?.toLowerCase() === STOP_HOST) {
    const token = /^\/([a-z2-9]{7})\/?$/.exec(request.nextUrl.pathname.toLowerCase())?.[1]
    if (token) return NextResponse.rewrite(new URL(`/stop/${token}`, request.url))
    return NextResponse.redirect(`https://${STOP_HOST.split(".").slice(1).join(".")}`)
  }
  return updateSession(request)
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|webmanifest)$).*)"],
}

import { NextResponse, type NextRequest } from "next/server"

/**
 * Browser errors land here so they show up in the Vercel logs (a white screen in someone's browser
 * otherwise leaves no trace on the server). Only signed-in users reach it: the proxy guards every route.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as Record<string, unknown>
    const pick = (key: string, max: number) => String(body[key] ?? "").slice(0, max)
    console.error(
      "[client-error]",
      JSON.stringify({
        kind: pick("kind", 40),
        message: pick("message", 500),
        stack: pick("stack", 2000),
        digest: pick("digest", 80),
        url: pick("url", 300),
        userAgent: request.headers.get("user-agent")?.slice(0, 200),
      }),
    )
  } catch {}
  return new NextResponse(null, { status: 204 })
}

/** Sends a browser error to /api/client-error (at most a few per page load). */
let sent = 0
export function reportClientError(kind: string, error: unknown, extra?: { digest?: string }) {
  if (typeof window === "undefined" || sent >= 5) return
  sent++
  const err = error instanceof Error ? error : new Error(String(error))
  const body = JSON.stringify({
    kind,
    message: err.message,
    stack: err.stack,
    digest: extra?.digest,
    url: location.href,
  })
  try {
    if (!navigator.sendBeacon?.("/api/client-error", new Blob([body], { type: "application/json" }))) {
      void fetch("/api/client-error", { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true })
    }
  } catch {}
}

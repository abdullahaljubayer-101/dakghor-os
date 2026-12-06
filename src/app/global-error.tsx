"use client"

import { useEffect } from "react"

import { reportClientError } from "@/lib/report-error"

/** Last-resort screen if the whole app fails to start (instead of a white page). */
export default function GlobalError({ error }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportClientError("global", error, { digest: error.digest }), [error])
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0 }}>
        <div style={{ textAlign: "center", maxWidth: 360, padding: 16 }}>
          <h1 style={{ fontSize: 18, marginBottom: 8 }}>DakghorOS couldn&apos;t load</h1>
          <p style={{ color: "#666", fontSize: 14, marginBottom: 16 }}>
            Something went wrong while starting the app.{error.digest ? ` (Code ${error.digest})` : ""}
          </p>
          <button
            onClick={() => location.reload()}
            style={{ padding: "8px 16px", borderRadius: 6, border: 0, background: "#111", color: "#fff", cursor: "pointer" }}
          >
            Reload
          </button>
        </div>
      </body>
    </html>
  )
}

import { smsParts } from "@/lib/notifications/render"

export function EmailFrame({ subject, html }: { subject: string; html: string }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border">
      <p className="border-b bg-muted/40 px-3 py-2 text-sm font-medium [overflow-wrap:anywhere]">{subject || "No subject"}</p>
      {/* No scripts and no access to the app: only the email's own HTML. */}
      <iframe title="Email preview" sandbox="" srcDoc={html} className="h-[34rem] w-full bg-white" />
    </div>
  )
}

export function SmsBubble({ text }: { text: string }) {
  const { characters, parts } = smsParts(text)
  return (
    <div className="grid content-start justify-items-start gap-2">
      <p className="max-w-80 rounded-2xl rounded-bl-sm bg-muted px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</p>
      <p className="text-xs text-muted-foreground">
        {characters} characters, costs {parts} SMS for each person. A long name can add one.
      </p>
    </div>
  )
}

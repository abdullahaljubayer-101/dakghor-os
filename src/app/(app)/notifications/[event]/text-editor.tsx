"use client"

import { Loader2Icon, MailIcon, MessageSquareTextIcon, RotateCcwIcon, SendIcon } from "lucide-react"
import { useRef, useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { BODY_MAX, defaultText, DETAILS, eventDetails, findEvent, SUBJECT_MAX, type Channel } from "@/lib/notifications/events"
import {
  renderEmail,
  renderSms,
  SAMPLE_ITEMS,
  sampleDetails,
  smsParts,
  textProblem,
  type EmailShop,
} from "@/lib/notifications/render"

import { saveTextAction, sendTestEmailAction, sendTestSmsAction, type MessageText } from "../actions"

export function TextEditor({
  eventId,
  channel,
  text: saved,
  shop,
  testTo,
  ready,
}: {
  eventId: string
  channel: Channel
  text: MessageText
  shop: EmailShop
  testTo: string
  ready: boolean
}) {
  const event = findEvent(eventId)!
  const isEmail = channel === "email"
  const [text, setText] = useState(saved)
  const [to, setTo] = useState(testTo)
  const [saving, startSaving] = useTransition()
  const [sending, startSending] = useTransition()
  const body = useRef<HTMLTextAreaElement>(null)

  const original = defaultText(event, channel)
  const changed = text.subject !== saved.subject || text.body !== saved.body
  const isOriginal = text.subject === original.subject && text.body === original.body
  const problem = textProblem(event, channel, text)

  /** Puts a detail where the cursor is. */
  function insert(detail: string) {
    const field = body.current
    const at = field?.selectionStart ?? text.body.length
    const end = field?.selectionEnd ?? at
    const added = `{${detail}}`
    setText({ ...text, body: text.body.slice(0, at) + added + text.body.slice(end) })
    requestAnimationFrame(() => {
      field?.focus()
      field?.setSelectionRange(at + added.length, at + added.length)
    })
  }

  const id = (name: string) => `${channel}-${name}`
  const Icon = isEmail ? MailIcon : MessageSquareTextIcon

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4 text-muted-foreground" />
          {isEmail ? "Email" : "SMS"}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-2">
        <form
          className="grid min-w-0 content-start gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            startSaving(async () => showResult(await saveTextAction(eventId, channel, text)))
          }}
        >
          {isEmail && (
            <div className="grid gap-1.5">
              <Label htmlFor={id("subject")}>Subject</Label>
              <Input
                id={id("subject")}
                value={text.subject}
                maxLength={SUBJECT_MAX}
                required
                autoComplete="off"
                onChange={(e) => setText({ ...text, subject: e.target.value })}
              />
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor={id("body")}>Message</Label>
            <textarea
              id={id("body")}
              ref={body}
              value={text.body}
              rows={isEmail ? 16 : 6}
              maxLength={BODY_MAX[channel]}
              required
              onChange={(e) => setText({ ...text, body: e.target.value })}
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            />
            {problem && (
              <p role="alert" className="text-xs text-destructive">
                {problem}
              </p>
            )}
          </div>
          <div className="grid gap-1.5">
            <p className="text-xs text-muted-foreground">Click a detail to add it. It&apos;s filled in for each order.</p>
            <div className="flex flex-wrap gap-1.5">
              {eventDetails(event, channel).map((d) => (
                <button
                  key={d}
                  type="button"
                  title={DETAILS[d]}
                  onClick={() => insert(d)}
                  className="rounded-md border bg-muted/40 px-2 py-1 font-mono text-xs transition-colors hover:bg-muted"
                >
                  {`{${d}}`}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              A line with a detail that an order doesn&apos;t have is left out, for example the money to pay when it&apos;s
              already paid.
              {isEmail && " Start a line with # for a title, put ** around words to make them bold, and leave an empty line between paragraphs."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={saving || !changed || Boolean(problem)}>
              {saving && <Loader2Icon className="animate-spin" />}
              Save
            </Button>
            {changed && (
              <Button type="button" variant="outline" disabled={saving} onClick={() => setText(saved)}>
                Undo changes
              </Button>
            )}
            {!isOriginal && (
              <Button type="button" variant="ghost" disabled={saving} onClick={() => setText(original)}>
                <RotateCcwIcon />
                Back to the built-in text
              </Button>
            )}
          </div>
        </form>

        <div className="grid min-w-0 content-start gap-4">
          <p className="text-xs text-muted-foreground">Preview with a made-up order</p>
          {isEmail ? (
            <EmailPreview text={text} shop={shop} />
          ) : (
            <SmsPreview body={text.body} shop={shop.name} />
          )}
          <form
            className="grid gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              startSending(async () => showResult(await (isEmail ? sendTestEmailAction : sendTestSmsAction)(eventId, to, text)))
            }}
          >
            <Label htmlFor={id("test")}>Send a test to</Label>
            <div className="flex gap-2">
              <Input
                id={id("test")}
                type={isEmail ? "email" : "tel"}
                autoComplete={isEmail ? "email" : "tel"}
                placeholder={isEmail ? "" : "Your number, like 01712345678"}
                value={to}
                required
                onChange={(e) => setTo(e.target.value)}
                disabled={!ready}
              />
              <Button type="submit" variant="outline" disabled={!ready || sending || Boolean(problem)}>
                {sending ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
                Send test
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {!ready
                ? `Connect ${isEmail ? "Resend" : "Green Web"} in Settings to send a test.`
                : !isEmail && "A test costs the same as a real SMS."}
            </p>
          </form>
        </div>
      </CardContent>
    </Card>
  )
}

function EmailPreview({ text, shop }: { text: MessageText; shop: EmailShop }) {
  const email = renderEmail(text, sampleDetails(shop.name, "email"), SAMPLE_ITEMS, shop)
  return (
    <div className="overflow-hidden rounded-xl border">
      <p className="border-b bg-muted/40 px-3 py-2 text-sm font-medium [overflow-wrap:anywhere]">{email.subject || "No subject"}</p>
      {/* No scripts and no access to the app: only the email's own HTML. */}
      <iframe title="Email preview" sandbox="" srcDoc={email.html} className="h-[34rem] w-full bg-white" />
    </div>
  )
}

function SmsPreview({ body, shop }: { body: string; shop: string }) {
  const sms = renderSms(body, sampleDetails(shop, "sms"))
  const { characters, parts } = smsParts(sms)
  return (
    <div className="grid justify-items-start gap-2">
      <p className="max-w-80 rounded-2xl rounded-bl-sm bg-muted px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
        {sms || "Empty message"}
      </p>
      <p className="text-xs text-muted-foreground">
        {characters} characters, costs {parts} SMS. One SMS holds 70 characters in Bangla, and 67 per part when it&apos;s longer. A
        long name or link can add one.
      </p>
    </div>
  )
}

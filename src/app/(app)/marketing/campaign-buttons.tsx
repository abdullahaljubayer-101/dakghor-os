"use client"

import { CopyIcon, Loader2Icon, PauseIcon, PlayIcon, PlusIcon, SquareIcon, Trash2Icon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import type { ActionResult } from "@/app/(app)/orders/actions"
import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"

import { changeCampaignAction, copyCampaignAction, createCampaignAction, deleteCampaignAction } from "./actions"

export function NewCampaign() {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await createCampaignAction()
          if (result.ok && result.id) router.push(`/marketing/${result.id}`)
          else showResult(result)
        })
      }
    >
      {pending ? <Loader2Icon className="animate-spin" /> : <PlusIcon />}
      New campaign
    </Button>
  )
}

/** Asks first, because it can't be undone. */
function Confirm({ title, text, yes, icon, run }: { title: string; text: string; yes: string; icon: React.ReactNode; run: () => Promise<ActionResult> }) {
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {icon}
        {yes}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{text}</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={pending} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const result = await run()
                  showResult(result)
                  if (result.ok) setOpen(false)
                })
              }
            >
              {pending && <Loader2Icon className="animate-spin" />}
              {yes}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function CampaignButtons({ id, status }: { id: string; status: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const change = (what: Parameters<typeof changeCampaignAction>[1]) => start(async () => showResult(await changeCampaignAction(id, what)))
  return (
    <div className="flex flex-wrap gap-2">
      {status === "sending" && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => change("pause")}>
          <PauseIcon />
          Pause
        </Button>
      )}
      {status === "paused" && (
        <Button size="sm" disabled={pending} onClick={() => change("continue")}>
          <PlayIcon />
          Continue
        </Button>
      )}
      {status === "scheduled" && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => change("unplan")}>
          Back to draft
        </Button>
      )}
      {(status === "sending" || status === "paused") && (
        <Confirm
          title="Stop this campaign?"
          text="People who are still waiting won't get it. Messages that already went out can't be taken back, and it can't be continued later."
          yes="Stop for good"
          icon={<SquareIcon />}
          run={() => changeCampaignAction(id, "cancel")}
        />
      )}
      {status !== "draft" && (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const result = await copyCampaignAction(id)
              showResult(result)
              if (result.ok && result.id) router.push(`/marketing/${result.id}`)
            })
          }
        >
          <CopyIcon />
          Copy to a new draft
        </Button>
      )}
      {status === "draft" && (
        <Confirm
          title="Delete this draft?"
          text="Its texts are gone for good. Nobody has received it."
          yes="Delete"
          icon={<Trash2Icon />}
          run={async () => {
            const result = await deleteCampaignAction(id)
            if (result.ok) router.push("/marketing")
            return result
          }}
        />
      )}
    </div>
  )
}

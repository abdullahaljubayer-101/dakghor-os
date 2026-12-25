"use client"

import { DownloadIcon, Loader2Icon } from "lucide-react"
import { useTransition } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import type { JobRunRow } from "@/lib/database.types"

import { backupNowAction } from "./actions"

export type JobRun = Pick<JobRunRow, "id" | "job" | "ok" | "message" | "file" | "file_bytes" | "finished_at">

const timeFmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" })
const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

export function BackupNowButton() {
  const [pending, start] = useTransition()
  return (
    <Button
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await backupNowAction()
          if (result.ok) toast.success(result.message)
          else toast.error(result.message)
        })
      }
    >
      {pending && <Loader2Icon className="animate-spin" />}
      {pending ? "Backing up…" : "Back up now"}
    </Button>
  )
}

export function JobRunList({ runs, empty }: { runs: JobRun[]; empty: string }) {
  if (!runs.length) return <p className="text-sm text-muted-foreground">{empty}</p>
  return (
    <ul className="divide-y rounded-lg border">
      {runs.map((run) => (
        <li key={run.id} className="flex items-center gap-3 px-4 py-3 text-sm">
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <p className="font-medium">{timeFmt.format(new Date(run.finished_at))}</p>
            <p className={run.ok ? "text-muted-foreground" : "text-destructive"}>
              {run.ok ? run.message : `Failed: ${run.message}`}
              {run.file_bytes ? ` ${size(run.file_bytes)}.` : ""}
            </p>
          </div>
          {run.file && (
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<a href={`/settings/backups/${run.file}`} download />}
            >
              <DownloadIcon />
              Download
            </Button>
          )}
        </li>
      ))}
    </ul>
  )
}

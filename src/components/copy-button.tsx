"use client"

import { CheckIcon, CopyIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/** A small button that copies `value`. `label` says what it is, for example "order ID". */
export function CopyButton({ value, label, className }: { value: string; label: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={copied ? `Copied ${label} ${value}` : `Copy ${label} ${value}`}
      title={copied ? "Copied" : `Copy ${label}`}
      className={cn("size-7 text-muted-foreground", className)}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
        } catch {
          return void toast.error("Your browser didn't allow copying.")
        }
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
    >
      {copied ? <CheckIcon className="size-3.5 text-money-in" /> : <CopyIcon className="size-3.5" />}
    </Button>
  )
}

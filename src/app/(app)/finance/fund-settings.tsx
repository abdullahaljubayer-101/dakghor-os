"use client"

import { Loader2Icon } from "lucide-react"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { Account } from "@/lib/finance"

import { saveFinanceSettingsAction } from "./actions"

/** Whose fund the automatic entries go to. */
export function FundSettings({ accounts, payoutAccountId, bkashAccountId }: { accounts: Account[]; payoutAccountId: string; bkashAccountId: string }) {
  const [payout, setPayout] = useState(payoutAccountId)
  const [bkash, setBkash] = useState(bkashAccountId)
  const [pending, start] = useTransition()
  const items = accounts.map((a) => ({ value: a.id, label: a.name }))
  const changed = payout !== payoutAccountId || bkash !== bkashAccountId

  return (
    <form
      className="grid gap-4 p-4"
      onSubmit={(event) => {
        event.preventDefault()
        start(async () => showResult(await saveFinanceSettingsAction({ payoutAccountId: payout, bkashAccountId: bkash })))
      }}
    >
      {[
        { label: "Steadfast payouts go to", value: payout, set: setPayout },
        { label: "bKash payments go to", value: bkash, set: setBkash },
      ].map(({ label, value, set }) => (
        <div key={label} className="grid gap-1.5">
          <Label>{label}</Label>
          <Select items={items} value={value} onValueChange={(v) => v && set(v as string)}>
            <SelectTrigger className="w-full" aria-label={label}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ))}
      <Button type="submit" variant="outline" className="w-fit" disabled={!changed || pending}>
        {pending && <Loader2Icon className="animate-spin" />}
        Save
      </Button>
    </form>
  )
}

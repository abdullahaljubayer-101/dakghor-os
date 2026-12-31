"use client"

import { EmailHint } from "@/components/email-hint"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

import type { CustomerInput } from "./edit-actions"

export function CustomerFields({ value, onChange }: { value: CustomerInput; onChange: (value: CustomerInput) => void }) {
  const field = (key: keyof CustomerInput) => ({
    id: `customer-${key}`,
    value: value[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ ...value, [key]: e.target.value }),
  })
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="grid gap-1.5">
        <Label htmlFor="customer-phone">Phone number</Label>
        <Input {...field("phone")} type="tel" inputMode="tel" required placeholder="01XXXXXXXXX" autoComplete="off" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="customer-name">Full name</Label>
        <Input {...field("name")} required maxLength={100} autoComplete="off" />
      </div>
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor="customer-address">Address</Label>
        <textarea
          {...field("address")}
          required
          maxLength={400}
          rows={2}
          className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
        />
      </div>
      <div className="grid content-start gap-1.5">
        <Label htmlFor="customer-city">City</Label>
        <Input {...field("city")} maxLength={80} autoComplete="off" />
      </div>
      <div className="grid content-start gap-1.5">
        <Label htmlFor="customer-email">Email (optional)</Label>
        <Input {...field("email")} type="email" autoComplete="off" />
        <EmailHint email={value.email} onUse={(email) => onChange({ ...value, email })} />
        <p className="text-xs text-muted-foreground">Order updates go here. Without it the customer gets none.</p>
      </div>
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor="customer-note">Note (optional)</Label>
        <Input {...field("note")} maxLength={1000} autoComplete="off" />
      </div>
    </div>
  )
}

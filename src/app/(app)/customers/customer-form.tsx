"use client"

import { Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { EmailHint } from "@/components/email-hint"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { CustomerListRow } from "@/lib/database.types"

import { addCustomerAction, deleteCustomerAction, updateCustomerAccountAction, type CustomerFormInput } from "./actions"

const FIELDS: { key: keyof CustomerFormInput; label: string; type?: string; wide?: boolean; max: number }[] = [
  { key: "name", label: "Full name", max: 100, wide: true },
  { key: "phone", label: "Phone number", type: "tel", max: 20 },
  { key: "email", label: "Email", type: "email", max: 200 },
  { key: "address", label: "Address", max: 400, wide: true },
  { key: "city", label: "City", max: 80 },
  { key: "note", label: "Note", max: 1000 },
]

/** Adds a customer, or changes `customer` when there is one. */
export function CustomerForm({ customer }: { customer?: CustomerListRow }) {
  const start: CustomerFormInput = {
    name: customer?.name ?? "",
    phone: customer?.phone ?? "",
    email: customer?.email ?? "",
    address: customer?.address ?? "",
    city: customer?.city ?? "",
    note: customer?.note ?? "",
  }
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(start)
  const [pending, startSaving] = useTransition()

  return (
    <>
      <Button
        size={customer ? "sm" : "default"}
        variant={customer ? "outline" : "default"}
        onClick={() => {
          setValue(start)
          setOpen(true)
        }}
      >
        {customer ? <PencilIcon /> : <PlusIcon />}
        {customer ? "Edit" : "Add customer"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              startSaving(async () => {
                const result = customer ? await updateCustomerAccountAction(customer.id, value) : await addCustomerAction(value)
                showResult(result)
                if (!result.ok) return
                setOpen(false)
                if (!customer && result.id) router.push(`/customers/${result.id}`)
              })
            }}
          >
            <DialogHeader>
              <DialogTitle>{customer ? "Edit customer" : "Add customer"}</DialogTitle>
              <DialogDescription>
                {customer
                  ? "Also changes in Shopify. Orders that were already placed keep their own delivery name and address."
                  : "Also added in Shopify. The email or phone number is how a customer is recognised."}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              {FIELDS.map((f) => (
                <div key={f.key} className={f.wide ? "grid gap-1.5 sm:col-span-2" : "grid gap-1.5"}>
                  <Label htmlFor={`account-${f.key}`}>{f.label}</Label>
                  <Input
                    id={`account-${f.key}`}
                    type={f.type}
                    value={value[f.key]}
                    onChange={(e) => setValue({ ...value, [f.key]: e.target.value })}
                    required={f.key === "name"}
                    maxLength={f.max}
                    autoComplete="off"
                  />
                  {f.key === "email" && <EmailHint email={value.email} onUse={(email) => setValue({ ...value, email })} />}
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2Icon className="animate-spin" />}
                Save
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Only for customers without orders: Shopify keeps the others. */
export function DeleteCustomer({ id, name }: { id: string; name: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Trash2Icon />
        Delete
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {name || "this customer"}?</DialogTitle>
            <DialogDescription>They are deleted in Shopify too. This can&apos;t be undone.</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const result = await deleteCustomerAction(id)
                  showResult(result)
                  if (result.ok) router.push("/customers")
                })
              }
            >
              {pending && <Loader2Icon className="animate-spin" />}
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

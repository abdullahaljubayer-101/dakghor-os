"use client"

import { Loader2Icon, PencilIcon } from "lucide-react"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { OrderRow } from "@/lib/database.types"

import { CustomerFields } from "../customer-fields"
import { updateCustomerAction, type CustomerInput } from "../edit-actions"

export function CustomerDialog({ order }: { order: OrderRow }) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState<CustomerInput>({
    name: order.customer_name,
    phone: order.phone,
    email: order.email ?? "",
    address: order.address,
    city: order.city,
    note: order.customer_note ?? "",
  })
  const [pending, start] = useTransition()

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <PencilIcon />
        Edit
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              start(async () => {
                const result = await updateCustomerAction(order.id, value)
                showResult(result)
                if (result.ok) setOpen(false)
              })
            }}
          >
            <DialogHeader>
              <DialogTitle>Customer details</DialogTitle>
              <DialogDescription>
                {order.order_status === "processing"
                  ? "Changes here and in Shopify. This parcel is already booked, so change it in Steadfast too."
                  : "Changes here and in Shopify."}
              </DialogDescription>
            </DialogHeader>
            <CustomerFields value={value} onChange={setValue} />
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

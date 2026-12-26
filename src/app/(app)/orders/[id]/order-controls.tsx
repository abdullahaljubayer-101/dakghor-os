"use client"

import { Loader2Icon } from "lucide-react"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { ConnectPrinterButton } from "@/components/printer/printer-buttons"
import { NO_CHANGE, StatusSelect } from "@/components/status-select"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { OrderRow } from "@/lib/database.types"
import { ORDER_STATUSES, SETTABLE_PAYMENT_STATUSES } from "@/lib/orders"
import type { InvoiceCompany } from "@/lib/printer/render"

import { updateStatusesAction } from "../actions"
import { OrderAction } from "../order-action"

export function OrderControls({
  order,
  company,
  steadfastConnected,
}: {
  order: OrderRow
  company: InvoiceCompany
  steadfastConnected: boolean
}) {
  const [payment, setPayment] = useState(NO_CHANGE)
  const [orderStatus, setOrderStatus] = useState(NO_CHANGE)
  const [pending, startTransition] = useTransition()

  function update() {
    startTransition(async () => {
      const result = await updateStatusesAction({
        ids: [order.id],
        paymentStatus: payment === NO_CHANGE ? null : payment,
        orderStatus: orderStatus === NO_CHANGE ? null : orderStatus,
      })
      showResult(result)
      if (result.ok) {
        setPayment(NO_CHANGE)
        setOrderStatus(NO_CHANGE)
      }
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Update status</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <StatusSelect label="Payment" options={SETTABLE_PAYMENT_STATUSES} value={payment} onChange={setPayment} className="sm:w-full" />
        <StatusSelect label="Order" options={ORDER_STATUSES} value={orderStatus} onChange={setOrderStatus} className="sm:w-full" />
        <Button onClick={update} disabled={pending || (payment === NO_CHANGE && orderStatus === NO_CHANGE)}>
          {pending && <Loader2Icon className="animate-spin" />}
          Update
        </Button>
        <div className="grid grid-cols-2 items-center gap-2 border-t text-center pt-3 [&_button]:w-full">
          <ConnectPrinterButton />
          <OrderAction order={order} company={company} steadfastConnected={steadfastConnected} disabled={pending} size="default" />
        </div>
      </CardContent>
    </Card>
  )
}

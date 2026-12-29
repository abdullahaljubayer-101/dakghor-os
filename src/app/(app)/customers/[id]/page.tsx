import { ArrowLeftIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { z } from "zod"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { formatTaka } from "@/lib/orders"

import { CustomerOrders } from "../../orders/[id]/customer-orders"
import { Info } from "../../orders/[id]/info"
import { CustomerForm, DeleteCustomer } from "../customer-form"

export const metadata: Metadata = { title: "Customer" }

const MARKETING: Record<string, string> = {
  SUBSCRIBED: "Subscribed",
  UNSUBSCRIBED: "Unsubscribed",
  PENDING: "Waiting for their confirmation",
}
const dateFmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Dhaka" })

export default function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  return (
    <div className="grid gap-4">
      <Link
        href="/customers"
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" />
        All customers
      </Link>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <CustomerDetail params={params} />
      </Suspense>
    </div>
  )
}

async function CustomerDetail({ params }: { params: PageProps<"/customers/[id]">["params"] }) {
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const { supabase, business } = await requireBusiness()
  const { data: customer } = await supabase.from("customer_list").select("*").eq("business_id", business.id).eq("id", id).maybeSingle()
  if (!customer) notFound()

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px] lg:items-start">
      <div className="grid gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">{customer.name || customer.email || customer.phone || "No name"}</h1>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Details</CardTitle>
            <div className="flex gap-2">
              {customer.orders === 0 && <DeleteCustomer id={customer.id} name={customer.name} />}
              <CustomerForm key={customer.updated_at} customer={customer} />
            </div>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
            <Info
              label="Email"
              value={
                customer.email && (
                  <a href={`mailto:${customer.email}`} className="underline-offset-4 hover:underline">
                    {customer.email}
                  </a>
                )
              }
            />
            <Info label="Phone number" value={customer.phone && <Phone value={customer.phone} />} />
            <Info label="Address" value={[customer.address, customer.city].filter(Boolean).join(", ")} className="sm:col-span-2" />
            {customer.address_phone && customer.address_phone !== customer.phone && (
              <Info label="Phone number of the address" value={<Phone value={customer.address_phone} />} />
            )}
            <Info label="Marketing emails" value={MARKETING[customer.email_marketing] ?? "Not subscribed"} />
            {customer.note && <Info label="Note" value={customer.note} className="sm:col-span-2" />}
            {customer.tags.length > 0 && (
              <Info
                label="Tags"
                className="sm:col-span-2"
                value={
                  <span className="flex flex-wrap gap-1">
                    {customer.tags.map((t) => (
                      <Badge key={t} variant="secondary">
                        {t}
                      </Badge>
                    ))}
                  </span>
                }
              />
            )}
          </CardContent>
        </Card>
        <CustomerOrders title="Orders" customerId={customer.shopify_customer_id} limit={100} />
        <CustomerOrders title="Old orders with the same phone or email" phone={customer.phone ?? customer.address_phone} email={customer.email} oldOnly limit={20} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Summary</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <Info label="Orders" value={`${customer.orders}${customer.cancelled ? `, ${customer.cancelled} cancelled` : ""}`} />
          <Info label="Spent" value={formatTaka(Number(customer.spent))} />
          <Info label="Last order" value={customer.last_order_at && dateFmt.format(new Date(customer.last_order_at))} />
          <Info label="Customer since" value={dateFmt.format(new Date(customer.shopify_created_at))} />
        </CardContent>
      </Card>
    </div>
  )
}

const Phone = ({ value }: { value: string }) => (
  <a href={`tel:${value}`} className="font-mono underline-offset-4 hover:underline">
    {value}
  </a>
)

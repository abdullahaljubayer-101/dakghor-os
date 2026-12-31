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
import { formatTaka, normalizeBdPhone } from "@/lib/orders"

import { CustomerOrders } from "../../orders/[id]/customer-orders"
import { Info } from "../../orders/[id]/info"
import { CustomerForm, DeleteCustomer } from "../customer-form"
import { MarketingButton } from "./marketing"

export const metadata: Metadata = { title: "Customer" }

const STOPPED: Record<string, string> = {
  customer: "Stopped by the customer",
  owner: "Stopped by you",
  bounced: "Off, because the address doesn't accept emails",
  spam: "Off, because they marked an email as spam",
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
  const email = customer.email?.trim().toLowerCase() || null
  // The same number a campaign would use.
  const phone = [customer.phone, customer.address_phone].map(normalizeBdPhone).find(Boolean) ?? null
  const { data: marketing, error: marketingError } = await supabase
    .from("marketing_contacts")
    .select("channel, stopped_at, stop_reason, allowed_at")
    .eq("business_id", business.id)
    .in("contact", [email, phone].filter((c) => c !== null))
  if (marketingError) throw new Error(marketingError.message)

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
            {([
              { channel: "email", label: "Marketing emails", contact: email, inShopify: customer.email_marketing },
              { channel: "sms", label: "Marketing SMS", contact: phone, inShopify: customer.sms_marketing },
            ] as const).map(({ channel, label, contact, inShopify }) => {
              if (!contact) return null
              const row = marketing.find((m) => m.channel === channel)
              const stopped = Boolean(row?.stopped_at) || (inShopify === "UNSUBSCRIBED" && !row?.allowed_at)
              // Brevo remembers these itself and won't send to them again.
              const final = channel === "email" && ["customer", "bounced", "spam"].includes(row?.stop_reason ?? "")
              return (
                <Info
                  key={channel}
                  label={label}
                  value={
                    <span className="flex flex-wrap items-center gap-2">
                      {stopped ? (STOPPED[row?.stop_reason ?? ""] ?? "Stopped in Shopify") : "On"}
                      {!final && <MarketingButton channel={channel} contact={contact} stopped={stopped} />}
                    </span>
                  }
                />
              )
            })}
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
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Summary</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <Info label="Orders" value={`${customer.orders}${customer.cancelled ? `, ${customer.cancelled} cancelled` : ""}`} />
          <Info label="Spent" value={formatTaka(Number(customer.spent))} />
          <Info label="Last order" value={customer.last_order_at && dateFmt.format(new Date(customer.last_order_at))} />
          <Info label="Customer since" value={dateFmt.format(new Date(customer.customer_since))} />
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

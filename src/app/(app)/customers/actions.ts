"use server"

import { refresh } from "next/cache"
import { z } from "zod"

import type { ActionResult } from "@/app/(app)/orders/actions"
import { syncCustomer, syncCustomers } from "@/lib/customers"
import { getShopifyCredentials, requireBusiness } from "@/lib/dal"
import { getAccessToken, ShopifyError } from "@/lib/integrations/shopify"
import { createCustomer, deleteCustomer, findCustomer, saveAddress, updateCustomer } from "@/lib/integrations/shopify-customers"
import { turnOnLiveUpdates } from "@/lib/jobs/shopify"
import { normalizeBdPhone } from "@/lib/orders"

export type CustomerResult = ActionResult & { id?: string }

const fail = (message: string): CustomerResult => ({ ok: false, message })
const NOT_CONNECTED = "Connect Shopify in Settings first: customers are also changed there."
function errorMessage(e: unknown): string {
  if (e instanceof ShopifyError) return e.message
  console.error(e)
  return "Something went wrong. Please try again."
}

/** Everything here changes Shopify first; the list here is then read back from it. */
async function shop() {
  const ctx = await requireBusiness()
  const creds = await getShopifyCredentials(ctx)
  return creds ? { ctx, creds, token: await getAccessToken(creds) } : null
}

const customerSchema = z
  .object({
    name: z.string().trim().min(1, "Enter the customer's name.").max(100, "The name is too long."),
    email: z.string().trim().pipe(z.union([z.literal("").transform(() => null), z.email("This email address isn't valid.")])),
    phone: z.string().trim(),
    address: z.string().trim().max(400, "The address is too long."),
    city: z.string().trim().max(80, "The city is too long."),
    note: z.string().trim().max(1000, "The note is too long.").transform((v) => v || null),
  })
  .refine((c) => c.email || c.phone, "Enter an email address or a phone number: that is how a customer is recognised.")
export type CustomerFormInput = z.input<typeof customerSchema>

export async function syncCustomersAction(): Promise<ActionResult> {
  try {
    const s = await shop()
    if (!s) return fail(NOT_CONNECTED)
    const { customers, linked } = await syncCustomers(s.ctx, s.creds)
    await turnOnLiveUpdates(s.creds)
    refresh()
    return {
      ok: true,
      message: `${customers} customers are the same as in Shopify.` + (linked ? ` ${linked} order${linked === 1 ? " was" : "s were"} linked.` : ""),
    }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

export async function addCustomerAction(input: CustomerFormInput): Promise<CustomerResult> {
  const parsed = customerSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const phone = normalizeBdPhone(parsed.data.phone)
  if (parsed.data.phone && !phone) return fail("Enter a valid 11-digit phone number starting with 01.")
  const customer = { ...parsed.data, phone }
  try {
    const s = await shop()
    if (!s) return fail(NOT_CONNECTED)
    const known = await findCustomer(s.creds, s.token, customer)
    if (known) return fail(`${known.name || "A customer"} already has this email or phone number.`)
    const shopifyId = await createCustomer(s.creds, s.token, customer)
    let note = ""
    if (customer.address || customer.city) {
      await saveAddress(s.creds, s.token, shopifyId, null, customer).catch((e) => {
        note = ` The address was not saved: ${errorMessage(e)}`
      })
    }
    await syncCustomer(s.ctx, s.creds, shopifyId, s.token)
    const { data } = await s.ctx.supabase
      .from("customers")
      .select("id")
      .eq("business_id", s.ctx.business.id)
      .eq("shopify_customer_id", shopifyId)
      .maybeSingle()
    refresh()
    return { ok: true, message: `${customer.name} was added in DakghorOS and Shopify.${note}`, id: data?.id }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

async function load(id: string) {
  const s = await shop()
  if (!s) return { problem: NOT_CONNECTED }
  if (!z.uuid().safeParse(id).success) return { problem: "Customer not found." }
  const { data, error } = await s.ctx.supabase.from("customers").select("*").eq("business_id", s.ctx.business.id).eq("id", id).maybeSingle()
  if (error) throw error
  return data ? { ...s, customer: data } : { problem: "Customer not found." }
}

export async function updateCustomerAccountAction(id: string, input: CustomerFormInput): Promise<CustomerResult> {
  const parsed = customerSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  try {
    const s = await load(id)
    if ("problem" in s) return fail(s.problem!)
    // A foreign number from Shopify may stay as it is.
    const phone = parsed.data.phone === s.customer.phone ? s.customer.phone : normalizeBdPhone(parsed.data.phone)
    if (parsed.data.phone && !phone) return fail("Enter a valid 11-digit phone number starting with 01.")
    await updateCustomer(s.creds, s.token, s.customer.shopify_customer_id, { ...parsed.data, phone })
    await syncCustomer(s.ctx, s.creds, s.customer.shopify_customer_id, s.token)
    refresh()
    return { ok: true, message: "Saved in DakghorOS and Shopify." }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

export async function deleteCustomerAction(id: string): Promise<CustomerResult> {
  try {
    const s = await load(id)
    if ("problem" in s) return fail(s.problem!)
    await deleteCustomer(s.creds, s.token, s.customer.shopify_customer_id)
    await syncCustomer(s.ctx, s.creds, s.customer.shopify_customer_id, s.token)
    return { ok: true, message: `${s.customer.name || "The customer"} was deleted in DakghorOS and Shopify.` }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

"use server"

import { refresh } from "next/cache"
import { z } from "zod"

import type { ActionResult } from "@/app/(app)/orders/actions"
import { getShopifyCredentials, requireBusiness } from "@/lib/dal"
import { getAccessToken, ShopifyError } from "@/lib/integrations/shopify"
import { changeDiscount, fetchDiscounts, saveDiscount } from "@/lib/integrations/shopify-discounts"

const fail = (message: string): ActionResult => ({ ok: false, message })

const DISCOUNT_ID = /^gid:\/\/shopify\/Discount(Code|Automatic)Node\/\d+$/
const whole = (what: string) => z.number().int(`${what}: use a whole number.`).min(1, `${what}: use 1 or more, or leave it empty.`).max(1_000_000)

const schema = z
  .object({
    id: z.string().regex(DISCOUNT_ID).nullable(),
    automatic: z.boolean(),
    name: z.string().trim().min(1, "Enter a code or a name.").max(100, "Use at most 100 characters."),
    kind: z.enum(["percent", "amount", "delivery"]),
    value: z.number("Enter how much it takes off."),
    minAmount: z.number().min(1, "The smallest order must be 1 taka or more.").max(9_999_999).nullable(),
    minQuantity: whole("Products needed").nullable(),
    usageLimit: whole("Total uses").nullable(),
    oncePerCustomer: z.boolean(),
    startsAt: z.iso.datetime("Pick when it starts."),
    endsAt: z.iso.datetime("Pick when it ends.").nullable(),
    combines: z.object({ order: z.boolean(), product: z.boolean(), delivery: z.boolean() }),
    collectionIds: z.array(z.number().int().positive()).max(50, "Pick at most 50 collections."),
  })
  .superRefine((d, ctx) => {
    const bad = (message: string) => ctx.addIssue({ code: "custom", message })
    if (!d.automatic && /\s/.test(d.name)) bad("A code can't have spaces.")
    if (d.kind === "percent" && !(d.value > 0 && d.value <= 100)) bad("Enter a percentage from 1 to 100.")
    if (d.kind === "amount" && !(d.value > 0 && d.value <= 9_999_999)) bad("Enter how many taka it takes off.")
    if (d.minAmount && d.minQuantity) bad("Shopify takes one minimum: an amount or a number of products.")
    if (d.endsAt && d.endsAt <= d.startsAt) bad("The end must be after the start.")
  })
export type DiscountFormInput = z.input<typeof schema>

/** Runs a change in Shopify and shows the page again as it is there now. */
async function change(run: (creds: NonNullable<Awaited<ReturnType<typeof getShopifyCredentials>>>, token: string) => Promise<ActionResult>) {
  const creds = await getShopifyCredentials(await requireBusiness())
  if (!creds) return fail("Connect Shopify in Settings first.")
  try {
    return await run(creds, await getAccessToken(creds))
  } catch (e) {
    if (!(e instanceof ShopifyError)) console.error("[discounts]", e)
    return fail(e instanceof ShopifyError ? `Shopify: ${e.message}` : "Something went wrong. Please try again.")
  } finally {
    refresh()
  }
}

export async function saveDiscountAction(input: DiscountFormInput): Promise<ActionResult> {
  const parsed = schema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const { id, ...d } = parsed.data
  return change(async (creds, token) => {
    const old = id ? (await fetchDiscounts(creds, token)).find((x) => x.id === id) : null
    if (old === undefined) return fail("This discount no longer exists in Shopify.")
    if (old && (old.special || old.automatic !== d.automatic || (old.type === "delivery") !== (d.kind === "delivery"))) {
      return fail("This discount can only be changed in Shopify.")
    }
    await saveDiscount(creds, token, d, old)
    return { ok: true, message: old ? `${d.name} was saved in Shopify.` : `${d.name} was added in Shopify.` }
  })
}

export async function changeDiscountAction(id: string, what: "Activate" | "Deactivate" | "Delete"): Promise<ActionResult> {
  const parsed = z.object({ id: z.string().regex(DISCOUNT_ID), what: z.enum(["Activate", "Deactivate", "Delete"]) }).safeParse({ id, what })
  if (!parsed.success) return fail("Discount not found.")
  return change(async (creds, token) => {
    await changeDiscount(creds, token, parsed.data.id, parsed.data.what)
    const done = { Activate: "It is on, without an end date.", Deactivate: "It is off.", Delete: "The discount was deleted in Shopify." }
    return { ok: true, message: done[parsed.data.what] }
  })
}

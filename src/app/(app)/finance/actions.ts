"use server"

import { refresh } from "next/cache"
import { z } from "zod"

import type { ActionResult } from "@/app/(app)/orders/actions"
import { requireBusiness } from "@/lib/dal"
import { EXPENSE_CATEGORIES, formatDay, hasProductCost, MANUAL_KINDS, needsPerson, todayDhaka } from "@/lib/finance"

const fail = (message: string): ActionResult => ({ ok: false, message })
const money = z.number("Enter the amount.").positive("Enter an amount above 0.").max(99_999_999, "That amount is too big.").multipleOf(0.01, "Use at most 2 decimals.")
const day = z.iso.date("Pick a date.")
const note = z.string().trim().max(500, "Use at most 500 characters in the note.").transform((v) => v || null)

const entrySchema = z.object({
  id: z.uuid().nullable(),
  kind: z.enum(MANUAL_KINDS),
  date: day,
  amount: money,
  accountId: z.uuid().nullable(),
  toAccountId: z.uuid().nullable(),
  category: z.string().nullable(),
  person: z.string().nullable(),
  productCost: z.number().min(0, "The product cost can't be negative.").max(99_999_999).nullable(),
  /** Expense: money that came back. Reserve: money taken out of it. */
  reverse: z.boolean(),
  note,
})

export type EntryInput = z.input<typeof entrySchema>

type Ctx = Awaited<ReturnType<typeof requireBusiness>>

async function loadRules(ctx: Ctx) {
  const [{ data: settings }, { data: accounts }] = await Promise.all([
    ctx.supabase.from("finance_settings").select("*").eq("business_id", ctx.business.id).maybeSingle(),
    ctx.supabase.from("finance_accounts").select("id").eq("business_id", ctx.business.id),
  ])
  return { settings, accountIds: new Set(accounts?.map((a) => a.id)) }
}

function dateProblem(date: string, startsOn: string): string | null {
  if (date < startsOn) return `The cash book starts on ${formatDay(startsOn)}. Earlier money is in the starting balances.`
  if (date > todayDhaka()) return "The date can't be in the future."
  return null
}

export async function saveEntryAction(input: EntryInput): Promise<ActionResult> {
  const parsed = entrySchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const e = parsed.data
  const ctx = await requireBusiness()
  const { settings, accountIds } = await loadRules(ctx)
  if (!settings) return fail("The cash book isn't set up yet.")

  const badDate = dateProblem(e.date, settings.starts_on)
  if (badDate) return fail(badDate)
  if (e.kind !== "reserve" && !accountIds.has(e.accountId ?? "")) return fail("Pick whose fund it is.")
  if (e.kind === "transfer" && !accountIds.has(e.toAccountId ?? "")) return fail("Pick who gets the money.")
  if (e.kind === "transfer" && e.toAccountId === e.accountId) return fail("Pick two different funds.")
  if (e.kind === "expense" && !EXPENSE_CATEGORIES.includes(e.category ?? "")) return fail("Pick a category.")
  if (needsPerson(e.kind) && !settings.partners.includes(e.person ?? "")) return fail("Pick a person.")

  const row = {
    kind: e.kind,
    entry_date: e.date,
    amount: e.reverse && (e.kind === "expense" || e.kind === "reserve") ? -e.amount : e.amount,
    account_id: e.kind === "reserve" ? null : e.accountId,
    to_account_id: e.kind === "transfer" ? e.toAccountId : null,
    category: e.kind === "expense" ? e.category : null,
    person: needsPerson(e.kind) ? e.person : null,
    product_cost: hasProductCost(e.kind) ? e.productCost : null,
    note: e.note,
  }
  if (e.id) {
    const { data, error } = await ctx.supabase
      .from("finance_entries")
      .update(row)
      .eq("business_id", ctx.business.id)
      .eq("id", e.id)
      .eq("auto", false)
      .eq("source", "book")
      .select("id")
    if (error?.message.includes("finance_entries_purchase_check")) {
      return fail("This entry pays for a purchase, so its type can't change. Delete it instead.")
    }
    if (error) return fail(error.message)
    if (!data.length) return fail("This entry no longer exists.")
  } else {
    const { error } = await ctx.supabase.from("finance_entries").insert({ business_id: ctx.business.id, ...row })
    if (error) return fail(error.message)
  }
  refresh()
  return { ok: true, message: e.id ? "Entry saved." : "Entry added." }
}

const autoSchema = z.object({ id: z.uuid(), date: day, amount: money, accountId: z.uuid(), note })

/** Entries DakghorOS wrote: you can move them to the other fund, and correct what a customer really sent by bKash. */
export async function saveAutoEntryAction(input: z.input<typeof autoSchema>): Promise<ActionResult> {
  const parsed = autoSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const { id, date, amount, accountId } = parsed.data
  const ctx = await requireBusiness()
  const { settings, accountIds } = await loadRules(ctx)
  if (!settings) return fail("The cash book isn't set up yet.")
  if (!accountIds.has(accountId)) return fail("Pick whose fund it is.")
  const { data: entry } = await ctx.supabase
    .from("finance_entries")
    .select("kind")
    .eq("business_id", ctx.business.id)
    .eq("id", id)
    .eq("auto", true)
    .maybeSingle()
  if (!entry) return fail("This entry no longer exists.")
  const badDate = dateProblem(date, settings.starts_on)
  if (entry.kind !== "payout" && badDate) return fail(badDate)

  const { error } = await ctx.supabase
    .from("finance_entries")
    // A payout's date and amount are Steadfast's own.
    .update({ account_id: accountId, note: parsed.data.note, ...(entry.kind === "payout" ? {} : { entry_date: date, amount }) })
    .eq("id", id)
  if (error) return fail(error.message)
  refresh()
  return { ok: true, message: "Entry saved." }
}

export async function deleteEntryAction(id: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success) return fail("This entry no longer exists.")
  const ctx = await requireBusiness()
  const { data, error } = await ctx.supabase
    .from("finance_entries")
    .delete()
    .eq("business_id", ctx.business.id)
    .eq("id", id)
    .neq("kind", "payout")
    .eq("source", "book") // The old sheets are a fixed record.
    .select("id")
  if (error) return fail(error.message)
  if (!data.length) return fail("This entry can't be deleted.")
  refresh()
  return { ok: true, message: "Entry deleted." }
}

const settingsSchema = z.object({ payoutAccountId: z.uuid(), bkashAccountId: z.uuid() })

export async function saveFinanceSettingsAction(input: z.input<typeof settingsSchema>): Promise<ActionResult> {
  const parsed = settingsSchema.safeParse(input)
  if (!parsed.success) return fail("Pick a fund for both.")
  const ctx = await requireBusiness()
  const { accountIds } = await loadRules(ctx)
  if (!accountIds.has(parsed.data.payoutAccountId) || !accountIds.has(parsed.data.bkashAccountId)) return fail("Pick a fund for both.")
  const { error } = await ctx.supabase
    .from("finance_settings")
    .update({ payout_account_id: parsed.data.payoutAccountId, bkash_account_id: parsed.data.bkashAccountId })
    .eq("business_id", ctx.business.id)
  if (error) return fail(error.message)
  refresh()
  return { ok: true, message: "Saved. New payouts and bKash payments go to these funds." }
}

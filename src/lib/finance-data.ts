import "server-only"

import { cache } from "react"

import { requireBusiness } from "@/lib/dal"
import { buildReports, type Account } from "@/lib/finance"

/** The accounts with their balances, and the reserve. Everything together = operating fund + reserve fund. */
export const loadFunds = cache(async function loadFunds() {
  const { supabase, business } = await requireBusiness()
  const [balances, settings, reserve] = await Promise.all([
    supabase.from("finance_balances").select("id, name, balance").eq("business_id", business.id).order("position"),
    supabase.from("finance_settings").select("*").eq("business_id", business.id).maybeSingle(),
    supabase.from("finance_entry_months").select("amount").eq("business_id", business.id).eq("kind", "reserve"),
  ])
  const error = balances.error ?? settings.error ?? reserve.error
  if (error) throw new Error(error.message)
  const accounts: Account[] = balances.data!.map((a) => ({ id: a.id, name: a.name, balance: Number(a.balance) }))
  const total = accounts.reduce((t, a) => t + a.balance, 0)
  const reserved = reserve.data!.reduce((t, r) => t + Number(r.amount), Number(settings.data?.opening_reserve ?? 0))
  return { accounts, settings: settings.data, total, reserve: reserved, operating: total - reserved }
})

export const loadReports = cache(async function loadReports() {
  const { supabase, business } = await requireBusiness()
  const { settings } = await loadFunds()
  const [orders, entries, old, losses] = await Promise.all([
    supabase.from("finance_order_months").select("*").eq("business_id", business.id),
    supabase.from("finance_entry_months").select("*").eq("business_id", business.id).order("month", { ascending: false }),
    supabase.from("finance_old_months").select("*").eq("business_id", business.id),
    supabase.from("stock_loss_months").select("*").eq("business_id", business.id),
  ])
  const error = orders.error ?? entries.error ?? old.error ?? losses.error
  if (error) throw new Error(error.message)
  return buildReports(orders.data!, entries.data!, old.data!, losses.data!, settings?.cost_when_sold_from ?? "")
})

import { requireBusiness, getGreenWebToken } from "@/lib/dal"
import { getSmsBalance, GreenWebError } from "@/lib/integrations/greenweb"
import { cn } from "@/lib/utils"

/** Below this, new orders are soon without an SMS. */
const LOW = 100

/** The money left at Green Web, asked live. */
export async function SmsBalance() {
  const ctx = await requireBusiness()
  if (!ctx.business.greenweb_connected) return null
  const token = await getGreenWebToken(ctx)
  if (!token) return null
  let text: string
  let warn = false
  try {
    const { balance, expiry } = await getSmsBalance(token)
    if (balance === null) return null
    warn = balance < LOW
    text = `SMS balance at Green Web: Tk ${balance.toLocaleString("en-US", { maximumFractionDigits: 2 })}${expiry ? `, valid until ${expiry}` : ""}.`
    if (warn) text += " Add money soon, or your customers get no SMS."
  } catch (e) {
    warn = true
    text = `The SMS balance can't be shown. ${e instanceof GreenWebError ? e.message : ""}`
  }
  return <p className={cn("text-sm", warn ? "font-medium text-amber-800" : "text-muted-foreground")}>{text}</p>
}

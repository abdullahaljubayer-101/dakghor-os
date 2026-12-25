import Link from "next/link"

import { ProductThumb } from "@/components/product-thumb"
import { MOVE_KINDS, productName } from "@/lib/inventory"
import { cn } from "@/lib/utils"

export interface MoveRow {
  id: string
  change: number
  kind: string
  note: string | null
  created_at: string
  order_id: string | null
  purchase_id: string | null
  orders: { order_number: string } | null
  purchases: { supplier: string } | null
  products?: { id: string; title: string; variant_title: string | null; image_url: string | null } | null
}

export const MOVE_FIELDS = "id, change, kind, note, created_at, order_id, purchase_id, orders(order_number), purchases(supplier)"

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" })

/** What happened to the stock, newest first. */
export function MoveList({ moves }: { moves: MoveRow[] }) {
  return (
    <ul className="divide-y">
      {moves.map((m) => (
        <li key={m.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
          {m.products && <ProductThumb url={m.products.image_url} />}
          <div className="min-w-0 flex-1">
            {m.products && (
              <Link href={`/inventory/products/${m.products.id}`} className="line-clamp-1 font-medium hover:underline">
                {productName(m.products)}
              </Link>
            )}
            <p className={cn(m.products ? "text-muted-foreground" : "font-medium")}>
              {MOVE_KINDS[m.kind] ?? m.kind}
              {m.orders && (
                <>
                  {" · "}
                  <Link href={`/orders/${m.order_id}`} className="underline underline-offset-4">
                    {m.orders.order_number}
                  </Link>
                </>
              )}
              {m.purchases && (
                <>
                  {" · "}
                  <Link href={`/inventory/purchases/${m.purchase_id}`} className="underline underline-offset-4">
                    {m.purchases.supplier}
                  </Link>
                </>
              )}
            </p>
            <p className="text-xs text-muted-foreground">
              {when.format(new Date(m.created_at))}
              {m.note && m.note !== m.orders?.order_number && ` · ${m.note}`}
            </p>
          </div>
          <span className={cn("shrink-0 font-semibold tabular-nums", m.change > 0 ? "text-emerald-700" : "text-foreground")}>
            {m.change > 0 ? `+${m.change}` : `−${-m.change}`}
          </span>
        </li>
      ))}
    </ul>
  )
}

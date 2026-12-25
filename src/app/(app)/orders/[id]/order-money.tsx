import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { OrderMoneyRow } from "@/lib/database.types"

import { Line } from "../../finance/statement"

/** What this order brought in and what it left, once the parcel is delivered or returned. */
export function OrderMoney({ money }: { money: OrderMoneyRow }) {
  const cost = money.cost === null ? null : Number(money.cost)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Money</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <dl className="grid gap-1.5">
          <Line label="Collected" amount={Number(money.collected)} />
          <Line label="Delivery charge" amount={-Number(money.delivery_fee)} muted />
          <Line label="COD charge" amount={-Number(money.cod_fee)} muted />
          <Line label="You received" amount={Number(money.received)} total />
          {cost !== null && (
            <>
              <Line label="Product cost" amount={-cost} muted />
              <Line label="Profit" amount={Number(money.profit)} total strong />
            </>
          )}
        </dl>
        <p className="text-xs text-muted-foreground">
          {money.pr && "Sent for a video, so its product cost counts as Marketing & PR. "}
          {cost === null && "The product cost isn't known, so there is no profit yet. "}
          {money.in_payout
            ? "Charges are this parcel's share of its Steadfast payout."
            : "Charges are estimated until Steadfast pays this parcel out."}
        </p>
      </CardContent>
    </Card>
  )
}

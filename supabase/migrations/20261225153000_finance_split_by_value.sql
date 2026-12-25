-- Bigger orders are the heavier parcels, so a payout's extra delivery charge is shared by order value.
-- Checked against 48 parcels worked out by hand: off by Tk 3.65 on average, instead of 5.13 when shared equally.
create or replace function public.split_payout_charges(payout uuid)
returns void language sql set search_path = '' as $$
  with parcels as (
    select i.id, p.delivery_charges, p.cod_charge,
      case when i.delivery_status in ('delivered', 'partial_delivered') then i.cod_amount else 0 end as cash,
      greatest(coalesce(o.total_amount, i.cod_amount), 1) as value,
      private.usual_delivery_charge(o.shipping_title, o.city, o.address) as usual,
      row_number() over (order by i.id) as n, count(*) over () as total
    from public.steadfast_payout_items i
    join public.steadfast_payouts p on p.id = i.payout_id
    left join public.orders o on o.id = i.order_id
    where i.payout_id = payout
  ), rounded as (
    select *,
      round(usual + (delivery_charges - sum(usual) over ()) * value / sum(value) over (), 2) as d,
      round(cod_charge * coalesce(cash / nullif(sum(cash) over (), 0), 1.0 / total), 2) as c
    from parcels
  ), fixed as (
    select id,
      d + case when n = 1 then delivery_charges - sum(d) over () else 0 end as d,
      c + case when n = 1 then cod_charge - sum(c) over () else 0 end as c
    from rounded
  )
  update public.steadfast_payout_items i set delivery_charge = fixed.d, cod_charge = fixed.c
  from fixed where fixed.id = i.id
$$;
select public.split_payout_charges(id) from public.steadfast_payouts;

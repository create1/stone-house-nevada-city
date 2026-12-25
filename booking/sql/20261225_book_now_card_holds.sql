-- Card reservations for deposits on held dates. Adds one table and one function.
-- The website asks for a reservation or decides its outcome; Command Center talks to Stripe.

create table if not exists public.booking_card_holds (
  invoice_id bigint primary key references public.invoices (id) on delete cascade,
  event_id bigint not null references public.events (id) on delete cascade,
  return_url text not null default '',
  state text not null check (state in ('wanted', 'reserved', 'capture', 'captured', 'release', 'released', 'failed')),
  session_id text not null default '',
  payment_intent text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.booking_card_holds enable row level security;
revoke all on public.booking_card_holds from public, anon, authenticated;
grant select, insert on public.booking_card_holds to stonehouse_booking;
grant update (state, return_url, updated_at) on public.booking_card_holds to stonehouse_booking;
create policy stonehouse_booking_card_holds on public.booking_card_holds
  for all to stonehouse_booking using (true) with check (true);

-- Ends a hold that was signed but not paid within its 24 hours.
create or replace function public.booking_release_unpaid_hold(p_event_id bigint)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  update public.events e
     set status = 'cancelled',
         staff_note = btrim(e.staff_note || E'\nHold ended by Book Now: deposit not paid within 24 hours.', E'\n')
   where e.id = p_event_id and e.status = 'hold' and e.archived_at is null
     and exists (
       select 1 from public.booking_hold_notices n
        where n.event_id = e.id and n.kind = 'deadline' and n.sent_at is not null and n.deadline <= now()
     )
     and not exists (
       select 1 from public.contracts c
         join public.invoices i on i.proposal_id = c.estimate_id and i.kind = 'deposit'
         left join public.booking_card_holds h on h.invoice_id = i.id
        where c.event_id = e.id and (i.status = 'paid' or h.state in ('reserved', 'capture', 'captured'))
     );
  return found;
end;
$$;
revoke all on function public.booking_release_unpaid_hold(bigint) from public, anon, authenticated;
grant execute on function public.booking_release_unpaid_hold(bigint) to stonehouse_booking;

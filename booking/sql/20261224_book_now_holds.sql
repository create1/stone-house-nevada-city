-- Book Now hold rules and after-payment details, for the Command Center database.
-- Adds two tables and four functions. Nothing existing is altered.
-- The website role can only update events that are holds, so ending or confirming a hold goes
-- through functions that check the rule themselves.

create table if not exists public.booking_hold_notices (
  id bigint generated always as identity primary key,
  event_id bigint not null references public.events (id) on delete cascade,
  kind text not null check (kind in ('baseline', 'rules', 'deadline', 'ended', 'won', 'lost', 'paid')),
  token text not null unique,
  sent_to text not null default '',
  sent_at timestamptz,
  deadline timestamptz,
  created_at timestamptz not null default now(),
  unique (event_id, kind)
);

create table if not exists public.booking_details (
  event_id bigint primary key references public.events (id) on delete cascade,
  details jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.booking_hold_notices enable row level security;
alter table public.booking_details enable row level security;
revoke all on public.booking_hold_notices, public.booking_details from public, anon, authenticated;
grant select, insert, update on public.booking_hold_notices to stonehouse_booking;
grant select on public.booking_details to stonehouse_booking;
create policy stonehouse_booking_hold_notices on public.booking_hold_notices
  for all to stonehouse_booking using (true) with check (true);
create policy stonehouse_booking_select_details on public.booking_details
  for select to stonehouse_booking using (true);

create or replace function public.booking_event_day(p_starts_at timestamptz)
returns date language sql immutable set search_path = ''
as $$ select (p_starts_at at time zone 'America/Los_Angeles')::date $$;

-- Ends an unsigned hold: the client's own Book Now hold, one whose 24 hours are up, or a spare
-- hold left by a party that is now booked on the same day.
create or replace function public.booking_release_hold(p_event_id bigint)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  update public.events e
     set status = 'cancelled',
         staff_note = btrim(e.staff_note || E'\nHold ended by Book Now on '
           || to_char(now() at time zone 'America/Los_Angeles', 'Mon FMDD, YYYY FMHH12:MI AM') || ' Pacific.', E'\n')
   where e.id = p_event_id
     and e.status = 'hold'
     and e.archived_at is null
     and not e.contract_signed
     and not exists (select 1 from public.contracts c where c.event_id = e.id and c.status = 'signed')
     and (
       e.staff_note like 'Book Now hold.%'
       or exists (
         select 1
           from public.booking_hold_notices n
           join public.events held on held.id = n.event_id
          where n.kind = 'deadline' and n.sent_at is not null and n.deadline <= now()
            and (held.id = e.id or held.lead_id = e.lead_id)
            and public.booking_event_day(held.starts_at) = public.booking_event_day(e.starts_at)
       )
       or exists (
         select 1 from public.events booked
          where booked.lead_id = e.lead_id and booked.id <> e.id
            and booked.status = 'confirmed' and booked.archived_at is null
            and public.booking_event_day(booked.starts_at) = public.booking_event_day(e.starts_at)
       )
     );
  return found;
end;
$$;

-- Books a signed Book Now hold once nobody else is ahead of it for that day.
create or replace function public.booking_confirm_hold(p_event_id bigint)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  own record;
  first_hold bigint;
begin
  select e.id, e.lead_id, public.booking_event_day(e.starts_at) as day into own
    from public.events e
   where e.id = p_event_id and e.status = 'hold' and e.archived_at is null
     and e.staff_note like 'Book Now hold.%'
     and exists (select 1 from public.contracts c where c.event_id = e.id and c.status = 'signed')
     for update;
  if not found or own.day is null then return false; end if;

  select min(e.id) into first_hold
    from public.events e
   where e.status = 'hold' and e.archived_at is null
     and (e.id = own.id or e.lead_id = own.lead_id)
     and public.booking_event_day(e.starts_at) = own.day;

  if exists (
    select 1 from public.events e
     where e.archived_at is null and e.id <> own.id
       and e.starts_at is not null
       and own.day between public.booking_event_day(e.starts_at)
                       and public.booking_event_day(coalesce(e.ends_at, e.starts_at))
       and (e.status = 'confirmed'
            or (e.status = 'hold' and e.id < first_hold and e.lead_id is distinct from own.lead_id))
  ) then
    return false;
  end if;

  update public.events set status = 'confirmed', contract_signed = true, stage = 'Contract Signed'
   where id = own.id;
  begin
    update public.events
       set ends_at = (own.day + time '23:00') at time zone 'America/Los_Angeles'
     where id = own.id and ends_at is null;
  exception when exclusion_violation then
    null; -- A later hold still has the room for those hours. The day is booked either way.
  end;
  return true;
end;
$$;

-- Keeps the lead on the same date as its Book Now event. Command Center moves holds to the lead's date.
create or replace function public.booking_sync_lead_date(p_event_id bigint)
returns void language sql security definer set search_path = ''
as $$
  update public.lead_profiles l
     set event_date = public.booking_event_day(e.starts_at)
    from public.events e
   where e.id = p_event_id and l.id = e.lead_id
     and e.staff_note like 'Book Now hold.%'
     and e.starts_at is not null
     and l.event_date is distinct from public.booking_event_day(e.starts_at)
$$;

-- Saves what the client fills in after the deposit is paid.
create or replace function public.booking_save_details(p_token text, p_details jsonb, p_summary text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  own record;
  guests integer := nullif(p_details ->> 'guestCount', '')::integer;
  phone_number text := nullif(btrim(p_details ->> 'phone'), '');
begin
  select e.id, e.lead_id into own
    from public.contracts c
    join public.events e on e.id = c.event_id and e.archived_at is null and e.status <> 'cancelled'
   where c.portal_token = p_token
     and exists (
       select 1 from public.invoices i
        where i.proposal_id = c.estimate_id and i.kind = 'deposit' and i.status = 'paid'
     );
  if not found then return false; end if;

  insert into public.booking_details (event_id, details) values (own.id, p_details)
  on conflict (event_id) do update set details = excluded.details, updated_at = now();
  update public.events
     set headcount = coalesce(guests, headcount),
         description = case when description = '' or description like 'Book Now%' then p_summary else description end
   where id = own.id;
  update public.lead_profiles
     set phone = coalesce(phone_number, phone), guest_count = coalesce(guests, guest_count)
   where id = own.lead_id;
  return true;
end;
$$;

revoke all on function public.booking_event_day(timestamptz), public.booking_release_hold(bigint),
  public.booking_confirm_hold(bigint), public.booking_sync_lead_date(bigint),
  public.booking_save_details(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.booking_event_day(timestamptz), public.booking_release_hold(bigint),
  public.booking_confirm_hold(bigint), public.booking_sync_lead_date(bigint),
  public.booking_save_details(text, jsonb, text) to stonehouse_booking;

-- A hold that waited behind another keeps the end time on its contract.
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
       set ends_at = coalesce(
             (select c.ends_at from public.contracts c where c.event_id = own.id order by c.id desc limit 1),
             (own.day + time '23:00') at time zone 'America/Los_Angeles')
     where id = own.id and ends_at is null;
  exception when exclusion_violation then
    null; -- A later hold still has the room for those hours. The day is booked either way.
  end;
  return true;
end;
$$;

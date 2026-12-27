-- Moves a Book Now checkout to Contract Sent on the project and its lead. Stages only move forward.
-- The website role cannot update leads, so this goes through a function that checks the event itself.
create or replace function public.booking_checkout_stage(p_event_id bigint)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  own record;
begin
  select e.id, e.lead_id into own
    from public.events e
   where e.id = p_event_id and e.status = 'hold' and e.archived_at is null
     and e.staff_note like 'Book Now hold.%';
  if not found then return false; end if;

  update public.events set stage = 'Contract Sent'
   where id = own.id
     and stage in ('New Inquiry', 'Qualified', 'Tour Scheduled', 'Tour Complete', 'Proposal Sent', 'Negotiation');
  update public.lead_profiles set stage = 'Contract Sent'
   where id = own.lead_id
     and stage in ('New Inquiry', 'Qualified', 'Tour Scheduled', 'Tour Complete', 'Proposal Sent', 'Negotiation');
  return true;
end;
$$;

revoke all on function public.booking_checkout_stage(bigint) from public, anon, authenticated;
grant execute on function public.booking_checkout_stage(bigint) to stonehouse_booking;

-- Puts what a visitor typed into Book Now on their Command Center lead.
-- A known event uses its own lead. Otherwise the same email within two days of the date
-- is that lead, and anyone else gets a new one. Nothing staff wrote is replaced.
create or replace function public.booking_record_lead(
  p_event_id bigint, p_name text, p_email text, p_event_date date,
  p_guests integer, p_phone text, p_note text
)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare
  v_lead bigint;
  v_contact record;
begin
  if nullif(btrim(p_email), '') is null or nullif(btrim(p_note), '') is null then return null; end if;
  perform pg_advisory_xact_lock(hashtext('book-now-lead:' || lower(p_email)));

  select lead_id into v_lead from public.events where id = p_event_id;
  if v_lead is null then
    select id into v_lead from public.lead_profiles
     where archived_at is null and lower(email) = lower(p_email)
       and event_date is not null and abs(event_date - p_event_date) <= 2
     order by abs(event_date - p_event_date), id
     limit 1;
  end if;

  if v_lead is null then
    select id into v_contact from public.client_profiles
     where archived_at is null and lower(email) = lower(p_email) limit 1;
    if not found then
      insert into public.client_profiles (display_name, first_name, last_name, email, phone, role, kind)
      values (p_name, split_part(p_name, ' ', 1),
              btrim(substr(p_name, length(split_part(p_name, ' ', 1)) + 1)),
              p_email, nullif(p_phone, ''), 'client', 'client')
      returning id into v_contact;
    end if;
    insert into public.lead_profiles (
      name, email, phone, event_date, event_type, guest_count, stage, lead_source,
      lane, contract_signed, primary_contact_id
    ) values (
      p_name, p_email, nullif(p_phone, ''), p_event_date, 'Wedding', p_guests, 'New Inquiry',
      'Website Book Now', 'wedding', false, v_contact.id
    ) returning id into v_lead;
  end if;

  if not exists (select 1 from public.lead_notes where lead_id = v_lead and body = p_note) then
    insert into public.lead_notes (lead_id, body, kind) values (v_lead, p_note, 'note');
    update public.lead_profiles
       set notes = case when coalesce(notes, '') = '' or notes like 'Book Now%' then p_note else notes end,
           phone = coalesce(nullif(phone, ''), nullif(p_phone, '')),
           guest_count = coalesce(guest_count, p_guests)
     where id = v_lead;
  end if;
  return v_lead;
end;
$$;

revoke all on function public.booking_record_lead(bigint, text, text, date, integer, text, text)
  from public, anon, authenticated;
grant execute on function public.booking_record_lead(bigint, text, text, date, integer, text, text)
  to stonehouse_booking;

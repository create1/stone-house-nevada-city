-- Applied to Command Center as stonehouse_booking_role. The password is set
-- separately and lives only in VENUE_MARKETING_DATABASE_URL.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'stonehouse_booking') then
    create role stonehouse_booking login nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
  end if;
end $$;

grant usage on schema public to stonehouse_booking;
grant select on public.events, public.rooms to stonehouse_booking;
grant select, insert on public.people, public.person_emails, public.person_phones, public.client_profiles, public.lead_profiles, public.inquiries, public.events to stonehouse_booking;
grant usage, select on all sequences in schema public to stonehouse_booking;

do $$
declare
  t text;
begin
  foreach t in array array['events','people','person_emails','person_phones','client_profiles','lead_profiles','inquiries'] loop
    execute format('drop policy if exists stonehouse_booking_select_%s on public.%I', t, t);
    execute format('drop policy if exists stonehouse_booking_insert_%s on public.%I', t, t);
    execute format('create policy stonehouse_booking_select_%s on public.%I for select to stonehouse_booking using (true)', t, t);
    execute format('create policy stonehouse_booking_insert_%s on public.%I for insert to stonehouse_booking with check (true)', t, t);
  end loop;
end $$;

drop policy if exists stonehouse_booking_select_rooms on public.rooms;
create policy stonehouse_booking_select_rooms on public.rooms for select to stonehouse_booking using (true);

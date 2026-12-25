-- Applied to Command Center as stonehouse_booking_contract_portal.
grant select, insert, update on table public.proposals, public.proposal_lines, public.contracts, public.invoices, public.invoice_lines to stonehouse_booking;

grant usage, select on sequence public.estimates_id_seq, public.estimate_lines_id_seq, public.contracts_id_seq, public.invoices_id_seq, public.invoice_lines_id_seq to stonehouse_booking;

do $$
declare
  t text;
begin
  foreach t in array array['proposals','proposal_lines','contracts','invoices'] loop
    execute format('create policy stonehouse_booking_select_%s on public.%I for select to stonehouse_booking using (true)', t, t);
    execute format('create policy stonehouse_booking_insert_%s on public.%I for insert to stonehouse_booking with check (true)', t, t);
    execute format('create policy stonehouse_booking_update_%s on public.%I for update to stonehouse_booking using (true) with check (true)', t, t);
  end loop;
end $$;

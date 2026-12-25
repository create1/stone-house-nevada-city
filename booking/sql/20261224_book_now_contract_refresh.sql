-- Applied to Command Center as stonehouse_booking_contract_refresh.
grant delete on table public.proposal_lines, public.invoice_lines to stonehouse_booking;
grant update on table public.events to stonehouse_booking;

create policy stonehouse_booking_delete_proposal_lines on public.proposal_lines for delete to stonehouse_booking using (true);
create policy stonehouse_booking_update_hold_events on public.events for update to stonehouse_booking using (status = 'hold') with check (status = 'hold');

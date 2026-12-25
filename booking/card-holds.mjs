/**
 * On a held date the deposit is reserved on the client's card and only charged if they win the date.
 * Off until CARD_HOLDS is "true". Command Center opens the Stripe form and captures or releases.
 */

import { getPool } from "./venue-db.mjs";

export function cardHolds() {
  return process.env.CARD_HOLDS === "true";
}

export function portalOrigin() {
  return (process.env.CRM_PORTAL_ORIGIN || "https://crm.stonehouse.io").replace(/\/$/, "");
}

/** Tells Command Center to reserve rather than charge when this deposit is next opened. */
export async function wantCard(invoiceId, eventId, returnUrl) {
  await getPool().query(
    `insert into booking_card_holds (invoice_id, event_id, return_url, state) values ($1, $2, $3, 'wanted')
     on conflict (invoice_id) do update set state = 'wanted', return_url = excluded.return_url, updated_at = now()
      where booking_card_holds.state in ('wanted', 'released', 'failed')`,
    [invoiceId, eventId, returnUrl],
  );
}

/** Nobody is ahead any more, so a reservation that was never made becomes an ordinary payment. */
export async function dropWanted(invoiceId) {
  await getPool().query(
    `update booking_card_holds set state = 'released', updated_at = now() where invoice_id = $1 and state = 'wanted'`,
    [invoiceId],
  );
}

export async function decideCard(eventId, decision) {
  await getPool().query(
    `update booking_card_holds set state = $2, updated_at = now() where event_id = $1 and state = 'reserved'`,
    [eventId, decision],
  );
}

/** Carries out every decision Command Center has not finished. Anything that fails is tried next time. */
export async function settleCards(onFailed = async () => {}) {
  if (!cardHolds()) return;
  const { rows } = await getPool().query(
    `select h.event_id::text as "eventId", h.state, i.portal_token as token
       from booking_card_holds h join invoices i on i.id = h.invoice_id
      where h.state in ('capture', 'release')`,
  );
  for (const row of rows) {
    try {
      const response = await fetch(`${portalOrigin()}/api/invoices/${row.token}/settle`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (data.state === "failed") await onFailed(row);
      else if (!response.ok) console.error(`Card ${row.state} failed for event ${row.eventId}: ${response.status}`);
    } catch (error) {
      console.error(`Card ${row.state} failed for event ${row.eventId}:`, error.message);
    }
  }
}

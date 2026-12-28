/** Sends what a visitor typed into Book Now to their lead in Command Center. */

import { buildEstimate, formatUSD } from "../package-builder/src/js/pricing-page-data.js";
import { pricedPerGuest } from "./contract-db.mjs";
import { getPool } from "./venue-db.mjs";

/** The visitor's choices, written the way staff read them on the lead. */
export function bookNowNote(title, { cart, contact, link = "" }) {
  const quote = buildEstimate(cart);
  const guests = quote.hourly || pricedPerGuest(quote) ? quote.guestCount : null;
  const note = [
    `Book Now: ${title}`,
    `Name: ${contact.name}`,
    `Email: ${contact.email}`,
    contact.phone ? `Phone: ${contact.phone}` : "",
    `Event date: ${cart.venue.date}`,
    `Rental time: ${quote.hours.label}`,
    `Guests: ${guests ?? "not chosen yet"}`,
    ...quote.lines.map((line) => `- ${line.name}: ${line.quantity > 1 ? `${line.quantity} × ${formatUSD(line.unitPrice)} = ` : ""}${formatUSD(line.total)}`),
    quote.catering.name ? "" : "Catering: none chosen",
    `Estimated total: ${formatUSD(quote.totals.grandTotal)}`,
    `Deposit: ${formatUSD(quote.deposit)}`,
    link ? `Proposal: ${link}` : "",
  ].filter(Boolean).join("\n");
  return { name: contact.name, email: contact.email, phone: contact.phone || "", date: cart.venue.date, guests, note };
}

/** A failure here is logged and never stops the visitor's booking. */
export async function recordLead({ eventId = null, name, email, date, guests = null, phone = "", note }, db) {
  try {
    await (db || getPool()).query(
      `select booking_record_lead($1::bigint, $2, $3, $4::date, $5::integer, $6, $7)`,
      [eventId, String(name || "").trim().slice(0, 120), String(email || "").trim().slice(0, 180), date, guests, phone, note.slice(0, 6000)],
    );
  } catch (error) {
    console.error("Lead was not saved to Command Center:", error.message);
  }
}

/** A hold or checkout moves the project and its lead to Proposal Sent. A failure is logged and never stops the booking. */
export async function markCheckedOut(eventId, db) {
  if (!eventId) return;
  try {
    await (db || getPool()).query(`select booking_checkout_stage($1::bigint)`, [eventId]);
  } catch (error) {
    console.error("Checkout stage was not saved to Command Center:", error.message);
  }
}

/**
 * Book Now checkout opens the Venue Marketing contract.
 * The date stays a hold until the contract is signed and the deposit is paid.
 * Card payment happens on the Command Center payment portal, in Stripe test mode.
 */

import { Resend } from "resend";
import { bookingApiAllowed } from "../../booking/availability.mjs";
import { openBookNowContract } from "../../booking/contract-db.mjs";
import { buildEstimate, formatUSD } from "../../package-builder/src/js/pricing-page-data.js";

async function readBody(req) {
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  if (req.body && typeof req.body === "object") return req.body;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

async function notifyBookings({ cart, contact, quoteNumber, deposit, dateOnHold }) {
  if (!process.env.RESEND_API_KEY) return;
  const quote = buildEstimate(cart);
  const resend = new Resend(process.env.RESEND_API_KEY);
  const fromAddress = process.env.FROM_EMAIL
    ? `Stone House Events <${process.env.FROM_EMAIL}>`
    : "Stone House Events <onboarding@resend.dev>";
  const adminEmails = process.env.ADMIN_EMAILS
    ? process.env.ADMIN_EMAILS.split(",").map((email) => email.trim())
    : ["bookings@stonehouse.io"];
  const html = `<p>${contact.name} opened a Book Now contract for ${cart.venue.date}.</p>
    <p>${quote.guestCount} guests. Contract deposit ${formatUSD(deposit)}.</p>
    <p>The date is not reserved until the contract is signed and the deposit is paid.</p>
    ${dateOnHold ? "<p>Another party already has a hold on this date. They have 24 hours to sign after this contract is signed. No deposit is due until then.</p>" : ""}
    <p>${contact.email} · ${contact.phone}</p>`;
  await resend.emails.send({
    from: fromAddress,
    to: adminEmails,
    reply_to: contact.email,
    subject: `Book Now contract: ${contact.name} — ${cart.venue.date}`,
    html,
  });
}

export default async function handler(req, res) {
  const host = req.headers.host || "";
  if (!bookingApiAllowed(host)) {
    return res.status(404).json({ error: "Not found." });
  }
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });

  try {
    const { cart, contact } = await readBody(req);
    const opened = await openBookNowContract({ cart, contact });
    const quoteNumber = `WC-${Date.now().toString(36).toUpperCase()}`;
    await notifyBookings({ cart, contact, quoteNumber, deposit: opened.deposit, dateOnHold: opened.dateOnHold }).catch((error) => {
      console.error("Book Now notice failed:", error.message);
    });
    return res.status(200).json({
      success: true,
      quoteNumber,
      reserved: false,
      ...opened,
      message: opened.contractStatus === "signed" && opened.dateOnHold
        ? "This contract is already signed. The date still has another party's hold, so nothing is due yet."
        : opened.contractStatus === "signed"
        ? "This contract is already signed. Pay the deposit on the payment portal."
        : opened.dateOnHold
        ? "Review the contract and type your name to sign. Nothing is due until your date is confirmed."
        : "Review the contract and type your name to sign. The date is not reserved until the deposit is paid.",
    });
  } catch (error) {
    const status = error.status || 500;
    console.error("Book Now checkout error:", error.message);
    return res.status(status).json({
      error: status === 500 ? "Could not open the contract. Please contact bookings@stonehouse.io" : error.message,
    });
  }
}

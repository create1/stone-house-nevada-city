/** Emails for the Book Now contract. Each one resolves to false when email is not configured or fails. */

import { Resend } from "resend";
import { formatUSD } from "../package-builder/src/js/pricing-page-data.js";

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function longDate(iso) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
  });
}

function pacificTime(value) {
  return `${new Date(value).toLocaleString("en-US", {
    timeZone: "America/Los_Angeles", weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit",
  })} Pacific`;
}

function bookingsInbox() {
  return process.env.ADMIN_EMAILS
    ? process.env.ADMIN_EMAILS.split(",").map((email) => email.trim())
    : ["bookings@stonehouse.io"];
}

export function senderAddress() {
  return process.env.RESEND_FROM_EMAIL || "Stone House <admin@stonehouse.io>";
}

async function send(message) {
  if (!process.env.RESEND_API_KEY) return false;
  try {
    const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: senderAddress(),
      ...message,
    });
    if (error) console.error("Contract email failed:", error.message);
    return !error;
  } catch (error) {
    console.error("Contract email failed:", error.message);
    return false;
  }
}

export function sendContractLink({ email, date, url }) {
  return send({
    to: [email],
    reply_to: bookingsInbox()[0],
    subject: `Your Stone House contract for ${longDate(date)}`,
    html: `<p>Use this private link to open your Stone House contract for ${longDate(date)}.</p>
      <p><a href="${escapeHtml(url)}">Open your contract</a></p>
      <p>Anyone with the link can open the contract, so keep it to yourself.</p>`,
  });
}

export function sendContractOpened({ contact, date, guestCount, deposit, dateOnHold }) {
  return send({
    to: bookingsInbox(),
    reply_to: contact.email,
    subject: `Book Now contract: ${contact.name} — ${date}`,
    html: `<p>${escapeHtml(contact.name)} opened a Book Now contract for ${longDate(date)}.</p>
      <p>${guestCount} guests. Contract deposit ${formatUSD(Number(deposit))}.</p>
      <p>The date is not reserved until the contract is signed and the deposit is paid.</p>
      ${dateOnHold ? "<p>Another party already has a hold on this date. They have 24 hours to sign after this contract is signed. No deposit is due until then.</p>" : ""}
      <p>${escapeHtml(contact.email)} · ${escapeHtml(contact.phone)}</p>`,
  });
}

/** Sends the client their signed copy and tells bookings. Returns whether the client's copy went out. */
export async function sendSignedCopies(contract, url) {
  const next = contract.dateOnHold
    ? `<p>Another party has a hold on this date. They have until ${pacificTime(contract.holdDeadline)} to sign. If they don’t, the date is yours. You don’t pay anything until your date is confirmed.</p>`
    : `<p>Next: pay the ${formatUSD(contract.deposit)} deposit. The date is not reserved until the deposit is received.</p>`;
  const [clientSent] = await Promise.all([
    contract.email ? send({
      to: [contract.email],
      reply_to: bookingsInbox()[0],
      subject: `Your signed Stone House contract for ${longDate(contract.date)}`,
      html: `<p>${escapeHtml(contract.signedByName)}, this is your signed copy.</p>
        ${next}
        <p><a href="${escapeHtml(url)}">Open your contract</a></p>
        <hr><pre style="white-space:pre-wrap;font-family:Georgia,serif">${escapeHtml(contract.contractBody)}</pre>`,
    }) : false,
    send({
      to: bookingsInbox(),
      ...(contract.email ? { reply_to: contract.email } : {}),
      subject: `${contract.dateOnHold ? "Hold: 24 hours started" : "Contract signed"}: ${contract.signedByName} — ${contract.date}`,
      html: `<p>${escapeHtml(contract.signedByName)} signed a contract for ${longDate(contract.date)}.</p>
        ${contract.dateOnHold
          ? `<p><strong>Another party has a hold on this date.</strong> Tell them they have until ${pacificTime(contract.holdDeadline)} to sign. If they don’t, release their hold. This client’s contract link will then show the ${formatUSD(contract.deposit)} deposit.</p>`
          : `<p>The ${formatUSD(contract.deposit)} deposit is due next.</p>`}
        ${contract.mediaOptOut ? "<p><strong>Photo and video:</strong> the client opted out of Section 28 when they signed.</p>" : ""}
        <p><a href="${escapeHtml(url)}">Open the contract</a></p>`,
    }),
  ]);
  return clientSent;
}

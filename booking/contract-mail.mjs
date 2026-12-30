/** Emails for the Book Now contract. Each one resolves to false when email is not configured or fails. */

import { Resend } from "resend";
import { CALL_URL } from "../api/booking-links.js";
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

export function sendContractOpened({ contact, date, deposit, ahead }) {
  return send({
    to: bookingsInbox(),
    reply_to: contact.email,
    subject: `Book Now contract: ${contact.name} — ${date}`,
    html: `<p>${escapeHtml(contact.name)} opened a Book Now contract for ${longDate(date)}. The date is on hold for them.</p>
      <p>Contract deposit ${formatUSD(Number(deposit))}. The date is not reserved until the contract is signed and the deposit is paid.</p>
      ${ahead ? "<p>Another party already has a hold on this date. Their 24 hours start if this contract is signed.</p>" : ""}
      <p>${escapeHtml(contact.email)}${contact.phone ? `<br>${escapeHtml(contact.phone)}` : ""}</p>`,
  });
}

const greeting = (name) => `<p>Hi ${escapeHtml(String(name || "").trim().split(/\s+/)[0] || "there")},</p>`;
const button = (url, label) => `<p><a href="${escapeHtml(url)}" style="display:inline-block;background:#8a6a2c;color:#fff;padding:12px 20px;text-decoration:none">${label}</a></p>`;
const privateLink = "<p>This link is private to you, so please don’t forward it.</p>";
const signoff = "<p>Questions? Reply to this email or write to bookings@stonehouse.io.<br>Stone House, Nevada City</p>";

function toClient(email, subject, html) {
  return send({ to: [email], reply_to: bookingsInbox()[0], subject, html });
}

/** Hold Your Date asks for a call. The date is not held yet. */
export function sendHoldRequested({ email, name, date }) {
  return toClient(email, `Schedule a call to hold ${longDate(date)} at Stone House`, `${greeting(name)}
    <p>We have your request for <strong>${longDate(date)}</strong>. The date is not held yet.</p>
    <p>Schedule a call with our team. We hold the date after we talk.</p>
    ${button(CALL_URL, "Schedule a call")}
    <p>Ready to book now? You can sign the contract and pay the deposit on Book Now.</p>${signoff}`);
}

/** Tells bookings a guest asked to hold a date and still needs a call. */
export function sendHoldRequestNotice({ contact, date }) {
  return send({
    to: bookingsInbox(),
    reply_to: contact.email,
    subject: `Hold request, call first: ${contact.name} — ${date}`,
    html: `<p>${escapeHtml(contact.name)} asked to hold ${longDate(date)}. The date is not held. Schedule the call, then place the hold.</p>
      <p>${escapeHtml(contact.email)}${contact.phone ? `<br>${escapeHtml(contact.phone)}` : ""}</p>`,
  });
}

/** Sent for Hold Your Date. No contract goes out until the client chooses to book. */
export function sendHoldPlaced({ email, name, date, url, ahead = false }) {
  return toClient(email, `Your hold on ${longDate(date)} at Stone House`, `${greeting(name)}
    <p>You have a hold on <strong>${longDate(date)}</strong>. There is nothing to sign or pay for a hold.</p>
    <ul>
      <li>A hold is not a booking. The date is yours once you book: sign your contract and pay the deposit.</li>
      <li>Someone else can still book the same date. If they sign, we email you right away.</li>
      <li>You then have <strong>24 hours from that email</strong> to book.</li>
      <li>If you don’t book in time, your hold ends and the date goes to them.</li>
    </ul>
    ${ahead ? "<p><strong>Another party has an earlier hold on this date.</strong> Their hold comes first.</p>" : ""}
    <p><strong>To finalize the hold on your date, schedule a call with our team.</strong></p>
    ${button(CALL_URL, "Schedule a call")}
    <p>Ready to sign now? <a href="${escapeHtml(url)}">Book your date</a>.</p>${privateLink}${signoff}`);
}

export function sendHoldNotice({ contact, date, ahead }) {
  return send({
    to: bookingsInbox(),
    reply_to: contact.email,
    subject: `Book Now hold: ${contact.name} — ${date}`,
    html: `<p>${escapeHtml(contact.name)} put a hold on ${longDate(date)}. They have not been sent a contract.</p>
      ${ahead ? "<p>Another party already has a hold on this date.</p>" : ""}
      <p>${escapeHtml(contact.email)}${contact.phone ? `<br>${escapeHtml(contact.phone)}` : ""}</p>`,
  });
}

/** Sent when a hold is made. */
export function sendHoldRules({ email, name, date, url, ahead = false }) {
  return toClient(email, `Your hold on ${longDate(date)} at Stone House`, `${greeting(name)}
    <p>You have a hold on <strong>${longDate(date)}</strong>. Here is how holds work:</p>
    <ul>
      <li>A hold is not a booking. The date is yours once you sign your contract and pay the deposit.</li>
      <li>Someone else can still sign a contract for the same date. If they do, we email you right away.</li>
      <li>You then have <strong>24 hours from that email</strong> to sign your contract.</li>
      <li>If you don’t sign in time, your hold ends and the date goes to them.</li>
    </ul>
    ${ahead ? "<p><strong>Another party has an earlier hold on this date.</strong> When you sign, they get 24 hours to sign theirs. If they don’t, the date is yours. You don’t pay anything until your date is confirmed.</p>" : "<p>You can sign any time to make the date yours.</p>"}
    ${button(url, "Sign your contract")}${privateLink}${signoff}`);
}

/** Sent when someone behind them in line signs. */
export function sendHoldDeadline({ email, name, date, deadline, url }) {
  return toClient(email, `24 hours to keep ${longDate(date)} at Stone House`, `${greeting(name)}
    <p>Someone else has signed a contract for <strong>${longDate(date)}</strong>, the date you have on hold.</p>
    <p>Your hold comes first. To keep the date, sign your contract by <strong>${pacificTime(deadline)}</strong>.</p>
    <p>If you don’t sign by then, your hold ends and the date goes to the other party.</p>
    ${button(url, "Sign and keep your date")}${privateLink}${signoff}`);
}

export function sendHoldEnded({ email, name, date }) {
  return toClient(email, `Your hold on ${longDate(date)} has ended`, `${greeting(name)}
    <p>We didn’t receive your signed contract within 24 hours, so your hold on ${longDate(date)} has ended and the date has gone to the other party.</p>
    <p>We’d love to find you another date. Reply to this email and we’ll help.</p>${signoff}`);
}

/** Sent when a signed party who was waiting gets the date. */
export async function sendDateWon({ email, name, date, url, afterHold }) {
  const [sent] = await Promise.all([
    toClient(email, `${longDate(date)} is yours: pay your deposit`, `${greeting(name)}
      <p>${afterHold ? "The other party didn’t sign in time" : "The other party’s hold has ended"}, so <strong>${longDate(date)}</strong> is confirmed for you.</p>
      <p>Please pay your deposit within 72 hours to reserve it.</p>
      ${button(url, "Pay your deposit")}${privateLink}${signoff}`),
    send({
      to: bookingsInbox(),
      reply_to: email,
      subject: `Date confirmed: ${name} — ${date}`,
      html: `<p>The hold ahead of ${escapeHtml(name)} ended, so ${longDate(date)} is now booked for them. Their deposit is due within 72 hours.</p>
        <p>${escapeHtml(email)}</p>`,
    }),
  ]);
  return sent;
}

export function sendDateLost({ email, name, date }) {
  return toClient(email, `${longDate(date)} has been booked`, `${greeting(name)}
    <p>The party with the earlier hold signed their contract, so ${longDate(date)} is booked for them. You don’t owe anything.</p>
    <p>We’d love to find you another date. Reply to this email and we’ll help.</p>${signoff}`);
}

export function sendPaid({ email, name, date, url }) {
  return toClient(email, `You’re booked for ${longDate(date)}`, `${greeting(name)}
    <p>We received your deposit. <strong>${longDate(date)}</strong> is reserved for you.</p>
    <p>When you’re ready, tell us about your day. You can save what you know now and come back to add more.</p>
    ${button(url, "Fill in your event details")}${privateLink}${signoff}`);
}

export function sendDetails({ name, email, date, summary, url }) {
  return send({
    to: bookingsInbox(),
    reply_to: email,
    subject: `Event details: ${name} — ${date}`,
    html: `<p>${escapeHtml(name)} filled in their details for ${longDate(date)}. They are saved on the event in Command Center.</p>
      <pre style="white-space:pre-wrap;font-family:Arial,sans-serif">${escapeHtml(summary)}</pre>
      <p><a href="${escapeHtml(url)}">Open the booking</a></p>`,
  });
}

function aheadNote(party) {
  const who = `${escapeHtml(party.name || "A party with no name")}${party.email ? ` (${escapeHtml(party.email)})` : ""}`;
  if (party.sent) return `<li>${who}: emailed. They have 24 hours to sign, then their hold ends by itself.</li>`;
  if (!party.live) return `<li>${who}: <strong>not contacted.</strong> This is a preview, so real leads are left alone.</li>`;
  return `<li>${who}: <strong>please contact them.</strong> ${party.email ? "The email could not be sent automatically" : "There is no email on file"}, so their hold stays until you end it.</li>`;
}

/** Sends the client their signed copy and tells bookings. Returns whether the client's copy went out. */
export async function sendSignedCopies(contract, url, ahead = []) {
  const next = contract.dateOnHold
    ? `<p>Another party has a hold on this date. ${contract.holdDeadline
      ? `They have until ${pacificTime(contract.holdDeadline)} to sign.`
      : "They have 24 hours to sign once we reach them."} If they don’t, the date is yours and we’ll email you. You don’t pay anything until your date is confirmed.</p>`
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
      subject: `${contract.dateOnHold ? "Contract signed behind a hold" : "Contract signed"}: ${contract.signedByName} — ${contract.date}`,
      html: `<p>${escapeHtml(contract.signedByName)} signed a contract for ${longDate(contract.date)}.</p>
        ${contract.dateOnHold
          ? `<p>Ahead of them on this date:</p><ul>${ahead.map(aheadNote).join("")}</ul>`
          : `<p>The ${formatUSD(contract.deposit)} deposit is due next.</p>`}
        <p><a href="${escapeHtml(url)}">Open the contract</a></p>`,
    }),
  ]);
  return clientSent;
}

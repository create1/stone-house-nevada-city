import crypto from "node:crypto";
import { postCrmIntake } from "../api/crm-lead.js";

const TEAM_EMAIL = "bookings@stonehouse.io";
const HEADINGS = {
  BOOKING_CREATED: "booked",
  BOOKING_RESCHEDULED: "rescheduled",
  BOOKING_CANCELLED: "cancelled",
};

export function validSignature(rawBody, signature, secret) {
  if (!secret || !signature) return false;
  const expected = Buffer.from(crypto.createHmac("sha256", secret).update(rawBody).digest("hex"));
  const given = Buffer.from(String(signature));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

export function readBooking(event) {
  const status = HEADINGS[event?.triggerEvent];
  if (!status) return null;
  const booking = event.payload || {};
  const answers = Object.values(booking.responses || {});
  const answer = (pattern) => {
    const found = answers.find((item) => pattern.test(String(item?.label || "")));
    return found?.value == null ? "" : String(found.value).trim().slice(0, 200);
  };
  const guest = booking.attendees?.[0] || {};
  return {
    status,
    kind: /\b(call|phone)\b/i.test(`${booking.type} ${booking.title}`) ? "Call" : "Tour",
    name: String(guest.name || "").trim(),
    email: String(guest.email || "").trim().toLowerCase(),
    phone: String(guest.phoneNumber || booking.responses?.attendeePhoneNumber?.value || "").trim(),
    start: booking.startTime || "",
    eventDate: answer(/date/i),
    eventType: answer(/event type|type of event/i),
    guestCount: answer(/guest/i),
    budget: answer(/budget/i),
    joining: answer(/joining|who.?s coming|who is coming/i),
  };
}

export function pacificTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  const text = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
  return `${text} PT`;
}

export function summary(booking) {
  return [
    `${booking.kind} ${booking.status}: ${booking.name || booking.email}`,
    pacificTime(booking.start),
    [booking.email, booking.phone].filter(Boolean).join(" · "),
    booking.eventType ? `Event: ${booking.eventType}` : "",
    booking.eventDate ? `Event date: ${booking.eventDate}` : "",
    booking.guestCount ? `Guests: ${booking.guestCount}` : "",
    booking.budget ? `Budget: ${booking.budget}` : "",
    booking.joining ? `Joining: ${booking.joining}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

async function tellTeam(text) {
  const chat = process.env.TOUR_CHAT_WEBHOOK_URL;
  const response = chat
    ? await fetch(chat, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(10000),
      })
    : await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM_EMAIL || "Stone House <bookings@stonehouse.io>",
          to: [TEAM_EMAIL],
          subject: text.split("\n")[0],
          text,
        }),
        signal: AbortSignal.timeout(10000),
      });
  if (!response.ok) throw new Error(`team notice returned ${response.status}`);
}

export async function handleBooking(booking) {
  const results = {};
  // The command center takes leads, not appointment changes, so later changes only notify the team.
  if (booking.status === "booked") {
    const crm = await postCrmIntake({
      form_type: "Tour and call booking",
      source: "Website tour booking",
      page_url: "https://www.stonehouse.io/tour",
      name: booking.name,
      email: booking.email,
      phone: booking.phone,
      event_type: booking.eventType,
      event_date: booking.eventDate,
      guest_count: booking.guestCount,
      budget: booking.budget,
      notes: summary(booking),
    }).catch((error) => ({ crm: `error: ${error.message}` }));
    results.crm = crm.crm;
    results.tripleseat = crm.tripleseat || "skipped";
  }
  const failed = results.crm && results.crm !== "ok";
  const warning = failed ? "\nNOT saved to the command center. Please add it by hand." : "";
  await tellTeam(summary(booking) + warning);
  results.team = "ok";
  return results;
}

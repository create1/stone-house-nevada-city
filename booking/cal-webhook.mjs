import crypto from "node:crypto";

// Ashtyn gives the tours, and Cal.com only puts them on the bookings@ calendar.
const TEAM_EMAILS = ["bookings@stonehouse.io", "ashtyn@stonehouse.io"];
const CRM_URL = process.env.CRM_APPOINTMENT_URL || "https://crm.stonehouse.io/api/webhooks/appointment";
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
    uid: String(booking.uid || ""),
    previousUid: String(booking.rescheduleUid || ""),
    kind: /\b(call|phone)\b/i.test(`${booking.type} ${booking.title}`) ? "Call" : "Tour",
    name: String(guest.name || "").trim(),
    email: String(guest.email || "").trim().toLowerCase(),
    // Calls collect the number to ring as the location; tours have their own phone field.
    phone: String(
      guest.phoneNumber
        || booking.responses?.attendeePhoneNumber?.value
        || booking.responses?.location?.value?.optionValue
        || "",
    ).trim(),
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

async function emailTeam(text) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM_EMAIL || "Stone House <bookings@stonehouse.io>",
      to: TEAM_EMAILS,
      subject: text.split("\n")[0],
      text,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`team email returned ${response.status}`);
}

// The command center finds or creates the guest's lead and keeps their tour or call time current.
async function saveToCommandCenter(booking) {
  const secret = process.env.CRM_LEAD_INTAKE_SECRET || process.env.LEAD_INTAKE_SECRET;
  const response = await fetch(CRM_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(secret ? { Authorization: `Bearer ${secret}` } : {}),
    },
    body: JSON.stringify({
      source: "website-booking",
      action: booking.status,
      kind: booking.kind.toLowerCase(),
      uid: booking.uid,
      rescheduleUid: booking.previousUid,
      start: booking.start,
      name: booking.name,
      email: booking.email,
      phone: booking.phone,
      eventType: booking.eventType,
      eventDate: booking.eventDate,
      guestCount: booking.guestCount,
      budget: booking.budget,
      notes: summary(booking),
    }),
    signal: AbortSignal.timeout(25000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.saved !== true) throw new Error(`command center returned ${response.status}`);
  return data;
}

export async function handleBooking(booking) {
  const results = {};
  try {
    const saved = await saveToCommandCenter(booking);
    results.crm = "ok";
    results.tripleseat = saved.tripleseat || "skipped";
  } catch (error) {
    console.error("Command center did not save the booking:", error.message);
    results.crm = `error: ${error.message}`;
  }
  const warning = results.crm === "ok" ? "" : "\nNOT saved to the command center. Please update it by hand.";
  await emailTeam(summary(booking) + warning);
  results.team = "ok";
  return results;
}

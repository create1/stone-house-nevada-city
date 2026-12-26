import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { POST } from "../api/cal-booking.js";

const event = (triggerEvent) => JSON.stringify({
  triggerEvent,
  payload: {
    title: "Stone House Tour between Stone House and Test Visitor",
    type: "tour",
    startTime: "2027-01-05T19:00:00Z",
    attendees: [{ name: "Test Visitor", email: "Test@Example.com", phoneNumber: "+15305550100" }],
    responses: {
      "Event-date": { label: "Event date", value: "2027-06-12" },
      "Estimated-guest-count": { label: "Estimated guest count", value: "120" },
    },
  },
});

async function send(raw, { signWith = "secret", crm = { saved: true, tripleseat: "ok" } } = {}) {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(options.body) });
    return Response.json(String(url).includes("crm.") ? crm : { id: "email" });
  };
  process.env.CALCOM_WEBHOOK_SECRET = "secret";
  try {
    const signature = crypto.createHmac("sha256", signWith).update(raw).digest("hex");
    const response = await POST(new Request("https://www.stonehouse.io/api/cal-booking", {
      method: "POST",
      headers: { "x-cal-signature-256": signature },
      body: raw,
    }));
    return { status: response.status, calls };
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.CALCOM_WEBHOOK_SECRET;
  }
}

test("a new tour goes to the command center and then emails the team", async () => {
  const { status, calls } = await send(event("BOOKING_CREATED"));
  assert.equal(status, 200);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/api\/webhooks\/appointment$/);
  assert.equal(calls[0].body.source, "website-booking");
  assert.equal(calls[0].body.action, "booked");
  assert.equal(calls[0].body.kind, "tour");
  assert.equal(calls[0].body.email, "test@example.com");
  assert.equal(calls[0].body.eventDate, "2027-06-12");
  assert.equal(calls[0].body.guestCount, "120");
  assert.deepEqual(calls[1].body.to, ["bookings@stonehouse.io", "ashtyn@stonehouse.io"]);
  assert.match(calls[1].body.text, /^Tour booked: Test Visitor\nTue, Jan 5, 2027, 11:00 AM PT/);
});

test("a cancellation is removed in the command center and emails the team", async () => {
  const { calls } = await send(event("BOOKING_CANCELLED"));
  assert.equal(calls[0].body.action, "cancelled");
  assert.match(calls[1].body.text, /^Tour cancelled/);
  assert.doesNotMatch(calls[1].body.text, /NOT saved/);
});

test("a reschedule tells the command center both booking ids", async () => {
  const raw = JSON.parse(event("BOOKING_RESCHEDULED"));
  Object.assign(raw.payload, { uid: "new-uid", rescheduleUid: "old-uid" });
  const { calls } = await send(JSON.stringify(raw));
  assert.equal(calls[0].body.uid, "new-uid");
  assert.equal(calls[0].body.rescheduleUid, "old-uid");
});

test("the team is warned when the command center does not save", async () => {
  const { status, calls } = await send(event("BOOKING_CREATED"), { crm: { texted: false } });
  assert.equal(status, 200);
  assert.match(calls[1].body.text, /NOT saved to the command center/);
});

test("an unsigned or forged request does nothing", async () => {
  const { status, calls } = await send(event("BOOKING_CREATED"), { signWith: "guess" });
  assert.equal(status, 401);
  assert.equal(calls.length, 0);
});

test("a call keeps the number to ring", async () => {
  const raw = JSON.stringify({
    triggerEvent: "BOOKING_CREATED",
    payload: {
      title: "Stone House Call between Stone House and Test Visitor",
      type: "call",
      startTime: "2027-01-05T19:00:00Z",
      attendees: [{ name: "Test Visitor", email: "test@example.com" }],
      responses: { location: { label: "location", value: { value: "phone", optionValue: "+15305550100" } } },
    },
  });
  const { calls } = await send(raw);
  assert.equal(calls[0].body.phone, "+15305550100");
  assert.match(calls[1].body.text, /^Call booked: Test Visitor/);
});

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

async function send(raw, { signWith = "secret" } = {}) {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(options.body) });
    return Response.json({ success: true, tripleseat: "ok" });
  };
  process.env.CALCOM_WEBHOOK_SECRET = "secret";
  process.env.TOUR_CHAT_WEBHOOK_URL = "https://chat.example/hook";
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
    delete process.env.TOUR_CHAT_WEBHOOK_URL;
  }
}

test("a new tour goes to the command center and then tells the team", async () => {
  const { status, calls } = await send(event("BOOKING_CREATED"));
  assert.equal(status, 200);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.email, "test@example.com");
  assert.equal(calls[0].body.eventDate, "2027-06-12");
  assert.equal(calls[0].body.guestCount, "120");
  assert.match(calls[1].body.text, /^Tour booked: Test Visitor\nTue, Jan 5, 2027, 11:00 AM PT/);
});

test("a cancellation only tells the team", async () => {
  const { calls } = await send(event("BOOKING_CANCELLED"));
  assert.equal(calls.length, 1);
  assert.match(calls[0].body.text, /^Tour cancelled/);
});

test("an unsigned or forged request does nothing", async () => {
  const { status, calls } = await send(event("BOOKING_CREATED"), { signWith: "guess" });
  assert.equal(status, 401);
  assert.equal(calls.length, 0);
});

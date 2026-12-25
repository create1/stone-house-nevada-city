import assert from "node:assert/strict";
import test from "node:test";
import { sendSignedCopies } from "./contract-mail.mjs";

const contract = {
  contractToken: "a".repeat(36), contractBody: "EVENT CONTRACT\nFull text", signedByName: "Ada <b>Lovelace</b>",
  date: "2027-01-02", email: "ada@example.com", deposit: 5000, dateOnHold: true,
  holdDeadline: "2027-01-01T03:30:00.000Z", mediaOptOut: true,
};

async function capture(run) {
  const { fetch } = globalThis;
  const { RESEND_API_KEY, RESEND_FROM_EMAIL } = process.env;
  const sent = [];
  process.env.RESEND_API_KEY = "test";
  process.env.RESEND_FROM_EMAIL = "Stone House <events@example.com>";
  globalThis.fetch = async (_url, options) => {
    sent.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ id: "1" }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    return { result: await run(), sent };
  } finally {
    globalThis.fetch = fetch;
    for (const [key, value] of Object.entries({ RESEND_API_KEY, RESEND_FROM_EMAIL })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("signing on a held date emails the client a copy and tells bookings the deadline", async () => {
  const { result, sent } = await capture(() => sendSignedCopies(contract, "https://example.com/book-now#contract=x"));
  assert.equal(result, true);
  assert.equal(sent.length, 2);
  const client = sent.find((mail) => mail.to.includes("ada@example.com"));
  const bookings = sent.find((mail) => mail !== client);
  assert.equal(client.from, "Stone House <events@example.com>");
  assert.match(client.html, /Full text/);
  assert.match(client.html, /don’t pay anything until your date is confirmed/);
  assert.doesNotMatch(client.html, /<b>Lovelace/);
  assert.match(bookings.subject, /^Hold: 24 hours started/);
  assert.match(bookings.html, /Thursday, December 31 at 7:30 PM Pacific/);
  assert.match(bookings.html, /opted out of Section 28/);
});

test("without an email key nothing is claimed as sent", async () => {
  const { RESEND_API_KEY } = process.env;
  delete process.env.RESEND_API_KEY;
  assert.equal(await sendSignedCopies(contract, "https://example.com"), false);
  if (RESEND_API_KEY !== undefined) process.env.RESEND_API_KEY = RESEND_API_KEY;
});

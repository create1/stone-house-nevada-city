import assert from "node:assert/strict";
import test from "node:test";
import { sendHoldDeadline, sendHoldPlaced, sendHoldRequested, sendHoldRules, sendSignedCopies } from "./contract-mail.mjs";

const contract = {
  contractToken: "a".repeat(36), contractBody: "EVENT CONTRACT\nFull text", signedByName: "Ada <b>Lovelace</b>",
  date: "2027-01-02", email: "ada@example.com", deposit: 5000, dateOnHold: true,
  holdDeadline: "2027-01-01T03:30:00.000Z",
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
  const { result, sent } = await capture(() => sendSignedCopies(contract, "https://example.com/book-now#contract=x", [
    { name: "Bea", email: "bea@example.com", sent: true, live: true }, { name: "Cy", email: "", sent: false, live: true },
  ]));
  assert.equal(result, true);
  assert.equal(sent.length, 2);
  const client = sent.find((mail) => mail.to.includes("ada@example.com"));
  const bookings = sent.find((mail) => mail !== client);
  assert.equal(client.from, "Stone House <events@example.com>");
  assert.match(client.html, /Full text/);
  assert.match(client.html, /don’t pay anything until your date is confirmed/);
  assert.doesNotMatch(client.html, /<b>Lovelace/);
  assert.match(bookings.subject, /^Contract signed behind a hold/);
  assert.match(client.html, /Thursday, December 31 at 7:30 PM Pacific/);
  assert.match(bookings.html, /Bea \(bea@example\.com\): emailed/);
  assert.match(bookings.html, /Cy: <strong>please contact them/);
});

test("without an email key nothing is claimed as sent", async () => {
  const { RESEND_API_KEY } = process.env;
  delete process.env.RESEND_API_KEY;
  assert.equal(await sendSignedCopies(contract, "https://example.com"), false);
  if (RESEND_API_KEY !== undefined) process.env.RESEND_API_KEY = RESEND_API_KEY;
});

test("the hold emails state the 24-hour rule, the deadline, and the private link", async () => {
  const party = { email: "ada@example.com", name: "Ada Lovelace", date: "2027-01-02", url: "https://example.com/book-now#hold=x" };
  const { sent } = await capture(async () => {
    await sendHoldRules(party);
    await sendHoldDeadline({ ...party, deadline: "2027-01-01T03:30:00.000Z" });
  });
  assert.match(sent[0].html, /24 hours from that email/);
  assert.match(sent[0].html, /date goes to them/);
  assert.match(sent[1].html, /by <strong>Thursday, December 31 at 7:30 PM Pacific/);
  for (const mail of sent) assert.match(mail.html, /book-now#hold=x/);
});

test("Hold Your Date asks for a call and does not say the date is held", async () => {
  const { sent } = await capture(() => sendHoldRequested({ email: "ada@example.com", name: "Ada Lovelace", date: "2027-01-02" }));
  assert.equal(sent.length, 1);
  assert.match(sent[0].html, /The date is not held yet/);
  assert.match(sent[0].html, /href="https:\/\/www\.stonehouse\.io\/call"[^>]*>Schedule a call</);
  assert.doesNotMatch(sent[0].html, /You have a hold/);
});

test("the Hold Your Date email sends no contract to sign", async () => {
  const { sent } = await capture(() => sendHoldPlaced({ email: "ada@example.com", name: "Ada Lovelace", date: "2027-01-02", url: "https://example.com/book-now#hold=x" }));
  assert.equal(sent.length, 1);
  assert.match(sent[0].html, /nothing to sign or pay/);
  assert.match(sent[0].html, />Book your date</);
  assert.match(sent[0].html, /To finalize the hold on your date, schedule a call with our team\./);
  assert.match(sent[0].html, /href="https:\/\/www\.stonehouse\.io\/call"[^>]*>Schedule a call</);
  assert.doesNotMatch(sent[0].html, /Sign your contract<\/a>/);
});

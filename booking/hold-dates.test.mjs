import assert from "node:assert/strict";
import test from "node:test";
import { cleanDetails } from "./contract-db.mjs";
import { canRunClock, expired, lineFor, standing } from "./hold-line.mjs";

const DAY = "2027-03-01";
const row = (id, lead, extra = {}) => ({
  id, lead_id: lead, status: "hold", start_day: DAY, end_day: DAY, extra_dates: [], book_now: true,
  email: `${lead}@example.com`, name: lead, contract_status: "draft", contract_token: `t${id}`, signed_at: null,
  sent_at: null, deadline: null, ...extra,
});

test("an earlier hold comes first and a later one does not get in the way", () => {
  const line = lineFor([row("1", "ada"), row("2", "ben")], DAY);
  assert.deepEqual(standing(line, "2", "ben").ahead.map((party) => party.name), ["ada"]);
  assert.deepEqual(standing(line, "1", "ada").ahead, []);
});

test("a client's own older hold is not another party", () => {
  const line = lineFor([row("1", "ada"), row("2", "ben"), row("3", "ada")], DAY);
  assert.deepEqual(standing(line, "3", "ada").ahead, []);
  assert.equal(line.parties.length, 2);
});

test("the deadline shows only once everyone ahead has been emailed", () => {
  const emailed = { sent_at: "2027-01-01T00:00:00Z", deadline: "2027-01-02T00:00:00Z" };
  const some = lineFor([row("1", "ada", emailed), row("2", "cat"), row("3", "ben")], DAY);
  assert.equal(standing(some, "3", "ben").deadline, "");
  const all = lineFor([row("1", "ada", emailed), row("3", "ben")], DAY);
  assert.equal(standing(all, "3", "ben").deadline, "2027-01-02T00:00:00.000Z");
});

test("a hold ends 24 hours after its email, not before, and never without one", () => {
  const [party] = lineFor([row("1", "ada", { sent_at: "x", deadline: "2027-01-02T00:00:00Z" })], DAY).parties;
  assert.equal(expired(party, Date.parse("2027-01-01T23:59:59Z")), false);
  assert.equal(expired(party, Date.parse("2027-01-02T00:00:00Z")), true);
  assert.equal(expired(lineFor([row("1", "ada")], DAY).parties[0]), false);
});

test("a preview never emails or ends the hold of a lead who did not use Book Now", () => {
  const [lead] = lineFor([row("1", "ada", { book_now: false })], DAY).parties;
  assert.equal(canRunClock(lead, false), false);
  assert.equal(canRunClock(lead, true), true);
  const [mixed] = lineFor([row("1", "ada", { book_now: false }), row("2", "ada")], DAY).parties;
  assert.equal(canRunClock(mixed, false), false);
});

test("holds with no email, or on an event with another date, are left to bookings", () => {
  const [noEmail] = lineFor([row("1", "ada", { email: "" })], DAY).parties;
  assert.equal(canRunClock(noEmail, true), false);
  const interest = [{ title: "Date of interest", startDate: DAY, endDate: DAY }];
  const [otherDate] = lineFor([row("1", "ada", { start_day: "2027-05-01", end_day: "2027-05-01", extra_dates: interest })], DAY).parties;
  assert.equal(canRunClock(otherDate, true), false);
});

test("a booked date is taken for everyone else", () => {
  const line = lineFor([row("1", "ada", { status: "confirmed" }), row("2", "ben")], DAY);
  assert.equal(standing(line, "2", "ben").taken, true);
  assert.equal(standing(line, "1", "ada").taken, false);
});

test("event details keep known fields only and need a phone number", () => {
  assert.throws(() => cleanDetails({ guestCount: "90" }), /phone/);
  assert.throws(() => cleanDetails({ phone: "5305550100", guestCount: "301" }), /Guest count/);
  assert.throws(() => cleanDetails({ phone: "5305550100", guestCount: "79" }, "2027-03-06"), /Saturday needs at least 80/);
  assert.equal(cleanDetails({ phone: "5305550100", guestCount: "79" }, "2027-03-01").details.guestCount, "79");
  const { details, summary } = cleanDetails({ phone: "530-555-0100", guestCount: "90", notes: " Hi ", admin: "yes" });
  assert.deepEqual(details, { phone: "530-555-0100", guestCount: "90", notes: "Hi" });
  assert.match(summary, /^Phone: 530-555-0100\nGuest count: 90\nAnything else: Hi$/);
});

test("a seated meal is limited to 150 guests; a cocktail party is not", async () => {
  const { buildEstimate } = await import("../package-builder/src/js/pricing-page-data.js");
  const venue = { date: "2027-05-03" };
  assert.equal(buildEstimate({ guestCount: 200, venue, catering: { proteins: ["chicken"], style: "buffet" } }).maximumGuests, 150);
  assert.equal(buildEstimate({ guestCount: 200, venue, catering: { menu: "cocktail" } }).maximumGuests, 300);
});

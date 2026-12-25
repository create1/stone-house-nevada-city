import assert from "node:assert/strict";
import test from "node:test";
import { heldByAnotherParty } from "./contract-db.mjs";

const events = [
  { id: "1", status: "hold", start_day: "2027-03-01", end_day: "2027-03-01", extra_dates: [] },
  { id: "2", status: "confirmed", start_day: "2027-03-02", end_day: "2027-03-02", extra_dates: [] },
];
const client = {
  async query(_sql, [, , except]) {
    return { rows: events.filter((event) => event.id !== except) };
  },
};

test("another party's hold delays the deposit", async () => {
  assert.equal(await heldByAnotherParty(client, "2027-03-01", 9), true);
});

test("a customer's own hold does not", async () => {
  assert.equal(await heldByAnotherParty(client, "2027-03-01", 1), false);
});

test("open and booked dates are not on hold", async () => {
  assert.equal(await heldByAnotherParty(client, "2027-03-03"), false);
  assert.equal(await heldByAnotherParty(client, "2027-03-02"), false);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { bookNowNote, recordLead } from "./lead-record.mjs";

const cart = {
  guestCount: 100,
  venue: { date: "2027-06-05" },
  catering: { proteins: ["chicken"], style: "buffet" },
  beverages: {},
  addOns: {},
};
const contact = { name: "Ada Lane", email: "ada@example.com", phone: "530-555-0142" };

test("the lead note carries what the visitor chose", () => {
  const lead = bookNowNote("went to checkout", { cart, contact });
  assert.equal(lead.guests, 100);
  assert.equal(lead.date, "2027-06-05");
  assert.equal(lead.phone, "530-555-0142");
  for (const text of ["Ada Lane", "ada@example.com", "530-555-0142", "Rental time:", "Chicken", "Estimated total:", "Deposit:"]) {
    assert.match(lead.note, new RegExp(text));
  }
});

test("a lead that cannot be saved does not stop the booking", async () => {
  const db = { query: async () => { throw new Error("offline"); } };
  await recordLead(bookNowNote("proposal saved", { cart, contact }), db);
});

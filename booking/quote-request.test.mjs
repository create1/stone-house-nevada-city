import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRequestEmail } from "../api/wedding/quote.js";

const cart = {
  guestCount: 100,
  venue: { date: "2027-06-05" },
  catering: { proteins: ["chicken"], style: "buffet" },
  beverages: {},
  addOns: {},
};
const contact = { name: "Ada Lane", email: "ada@example.com", phone: "530-555-0142" };

test("a hold request email asks the client to schedule a call and does not say the date is held", () => {
  const html = buildRequestEmail({
    cart,
    contact,
    quoteNumber: "HR-TEST",
    kind: "hold",
    link: "https://www.stonehouse.io/book-now#proposal=x",
  });
  assert.match(html, /Hi Ada Lane,/);
  assert.match(html, /This date is not held yet/);
  assert.match(html, /You have to confirm the hold with a call/);
  assert.match(html, /Schedule a Call/);
  assert.match(html, /https:\/\/www\.stonehouse\.io\/call/);
  assert.match(html, /530-555-0142/);
  assert.doesNotMatch(html, /You have a hold/);
});

test("a saved proposal email still says the date is not reserved", () => {
  const html = buildRequestEmail({
    cart,
    contact,
    quoteNumber: "SP-TEST",
    kind: "quote",
    link: "https://www.stonehouse.io/book-now#proposal=x",
  });
  assert.match(html, /Saving a proposal does not reserve the date/);
  assert.match(html, /To hold and finalize your date, schedule a call with our team/);
  assert.match(html, /Schedule a call/);
});

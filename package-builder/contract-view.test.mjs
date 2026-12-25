import assert from "node:assert/strict";
import test from "node:test";
import { buildVenueContract } from "../booking/contract-document.mjs";
import { MEDIA_OPT_OUT } from "../booking/contract-db.mjs";
import { contractFacts, contractHTML } from "./src/js/contract-view.js";

const contract = (name = "Ada Lovelace") => `${buildVenueContract({
  eventName: name, clientName: name, email: "ada@example.com", phone: "5302655050",
  eventDate: "2027-03-01", startsAt: "2027-03-01T19:00:00.000Z", endsAt: "2027-03-02T07:00:00.000Z",
  venue: "Stone House", eventType: "Wedding", guests: "80", serviceFeeRate: 22, salesTaxRate: 8.875,
  lines: [
    { section: "Venue", description: "12-hour full building rental", quantity: 1, unitPrice: 6500, taxable: false, serviceFee: false },
    { section: "Catering", description: "Side: Truffle Mac & Cheese", quantity: 80, unitPrice: 6 },
  ],
}).body}\n\n${MEDIA_OPT_OUT}\n\nSigned by: ${name}\nSigned: March 1, 2026 PT`;

const words = (text) => text.split(/\s+/).filter((word) => word && word !== "-");
const visible = (html) => html
  .replace(/<[^>]+>/g, "")
  .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(code));

test("every word of the contract is shown, in order", () => {
  const body = contract();
  const { summary, terms, added } = contractHTML(body);
  assert.deepEqual(words(visible([summary, terms, added].join("\n"))), words(body));
});

test("numbered sections become headings and the opt-out and signature stay out of the terms", () => {
  const { summary, terms, added } = contractHTML(contract());
  assert.match(terms, /<h3>1\. License<\/h3>/);
  assert.match(terms, /<h3>38\. No Modifications; Entire Agreement<\/h3>/);
  assert.match(summary, /<td>\$6,500\.00<\/td>/);
  assert.match(added, /Section 28/);
  assert.match(added, /Signed by:/);
  assert.doesNotMatch(terms, /Signed by:/);
});

test("names are escaped", () => {
  const { summary } = contractHTML(contract("<img src=x onerror=alert(1)>"));
  assert.doesNotMatch(summary, /<img/);
});

test("the key facts come from the contract itself", () => {
  const facts = contractFacts(contract());
  assert.equal(facts.date, "Monday, March 1, 2027");
  assert.equal(facts.guests, "80");
  assert.match(facts.total, /^\$7,\d{3}\.\d{2}$/);
  assert.match(facts.deposit, /^\$3,\d{3}\.\d{2}$/);
});

test("the contract charges $1,000 for outside catering and offers no kitchen use", () => {
  const body = contract();
  const section = body.slice(body.indexOf("10. Catering:"), body.indexOf("10A. Drop-Off"));
  assert.match(section, /outside catering fee of \$1,000\.00/);
  assert.match(section, /may not use Stone House's on-site kitchen\. Kitchen use is not available for any fee\./);
  assert.doesNotMatch(body, /kitchen fee|vetting fee|\$2,000\.00/i);
});

test("the contract says how guest count and menu can change", () => {
  const { summary } = contractHTML(contract());
  assert.match(summary, /<h3>WHAT YOU CAN CHANGE AFTER SIGNING<\/h3>/);
  assert.match(summary, /<li>Add guests: You can raise your guest count until 7 business days before/);
  assert.match(summary, /<li>Change your menu: You can change your menu choices until 14 business days before/);
});

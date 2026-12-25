import assert from "node:assert/strict";
import test from "node:test";
import { proposalHash, readProposal } from "./src/js/proposal-link.js";
import { buildEstimate } from "./src/js/pricing-page-data.js";

const cart = {
  guestCount: 120,
  venue: { date: "2027-05-14", start: 10, end: 24 },
  catering: { menu: null, proteins: ["chicken", "fish"], style: "buffet", sides: [], appetizers: [], dessert: true },
  beverages: { package: null },
  addOns: { penthouse: true, floral: "classic", dj: true },
};

test("a saved proposal link opens with the same choices and price", () => {
  const saved = readProposal(`#${proposalHash({ cart, contact: { name: "Zoë Rivera", email: "zoe@example.com" } })}`);
  assert.equal(saved.name, "Zoë Rivera");
  assert.equal(saved.email, "zoe@example.com");
  assert.deepEqual(buildEstimate(saved.cart), buildEstimate(cart));
});

test("a cut-off or unrelated link is ignored", () => {
  const hash = proposalHash({ cart, contact: {} });
  assert.equal(readProposal(`#${hash.slice(0, 40)}`), null);
  assert.equal(readProposal("#contract=abc"), null);
});

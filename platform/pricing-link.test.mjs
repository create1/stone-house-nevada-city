import assert from "node:assert/strict";
import test from "node:test";
import { isWeddingEvent, pricingKind } from "../api/pricing-kind.js";

test("wedding and private-event forms get their own pricing pages", () => {
  assert.equal(pricingKind("pamphlet_wedding", ""), "wedding");
  assert.equal(pricingKind("pamphlet_other", ""), "event");
  assert.equal(pricingKind("inquiry", ""), "wedding");
  assert.equal(pricingKind("inquiry", "Wedding"), "wedding");
  assert.equal(pricingKind("inquiry", "Corporate Event"), "event");
  assert.equal(pricingKind("inquiry", "Party"), "event");
  assert.equal(pricingKind("contact", ""), "");
  assert.equal(isWeddingEvent("Rehearsal Dinner"), false);
});

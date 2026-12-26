import assert from "node:assert/strict";
import test from "node:test";
import { buildEstimate } from "../package-builder/src/js/pricing-page-data.js";
import { contractLines } from "./contract-db.mjs";
import { buildVenueContract, HOURLY_CONTRACT_NOTICE, CONTRACT_SALES_TAX_RATE, CONTRACT_SERVICE_FEE_RATE } from "./contract-document.mjs";

test("the Venue Marketing contract uses its terms and a 50% deposit before tax", () => {
  const built = buildVenueContract({
    eventName: "Ada Lovelace",
    clientName: "Ada Lovelace",
    email: "ada@example.com",
    phone: "5302655050",
    eventDate: "2027-03-01",
    startsAt: "2027-03-01T19:00:00.000Z",
    endsAt: "2027-03-02T07:00:00.000Z",
    venue: "Stone House",
    areas: "",
    eventType: "Wedding",
    guests: "80",
    lines: [{
      section: "Venue",
      description: "12-hour full building",
      quantity: 1,
      unitPrice: 6500,
      hotelTax: false,
    }],
    serviceFeeRate: CONTRACT_SERVICE_FEE_RATE,
    salesTaxRate: CONTRACT_SALES_TAX_RATE,
    hotelTaxRate: 0,
  });
  assert.match(built.body, /^EVENT CONTRACT/);
  assert.match(built.body, /TERMS AND CONDITIONS/);
  assert.match(built.body, /107 Sacramento St, Nevada City, CA 95959/);
  assert.match(built.body, /The date is not reserved until the deposit is received in full/);
  assert.equal(built.depositCents, 396500);
  assert.match(built.body, /Deposit \(50% before tax\): \$3,965\.00/);
});

test("the contract total matches the Book Now estimate", () => {
  const carts = [
    { catering: {}, addOns: {} },
    { catering: { menu: "outside" }, addOns: { penthouse: true, floral: "classic" } },
    { catering: { proteins: ["chicken", "steak"], style: "plated", sides: ["Rice Pilaf"], dessert: true }, beverages: { package: "premium" }, addOns: { dj: true } },
  ];
  for (const cart of carts) {
    const quote = buildEstimate({ guestCount: 95, venue: { date: "2027-03-01" }, beverages: {}, ...cart });
    const built = buildVenueContract({
      eventName: "Ada Lovelace",
      clientName: "Ada Lovelace",
      eventDate: "2027-03-01",
      venue: "Stone House",
      eventType: "Wedding",
      lines: contractLines(quote),
      serviceFeeRate: CONTRACT_SERVICE_FEE_RATE,
      salesTaxRate: CONTRACT_SALES_TAX_RATE,
      hotelTaxRate: 0,
    });
    assert.equal(built.grandCents, Math.round(quote.totals.grandTotal * 100));
    assert.equal(built.depositCents, Math.round(quote.deposit * 100));
  }
});

test("an hourly contract says the coordinator and AV technician are not included", () => {
  const input = { eventName: "A", clientName: "A", eventDate: "2027-02-01", venue: "Stone House", eventType: "Wedding", lines: [], serviceFeeRate: 22, salesTaxRate: 8.875 };
  assert.match(buildVenueContract({ ...input, notice: HOURLY_CONTRACT_NOTICE }).body, /does not include a day-of coordinator/);
  assert.doesNotMatch(buildVenueContract(input).body, /NOT INCLUDED IN THIS BOOKING/);
});

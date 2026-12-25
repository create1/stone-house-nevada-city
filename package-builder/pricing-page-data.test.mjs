import assert from "node:assert/strict";
import test from "node:test";
import { buildEstimate, venueRateForISO } from "./src/js/pricing-page-data.js";

test("venue rates follow the wedding pamphlet", () => {
  assert.equal(venueRateForISO("2027-02-01"), 6500);
  assert.equal(venueRateForISO("2027-02-05"), 8500);
  assert.equal(venueRateForISO("2027-02-06"), 10000);
  assert.equal(venueRateForISO("2027-02-07"), 8500);
});

test("a Monday venue estimate uses the pamphlet deposit and does not tax the venue", () => {
  const quote = buildEstimate({
    guestCount: 100,
    venue: { date: "2027-02-01" },
    catering: { protein: null },
    beverages: { package: null },
    addOns: { penthouse: false },
  });
  assert.equal(quote.venue.cost, 6500);
  assert.equal(quote.deposit, 3250);
  assert.equal(quote.serviceFee, 0);
  assert.equal(quote.salesTax, 0);
  assert.equal(quote.totals.grandTotal, 6500);
});

test("protein prices and beer and wine use the 22% fee", () => {
  const quote = buildEstimate({
    guestCount: 100,
    venue: { date: "2027-02-01" },
    catering: { protein: "chicken", style: "familyStyle" },
    beverages: { package: "beer-wine" },
    addOns: { penthouse: true },
  });
  assert.equal(quote.catering.total, 6900);
  assert.equal(quote.catering.priceFrom, 69);
  assert.equal(quote.beverages.total, 4000);
  assert.equal(quote.penthouse, 1000);
  assert.equal(quote.serviceFee, 2398);
  assert.equal(quote.salesTax, 1180.2);
  assert.equal(quote.totals.grandTotal, 21978.2);
});

test("each protein uses the pricing-page rate", () => {
  const rates = { vegetarian: 59, chicken: 69, fish: 79, steak: 89 };
  for (const [protein, price] of Object.entries(rates)) {
    const quote = buildEstimate({
      guestCount: 10,
      venue: { date: "2027-02-01" },
      catering: { protein, style: "plated" },
      beverages: { package: null },
      addOns: { penthouse: false },
    });
    assert.equal(quote.catering.priceFrom, price);
    assert.equal(quote.catering.total, price * 10);
  }
});

test("weekday outside catering stays a flat $1,000 with no service fee or tax", () => {
  const quote = buildEstimate({
    guestCount: 100,
    venue: { date: "2027-02-01" },
    catering: { menu: "outside" },
    beverages: { package: null },
    addOns: { penthouse: false },
  });
  assert.equal(quote.catering.total, 1000);
  assert.equal(quote.serviceFee, 0);
  assert.equal(quote.salesTax, 0);
  assert.equal(quote.totals.grandTotal, 7500);
});

import assert from "node:assert/strict";
import test from "node:test";
import { buildEstimate, smallPackageProblem, smallPackagesFor, venueRateForISO } from "./src/js/pricing-page-data.js";
import { contractLines } from "../booking/contract-db.mjs";
import { quoteTotals } from "../booking/contract-document.mjs";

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
  assert.equal(quote.salesTax, 1468.64);
  assert.equal(quote.totals.grandTotal, 22266.64);
});

test("each protein uses the pricing-page rate", () => {
  const rates = { vegetarian: 59, chicken: 69, fish: 79, steak: 89 };
  for (const [protein, price] of Object.entries(rates)) {
    const quote = buildEstimate({
      guestCount: 100,
      venue: { date: "2027-02-01" },
      catering: { proteins: [protein], style: "buffet" },
      beverages: { package: null },
      addOns: { penthouse: false },
    });
    assert.equal(quote.catering.priceFrom, price);
    assert.equal(quote.catering.total, price * 100);
  }
});

test("weekday outside catering stays a flat $1,000, and half the venue rental is taxed", () => {
  const quote = buildEstimate({
    guestCount: 100,
    venue: { date: "2027-02-01" },
    catering: { menu: "outside" },
    beverages: { package: null },
    addOns: { penthouse: false },
  });
  assert.equal(quote.catering.total, 1000);
  assert.equal(quote.serviceFee, 0);
  assert.equal(quote.salesTax, 288.44);
  assert.equal(quote.totals.grandTotal, 7788.44);
});

function priceFor(catering) {
  return buildEstimate({ guestCount: 100, venue: { date: "2027-02-01" }, catering, beverages: {}, addOns: {} });
}

test("two proteins average, and plated uses the higher price plus $10", () => {
  assert.equal(priceFor({ proteins: ["chicken", "steak"], style: "familyStyle" }).catering.priceFrom, 79);
  assert.equal(priceFor({ proteins: ["chicken", "steak"], style: "plated" }).catering.priceFrom, 99);
});

test("a third protein is ignored", () => {
  const quote = priceFor({ proteins: ["vegetarian", "chicken", "steak"], style: "buffet" });
  assert.deepEqual(quote.catering.proteins, ["vegetarian", "chicken"]);
  assert.equal(quote.catering.total, 6400);
});

test("catering extras are per guest and need a protein", () => {
  const extras = { sides: 2, appetizers: 1, dessert: true };
  assert.equal(priceFor({ proteins: ["chicken"], style: "buffet", ...extras }).catering.total, 6900 + 1200 + 500 + 1000);
  assert.equal(priceFor({ proteins: [], ...extras }).catering.total, 0);
  assert.equal(priceFor({ menu: "outside", ...extras }).catering.total, 1000);
});

test("add-on counts are capped, and proposals saved with dish names keep their price", () => {
  const total = (extras) => priceFor({ proteins: ["chicken"], style: "buffet", ...extras }).catering.total;
  assert.equal(total({ sides: 99, appetizers: -3 }), 6900 + 5 * 600);
  assert.equal(total({ sides: ["Rice Pilaf", "Grilled Asparagus"], appetizers: ["Bruschetta"] }), 6900 + 1200 + 500);
});

test("a reception can be passed appetizers, a grazing station, or both", () => {
  const reception = (extras) => priceFor({ menu: "cocktail", ...extras }).catering;
  assert.equal(reception({ cocktailOption: "five", grazing: true }).total, 4900 + 2500);
  assert.equal(reception({ cocktailOption: "none", grazing: true }).name, "Grazing station");
  // $2,500 of grazing alone is topped up to the food minimum.
  assert.equal(reception({ cocktailOption: "none", grazing: true }).total, 3000);
  assert.equal(reception({ cocktailOption: "three" }).total, 3900);
});

test("a seated dinner can add a grazing station once a protein is chosen", () => {
  assert.equal(priceFor({ proteins: ["chicken"], style: "buffet", grazing: true }).catering.total, 6900 + 2500);
  assert.equal(priceFor({ proteins: [], grazing: true }).catering.total, 0);
});

test("florals and vendor services carry no fee or tax", () => {
  const quote = buildEstimate({
    guestCount: 100,
    venue: { date: "2027-02-01" },
    catering: {},
    beverages: {},
    addOns: { floral: "classic", photography: true, weddingPlanner: true, dj: true },
  });
  assert.equal(quote.serviceFee, 0);
  assert.equal(quote.salesTax, 0);
  assert.equal(quote.totals.grandTotal, 6500 + 2500 + 4500 + 2500 + 2500);
});

test("Stone House food catering has a $3,000 minimum", () => {
  const cart = { guestCount: 20, venue: { date: "2027-02-01" }, beverages: { package: null }, addOns: {} };
  const small = buildEstimate({ ...cart, catering: { proteins: ["chicken"] } });
  assert.equal(small.catering.total, 3000);
  assert.ok(small.lines.some((line) => line.name === "Food minimum adjustment"));
  const large = buildEstimate({ ...cart, guestCount: 200, catering: { proteins: ["chicken"] } });
  assert.ok(large.catering.total > 3000);
  assert.ok(!large.lines.some((line) => line.name === "Food minimum adjustment"));
  for (const catering of [{}, { menu: "outside" }]) {
    assert.ok(!buildEstimate({ ...cart, catering }).lines.some((line) => line.name === "Food minimum adjustment"));
  }
});

test("hours beyond 12 are $1,000 each, with no service fee or tax", () => {
  const price = (start, end) => buildEstimate({ venue: { date: "2027-03-01", start, end } });
  assert.equal(price().hours.label, "11:00 AM – 11:00 PM");
  assert.equal(price(12, 24).totals.grandTotal, price().totals.grandTotal);
  const long = price(10, 24);
  assert.equal(long.hours.label, "10:00 AM – 12:00 AM");
  assert.equal(long.totals.grandTotal, price().totals.grandTotal + 2000);
  assert.equal(long.deposit, price().deposit + 1000);
  assert.equal(long.serviceFee + long.salesTax, 0);
  assert.equal(price(6, 30).hours.label, "11:00 AM – 11:00 PM");
});

test("small packages are Monday through Thursday, and Just Us stays inside 60 days", () => {
  assert.deepEqual(smallPackagesFor("2027-02-05", "2026-12-26"), []);
  assert.deepEqual(smallPackagesFor("2027-02-06", "2026-12-26"), []);
  assert.deepEqual(smallPackagesFor("2027-02-07", "2026-12-26"), []);
  assert.deepEqual(smallPackagesFor("2027-04-01", "2026-12-26").map((pkg) => pkg.id), ["micro-wedding", "hourly"]);
  assert.deepEqual(smallPackagesFor("2027-01-07", "2026-12-26").map((pkg) => pkg.id), ["just-us", "micro-wedding", "hourly"]);
  const micro = buildEstimate({ package: "micro-wedding", guestCount: 30, venue: { date: "2027-02-04", start: 16 }, beverages: { package: "top-shelf" } });
  assert.equal(micro.venue.cost, 5000);
  assert.equal(micro.lines.reduce((sum, line) => sum + line.total, 0), 9800);
  assert.equal(micro.beverages.total, 1800);
  assert.equal(smallPackageProblem({ package: "micro-wedding", venue: { date: "2027-02-01" } }, "2026-12-26"), "Choose a beverage package for Micro Wedding.");
  assert.match(smallPackageProblem({ package: "just-us", venue: { date: "2027-04-01" } }, "2026-12-26"), /60 days/);
  assert.equal(smallPackageProblem({ package: "micro-wedding", venue: { date: "2027-02-07" }, beverages: { package: "beer-wine" } }, "2026-12-26"), "Micro Wedding is offered Monday through Thursday.");
});

test("package sliders set the bar by guest count and charge $1,000 for an extra hour", () => {
  const cart = (guestCount, end, id = "micro-wedding") => ({ package: id, guestCount, venue: { date: "2027-02-01", start: 16, end }, beverages: { package: "beer-wine" } });
  const quote = buildEstimate(cart(20, 22));
  assert.equal(quote.beverages.total, 800);
  assert.equal(quote.venue.cost, 6000);
  assert.equal(quote.taxableVenue, 3000);
  assert.equal(quote.catering.total, 3000);
  assert.equal(quote.hours.label, "4:00 PM – 10:00 PM");
  assert.equal(quote.guestCount, 20);
  assert.equal(smallPackageProblem(cart(20, 22), "2026-12-26"), "");
  assert.equal(smallPackageProblem(cart(31, 21), "2026-12-26"), "Micro Wedding is for 2 to 30 guests.");
  assert.equal(smallPackageProblem(cart(10, 20), "2026-12-26"), "Micro Wedding is 5 to 13 hours.");
});

test("the bar has an $800 minimum and Micro Wedding can run 13 hours, ending by midnight", () => {
  const cart = (end, start = 11) => ({ package: "micro-wedding", guestCount: 10, venue: { date: "2027-02-01", start, end }, beverages: { package: "beer-wine" } });
  const quote = buildEstimate(cart(24));
  assert.equal(quote.beverages.total, 800);
  assert.equal(quote.lines.find((line) => line.name === "Bar minimum adjustment").total, 400);
  assert.equal(quote.venue.cost, 13000);
  assert.equal(quote.hours.label, "11:00 AM – 12:00 AM");
  assert.equal(smallPackageProblem(cart(24), "2026-12-26"), "");
  assert.match(smallPackageProblem(cart(25, 16), "2026-12-26"), /between/);
  assert.equal(smallPackageProblem(cart(25), "2026-12-26"), "Micro Wedding is 5 to 13 hours.");
});

test("Hourly Rental charges by the hour for more than 30 guests, with catering and bar optional", () => {
  const cart = (extra) => ({ package: "hourly", guestCount: 50, venue: { date: "2027-02-01", start: 16, end: 21 }, ...extra });
  const venueOnly = buildEstimate(cart());
  assert.equal(venueOnly.venue.cost, 5000);
  assert.equal(venueOnly.totals.grandTotal, 5000);
  assert.equal(venueOnly.guestCount, 50);
  assert.equal(venueOnly.hourly, true);
  const served = buildEstimate(cart({ catering: { proteins: ["chicken"], style: "buffet" }, beverages: { package: "beer-wine" } }));
  assert.equal(served.catering.total, 3450);
  assert.equal(served.beverages.total, 2000);
  assert.equal(served.taxableVenue, 2500);
  assert.equal(smallPackageProblem(cart(), "2026-12-26"), "");
  assert.equal(smallPackageProblem(cart({ guestCount: 30 }), "2026-12-26"), "Hourly Rental is for 31 to 300 guests.");
});

test("half the venue rental is taxed only when food or drink is served", () => {
  const cart = (extra) => ({ guestCount: 100, venue: { date: "2027-02-01" }, catering: {}, beverages: {}, addOns: {}, ...extra });
  const venueOnly = buildEstimate(cart());
  assert.equal(venueOnly.taxableVenue, 0);
  assert.equal(venueOnly.salesTax, 0);
  for (const served of [{ catering: { menu: "outside" } }, { beverages: { package: "premium" } }, { catering: { proteins: ["chicken"] } }]) {
    const quote = buildEstimate(cart(served));
    assert.equal(quote.taxableVenue, venueOnly.venue.cost / 2);
    const lines = contractLines(quote);
    const totals = quoteTotals(lines, 22, 8.875);
    assert.equal(totals.salesTaxCents, Math.round(quote.salesTax * 100));
    assert.equal(totals.serviceFeeCents, Math.round(quote.serviceFee * 100));
    assert.equal(totals.totalCents, Math.round(quote.totals.grandTotal * 100));
  }
});

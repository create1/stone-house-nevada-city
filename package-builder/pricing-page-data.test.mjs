import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildEstimate, PRICING_PAGE, venueRateForISO } from "./src/js/pricing-page-data.js";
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

test("a third protein and unknown options are ignored", () => {
  const quote = priceFor({ proteins: ["vegetarian", "chicken", "steak"], style: "buffet", sides: ["Lobster"] });
  assert.deepEqual(quote.catering.proteins, ["vegetarian", "chicken"]);
  assert.equal(quote.catering.total, 6400);
});

test("catering extras are per guest and need a protein", () => {
  const extras = { sides: ["Rice Pilaf", "Grilled Asparagus"], appetizers: ["Bruschetta"], dessert: true };
  assert.equal(priceFor({ proteins: ["chicken"], style: "buffet", ...extras }).catering.total, 6900 + 1200 + 500 + 1000);
  assert.equal(priceFor({ proteins: [], ...extras }).catering.total, 0);
  assert.equal(priceFor({ menu: "outside", ...extras }).catering.total, 1000);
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

test("Stone House food catering has a $3,500 minimum", () => {
  const cart = { guestCount: 20, venue: { date: "2027-02-01" }, beverages: { package: null }, addOns: {} };
  const small = buildEstimate({ ...cart, catering: { proteins: ["chicken"] } });
  assert.equal(small.catering.total, 3500);
  assert.ok(small.lines.some((line) => line.name === "Food minimum adjustment"));
  const large = buildEstimate({ ...cart, guestCount: 200, catering: { proteins: ["chicken"] } });
  assert.ok(large.catering.total > 3500);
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

test("menu dishes match the wedding pricing pamphlet", () => {
  const pamphlet = readFileSync(new URL("../pricing-per-protein.html", import.meta.url), "utf8")
    .replace(/&rsquo;/g, "’")
    .replace(/&egrave;/g, "è")
    .replace(/&amp;/g, "&");
  const dishes = [
    ...PRICING_PAGE.catering.proteins.flatMap((protein) => protein.examples.flatMap((dish) => [dish.name, dish.text].filter(Boolean))),
    ...PRICING_PAGE.catering.styles.flatMap((style) => style.dishes),
    "Saffron arancini with black garlic aioli",
    "Bacon-wrapped dates stuffed with blue cheese",
    "Za’atar chicken and red pepper skewers with tzatziki",
    "Tuna tartare with avocado cream and a crispy wonton",
    "Butter lettuce with spiced walnuts, apples, and Point Reyes blue cheese",
  ];
  for (const dish of dishes) {
    const needle = dish.replace(/\.$/, "");
    assert.ok(pamphlet.toLowerCase().includes(needle.toLowerCase()), dish);
  }
  assert.doesNotMatch(JSON.stringify(PRICING_PAGE.catering), /Roasted chicken|lemon thyme garlic jus|Salad/);
});

test("cocktail party offers the pamphlet’s three and five passed options", () => {
  const three = priceFor({ menu: "cocktail", cocktailOption: "three" });
  const five = priceFor({ menu: "cocktail", cocktailOption: "five" });
  const fallback = priceFor({ menu: "cocktail" });
  assert.equal(three.catering.priceFrom, 39);
  assert.equal(three.catering.name, "Cocktail party · Three passed hors d’oeuvres");
  assert.equal(five.catering.priceFrom, 49);
  assert.equal(five.catering.total, 4900);
  assert.equal(fallback.catering.priceFrom, 39);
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

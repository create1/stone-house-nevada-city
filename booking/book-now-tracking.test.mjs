import assert from "node:assert/strict";
import test from "node:test";
import { choiceParams, productionHost, quoteParams, trackBookNow, trackBookNowLead } from "../package-builder/src/js/book-now-tracking.js";

function withHost(hostname, run) {
  const previous = globalThis.location;
  globalThis.location = { hostname, pathname: "/book-now" };
  try {
    return run();
  } finally {
    globalThis.location = previous;
  }
}

test("Book Now events stay off preview hosts", () => {
  globalThis.dataLayer = [];
  withHost("stone-house-nevada-city.vercel.app", () => {
    assert.equal(productionHost(), false);
    assert.equal(trackBookNow("book_now_view", { page_path: "/book-now" }), false);
  });
  assert.deepEqual(globalThis.dataLayer, []);
});

test("Book Now events reach the data layer on the live host", () => {
  globalThis.dataLayer = [];
  withHost("www.stonehouse.io", () => {
    assert.equal(trackBookNow("book_now_date", { event_date: "2027-06-12", proteins: ["chicken", "fish"], empty: "" }), true);
  });
  assert.deepEqual(globalThis.dataLayer, [{
    event: "book_now_date",
    event_date: "2027-06-12",
    proteins: "chicken, fish",
  }]);
});

test("a saved proposal is one lead, and a later checkout does not count again", () => {
  globalThis.dataLayer = [];
  const store = new Map();
  globalThis.sessionStorage = {
    getItem: (key) => store.get(key) || null,
    setItem: (key, value) => store.set(key, value),
  };
  const leads = [];
  globalThis.fbq = (...args) => leads.push(args);
  const form = {
    attrs: {},
    setAttribute(name, value) { this.attrs[name] = value; },
  };
  withHost("stonehouse.io", () => {
    const first = trackBookNowLead(form, {
      formType: "book_now_save",
      source: "Book Now proposal",
      email: "guest@example.com",
      quote: { totals: { grandTotal: 12000 }, deposit: 6000, guestCount: 100 },
      eventDate: "2027-06-12",
    });
    const second = trackBookNowLead(form, {
      formType: "book_now_checkout",
      source: "Book Now checkout",
      email: "guest@example.com",
    });
    assert.equal(second, first);
    assert.equal(form.attrs["data-lead-form"], "inquiry");
    assert.equal(form.attrs["data-lead-tracked"], first);
  });
  assert.equal(globalThis.dataLayer.length, 1);
  assert.equal(globalThis.dataLayer[0].event, "generate_lead");
  assert.equal(globalThis.dataLayer[0].form_type, "book_now_save");
  assert.equal(globalThis.dataLayer[0].value, 12000);
  assert.equal(leads.length, 1);
  assert.equal(leads[0][3].eventID, globalThis.dataLayer[0].event_id);
});

test("choice and quote params keep the booking facts", () => {
  assert.equal(quoteParams({ totals: { grandTotal: 9000 }, deposit: 4500, guestCount: 80 }).value, 9000);
  assert.equal(choiceParams({
    selected: { date: "2027-06-12", state: "hold", weekday: "Saturday" },
    start: 10,
    end: 22,
    guestCount: 80,
    menu: null,
    proteins: ["chicken"],
    style: "familyStyle",
    sides: [],
    appetizers: [],
    dessert: false,
    beverage: "premium",
  }).catering_menu, "plated");
});

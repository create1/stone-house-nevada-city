import assert from "node:assert/strict";
import test from "node:test";
import {
  blockedDatesFromEvents,
  bookingApiAllowed,
  buildAvailabilityFeed,
  dateState,
  occupancyFromEvents,
  priceForDate,
  quoteApiAllowed,
  validateBooking,
} from "./availability.mjs";

const today = "2026-12-24";

test("Monday through Thursday use the $6,500 weekday price", () => {
  assert.deepEqual(priceForDate("2027-01-04"), {
    amount: 6500,
    regularAmount: 6500,
    special: false,
    label: "Weekday price",
  });
  assert.equal(priceForDate("2027-01-07").amount, 6500);
});

test("Friday and Sunday use the $8,500 price", () => {
  assert.deepEqual(priceForDate("2027-01-08"), {
    amount: 8500,
    regularAmount: 8500,
    special: false,
    label: "Friday price",
  });
  assert.deepEqual(priceForDate("2027-01-10"), {
    amount: 8500,
    regularAmount: 8500,
    special: false,
    label: "Sunday price",
  });
});

test("Saturday uses the $10,000 venue price", () => {
  assert.equal(priceForDate("2027-01-09").amount, 10000);
});

test("confirmed dates are booked and holds stay separate", () => {
  const occupancy = occupancyFromEvents([
    { status: "hold", startDay: "2027-01-05", endDay: "2027-01-05", extraDates: [] },
    { status: "confirmed", startDay: "2027-01-06", endDay: "2027-01-07", extraDates: [] },
    { status: "cancelled", startDay: "2027-01-08", endDay: "2027-01-08", extraDates: [] },
    {
      status: "hold",
      startDay: "2027-02-01",
      endDay: "2027-02-01",
      extraDates: [{ title: "Date of interest", startDate: "2027-01-12", endDate: "2027-01-12" }],
    },
  ]);
  assert.equal(occupancy.holdDates.has("2027-01-05"), true);
  assert.equal(occupancy.bookedDates.has("2027-01-06"), true);
  assert.equal(occupancy.bookedDates.has("2027-01-07"), true);
  assert.equal(occupancy.bookedDates.has("2027-01-08"), false);
  assert.equal(occupancy.holdDates.has("2027-01-12"), true);
  const blocked = blockedDatesFromEvents([
    { status: "hold", startDay: "2027-01-05", endDay: "2027-01-05", extraDates: [] },
    { status: "confirmed", startDay: "2027-01-06", endDay: "2027-01-07", extraDates: [] },
  ]);
  assert.equal(blocked.has("2027-01-05"), true);
  assert.equal(blocked.has("2027-01-06"), true);
});

test("the feed marks booked, hold, weekend, and available dates without event details", () => {
  const feed = buildAvailabilityFeed({
    from: "2027-01-05",
    to: "2027-01-10",
    todayISO: today,
    events: [
      { status: "hold", startDay: "2027-01-05", endDay: "2027-01-05", extraDates: [] },
      { status: "confirmed", startDay: "2027-01-08", endDay: "2027-01-08", extraDates: [] },
    ],
  });
  assert.equal(feed.dates[0].state, "hold");
  assert.equal(feed.dates[0].hold, true);
  assert.equal(feed.dates[0].bookable, false);
  assert.equal(feed.dates[3].state, "booked");
  assert.equal(feed.dates[3].booked, true);
  assert.equal(feed.dates[3].price, null);
  assert.equal(feed.dates[4].state, "weekend");
  assert.equal(feed.dates[4].price, 10000);
  assert.equal(feed.dates[5].state, "weekend");
  assert.equal(feed.dates[5].price, 8500);
  assert.equal(JSON.stringify(feed).includes("contact"), false);
});

test("an open weekday is available", () => {
  assert.equal(dateState("2027-01-04", { blockedDates: new Set(), todayISO: today }), "available");
});

test("booking validation rejects weekends and booked dates", () => {
  const weekend = validateBooking(
    {
      date: "2027-01-09",
      name: "Alex Rivera",
      email: "alex@example.com",
      phone: "5305550100",
      eventType: "Wedding",
      guestCount: 80,
    },
    { blockedDates: new Set(), todayISO: today },
  );
  assert.equal(weekend.ok, false);
  assert.match(weekend.errors.date, /Weekends/);

  const booked = validateBooking(
    {
      date: "2027-01-06",
      name: "Alex Rivera",
      email: "alex@example.com",
      phone: "5305550100",
      eventType: "Wedding",
      guestCount: 80,
    },
    { blockedDates: new Set(["2027-01-06"]), todayISO: today },
  );
  assert.equal(booked.ok, false);
  assert.match(booked.errors.date, /already booked/);
});

test("a valid Thursday booking keeps the weekday price", () => {
  const result = validateBooking(
    {
      date: "2027-01-07",
      name: "Alex Rivera",
      email: "alex@example.com",
      phone: "5305550100",
      eventType: "Private event",
      guestCount: 40,
    },
    { blockedDates: new Set(), todayISO: today },
  );
  assert.equal(result.ok, true);
  assert.equal(result.booking.price, 6500);
  assert.equal(result.booking.regularPrice, 6500);
});

test("the live site serves dates and quotes but not booking writes", () => {
  assert.equal(quoteApiAllowed("stonehouse.io"), true);
  assert.equal(quoteApiAllowed("www.stonehouse.io"), true);
  assert.equal(quoteApiAllowed("evil-stonehouse.io"), false);
  assert.equal(bookingApiAllowed("www.stonehouse.io"), false);
});

import assert from "node:assert/strict";
import test from "node:test";

import { buildAvailabilityFeed } from "./availability.mjs";
import { loadPublicShows, parsePublicCalendar } from "./public-events.mjs";

const page = `<section class="cal-wrap"><h1>Calendar</h1><div class="cal-list"><article class="cal-card">
  <a href="/calendar/new-year-eve"><div><h2>Balkan Bump &amp; Friends New Year&#39;s Eve</h2>
  <p>Thursday, December 31, 2026 at 9:00 PM PST</p><p>Balkan Bump</p></div></a></article></div></section>`;

test("public shows book their date and carry their name", () => {
  const shows = parsePublicCalendar(page);
  assert.deepEqual(shows, [{ date: "2026-12-31", name: "Balkan Bump & Friends New Year's Eve" }]);
  const feed = buildAvailabilityFeed({
    from: "2026-12-30",
    to: "2026-12-31",
    todayISO: "2026-12-24",
    events: [
      { status: "confirmed", startDay: "2026-12-30", endDay: "2026-12-30" },
      { status: "confirmed", startDay: shows[0].date, endDay: shows[0].date, show: shows[0].name },
    ],
  });
  assert.equal(feed.dates[0].event, undefined, "a private booking is never named");
  assert.equal(feed.dates[1].state, "booked");
  assert.equal(feed.dates[1].event, "Balkan Bump & Friends New Year's Eve");
});

test("a page that cannot be read is not an empty calendar", () => {
  assert.deepEqual(parsePublicCalendar('<section class="cal-wrap"><h1>Calendar</h1></section>'), []);
  assert.throws(() => parsePublicCalendar("<h1>Maintenance</h1>"));
  assert.throws(() => parsePublicCalendar('<section class="cal-wrap"><a href="/calendar/show">Show</a></section>'));
});

test("an outage keeps the last list, and with none no date is called free", async () => {
  const down = async () => { throw new Error("down"); };
  await assert.rejects(loadPublicShows({ fetcher: down, now: 0 }), { status: 503 });
  await loadPublicShows({ fetcher: async () => ({ ok: true, text: async () => page }), now: 0 });
  assert.equal((await loadPublicShows({ fetcher: down, now: 10 * 60 * 1000 })).length, 1);
});

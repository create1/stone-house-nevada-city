# Stone House auto-booking / self-booking system

Comprehensive build prompt and product spec. Implement this document as written. Keep the work on a preview branch. Do not publish it to live `stonehouse.io`, `events.stonehouse.io`, or `culture.stonehouse.io`.

---

## Prompt

You are building a self-service date-booking page for Stone House Nevada City. Visitors open one page, see a month calendar of booked and available dates, pick an available weekday, complete a booking form, and immediately see that date marked booked and unavailable.

Build the calendar UI, booking flow, Command Center availability feed, weekday-only booking rule, and weekday pricing rule. Use the existing Stone House site stack: static HTML, CSS, and browser JavaScript modules. Match the venue’s charcoal, gold, Cormorant Garamond, and Jost visual language.

This is unreleased preview work. Do not change live ticket sales, checkout, payment, ticket delivery, `/calendar` event pages, or the existing `/check-your-date` inquiry form. Do not add this page to the public navigation or sitemap. Serve it on preview and local hosts only. On live `stonehouse.io` hosts, redirect `/book-date` to `/check-your-date`.

---

## Goals

1. One page where a visitor can see which dates are booked and which dates are available.
2. The visitor can select an available date and complete a self-service booking on the same page.
3. Only Monday through Friday may be booked. Saturday and Sunday stay visible on the calendar and cannot be selected.
4. After a successful booking, that date appears as booked and unavailable.
5. Monday through Thursday show a special price of **$6,000**, with the regular **$6,500** also visible. Friday bookings use the regular **$6,500**.

## Non-goals

- Do not take payment in this version.
- Do not write to the live CRM, Google Calendar, HoneyBook, or the event-ticket database.
- Do not replace `/check-your-date`.
- Do not make weekend dates bookable.
- Do not invent a staff admin calendar in this version.

---

## Page

- Route: `/book-date`
- File: `book-date.html`
- Title: Book a weekday date — Stone House Nevada City
- `noindex, nofollow`
- Preview banner: dates come from the Stonehouse Command Center, and a completed booking is written to that calendar.
- Layout, top to bottom:
  1. Site nav and preview banner
  2. Heading and short instructions
  3. Pricing summary
  4. Calendar with month navigation and legend
  5. Booking panel: empty state, then form after a date is selected, then confirmation after submit
  6. Existing site footer

The page must work on desktop and a narrow mobile viewport. The calendar remains usable without horizontal scrolling.

---

## Calendar

Render a Sunday-start month grid.

Each in-month day is one of:

| State | Who | Selectable | How it looks |
| --- | --- | --- | --- |
| Available weekday, Mon–Thu | Future or today, not booked | Yes | Open cell, gold outline on hover/focus, day number, **$6,000** special price, regular **$6,500** struck through |
| Available Friday | Future or today, not booked | Yes | Open cell, day number, regular **$6,500** |
| Booked | A Command Center hold or confirmed event covers the Pacific date | No | Filled charcoal cell, “Booked” label, muted day number |
| Weekend | Saturday or Sunday | No | Visible, muted, “Weekend” label |
| Past | Before today | No | Visible, faded, not labeled as available |

Rules:

- Today is bookable if it is a weekday and not already booked.
- Out-of-month cells are blank placeholders.
- Previous / next month controls change the visible month. Do not navigate into months that are entirely in the past beyond the current month.
- Selecting an available date highlights it and opens the booking form with that date filled in.
- Clicking a booked, weekend, or past date does nothing except keep the current selection.
- Keyboard: day buttons are reachable in tab order when selectable. Disabled dates are not activatable.
- Accessible names include the full date, state, and price when a price applies. Example: `Wednesday, January 6, 2027, available, special price $6,000, regularly $6,500`.

Legend, always visible:

- Available Monday–Thursday · $6,000 special, regularly $6,500
- Available Friday · $6,500
- Booked
- Weekend · shown, not bookable
- Past

---

## Weekday-only rule

- Bookable weekdays: Monday, Tuesday, Wednesday, Thursday, Friday.
- Saturday and Sunday are never bookable, even if they are not in the booked list.
- The booking function must reject weekend dates even if the UI is bypassed.
- Weekend dates stay on the calendar so visitors can see the full month.

Date math uses local calendar dates in `YYYY-MM-DD`. Do not parse those strings with `Date.parse` or UTC midnight, which can shift the weekday.

---

## Pricing rule

| Day | Bookable | Price shown | Regular price |
| --- | --- | --- | --- |
| Monday | Yes | $6,000 special | $6,500 |
| Tuesday | Yes | $6,000 special | $6,500 |
| Wednesday | Yes | $6,000 special | $6,500 |
| Thursday | Yes | $6,000 special | $6,500 |
| Friday | Yes | $6,500 | $6,500 |
| Saturday | No | None | None |
| Sunday | No | None | None |

Display requirements:

- The page pricing summary states: Monday through Thursday are **$6,000**, regularly **$6,500**. Friday is the regular **$6,500**.
- Available Monday–Thursday calendar cells show `$6,000` and a struck-through `$6,500`.
- Available Friday cells show `$6,500` with no special-price treatment.
- After a date is selected, the booking form repeats the price for that date:
  - Monday–Thursday: “Special weekday price $6,000” and “Regularly $6,500”
  - Friday: “Friday price $6,500”
- The confirmation repeats the same price language for the booked date.
- Booked, weekend, and past cells do not show a booking price.

Currency formatting is US dollars with a thousands separator and no cents: `$6,000` and `$6,500`.

---

## Live availability

The calendar reads `GET /api/availability?from=YYYY-MM-DD&to=YYYY-MM-DD`. That feed reads the Venue Marketing `events` table and returns only Pacific dates with `state` of `available`, `booked`, `weekend`, or `past`. It does not return client names or staff event details.

A date is **booked** when a non-archived `hold` or `confirmed` event covers that Pacific day, including a multi-day span or a `Date of interest` in `extra_dates`. Cancelled events do not book a date. A weekday with no such event is **available**.

A completed form posts to `POST /api/bookings`. The server re-checks the weekday rule and availability, then inserts a confirmed event.

## Sample data

The Command Center `events` table is the source of truth. The page does not keep a sample booked-date list.

---

## Booking flow

1. Visitor opens `/book-date` and sees the current month, booked dates from the Command Center, weekend dates, and prices on available weekdays.
2. Visitor selects an available weekday.
3. The booking form appears with:
   - Selected date, locked
   - Price for that date
   - Full name, required
   - Email, required, valid email
   - Phone, required
   - Event type: Wedding, Private event, Corporate, Other
   - Guest count, required, integer from 1 to 300
   - Notes, optional
4. Submit validates the form and re-checks that the date is still an available weekday.
5. On success:
   - Write the booking to the Command Center `events` table
   - Reload the availability feed so the date shows as booked
   - Show a confirmation with date, price, name, and email
   - Clear the selected date so the same date cannot be booked twice
6. On failure, keep the form open and show a specific error. If the date became booked, refresh the calendar and ask the visitor to pick another date.

The page does not keep its own booked-date list. After a successful write, it reloads the availability feed so the date shows as booked.

This preview booking does not send email and does not create a legal venue contract. The confirmation says the date is now booked.

---

## Project structure

```text
docs/auto-booking-spec.md      This spec
booking/availability.mjs       Date status, weekday rule, pricing, feed shaping
booking/venue-db.mjs           Reads and writes the Venue Marketing events table
booking/http.mjs               Availability and booking request handlers
booking/availability.test.mjs  Rule tests
api/availability.js            GET /api/availability
api/bookings.js                POST /api/bookings
book-date.html                 Single booking page
book-date-page.css             Calendar and form styles
book-date.js                   Calendar render and booking interaction
```

Wire the new files into the static build, local preview server, tests, and Vercel routing. Keep `AGENTS.md`.

---

## Logic API

`booking/availability.mjs` exports:

- `parseISODate(iso)` → local `Date`
- `toISODate(date)` → `YYYY-MM-DD`
- `weekdayIndex(iso)` → 0 Sunday through 6 Saturday
- `isWeekend(iso)`
- `isWeekday(iso)`
- `isPast(iso, todayISO)`
- `priceForDate(iso)` → `{ amount, regularAmount, special, label }` or `null` when the date is not a bookable weekday
- `dateStatus(iso, { bookedDates, todayISO })` → `available` | `booked` | `weekend` | `past` | `invalid`
- `canBook(iso, { bookedDates, todayISO })`
- `validateBooking(input, { bookedDates, todayISO })` → `{ ok, errors, booking }`

`priceForDate`:

- Monday–Thursday: `{ amount: 6000, regularAmount: 6500, special: true, label: "Special weekday price" }`
- Friday: `{ amount: 6500, regularAmount: 6500, special: false, label: "Friday price" }`
- Weekend or invalid: `null`

`validateBooking` rejects missing fields, invalid email, guest counts outside 1–300, past dates, weekends, and already booked dates.

---

## Acceptance criteria

- The calendar shows Command Center booked dates as booked and other future weekdays as available.
- Saturday and Sunday are visible and cannot be selected or booked.
- Monday–Thursday available cells and the booking form show `$6,000` special and `$6,500` regular.
- Friday available cells and the booking form show `$6,500`.
- Completing a booking marks that date booked and unavailable without a page reload.
- A second attempt to book the same date is rejected.
- Existing `/check-your-date`, `/calendar`, checkout, and ticket routes are unchanged.
- Live `stonehouse.io` hosts do not serve the new page.
- Automated tests cover weekend rejection, booked-date rejection, Monday–Thursday pricing, and Friday pricing.

---

## Implementation order

1. Write this spec.
2. Add availability, pricing, and Command Center database modules with tests.
3. Build the calendar page and styles.
4. Wire booking selection, form submit, confirmation, and immediate calendar update.
5. Keep the page preview-only in routing.
6. Verify the calendar states, weekday rule, pricing, and booking flow in the browser.

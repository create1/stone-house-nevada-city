const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function pacificToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(now);
}

export function isISODate(value) {
  if (!ISO_DATE.test(String(value || ""))) return false;
  const [year, month, day] = String(value).split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day;
}

export function weekdayIndex(iso) {
  if (!isISODate(iso)) return -1;
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function weekdayName(iso) {
  const index = weekdayIndex(iso);
  return index < 0 ? "" : WEEKDAYS[index];
}

export function isWeekend(iso) {
  const index = weekdayIndex(iso);
  return index === 0 || index === 6;
}

export function isWeekday(iso) {
  const index = weekdayIndex(iso);
  return index >= 1 && index <= 5;
}

export function isPast(iso, todayISO = pacificToday()) {
  return isISODate(iso) && iso < todayISO;
}

export function addDays(iso, amount) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
}

export function eachDate(from, to) {
  const dates = [];
  for (let day = from; day <= to; day = addDays(day, 1)) dates.push(day);
  return dates;
}

export function priceForDate(iso) {
  const index = weekdayIndex(iso);
  if (index >= 1 && index <= 4) {
    return {
      amount: 6500,
      regularAmount: 6500,
      special: false,
      label: "Weekday price",
    };
  }
  if (index === 5 || index === 0) {
    return {
      amount: 8500,
      regularAmount: 8500,
      special: false,
      label: index === 5 ? "Friday price" : "Sunday price",
    };
  }
  if (index === 6) {
    return {
      amount: 10000,
      regularAmount: 10000,
      special: false,
      label: "Saturday price",
    };
  }
  return null;
}

export function formatUSD(amount) {
  return `$${Number(amount).toLocaleString("en-US")}`;
}

function interestDays(extraDates) {
  if (!Array.isArray(extraDates)) return [];
  const days = [];
  for (const item of extraDates) {
    if (!item || typeof item !== "object") continue;
    if (String(item.title || "") !== "Date of interest") continue;
    const start = String(item.startDate || "").slice(0, 10);
    const end = String(item.endDate || start).slice(0, 10);
    if (!isISODate(start)) continue;
    const last = isISODate(end) && end >= start ? end : start;
    days.push(...eachDate(start, last));
  }
  return days;
}

function occupyDays(event) {
  const days = [];
  const start = String(event.startDay || "").slice(0, 10);
  const end = String(event.endDay || start).slice(0, 10);
  if (isISODate(start)) {
    const last = isISODate(end) && end >= start ? end : start;
    days.push(...eachDate(start, last));
  }
  days.push(...interestDays(event.extraDates));
  return days;
}

/** Confirmed dates are booked. Holds are tracked separately. Cancelled and archived rows are ignored. */
export function occupancyFromEvents(events) {
  const bookedDates = new Set();
  const holdDates = new Set();
  for (const event of events || []) {
    const status = String(event.status || "").toLowerCase();
    if (status !== "hold" && status !== "confirmed") continue;
    const target = status === "confirmed" ? bookedDates : holdDates;
    for (const day of occupyDays(event)) target.add(day);
  }
  for (const day of bookedDates) holdDates.delete(day);
  return { bookedDates, holdDates };
}

/** Dates occupied by a hold or confirmed Command Center event. Used by the weekday write endpoint. */
export function blockedDatesFromEvents(events) {
  const { bookedDates, holdDates } = occupancyFromEvents(events);
  return new Set([...bookedDates, ...holdDates]);
}

export function dateState(iso, { blockedDates, bookedDates, holdDates, todayISO = pacificToday() } = {}) {
  if (!isISODate(iso)) return "invalid";
  if (isPast(iso, todayISO)) return "past";
  const booked = bookedDates || blockedDates;
  if (booked && booked.has(iso)) return "booked";
  if (holdDates && holdDates.has(iso)) return "hold";
  if (isWeekend(iso)) return "weekend";
  return "available";
}

export function feedDate(iso, occupancy, todayISO = pacificToday()) {
  const maps = occupancy instanceof Set ? { blockedDates: occupancy } : occupancy || {};
  const state = dateState(iso, { ...maps, todayISO });
  const price = state === "available" || state === "weekend" || state === "hold" ? priceForDate(iso) : null;
  return {
    date: iso,
    weekday: weekdayName(iso),
    state,
    bookable: state === "available",
    booked: state === "booked",
    hold: state === "hold",
    price: price ? price.amount : null,
    regularPrice: price ? price.regularAmount : null,
    special: price ? price.special : false,
    priceLabel: price ? price.label : null,
  };
}

export function buildAvailabilityFeed({ from, to, events, todayISO = pacificToday() }) {
  const occupancy = occupancyFromEvents(events);
  return {
    timeZone: "America/Los_Angeles",
    today: todayISO,
    from,
    to,
    dates: eachDate(from, to).map((iso) => {
      const day = feedDate(iso, occupancy, todayISO);
      // Only public shows are named. Private bookings stay anonymous.
      const show = day.state === "booked" && (events || []).find((event) => event.show && event.startDay === iso);
      return show ? { ...day, event: show.show } : day;
    }),
  };
}

export function validateBooking(input, { blockedDates, todayISO = pacificToday() } = {}) {
  const errors = {};
  const date = String(input?.date || "").trim();
  const name = String(input?.name || "").trim();
  const email = String(input?.email || "").trim();
  const phone = String(input?.phone || "").trim();
  const eventType = String(input?.eventType || "").trim();
  const notes = String(input?.notes || "").trim();
  const guestCount = Number(input?.guestCount);

  if (!isISODate(date)) errors.date = "Choose an available weekday.";
  else {
    const state = dateState(date, { blockedDates, todayISO });
    if (state === "weekend") errors.date = "Weekends are shown on the calendar and cannot be booked.";
    else if (state === "past") errors.date = "That date has already passed.";
    else if (state === "booked") errors.date = "That date is already booked.";
    else if (state === "hold") errors.date = "That date is on hold.";
    else if (state !== "available") errors.date = "Choose an available weekday.";
  }

  if (name.length < 2) errors.name = "Enter your name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Enter a valid email.";
  if (phone.replace(/\D/g, "").length < 10) errors.phone = "Enter a phone number.";
  if (!["Wedding", "Private event", "Corporate", "Other"].includes(eventType)) {
    errors.eventType = "Choose an event type.";
  }
  if (!Number.isInteger(guestCount) || guestCount < 1 || guestCount > 300) {
    errors.guestCount = "Guest count must be from 1 to 300.";
  }

  const price = priceForDate(date);
  if (!price && !errors.date) errors.date = "Choose an available weekday.";

  if (Object.keys(errors).length) return { ok: false, errors };

  return {
    ok: true,
    booking: {
      date,
      name: name.slice(0, 120),
      email: email.slice(0, 180),
      phone: phone.slice(0, 40),
      eventType,
      guestCount,
      notes: notes.slice(0, 1000),
      price: price.amount,
      regularPrice: price.regularAmount,
      special: price.special,
      priceLabel: price.label,
    },
  };
}

export function bookingApiAllowed(host) {
  const name = String(host || "").split(":")[0].toLowerCase();
  if (name === "localhost" || name === "127.0.0.1") return true;
  if (name.endsWith(".vercel.app")) return true;
  return false;
}

export function availabilityApiAllowed(host) {
  const name = String(host || "").split(":")[0].toLowerCase();
  if (bookingApiAllowed(name)) return true;
  return name === "stonehouse.io" || name === "www.stonehouse.io";
}

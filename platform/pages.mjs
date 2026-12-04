import { escapeHtml, jsonLdScript } from "./html.mjs";
import { formatDollars } from "./money.mjs";
import { eventStructuredData } from "./structured-data.mjs";
import { formatWhen } from "./time.mjs";
import { STONE_HOUSE } from "./venue.mjs";
import { requiresAlcoholAgeGate } from "./tickets.mjs";

function robotsFor(host, { admin = false } = {}) {
  if (admin) return "noindex, nofollow";
  const name = String(host ?? "").split(":")[0];
  if (name === "stonehouse.io" || name === "www.stonehouse.io") return "index, follow";
  return "noindex, nofollow";
}

function layout({ title, description, canonical, robots, jsonLd = "", main }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${escapeHtml(canonical)}">
<meta name="robots" content="${escapeHtml(robots)}">
<link rel="icon" href="/assets/favicon.ico" sizes="any">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;1,400&family=Jost:wght@400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/calendar-page.css">
${jsonLd}
</head>
<body>
<a class="cal-skip" href="#content">Skip to content</a>
<header class="cal-nav">
  <a class="cal-brand" href="/">
    <img src="/assets/stone-house-logo.png" alt="" width="36" height="36">
    <span>Stone House</span>
  </a>
  <nav class="cal-nav-links" aria-label="Event pages">
    <a href="/calendar">Calendar</a>
    <a href="/events">Private events</a>
  </nav>
</header>
<main id="content">${main}</main>
<footer class="cal-foot">
  <p>107 Sacramento Street · Nevada City, California · Est. 1857</p>
  <p>Private buyouts stay on <a href="/events">Events</a>. Public music events are listed here.</p>
</footer>
</body>
</html>`;
}

function ticketFacts(ticket) {
  const bits = [formatDollars(ticket.priceCents)];
  if (ticket.includesFoodAndBeverage) {
    bits.push(
      `Includes ${ticket.includedItems}. Admission ${formatDollars(ticket.admissionCents)}, food and beverage ${formatDollars(ticket.foodAndBeverageCents)}.`,
    );
  }
  if (ticket.includesAlcohol) bits.push("Includes alcohol. Ads for this ticket stay 21+.");
  return bits.join(" ");
}

export function renderCalendar({ host, events, past = false }) {
  const upcoming = events.filter(isUpcoming);
  const archive = events.filter(isPast);
  const shown = past ? archive : upcoming;
  const cards = shown.length
    ? shown.map((event) => {
        const when = formatWhen(event.startsAt, event.timeZone || STONE_HOUSE.timeZone);
        const price = lowestPrice(event);
        return `<article class="cal-card">
          <a href="/calendar/${escapeHtml(event.slug)}">
            ${event.heroImageUrl ? `<img src="${escapeHtml(event.heroImageUrl)}" alt="">` : ""}
            <div>
              <p class="cal-kicker">${escapeHtml(when)}</p>
              <h2>${escapeHtml(event.title)}</h2>
              <p>${escapeHtml(event.performers || STONE_HOUSE.name)}</p>
              <p class="cal-price">${price ? escapeHtml(price) : "Tickets"} · ${escapeHtml(badge(event))}</p>
            </div>
          </a>
        </article>`;
      }).join("")
    : `<p class="cal-empty">${past ? "No past public events yet." : "No public music events are on sale yet."}</p>`;

  return layout({
    title: past ? "Past events — Stone House" : "Calendar — Stone House",
    description: "Public music events at Stone House Nevada City. Ticket prices include Stone House fees.",
    canonical: past ? "https://www.stonehouse.io/calendar/past" : "https://www.stonehouse.io/calendar",
    robots: robotsFor(host),
    main: `<section class="cal-wrap">
      <p class="cal-kicker">Public music</p>
      <h1>${past ? "Past events" : "Calendar"}</h1>
      <p class="cal-lede">One show at a time in the building. Prices include Stone House fees.</p>
      <p class="cal-switch"><a href="${past ? "/calendar" : "/calendar/past"}">${past ? "Upcoming" : "Past events"}</a></p>
      <div class="cal-list">${cards}</div>
    </section>`,
  });
}

export function renderEvent({ host, event }) {
  const zone = event.timeZone || STONE_HOUSE.timeZone;
  const pageUrl = `https://www.stonehouse.io/calendar/${event.slug}`;
  const data = eventStructuredData({
    pageUrl,
    event,
    venue: STONE_HOUSE,
    tickets: event.ticketTypes || [],
  });
  const tickets = (event.ticketTypes || [])
    .map((ticket) => `<li>
      <strong>${escapeHtml(ticket.name)}</strong>
      <span>${escapeHtml(formatDollars(ticket.priceCents))}</span>
      <p>${escapeHtml(ticketFacts(ticket))}</p>
      <p>${escapeHtml(String(ticket.capacity))} tickets · on sale ${escapeHtml(formatWhen(ticket.saleStartsAt, zone))}</p>
    </li>`)
    .join("");
  const status = event.status === "canceled" ? `<p class="cal-banner">This event is canceled. Tickets are refunded in full.</p>` : "";
  const alcohol = requiresAlcoholAgeGate(event.ticketTypes || [])
    ? `<p class="cal-note">This event includes alcohol. Related ads are limited to ages 21 and over.</p>`
    : "";

  return layout({
    title: `${event.title} — Stone House`,
    description: event.description,
    canonical: pageUrl,
    robots: robotsFor(host),
    jsonLd: jsonLdScript(data),
    main: `<article class="cal-event">
      ${event.heroImageUrl ? `<img class="cal-hero" src="${escapeHtml(event.heroImageUrl)}" alt="">` : ""}
      <div class="cal-wrap">
        ${status}
        <p class="cal-kicker">${escapeHtml(formatWhen(event.startsAt, zone))}</p>
        <h1>${escapeHtml(event.title)}</h1>
        <p class="cal-lede">${escapeHtml(event.performers)} · ${escapeHtml(STONE_HOUSE.name)}, ${escapeHtml(STONE_HOUSE.address)}</p>
        <p>Doors ${escapeHtml(formatWhen(event.doorsAt, zone))}</p>
        <p>${escapeHtml(event.description)}</p>
        <ul class="cal-facts">
          <li>Age: ${escapeHtml(event.ageRule)}</li>
          <li>Parking: ${escapeHtml(event.parkingNotes)}</li>
          <li>Access: ${escapeHtml(event.accessibilityNotes)}</li>
        </ul>
        ${alcohol}
        <h2>Tickets</h2>
        <ul class="cal-tickets">${tickets}</ul>
        <p class="cal-note">${escapeHtml(event.refundPolicy)}</p>
        <p><a class="cal-button" href="/calendar/${escapeHtml(event.slug)}/checkout">Continue to tickets</a></p>
      </div>
    </article>`,
  });
}

export function renderCheckout({ host, event }) {
  const pageUrl = `https://www.stonehouse.io/calendar/${event.slug}/checkout`;
  const tickets = (event.ticketTypes || [])
    .map(
      (ticket) => `<li><strong>${escapeHtml(ticket.name)}</strong> <span>${escapeHtml(formatDollars(ticket.priceCents))}</span>
        <p>${escapeHtml(ticketFacts(ticket))}</p></li>`,
    )
    .join("");
  return layout({
    title: `Tickets — ${event.title} — Stone House`,
    description: `Fee-inclusive tickets for ${event.title}. Card checkout is not open yet.`,
    canonical: pageUrl,
    robots: robotsFor(host),
    main: `<section class="cal-wrap">
      <p class="cal-kicker">Tickets</p>
      <h1>${escapeHtml(event.title)}</h1>
      <p class="cal-lede">Prices include Stone House fees. No service fee is added.</p>
      <ul class="cal-tickets">${tickets}</ul>
      <p class="cal-banner">Card checkout is not open yet. This page confirms the ticket and the price. Payment is the next phase.</p>
      <p><a href="/calendar/${escapeHtml(event.slug)}">Back to the event</a></p>
    </section>`,
  });
}

function lowestPrice(event) {
  const prices = (event.ticketTypes || []).map((ticket) => ticket.priceCents).filter(Number.isInteger);
  if (!prices.length) return "";
  return `From ${formatDollars(Math.min(...prices))}`;
}

function badge(event) {
  if (event.status === "sold_out") return "Sold out";
  if (event.status === "canceled") return "Canceled";
  return "Tickets";
}

function isUpcoming(event) {
  if (event.status !== "published" && event.status !== "sold_out") return false;
  return new Date(event.endsAt).getTime() >= Date.now();
}

function isPast(event) {
  if (event.status === "draft") return false;
  if (event.status === "canceled" || event.status === "completed") return true;
  return new Date(event.endsAt).getTime() < Date.now();
}

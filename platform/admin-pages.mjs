import { escapeHtml } from "./html.mjs";
import { can } from "./permissions.mjs";
import { publishReadiness } from "./readiness.mjs";
import { formatShort } from "./time.mjs";
import { STONE_HOUSE } from "./venue.mjs";

export const ROLE_LABELS = {
  owner: "Owner",
  marketing: "Marketing",
  event_manager: "Event manager",
  finance: "Finance",
  door: "Door staff",
};

function shell({ title, main, user = null }) {
  const nav = user
    ? `<nav class="cal-nav-links" aria-label="Staff">
        <a href="/admin">Events</a>
        <a href="/admin/events">New event</a>
        <a href="/calendar">Public calendar</a>
      </nav>
      <form class="adm-user" method="post" action="/admin/logout">
        <span>${escapeHtml(user.name)} · ${escapeHtml(ROLE_LABELS[user.role] ?? user.role)}</span>
        <button type="submit" class="adm-link">Sign out</button>
      </form>`
    : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="robots" content="noindex, nofollow">
<link rel="icon" href="/assets/favicon.ico" sizes="any">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;1,400&family=Jost:wght@400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/calendar-page.css">
<link rel="stylesheet" href="/admin-page.css">
</head>
<body class="adm">
<a class="cal-skip" href="#content">Skip to content</a>
<header class="cal-nav adm-nav">
  <a class="cal-brand" href="${user ? "/admin" : "/admin/login"}">
    <img src="/assets/stone-house-logo.png" alt="" width="36" height="36">
    <span>Stone House</span><span class="adm-tag">Staff</span>
  </a>
  ${nav}
</header>
<main id="content">${main}</main>
</body>
</html>`;
}

function errorBox(messages) {
  if (!messages.length) return "";
  return `<div class="cal-errors" role="alert"><ul>${messages
    .map((message) => `<li>${escapeHtml(message)}</li>`)
    .join("")}</ul></div>`;
}

export function renderUnavailable(message) {
  return shell({
    title: "Staff area — Stone House",
    main: `<section class="cal-wrap adm-narrow">
      <p class="cal-kicker">Staff</p>
      <h1>Not available yet</h1>
      <p class="cal-lede">${escapeHtml(message)}</p>
      <p><a href="/calendar">Public calendar</a></p>
    </section>`,
  });
}

export function renderNotFound() {
  return renderUnavailable("That page does not exist.");
}

export function renderLogin({ email = "", errors = [], notice = "" }) {
  return shell({
    title: "Sign in — Stone House staff",
    main: `<section class="cal-wrap adm-narrow">
      <p class="cal-kicker">Staff</p>
      <h1>Sign in</h1>
      <p class="cal-lede">Plan events and publish public pages from anywhere.</p>
      ${notice ? `<p class="cal-banner">${escapeHtml(notice)}</p>` : ""}
      ${errorBox(errors)}
      <form method="post" action="/admin/login" class="adm-form">
        <label>Email <input type="email" name="email" autocomplete="username" required autofocus value="${escapeHtml(email)}"></label>
        <label>Password <input type="password" name="password" autocomplete="current-password" required></label>
        <button type="submit">Continue</button>
      </form>
      <p class="cal-note">After your password you will enter a 6-digit code from your authenticator app.</p>
    </section>`,
  });
}

export function renderMfaVerify({ errors = [] }) {
  return shell({
    title: "Enter your code — Stone House staff",
    main: `<section class="cal-wrap adm-narrow">
      <p class="cal-kicker">Step 2 of 2</p>
      <h1>Enter your code</h1>
      <p class="cal-lede">Open your authenticator app and enter the 6-digit code for Stone House.</p>
      ${errorBox(errors)}
      <form method="post" action="/admin/mfa" class="adm-form">
        <label>6-digit code <input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" maxlength="7" required autofocus></label>
        <button type="submit">Sign in</button>
      </form>
      <p><a href="/admin/login">Start over</a></p>
    </section>`,
  });
}

export function renderMfaSetup({ qrSvg, secret, uri, errors = [] }) {
  const grouped = secret.match(/.{1,4}/g)?.join(" ") ?? secret;
  return shell({
    title: "Set up your authenticator — Stone House staff",
    main: `<section class="cal-wrap adm-narrow">
      <p class="cal-kicker">Step 2 of 2</p>
      <h1>Set up your authenticator</h1>
      <p class="cal-lede">Staff accounts use a second step so a stolen password is not enough.</p>
      <ol class="adm-steps">
        <li>Open an authenticator app such as 1Password, Google Authenticator, or Authy.</li>
        <li>Scan this code, or type the key below into the app.</li>
        <li>Enter the 6-digit code it shows.</li>
      </ol>
      <div class="adm-qr" role="img" aria-label="Authenticator setup code">${qrSvg}</div>
      <p>Key: <code id="mfa-key">${escapeHtml(grouped)}</code></p>
      <p><a href="${escapeHtml(uri)}">Open in your authenticator app</a> (on this phone)</p>
      ${errorBox(errors)}
      <form method="post" action="/admin/mfa/setup" class="adm-form">
        <label>6-digit code <input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" maxlength="7" required></label>
        <button type="submit">Turn on and sign in</button>
      </form>
    </section>`,
  });
}

export function renderSetup({ errors = [], values = {} }) {
  return shell({
    title: "First-time setup — Stone House staff",
    main: `<section class="cal-wrap adm-narrow">
      <p class="cal-kicker">First-time setup</p>
      <h1>Create the owner account</h1>
      <p class="cal-lede">This page only works once. The setup key is the SETUP_TOKEN value set for this site.</p>
      ${errorBox(errors)}
      <form method="post" action="/admin/setup" class="adm-form">
        <label>Setup key <input type="password" name="token" autocomplete="off" required></label>
        <label>Your name <input name="name" autocomplete="name" required value="${escapeHtml(values.name ?? "")}"></label>
        <label>Email <input type="email" name="email" autocomplete="username" required value="${escapeHtml(values.email ?? "")}"></label>
        <label>Password <input type="password" name="password" autocomplete="new-password" required minlength="12"></label>
        <label>Confirm password <input type="password" name="confirm" autocomplete="new-password" required minlength="12"></label>
        <p class="cal-note">Use at least 12 characters. A passphrase of several words works well.</p>
        <button type="submit">Create owner account</button>
      </form>
    </section>`,
  });
}

const STATUS_LABELS = {
  draft: ["Draft", "draft"],
  published: ["Public", "live"],
  sold_out: ["Sold out", "live"],
  canceled: ["Canceled", "muted"],
  completed: ["Past", "muted"],
};

function isPast(event) {
  if (event.status === "completed") return true;
  return Boolean(event.endsAt) && new Date(event.endsAt).getTime() < Date.now();
}

function eventRow(event, allEvents) {
  const [label, tone] = STATUS_LABELS[event.status] ?? ["Draft", "draft"];
  const zone = event.timeZone || STONE_HOUSE.timeZone;
  const when = event.startsAt ? formatShort(event.startsAt, zone) : "Date not set";
  const left = event.status === "draft" ? publishReadiness(event, allEvents).length : 0;
  const progress =
    event.status !== "draft"
      ? `<a href="/calendar/${escapeHtml(event.slug)}">View public page</a>`
      : left === 0
        ? `<span class="adm-ready-yes">Ready to publish</span>`
        : `${left} ${left === 1 ? "thing" : "things"} left before it can publish`;
  return `<li class="adm-event">
    <div>
      <a class="adm-title" href="/admin/events?id=${escapeHtml(event.id)}">${escapeHtml(event.title)}</a>
      <p class="adm-meta">${escapeHtml(when)}${event.performers ? ` · ${escapeHtml(event.performers)}` : ""}</p>
    </div>
    <span class="adm-chip adm-chip--${tone}">${label}</span>
    <p class="adm-progress">${progress}</p>
  </li>`;
}

export function renderDashboard({ user, events, notice = "" }) {
  const planner = can(user.role, "create_event");
  if (!planner) {
    return shell({
      user,
      title: "Staff — Stone House",
      main: `<section class="cal-wrap adm-narrow">
        <p class="cal-kicker">Signed in</p>
        <h1>Welcome, ${escapeHtml(user.name)}</h1>
        <p class="cal-lede">Your ${escapeHtml((ROLE_LABELS[user.role] ?? user.role).toLowerCase())} role does not include event planning. Door check-in and finance reports arrive with ticketing.</p>
      </section>`,
    });
  }

  const sorted = [...events].sort((a, b) => {
    const left = a.startsAt ? new Date(a.startsAt).getTime() : Infinity;
    const right = b.startsAt ? new Date(b.startsAt).getTime() : Infinity;
    return left - right;
  });
  const current = sorted.filter((event) => !isPast(event));
  const past = sorted.filter(isPast).reverse();
  const drafts = events.filter((event) => event.status === "draft").length;
  const live = events.filter((event) => event.status === "published" || event.status === "sold_out").length;

  const empty = `<div class="adm-empty">
    <h2>Plan your first event</h2>
    <ol class="adm-steps">
      <li>Name the show and set the date, doors, and end time.</li>
      <li>Add a ticket type. Enter one price that already includes Stone House fees.</li>
      <li>Add the description, photo, and notes. The checklist shows what is left.</li>
      <li>Publish when it is ready. Drafts never appear on the public calendar.</li>
    </ol>
  </div>`;

  return shell({
    user,
    title: "Events — Stone House staff",
    main: `<section class="cal-wrap">
      <p class="cal-kicker">Event planning</p>
      <h1>Your events</h1>
      <p class="cal-lede">Save drafts as you go. A draft stays private until you publish it.</p>
      ${notice ? `<p class="cal-banner">${escapeHtml(notice)}</p>` : ""}
      <p class="adm-actions"><a class="cal-button" href="/admin/events">Plan a new event</a></p>
      <p class="adm-stats"><span><strong>${drafts}</strong> ${drafts === 1 ? "draft" : "drafts"}</span><span><strong>${live}</strong> public</span></p>
      ${events.length === 0 ? empty : `<h2>Upcoming and in progress</h2>
      <ul class="adm-events">${current.map((event) => eventRow(event, events)).join("") || '<li class="adm-meta">Nothing upcoming.</li>'}</ul>`}
      ${past.length ? `<h2>Past</h2><ul class="adm-events">${past.map((event) => eventRow(event, events)).join("")}</ul>` : ""}
    </section>`,
  });
}

function blankTicket() {
  return {
    name: "",
    price: "",
    includesFoodAndBeverage: "no",
    includedItems: "",
    admission: "",
    foodAndBeverage: "",
    includesAlcohol: "no",
    capacity: "",
    saleStartsAt: "",
    saleEndsAt: "",
  };
}

function ticketFields(ticket, index) {
  const food = ticket.includesFoodAndBeverage === "yes";
  const alcohol = ticket.includesAlcohol === "yes";
  return `<fieldset class="cal-ticket">
    <legend>Ticket ${index + 1}</legend>
    <label>Name <input name="ticketName" value="${escapeHtml(ticket.name)}"></label>
    <label>Fee-inclusive price <input name="ticketPrice" inputmode="decimal" value="${escapeHtml(ticket.price)}" placeholder="35.00"></label>
    <label>Includes food and beverage
      <select name="ticketFood">
        <option value="no"${food ? "" : " selected"}>No</option>
        <option value="yes"${food ? " selected" : ""}>Yes</option>
      </select>
    </label>
    <label>What is included <input name="ticketIncluded" value="${escapeHtml(ticket.includedItems)}"></label>
    <label>Admission amount <input name="ticketAdmission" inputmode="decimal" value="${escapeHtml(ticket.admission)}"></label>
    <label>Food and beverage amount <input name="ticketFoodAmount" inputmode="decimal" value="${escapeHtml(ticket.foodAndBeverage)}"></label>
    <label>Includes alcohol
      <select name="ticketAlcohol">
        <option value="no"${alcohol ? "" : " selected"}>No</option>
        <option value="yes"${alcohol ? " selected" : ""}>Yes</option>
      </select>
    </label>
    <label>Capacity <input name="ticketCapacity" inputmode="numeric" value="${escapeHtml(ticket.capacity)}"></label>
    <label>Sale start <input type="datetime-local" name="ticketSaleStart" value="${escapeHtml(ticket.saleStartsAt)}"></label>
    <label>Sale end <input type="datetime-local" name="ticketSaleEnd" value="${escapeHtml(ticket.saleEndsAt)}"></label>
  </fieldset>`;
}

export function renderEditor({
  user,
  values,
  errors = [],
  notice = "",
  readiness = [],
  canPublish = false,
  budgetLocked = false,
}) {
  const status = values.status || "draft";
  const isNew = !values.id;
  const live = status === "published" || status === "sold_out";
  const tickets = (values.tickets || []).map((ticket, index) => ticketFields(ticket, index)).join("");

  const checklist =
    !isNew && status === "draft"
      ? `<aside class="adm-checklist" aria-label="Before this can publish">
          <h2>Before this can publish</h2>
          ${
            readiness.length
              ? `<ul>${readiness.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
              : '<p class="adm-ready-yes">Everything required is filled in. You can publish.</p>'
          }
        </aside>`
      : "";

  const messages = errors.map((error) => error.message);

  return shell({
    user,
    title: `${isNew ? "New event" : "Edit event"} — Stone House staff`,
    main: `<section class="cal-wrap cal-admin">
      <p class="cal-kicker"><a href="/admin">Events</a> / ${isNew ? "New" : escapeHtml(values.title || "Event")}</p>
      <h1>${isNew ? "Plan a new event" : "Edit event"}</h1>
      ${live ? `<p class="cal-banner">This event is public. <a href="/calendar/${escapeHtml(values.slug)}">View the page</a>. Changes you save appear on it right away.</p>` : `<p class="cal-lede">Save as a draft at any point. It stays private until you publish.</p>`}
      ${notice ? `<p class="cal-banner">${escapeHtml(notice)}</p>` : ""}
      ${messages.length ? `<div class="cal-errors" role="alert"><p>Fix these before continuing.</p><ul>${messages.map((message) => `<li>${escapeHtml(message)}</li>`).join("")}</ul></div>` : ""}
      ${checklist}
      <form method="post" action="/admin/events">
        <input type="hidden" name="id" value="${escapeHtml(values.id)}">
        <input type="hidden" name="slug" value="${escapeHtml(values.slug)}">
        <label>Event name <input name="title" required value="${escapeHtml(values.title)}"></label>
        <label>Start <input type="datetime-local" name="startsAt" value="${escapeHtml(values.startsAt)}"></label>
        <label>End <input type="datetime-local" name="endsAt" value="${escapeHtml(values.endsAt)}"></label>
        <label>Doors <input type="datetime-local" name="doorsAt" value="${escapeHtml(values.doorsAt)}"></label>
        <label>Public description <textarea name="description" rows="4">${escapeHtml(values.description)}</textarea></label>
        <label>Performers or hosts <input name="performers" value="${escapeHtml(values.performers)}"></label>
        <label>Age rule
          <select name="ageRule">
            ${["All ages", "18+", "21+"].map((rule) => `<option${rule === values.ageRule ? " selected" : ""}>${escapeHtml(rule)}</option>`).join("")}
          </select>
        </label>
        <label>Accessibility <textarea name="accessibilityNotes" rows="2">${escapeHtml(values.accessibilityNotes)}</textarea></label>
        <label>Parking <textarea name="parkingNotes" rows="2">${escapeHtml(values.parkingNotes)}</textarea></label>
        <label>Refund policy <textarea name="refundPolicy" rows="4">${escapeHtml(values.refundPolicy)}</textarea></label>
        <label>Primary audience <input name="primaryAudience" value="${escapeHtml(values.primaryAudience)}"></label>
        <label>Marketing goal <input name="marketingGoal" value="${escapeHtml(values.marketingGoal)}"></label>
        <label>Approved ad budget in dollars <input name="adSpendBudget" inputmode="decimal" value="${escapeHtml(values.adSpendBudget)}"${budgetLocked ? " readonly" : ""}></label>
        ${budgetLocked ? '<p class="cal-note">Only the owner can raise an approved ad budget.</p>' : ""}
        <label>Ad end <input type="datetime-local" name="adEndsAt" value="${escapeHtml(values.adEndsAt)}"></label>
        <label>Hero image URL <input name="heroImageUrl" value="${escapeHtml(values.heroImageUrl)}" placeholder="https:// or /assets/..."></label>
        <label class="cal-check"><input type="checkbox" name="rightsConfirmed" value="yes"${values.rightsConfirmed ? " checked" : ""}> Photo rights are confirmed</label>
        <label>Event owner <input name="ownerName" value="${escapeHtml(values.ownerName)}"></label>
        <h2>Tickets</h2>
        <p class="cal-note">Enter one price. It already includes Stone House fees. If food and beverage is included, the two amounts must add up to that price.</p>
        <div id="tickets">${tickets}</div>
        <p><button type="button" id="add-ticket">Add ticket type</button></p>
        <div class="cal-actions">
          <button type="submit" name="intent" value="${live ? "save" : "draft"}">${live ? "Save changes" : "Save draft"}</button>
          ${!live && canPublish ? '<button type="submit" name="intent" value="publish">Publish page</button>' : ""}
          ${live && canPublish ? '<button type="submit" name="intent" value="unpublish" class="adm-secondary" formnovalidate>Unpublish</button>' : ""}
        </div>
      </form>
    </section>
    <template id="ticket-template">${ticketFields(blankTicket(), 0)}</template>
    <script>
      document.getElementById("add-ticket").addEventListener("click", () => {
        const template = document.getElementById("ticket-template");
        document.getElementById("tickets").appendChild(template.content.cloneNode(true));
        document.querySelectorAll("#tickets legend").forEach((legend, index) => {
          legend.textContent = "Ticket " + (index + 1);
        });
      });
    </script>`,
  });
}

import { CHANGE_RULES, HOURLY_NOT_INCLUDED, PRICING_PAGE, SMALL_PACKAGES, addOnCount, buildEstimate, formatUSD, hourLabel, isSaturday, packageQuantities, packageStart, rentalHours, smallPackagePrice, smallPackagesFor, venueRateForISO } from "./pricing-page-data.js";
import { readProposal } from "./proposal-link.js";
import { openContractFromLink, openHoldFromLink, saveToken, savedContractToken, showSigning } from "./signing.js";
import { escapeHtml } from "./contract-view.js";
import { startTracking, track } from "./tracking.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
// The add-ons page (data-step="4") is put away for now. Set to true to bring it back.
const ADD_ONS_OPEN = false;
const STEPS = [[1, "Check date"], [2, "Catering"], [3, "Bar service"], [4, "Add-ons"], [5, "Checkout"]]
  .filter(([step]) => ADD_ONS_OPEN || step !== 4);

const state = {
  view: "seated",
  step: 1,
  year: 0,
  month: 0,
  today: "",
  dates: new Map(),
  selected: null,
  package: null,
  holdToken: "",
  start: PRICING_PAGE.venue.hours.start,
  end: PRICING_PAGE.venue.hours.end,
  guestCount: 100,
  ...emptyCatering(),
  beverage: null,
  ...emptyAddOns(),
};

function emptyCatering() {
  return { menu: null, cocktailOption: null, grazing: false, proteins: [], style: "familyStyle", sides: 0, appetizers: 0, dessert: false };
}

function emptyAddOns() {
  return { penthouse: false, floral: null, services: {} };
}

const grid = document.getElementById("cal-grid");
const monthLabel = document.getElementById("month-label");
const calStatus = document.getElementById("cal-status");

function money(amount) {
  return formatUSD(amount);
}

function monthBounds(year, month) {
  const from = `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const to = `${year}-${String(month + 1).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
  return { from, to, last };
}

function setStatus(node, message, isError) {
  node.textContent = message || "";
  node.classList.toggle("is-error", Boolean(isError));
}

function isWeekday(item) {
  return item && item.weekday !== "Saturday" && item.weekday !== "Sunday";
}

function cartPayload() {
  return {
    package: state.package,
    guestCount: state.guestCount,
    venue: { date: state.selected?.date || null, start: state.start, end: state.end },
    catering: {
      menu: state.menu,
      cocktailOption: state.cocktailOption,
      grazing: state.grazing,
      proteins: state.proteins,
      style: state.style,
      sides: state.sides,
      appetizers: state.appetizers,
      dessert: state.dessert,
    },
    beverages: { package: state.beverage },
    addOns: { penthouse: state.penthouse, floral: state.floral, ...state.services },
  };
}

function currentQuote() {
  if (!state.selected) return null;
  return buildEstimate(cartPayload());
}

function quoteLines(quote) {
  const lines = quote.lines.map((line) => [
    line.name === PRICING_PAGE.venue.name ? "Venue rental" : line.name,
    line.total,
    line.unit ? `${line.quantity} × ${money(line.unitPrice)} per ${line.unit}`
      : line.quantity > 1 ? `${line.quantity} guests at ${money(line.unitPrice)}` : "",
  ]);
  if (quote.serviceFee) lines.push(["Service fee 22%", quote.serviceFee, "Food and beverage"]);
  if (quote.salesTax) lines.push(["Sales tax 8.875%", quote.salesTax, quote.taxableVenue ? `Includes tax on half the venue rental (${money(quote.taxableVenue)})` : ""]);
  return lines;
}

/** Only food and drink are priced per guest, so a venue booking has no guest count yet. */
function eventLabel(quote) {
  const perGuest = quote.hourly || quote.lines.some((line) => line.foodAndBeverage);
  return `${dateLabel(state.selected.date)}${perGuest ? ` · ${state.guestCount} guests` : ""}`;
}

function lineRows(quote) {
  return quoteLines(quote).map(([label, amount, note]) => (
    `<div class="quote-line"><span>${label}${note ? `<small>${note}</small>` : ""}</span><span>${money(amount)}</span></div>`
  )).join("");
}

function dateLabel(iso) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function renderSummary() {
  const quote = currentQuote();
  const label = quote ? eventLabel(quote) : "Select a date";
  const totalLabel = quote ? money(quote.totals.grandTotal) : "$0";
  document.getElementById("summary-date").textContent = label;
  document.getElementById("summary-total").textContent = totalLabel;
  document.getElementById("summary-date-dock").textContent = label;
  document.getElementById("summary-total-dock").textContent = totalLabel;
  document.getElementById("summary-deposit").textContent = quote
    ? onHold() ? `Deposit ${money(quote.deposit)}, 50% of the quote before tax. Nothing is due until your date is confirmed.`
    : `Deposit ${money(quote.deposit)}, 50% of the quote before tax. The date is not reserved until the deposit is paid.`
    : "";
  document.querySelectorAll("button[data-save], button[data-hold], button[data-book]").forEach((button) => { button.disabled = !quote; });
  const lines = document.getElementById("quote-lines");
  if (!quote) {
    lines.innerHTML = `<p class="quote-empty">Choose a date to see the venue price and running total.</p>`;
    return;
  }
  lines.innerHTML = lineRows(quote) + minimumPlaceholders(quote)
    + (quote.hourly ? `<p class="fine">${HOURLY_NOT_INCLUDED}</p>` : "");
}

/** On the catering and bar pages, holds a spot in the estimate for what is not chosen yet. Not added to the total. */
function minimumPlaceholders(quote) {
  if (state.step !== 2 && state.step !== 3) return "";
  return [
    !quote.catering.name && ["Food", PRICING_PAGE.catering.foodMinimum],
    !quote.beverages.package && ["Bar", PRICING_PAGE.beverages.barMinimum],
  ].filter(Boolean).map(([label, minimum]) => (
    `<div class="quote-line is-placeholder"><span>${label}<small>Not added yet</small></span><span>${whole(minimum)} minimum</span></div>`
  )).join("");
}

function renderPackages() {
  const gridNode = document.getElementById("package-grid");
  const note = document.getElementById("package-note");
  const offered = state.selected ? smallPackagesFor(state.selected.date, state.today) : [];
  gridNode.hidden = !offered.length;
  note.hidden = !state.selected || offered.length > 0 || !["Monday", "Tuesday", "Wednesday", "Thursday"].includes(state.selected.weekday);
  if (!offered.length) {
    gridNode.innerHTML = "";
    note.textContent = "";
    return;
  }
  const weddingPrice = venueRateForISO(state.selected.date);
  const cards = [
    optionCard("package:wedding", "Full Day", whole(weddingPrice), !state.package, `<span class="card-text">12-hour full building. Catering and bar can be added.</span>`),
    ...offered.map((pkg) => optionCard(
      `package:${pkg.id}`,
      pkg.name,
      pkg.hourly ? `From ${whole(smallPackagePrice(pkg))}` : whole(smallPackagePrice(pkg)),
      state.package === pkg.id,
      `${pkg.note ? `<span class="card-note">${pkg.note}</span>` : ""}<span class="card-text">${pkg.summary}</span>`,
    )),
  ];
  gridNode.innerHTML = cards.join("");
  const justUsLater = state.selected && ["Monday", "Tuesday", "Wednesday", "Thursday"].includes(state.selected.weekday)
    && !offered.some((pkg) => pkg.id === "just-us");
  note.hidden = !justUsLater;
  note.textContent = justUsLater ? "Just Us is offered when the date is within 90 days." : "";
}

function choosePackage(id) {
  document.getElementById("moved-note").hidden = true;
  const pkg = smallPackagesFor(state.selected?.date, state.today).find((item) => item.id === id) || null;
  state.package = pkg?.id || null;
  if (pkg) {
    state.guestCount = pkg.defaultGuests || pkg.guests;
    setPackageHours(pkg.hours);
    Object.assign(state, emptyCatering(), emptyAddOns(), { beverage: null });
  } else {
    setGuestCount(100);
    state.start = PRICING_PAGE.venue.hours.start;
    state.end = PRICING_PAGE.venue.hours.end;
    document.getElementById("start-time").value = state.start;
    document.getElementById("end-time").value = state.end;
  }
  const wedding = !state.package;
  // Hourly Rental takes catering and bar the same way a full wedding does.
  const open = wedding || Boolean(pkg?.hourly);
  document.querySelector(".time-row").hidden = !wedding;
  document.getElementById("hours-note").hidden = !wedding;
  document.getElementById("outside-note").hidden = !open;
  document.getElementById("to-catering").hidden = !open;
  document.getElementById("venue-only").textContent = open ? "Book the venue now" : "Book this package";
  document.getElementById("booking-note").innerHTML = open
    ? "<strong>Book the venue now.</strong> All we need is your name, your email, your phone number, your signature, and the deposit. Guest count, catering, and everything else can come later."
    : "<strong>Book this package.</strong> The guest count, hours, and champagne toast are set by the package. All we need is your name, your email, your phone number, your signature, and the deposit.";
  document.getElementById("venue-fine").hidden = !wedding;
  renderPackageSliders();
  renderVenuePrice();
  renderPackages();
  renderHoursNote();
  renderSteps();
  renderSummary();
}

/** Swaps a long by-the-hour booking for the full wedding, keeping the guests, food, and bar already chosen. */
function moveToFullWedding(hours) {
  const { guestCount } = state;
  choosePackage(null);
  setGuestCount(guestCount);
  const note = document.getElementById("moved-note");
  note.textContent = `${hours} hours or more is the Full Day: ${whole(venueRateForISO(state.selected.date))} for 12 hours, with a day-of coordinator and an AV technician.`;
  note.hidden = false;
}

function setPackageHours(hours) {
  state.start = packageStart(hours);
  state.end = state.start + hours;
}

function renderVenuePrice() {
  const quote = currentQuote();
  document.getElementById("venue-price").textContent = quote ? money(quote.lines.reduce((sum, line) => sum + line.total, 0)) : "";
}

function renderPackageSliders() {
  const pkg = packageChoice();
  // A package with one set guest count and length, like Just Us, has nothing to slide.
  const adjustable = Boolean(pkg) && (pkg.minGuests < pkg.guests || pkg.hours < pkg.maxHours);
  document.getElementById("package-sliders").hidden = !adjustable;
  if (!adjustable) return;
  const { guests, hours } = packageQuantities(cartPayload(), pkg);
  const maxGuests = pkg.hourly && state.proteins.length && !state.menu ? Math.min(pkg.guests, PRICING_PAGE.venue.seatedMaximumGuests) : pkg.guests;
  for (const [id, min, max, value] of [["package-guests", pkg.minGuests, maxGuests, guests], ["package-hours", pkg.hours, pkg.maxHours + (pkg.fullWeddingAfterMax ? 1 : 0), hours]]) {
    const input = document.getElementById(id);
    // The limits go in first, or the browser clamps the value to the last package's range.
    input.min = min;
    input.max = max;
    input.value = value;
    document.getElementById(`${id}-label`).textContent = id === "package-hours" ? `${value} (${hourLabel(state.start)} – ${hourLabel(state.end)})` : value;
  }
  const { extraRate } = PRICING_PAGE.venue.hours;
  const who = pkg.minGuests > 30 ? `For more than ${pkg.minGuests - 1} guests.` : `Up to ${pkg.guests} guests.`;
  const length = pkg.fullWeddingAfterMax
    ? `for ${pkg.hours} to ${pkg.maxHours} hours. At ${pkg.maxHours + 1} hours it becomes the Full Day.`
    : `, ${pkg.hours} hours or more.`;
  document.getElementById("package-sliders-note").textContent = `${who} ${whole(extraRate)} an hour${pkg.fullWeddingAfterMax ? " " : ""}${length} Add catering and bar next: food has a ${whole(PRICING_PAGE.catering.foodMinimum)} minimum and the bar ${whole(PRICING_PAGE.beverages.barMinimum)}. ${HOURLY_NOT_INCLUDED}`;
}

for (const id of ["package-guests", "package-hours"]) {
  document.getElementById(id).addEventListener("input", (event) => {
    if (id === "package-guests" && packageChoice()?.hourly) setGuestCount(event.target.value);
    else if (id === "package-guests") state.guestCount = Number(event.target.value);
    else if (packageChoice()?.fullWeddingAfterMax && Number(event.target.value) > packageChoice().maxHours) {
      closeContract();
      moveToFullWedding(Number(event.target.value));
      return;
    } else setPackageHours(Number(event.target.value));
    closeContract();
    renderPackageSliders();
    renderVenuePrice();
    renderSummary();
  });
}

function renderHoursNote() {
  if (state.package) return;
  const { extraRate } = PRICING_PAGE.venue.hours;
  const { extra } = rentalHours(state);
  document.getElementById("hours-note").textContent = `12 hours are included. Each extra hour is ${money(extraRate)}.${extra
    ? ` Your times add ${extra} ${extra === 1 ? "hour" : "hours"}: ${money(extra * extraRate)}.`
    : ""}`;
}

function renderSteps() {
  document.getElementById("steps").innerHTML = STEPS.map(([step, label], index) => {
    const cls = step === state.step ? "active" : step < state.step ? "done" : "";
    return `<li class="step-pill ${cls}"${step === state.step ? ' aria-current="step"' : ""}>${index + 1}<span class="step-name">. ${label}</span></li>`;
  }).join("");
}

function showStep(step) {
  state.step = step;
  document.querySelectorAll(".panel").forEach((panel) => {
    panel.classList.toggle("active", Number(panel.dataset.step) === step);
  });
  document.querySelectorAll(".bn-photo").forEach((photo) => {
    const on = Number(photo.dataset.photo) === step;
    photo.classList.toggle("is-on", on);
    if (on) photo.classList.add("is-loaded");
  });
  renderSteps();
  if (step === 2) renderCatering();
  if (step === 3) renderBar();
  renderSummary();
  if (step === 5) renderReview();
  window.scrollTo({ top: 0, behavior: "instant" });
}

function dayTag(item) {
  if (item.state === "booked") return "Booked";
  // A held date can still be signed for, so it keeps its price.
  if (item.state === "hold" && !item.price) return "Hold";
  if (item.state === "past") return "Past";
  if (item.price) return priceRange(item);
  return "";
}

/** From the cheapest option offered on the date up to the full wedding. */
function priceRange(item) {
  const lower = smallPackagesFor(item.date, state.today).map(smallPackagePrice);
  return lower.length ? `${whole(Math.min(...lower))}–${whole(item.price)}` : whole(item.price);
}

function renderCalendar() {
  const { last } = monthBounds(state.year, state.month);
  const firstWeekday = new Date(Date.UTC(state.year, state.month, 1)).getUTCDay();
  monthLabel.textContent = `${MONTHS[state.month]} ${state.year}`;
  const cells = [];
  for (let i = 0; i < firstWeekday; i += 1) cells.push(`<div class="cal-blank"></div>`);
  for (let day = 1; day <= last; day += 1) {
    const iso = `${state.year}-${String(state.month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const item = state.dates.get(iso) || { date: iso, state: "past", weekday: "" };
    const selectable = item.state === "available" || item.state === "hold" || item.state === "weekend";
    const selected = state.selected?.date === iso ? " is-selected" : "";
    cells.push(`<button type="button" class="cal-day is-${item.state}${selected}" data-date="${iso}" ${selectable ? "" : "disabled"} aria-label="${item.weekday || ""} ${iso}, ${item.state === "hold" && item.price ? "Hold, " : ""}${dayTag(item)}${item.event ? `, ${escapeHtml(item.event)}` : ""}"${item.event ? ` title="${escapeHtml(item.event)}"` : ""}><span class="num">${day}</span><span class="tag">${dayTag(item).split("–").map((part) => `<span>${part}</span>`).join("–<wbr>")}</span>${item.state === "hold" && item.price ? `<span class="tag">Hold</span>` : ""}${item.event ? `<span class="show">${escapeHtml(item.event)}</span>` : ""}</button>`);
  }
  grid.innerHTML = cells.join("");
  // Day cells are too narrow on a phone for a show's name, so each is also listed in full.
  const shows = [...state.dates.values()].filter((item) => item.event && item.state === "booked");
  const list = document.getElementById("cal-shows");
  list.innerHTML = shows.map((item) => `<li><strong>${dateLabel(item.date)}</strong> Booked: ${escapeHtml(item.event)}</li>`).join("");
  list.hidden = !shows.length;
}

async function loadMonth() {
  const { from, to } = monthBounds(state.year, state.month);
  setStatus(calStatus, "Loading dates…");
  const response = await fetch(`/api/availability?from=${from}&to=${to}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Could not load dates.");
  state.today = data.today;
  state.dates = new Map((data.dates || []).map((item) => [item.date, item]));
  renderCalendar();
  setStatus(calStatus, "");
}

function onHold() {
  return state.selected?.state === "hold";
}

function minimumGuests() {
  const pkg = packageChoice();
  if (pkg?.hourly) return pkg.minGuests;
  return state.selected && isSaturday(state.selected.date) ? PRICING_PAGE.venue.saturdayMinimumGuests : 20;
}

function selectDate(item) {
  state.selected = item;
  state.package = null;
  document.getElementById("moved-note").hidden = true;
  closeContract();
  if (!isWeekday(item) && state.menu === "outside") Object.assign(state, emptyCatering());
  document.getElementById("price-reveal").hidden = false;
  document.getElementById("outside-note").textContent = isWeekday(item)
    ? "Food catering has a $3,000 minimum. Outside catering is a $1,000 option. It has no use of our kitchen, plates, flatware, or napkins."
    : "Food catering has a $3,000 minimum. The $1,000 outside catering option is for weekday dates only.";
  document.getElementById("selected-date-label").textContent = dateLabel(item.date);
  document.getElementById("venue-price").textContent = money(venueRateForISO(item.date));
  document.getElementById("hold-note").hidden = item.state !== "hold";
  document.getElementById("saturday-note").hidden = !isSaturday(item.date);
  document.getElementById("to-catering").disabled = false;
  document.getElementById("venue-only").disabled = false;
  renderCalendar();
  setGuestCount(state.guestCount);
  choosePackage(null);
}

/** Rebuilds a group of buttons and keeps keyboard focus on the one just pressed. */
function draw(id, html) {
  const node = document.getElementById(id);
  const active = node.contains(document.activeElement) ? document.activeElement.closest("[data-pick]") : null;
  const pick = active?.dataset.pick;
  node.innerHTML = html;
  if (pick) [...node.querySelectorAll("[data-pick]")].find((item) => item.dataset.pick === pick)?.focus();
}

function pickAttributes(pick, selected, disabled = false) {
  return `type="button" data-pick="${pick.replace(/&/g, "&amp;")}" aria-pressed="${selected}"${disabled ? " disabled" : ""}`;
}

function photoCard(pick, item, price, unit, selected) {
  return `<button class="photo-card${selected ? " selected" : ""}" ${pickAttributes(pick, selected)}>
    ${item.badge ? `<span class="photo-card-badge">${item.badge}</span>` : ""}
    <img src="${item.image}" alt="">
    <span class="photo-card-body">
      <span class="card-name">${item.name}</span>
      <span class="card-price">${price} <small>${unit}</small></span>
      ${item.description ? `<span class="card-text">${item.description}</span>` : ""}
      ${item.examples ? `<span class="card-examples"><span class="card-examples-title">Example dishes</span>${item.examples.map((dish) => `<span class="card-example"><strong>${dish.name}</strong>${dish.text ? `<small>${dish.text}</small>` : ""}</span>`).join("")}</span>` : ""}
      ${item.includes ? `<span class="card-includes">${includes(item.includes)}</span>` : ""}
    </span>
  </button>`;
}

function optionCard(pick, name, price, selected, body) {
  return `<button class="option-card${selected ? " selected" : ""}" ${pickAttributes(pick, selected)}>
    <span class="card-name">${name}</span>
    <span class="card-price">${price}</span>
    ${body}
  </button>`;
}

function includes(items) {
  return items.map((text) => `<span class="card-include">${text}</span>`).join("");
}

function whole(amount) {
  return `$${amount.toLocaleString("en-US")}`;
}

function optionRow(title, price, copy, buttons) {
  return `<div class="ppa-row">
    <div class="ppa-head"><h3>${title}</h3><span class="ppa-price">${price}</span></div>
    ${copy ? `<p class="fine">${copy}</p>` : ""}
    <div class="choice-row">${buttons}</div>
  </div>`;
}

function choice(pick, label, selected, disabled) {
  return `<button class="choice${selected ? " selected" : ""}" ${pickAttributes(pick, selected, disabled)}>${label}</button>`;
}

function countRow(pick, addOn, count, disabled) {
  const step = (delta, label, off) => `<button class="choice" type="button" data-pick="${pick}:${delta}" aria-label="${label} ${addOn.name.toLowerCase()}"${off ? " disabled" : ""}>${delta > 0 ? "+" : "−"}</button>`;
  return optionRow(addOn.name, `${whole(addOn.pricePerPerson)} <small>${addOn.unitLabel}</small>`, `Examples: ${addOn.examples.join(", ")}.`,
    `${step(-1, "Fewer", disabled || count === 0)}<output class="addon-count">${count}</output>${step(1, "More", disabled || count === addOn.maximum)}`);
}

function renderCatering() {
  setGuestCount(state.guestCount);
  const { catering } = PRICING_PAGE;
  document.getElementById("catering-lead").textContent = catering.lead;
  draw("protein-grid", catering.proteins.map((protein) => (
    photoCard(`protein:${protein.id}`, { ...protein, description: "" }, protein.priceLabel, "per guest", state.proteins.includes(protein.id))
  )).join(""));
  const hasProtein = state.proteins.length > 0;
  draw("style-grid", catering.styles.map((style) => optionCard(
    `style:${style.id}`,
    style.name,
    style.priceLabel,
    !state.menu && state.style === style.id,
    `<span class="card-text">${style.description}</span>${includes(style.dishes)}`,
  )).join(""));

  document.querySelectorAll('[data-pick^="view:"]').forEach((tab) => {
    const active = tab.dataset.pick === `view:${state.view}`;
    tab.classList.toggle("selected", active);
    tab.setAttribute("aria-pressed", String(active));
  });
  document.getElementById("seated-options").hidden = state.view !== "seated";
  document.getElementById("catering-reception").hidden = state.view !== "reception";

  const { sides, appetizers, dessert } = catering;
  draw("catering-addons", `<h2>Optional catering add-ons</h2>
    ${hasProtein ? "" : `<p class="fine">Choose a protein first to add these.</p>`}
    ${countRow("side", sides, state.sides, !hasProtein)}
    ${countRow("appetizer", appetizers, state.appetizers, !hasProtein)}
    ${optionRow(catering.grazing.name, `${whole(catering.grazing.pricePerPerson)} <small>per guest</small>`, "", choice("seatedGrazing:yes", "Add grazing station", !state.menu && state.grazing, !hasProtein))}
    ${optionRow(dessert.name, `${whole(dessert.pricePerPerson)} <small>${dessert.unitLabel}</small>`, dessert.description, choice("dessert:yes", "Add dessert course", state.dessert, !hasProtein))}`);

  const { cocktail, outsideCatering } = catering;
  const weekday = isWeekday(state.selected);
  const { grazing } = catering;
  const hasGrazing = state.menu === "cocktail" && state.grazing;
  draw("catering-reception", `<h2>Passed appetizers</h2>
    <div class="reception-photos">
      <figure><img src="/assets/catering/stone-house-parmesan-potato-galette-appetizer.jpg" alt="A Parmesan potato galette appetizer at Stone House" loading="lazy"><figcaption>Appetizers</figcaption></figure>
      <figure><img src="/assets/catering/stone-house-grazing-spread-catering.jpg" alt="A grazing spread of bread, olives, almonds and salad on a wood table at Stone House" loading="lazy"><figcaption>Grazing</figcaption></figure>
    </div>
    <p class="fine">${cocktail.description}</p>
    <div class="choice-row">${cocktail.options.map((option) => choice(`cocktail:${option.id}`, `${option.name} · ${option.priceLabel}`, state.menu === "cocktail" && state.cocktailOption === option.id)).join("")}</div>
    ${optionRow(grazing.name, `${whole(grazing.pricePerPerson)} <small>per guest</small>`, grazing.description, choice("grazing:yes", "Add grazing station", hasGrazing))}`);
  draw("catering-other", `<h2>Bring your own caterer</h2>
    ${optionRow(outsideCatering.name, outsideCatering.priceLabel, weekday
      ? "On this weekday, outside catering is a $1,000 option. It has no use of our kitchen, plates, flatware, or napkins."
      : "The $1,000 outside catering fee is for weekday dates only.", weekday ? choice("menu:outside", "Pay the $1,000 outside catering fee", state.menu === "outside") : "")}`);
}

function packageChoice() {
  return smallPackagesFor(state.selected?.date, state.today).find((item) => item.id === state.package) || null;
}

function renderBar() {
  document.getElementById("bar-lead").textContent = PRICING_PAGE.beverages.lead;
  draw("bar-grid", PRICING_PAGE.beverages.packages.map((bar) => (
    photoCard(
      `bar:${bar.id}`,
      bar,
      whole(bar.pricePerPerson),
      "per guest",
      state.beverage === bar.id,
    )
  )).join(""));
  if (state.beverage) setStatus(document.getElementById("bar-status"), "");
}

function renderAddOns() {
  const { florals, services, venue } = PRICING_PAGE;
  draw("penthouse-slot", photoCard("penthouse:yes", venue.penthouse, whole(venue.penthouse.price), "overnight", state.penthouse));
  document.getElementById("floral-lead").textContent = florals.lead;
  draw("floral-grid", florals.packages.map((pkg) => (
    optionCard(`floral:${pkg.id}`, pkg.name, whole(pkg.price), state.floral === pkg.id, includes(pkg.includes))
  )).join(""));
  document.getElementById("service-lead").textContent = services.lead;
  draw("service-grid", services.items.map((service) => (
    optionCard(`service:${service.id}`, service.name, whole(service.price), Boolean(state.services[service.id]), includes(service.includes))
  )).join(""));
}

function renderReview() {
  const quote = currentQuote();
  if (!quote) return;
  document.getElementById("checkout-lead").textContent = onHold()
    ? "Another party has a hold on this date. After you sign your contract, they have 24 hours to sign theirs. You pay nothing until your date is confirmed."
    : "Next, you sign your contract and pay the deposit. You can save your proposal instead.";
  document.getElementById("review-list").innerHTML = `
    <div class="quote-line"><span>${eventLabel(quote)}<small>${quote.hours.label}</small>${isSaturday(state.selected.date) ? `<small>Saturday minimum: ${PRICING_PAGE.venue.saturdayMinimumGuests} guests</small>` : ""}</span></div>
    ${lineRows(quote)}
    ${quote.hourly ? `<p class="fine">${HOURLY_NOT_INCLUDED}</p>` : ""}
    <div class="quote-line is-total"><span>Estimated total</span><span>${money(quote.totals.grandTotal)}</span></div>
    <div class="quote-line"><span>${onHold() ? "Deposit due once your date is confirmed" : "Deposit due after signing"}<small>50% of the quote before tax</small></span><span>${money(quote.deposit)}</span></div>`;
}

function toggle(items, value, max = Infinity) {
  if (items.includes(value)) return items.filter((item) => item !== value);
  return [...(items.length >= max ? items.slice(1) : items), value];
}

function setReception(cocktailOption, grazing) {
  const chosen = cocktailOption !== "none" || grazing;
  Object.assign(state, emptyCatering(), chosen ? { menu: "cocktail", cocktailOption, grazing } : {});
}

/** A grazing station picked for a reception does not carry over to a seated dinner. */
function leaveReception() {
  if (state.menu === "cocktail") state.grazing = false;
  state.menu = null;
}

const PICKS = {
  protein(id) {
    leaveReception();
    state.proteins = toggle(state.proteins, id, 2);
    if (!state.proteins.length) Object.assign(state, { sides: 0, appetizers: 0, grazing: false, dessert: false });
  },
  style(id) {
    leaveReception();
    state.style = id;
  },
  side(delta) { state.sides = addOnCount(state.sides + Number(delta), PRICING_PAGE.catering.sides.maximum); },
  appetizer(delta) { state.appetizers = addOnCount(state.appetizers + Number(delta), PRICING_PAGE.catering.appetizers.maximum); },
  seatedGrazing() { state.grazing = !state.grazing; },
  dessert() { state.dessert = !state.dessert; },
  menu(id) {
    const next = state.menu === id ? null : id;
    Object.assign(state, emptyCatering(), { menu: next });
  },
  view(id) { state.view = id; },
  cocktail(id) {
    const same = state.menu === "cocktail" && state.cocktailOption === id;
    setReception(same ? "none" : id, state.menu === "cocktail" && state.grazing);
  },
  grazing() {
    const reception = state.menu === "cocktail";
    setReception(reception ? state.cocktailOption : "none", !(reception && state.grazing));
  },
  package(id) { choosePackage(id === "wedding" ? null : id); },
  bar(id) { state.beverage = state.beverage === id ? null : id; },
  penthouse() { state.penthouse = !state.penthouse; },
  floral(id) { state.floral = state.floral === id ? null : id; },
  service(id) { state.services = { ...state.services, [id]: !state.services[id] }; },
};

document.querySelector(".builder-main").addEventListener("click", (event) => {
  const button = event.target.closest("[data-pick]");
  if (!button) return;
  const [kind, value] = button.dataset.pick.split(/:(.*)/s);
  PICKS[kind](value);
  closeContract();
  if (state.step === 2) renderCatering();
  if (state.step === 3) renderBar();
  if (state.step === 4) renderAddOns();
  renderSummary();
});

grid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-date]");
  if (!button || button.disabled) return;
  const item = state.dates.get(button.dataset.date);
  if (!item) return;
  selectDate(item);
  track("date_picked", { picked_date: item.date, date_status: item.state === "hold" ? "hold" : "open" });
});

function setGuestCount(value) {
  const pkg = packageChoice();
  const limit = pkg?.hourly ? pkg.guests : PRICING_PAGE.venue.maximumGuests;
  const max = state.proteins.length && !state.menu ? Math.min(limit, PRICING_PAGE.venue.seatedMaximumGuests) : limit;
  document.getElementById("guest-count").min = String(minimumGuests());
  document.getElementById("guest-count-input").min = String(minimumGuests());
  document.getElementById("guest-count").max = String(max);
  document.getElementById("guest-count-input").max = String(max);
  const next = Math.min(max, Math.max(minimumGuests(), Math.round(Number(value) || 0)));
  state.guestCount = next;
  document.getElementById("guest-count").value = String(next);
  document.getElementById("guest-count-input").value = String(next);
  document.getElementById("guest-count-label").textContent = String(next);
  renderPackageSliders();
  renderSummary();
}

document.getElementById("guest-count").addEventListener("input", (event) => {
  setGuestCount(event.target.value);
});
document.getElementById("guest-count-input").addEventListener("change", (event) => {
  setGuestCount(event.target.value);
});

for (const [name, choices] of [["start", PRICING_PAGE.venue.hours.starts], ["end", PRICING_PAGE.venue.hours.ends]]) {
  const select = document.getElementById(`${name}-time`);
  select.replaceChildren(...choices.map((hour) => new Option(hourLabel(hour), hour)));
  select.value = state[name];
  select.addEventListener("change", () => {
    state[name] = Number(select.value);
    closeContract();
    renderHoursNote();
    renderSummary();
  });
}
renderHoursNote();

if (!ADD_ONS_OPEN) {
  const afterBar = document.querySelector('.panel[data-step="3"] [data-next]');
  afterBar.dataset.next = "5";
  afterBar.textContent = "Review and checkout";
  document.querySelector('.panel[data-step="5"] [data-back]').dataset.back = "3";
}

document.getElementById("to-catering").addEventListener("click", () => {
  setGuestCount(state.guestCount);
  showStep(2);
});
document.getElementById("venue-only").addEventListener("click", () => {
  closeContract();
  if (!state.package || packageChoice()?.hourly) Object.assign(state, emptyCatering(), emptyAddOns(), { beverage: null });
  renderBar();
  renderAddOns();
  renderSummary();
  document.querySelector('.panel[data-step="5"] [data-back]').dataset.back = state.package && !packageChoice()?.hourly ? "1" : "3";
  showStep(5);
});
document.getElementById("skip-catering").addEventListener("click", () => {
  closeContract();
  Object.assign(state, emptyCatering());
  renderSummary();
  showStep(3);
});
document.querySelectorAll("[data-next]").forEach((button) => {
  button.addEventListener("click", () => {
    showStep(Number(button.dataset.next));
  });
});
document.querySelectorAll("[data-back]").forEach((button) => {
  button.addEventListener("click", () => showStep(Number(button.dataset.back)));
});

document.getElementById("prev-month").addEventListener("click", async () => {
  const previous = new Date(Date.UTC(state.year, state.month - 1, 1));
  const todayMonth = state.today.slice(0, 7);
  const target = `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, "0")}`;
  if (target < todayMonth) return;
  state.year = previous.getUTCFullYear();
  state.month = previous.getUTCMonth();
  try { await loadMonth(); } catch (error) { setStatus(calStatus, error.message, true); }
});

document.getElementById("next-month").addEventListener("click", async () => {
  const next = new Date(Date.UTC(state.year, state.month + 1, 1));
  state.year = next.getUTCFullYear();
  state.month = next.getUTCMonth();
  try { await loadMonth(); } catch (error) { setStatus(calStatus, error.message, true); }
});

/** Clears the last checkout message. The contract token is kept, so checkout updates the same contract. */
function closeContract() {
  setStatus(document.getElementById("checkout-status"), "");
}

function contactFrom(form) {
  const contact = { name: form.elements.name.value.trim(), email: form.elements.email.value.trim() };
  if (form.elements.phone) contact.phone = form.elements.phone.value.trim();
  return contact;
}

function phoneDigits(phone) {
  return String(phone || "").replace(/\D/g, "");
}

async function postBooking(path, payload) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Could not send that request.");
  return data;
}

document.getElementById("checkout-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const status = document.getElementById("checkout-status");
  const contact = contactFrom(form);
  const holdOnly = event.submitter?.id === "submit-hold";
  if (phoneDigits(contact.phone).length < 10) {
    setStatus(status, "Enter a phone number.", true);
    form.elements.phone.focus();
    return;
  }
  setStatus(status, holdOnly ? "Holding your date…" : "Opening the contract…");
  try {
    const data = await postBooking("/api/wedding/checkout", {
      contractToken: savedContractToken(),
      holdToken: state.holdToken,
      cart: cartPayload(),
      contact,
      intent: holdOnly ? "hold" : "book",
    });
    setStatus(status, data.message || "");
    if (data.existing) return;
    if (!holdOnly) {
      showSigning(data);
      return;
    }
    // Keeps Book Now on this visit opening the contract this hold made.
    saveToken(data.contractToken);
    setStatus(status, data.contractStatus === "signed"
      ? "You have already signed a contract for this date."
      : `Your date is on hold. There is nothing to sign or pay yet.${data.emailed ? ` We emailed ${contact.email} how holds work.` : " Email bookings@stonehouse.io for your hold details."}`);
  } catch (error) {
    setStatus(status, error.message, true);
  }
});

const saveDialog = document.getElementById("save-dialog");
const saveForm = document.getElementById("save-form");

function openSave() {
  const known = contactFrom(document.getElementById("checkout-form"));
  for (const [key, value] of Object.entries(known)) {
    if (value && saveForm.elements[key]) saveForm.elements[key].value = value;
  }
  document.getElementById("save-fields").hidden = false;
  document.getElementById("submit-save").hidden = false;
  document.getElementById("submit-save").disabled = false;
  document.getElementById("save-close").textContent = "Cancel";
  setStatus(document.getElementById("save-status"), "");
  saveDialog.showModal();
}

document.querySelectorAll("button[data-save]").forEach((button) => button.addEventListener("click", openSave));

/** Both buttons submit the checkout form, so this goes there first and submits once the client is on it. */
function submitFromEstimate(submitId) {
  const form = document.getElementById("checkout-form");
  const submit = document.getElementById(submitId);
  if (state.step === 5) {
    form.requestSubmit(submit);
    return;
  }
  showStep(5);
  const empty = [...form.querySelectorAll("input")].find((input) => !input.value.trim());
  (empty || submit).focus({ preventScroll: true });
  form.scrollIntoView({ block: "center" });
}

document.querySelectorAll("button[data-book]").forEach((button) => button.addEventListener("click", () => submitFromEstimate("submit-checkout")));
document.querySelectorAll("button[data-hold]").forEach((button) => button.addEventListener("click", () => submitFromEstimate("submit-hold")));
document.getElementById("save-close").addEventListener("click", () => saveDialog.close());

saveForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = document.getElementById("save-status");
  const button = document.getElementById("submit-save");
  button.disabled = true;
  setStatus(status, "Saving…");
  try {
    const contact = contactFrom(saveForm);
    const data = await postBooking("/api/wedding/quote", { cart: cartPayload(), contact });
    document.getElementById("save-fields").hidden = true;
    button.hidden = true;
    document.getElementById("save-close").textContent = "Close";
    setStatus(status, data.message);
  } catch (error) {
    button.disabled = false;
    setStatus(status, error.message, true);
  }
});

const pacific = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
}).format(new Date());
// The calendar opens on the season being booked, or on this month once that has passed.
const OPENING_MONTH = "2027-06";
const [, opening] = [pacific.slice(0, 7), OPENING_MONTH].sort();
state.year = Number(opening.slice(0, 4));
state.month = Number(opening.slice(5, 7)) - 1;

renderSteps();
renderCatering();
renderBar();
renderAddOns();
renderSummary();
document.getElementById("change-rules").innerHTML = CHANGE_RULES.map(([title, rule]) => `<div><dt>${title}</dt><dd>${rule}</dd></div>`).join("");

/** A hold email brings the client here with their date, name, and email filled in. */
async function startFromHold(hold) {
  state.year = Number(hold.date.slice(0, 4));
  state.month = Number(hold.date.slice(5, 7)) - 1;
  await loadMonth();
  const item = state.dates.get(hold.date);
  if (!item) return;
  state.holdToken = hold.holdToken;
  // Their own hold is what marks the date, so it is open to them.
  selectDate({ ...item, state: "available" });
  const form = document.getElementById("checkout-form");
  form.name.value = hold.name;
  form.email.value = hold.email;
  const note = document.getElementById("own-hold");
  note.hidden = false;
  note.textContent = `You have a hold on ${dateLabel(hold.date)}.${hold.deadline
    ? ` Someone else has signed for it. Sign your contract by ${new Date(hold.deadline).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "long", hour: "numeric", minute: "2-digit" })} Pacific to keep it.`
    : " Sign your contract to make it yours."}`;
}

/** Puts a saved proposal's choices back, keeping only ones still offered. */
function applyChoices({ package: packageId, guestCount, venue, catering, beverages, addOns }) {
  const offered = PRICING_PAGE.catering;
  const known = (items, id) => (items.some((item) => item.id === id) ? id : null);
  const { start, end } = rentalHours(venue);
  document.getElementById("start-time").value = start;
  document.getElementById("end-time").value = end;
  Object.assign(state, {
    start,
    end,
    guestCount,
    view: catering.menu === "cocktail" ? "reception" : "seated",
    menu: ["cocktail", "outside"].includes(catering.menu) ? catering.menu : null,
    cocktailOption: catering.menu !== "cocktail" ? null
      : catering.grazing && catering.cocktailOption === "none" ? "none"
        : (offered.cocktail.options.find((item) => item.id === catering.cocktailOption) || offered.cocktail.options[0]).id,
    grazing: catering.menu !== "outside" && catering.grazing === true,
    proteins: catering.proteins.filter((id) => known(offered.proteins, id)).slice(0, 2),
    style: known(offered.styles, catering.style) || "familyStyle",
    sides: addOnCount(catering.sides, offered.sides.maximum),
    appetizers: addOnCount(catering.appetizers, offered.appetizers.maximum),
    dessert: catering.dessert,
    beverage: known(PRICING_PAGE.beverages.packages, beverages.package),
    penthouse: ADD_ONS_OPEN && addOns.penthouse === true,
    floral: ADD_ONS_OPEN ? known(PRICING_PAGE.florals.packages, addOns.floral) : null,
    services: Object.fromEntries(PRICING_PAGE.services.items.filter((item) => ADD_ONS_OPEN && addOns[item.id] === true).map((item) => [item.id, true])),
  });
}

async function startFromProposal({ cart, name, email }) {
  const { date } = cart.venue;
  state.year = Number(date.slice(0, 4));
  state.month = Number(date.slice(5, 7)) - 1;
  applyChoices(cart);
  renderHoursNote();
  await loadMonth();
  const item = state.dates.get(date);
  const form = document.getElementById("checkout-form");
  form.elements.name.value = name;
  form.elements.email.value = email;
  const open = item && ["available", "hold", "weekend"].includes(item.state);
  if (open) selectDate(item);
  const asked = SMALL_PACKAGES.find((item) => item.id === cart.package);
  // A proposal saved with more hours than the package now takes opens as the full wedding.
  const outgrown = asked?.fullWeddingAfterMax && packageQuantities(cart, asked).hours > asked.maxHours;
  // The full wedding takes at least 20 guests, more than a small Micro Wedding has.
  if (open && outgrown) setGuestCount(state.guestCount);
  if (open && cart.package && !outgrown) {
    choosePackage(cart.package);
    const pkg = packageChoice();
    if (pkg) {
      // Choosing the card clears the catering, so put an hourly rental's saved choices back.
      if (pkg.hourly) applyChoices(cart);
      const { guests, hours } = packageQuantities(cart, pkg);
      state.guestCount = Math.min(pkg.guests, Math.max(pkg.minGuests, guests));
      setPackageHours(Math.min(pkg.maxHours, Math.max(pkg.hours, hours)));
      renderPackageSliders();
      renderVenuePrice();
    }
    const savedBar = cart.beverages?.package;
    state.beverage = PRICING_PAGE.beverages.packages.some((item) => item.id === savedBar) ? savedBar : null;
  }
  renderBar();
  renderAddOns();
  renderSummary();
  if (open) {
    document.querySelector('.panel[data-step="5"] [data-back]').dataset.back = state.package && !packageChoice()?.hourly ? "1" : "3";
    showStep(5);
    return;
  }
  const note = document.getElementById("own-hold");
  note.hidden = false;
  note.textContent = `${dateLabel(date)} is no longer open. Choose another date and your other choices stay as you saved them.`;
}

async function openProposalFromLink() {
  if (!location.hash.startsWith("#proposal=")) return false;
  const proposal = readProposal(location.hash);
  history.replaceState(null, "", location.pathname + location.search);
  if (proposal) await startFromProposal(proposal);
  else setStatus(calStatus, "That proposal link is incomplete. Open it again from your email.", true);
  return true;
}

/** Reads a saved lead name and email from this visit, if the browser still has them. */
function readSessionLead() {
  const keys = ["sh_lead", "lead", "stonehouse_lead"];
  for (const store of [sessionStorage, localStorage]) {
    for (const key of keys) {
      try {
        const data = JSON.parse(store.getItem(key) || "null");
        if (!data || typeof data !== "object") continue;
        const name = String(data.name || [data.first_name, data.last_name].filter(Boolean).join(" ")).trim();
        const email = String(data.email || "").trim();
        if (name || email) return { name, email };
      } catch {
        /* Ignore unreadable session values and keep looking. */
      }
    }
  }
  return null;
}

/** Fills Book Now name and email from the lead saved for this visit, when they are still here. */
function applySessionLead() {
  const lead = readSessionLead();
  if (!lead) return;
  const form = document.getElementById("checkout-form");
  if (lead.name && !form.elements.name.value) form.elements.name.value = lead.name;
  if (lead.email && !form.elements.email.value) form.elements.email.value = lead.email;
}

async function start() {
  if (await openProposalFromLink()) return;
  if (await openContractFromLink()) return;
  const hold = await openHoldFromLink();
  if (hold) await startFromHold(hold);
  else applySessionLead();
}

loadMonth().catch((error) => setStatus(calStatus, error.message, true)).then(start).catch((error) => setStatus(calStatus, error.message, true)).finally(startTracking);

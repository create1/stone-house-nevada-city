import { PRICING_PAGE, buildEstimate, formatUSD, isSaturday, venueRateForISO } from "./pricing-page-data.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const STEP_LABELS = ["Check date", "Catering", "Bar service", "Add-ons", "Checkout"];

const state = {
  step: 1,
  year: 0,
  month: 0,
  today: "",
  dates: new Map(),
  selected: null,
  guestCount: 100,
  protein: null,
  style: null,
  menu: null,
  beverage: null,
  penthouse: false,
};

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
    guestCount: state.guestCount,
    venue: { date: state.selected?.date || null },
    catering: { protein: state.protein, style: state.style, menu: state.menu },
    beverages: { package: state.beverage },
    addOns: { penthouse: state.penthouse },
  };
}

function currentQuote() {
  if (!state.selected) return null;
  return buildEstimate(cartPayload());
}

function quoteLines(quote) {
  const lines = [["Venue rental", quote.venue.cost]];
  if (quote.catering.total) {
    const label = quote.catering.menu === "outside"
      ? "Outside catering"
      : `${quote.catering.name} · ${money(quote.catering.priceFrom)}/guest`;
    lines.push([label, quote.catering.total]);
  }
  if (quote.beverages.total) lines.push([quote.beverages.name, quote.beverages.total]);
  if (quote.penthouse) lines.push(["Penthouse overnight", quote.penthouse]);
  if (quote.serviceFee) lines.push(["Service fee 22%", quote.serviceFee]);
  if (quote.salesTax) lines.push(["Sales tax", quote.salesTax]);
  return lines;
}

function renderSummary() {
  const quote = currentQuote();
  const dateLabel = state.selected
    ? `${state.selected.weekday}, ${state.selected.date} · ${state.guestCount} guests`
    : "Select a date";
  const totalLabel = quote ? money(quote.totals.grandTotal) : "$0";
  document.getElementById("summary-date").textContent = dateLabel;
  document.getElementById("summary-total").textContent = totalLabel;
  document.getElementById("summary-date-dock").textContent = dateLabel;
  document.getElementById("summary-total-dock").textContent = totalLabel;
  document.getElementById("summary-deposit").textContent = quote
    ? "The contract deposit is 50% of the contract total. The date is not reserved until that deposit is paid."
    : "";
  const lines = document.getElementById("quote-lines");
  if (!quote) {
    lines.innerHTML = `<p class="quote-empty">Choose a date to see the venue price and running total.</p>`;
    return;
  }
  lines.innerHTML = quoteLines(quote).map(([label, amount]) => (
    `<div class="quote-line"><span>${label}</span><span>${money(amount)}</span></div>`
  )).join("");
}

function renderSteps() {
  document.getElementById("steps").innerHTML = STEP_LABELS.map((label, index) => {
    const step = index + 1;
    const cls = step === state.step ? "active" : step < state.step ? "done" : "";
    return `<span class="step-pill ${cls}">${step}<span class="step-name">. ${label}</span></span>`;
  }).join("");
}

function showStep(step) {
  state.step = step;
  document.querySelectorAll(".panel").forEach((panel) => {
    panel.classList.toggle("active", Number(panel.dataset.step) === step);
  });
  renderSteps();
  if (step === 2) renderCatering();
  if (step === 3) renderBar();
  if (step === 5) renderReview();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function dayTag(item) {
  if (item.state === "booked") return "Booked";
  if (item.state === "hold") return "Hold";
  if (item.state === "past") return "Past";
  if (item.price) return `$${item.price.toLocaleString("en-US")}`;
  return "";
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
    cells.push(`<button type="button" class="cal-day is-${item.state}${selected}" data-date="${iso}" ${selectable ? "" : "disabled"} aria-label="${item.weekday || ""} ${iso}, ${dayTag(item)}"><span class="num">${day}</span><span class="tag">${dayTag(item)}</span></button>`);
  }
  grid.innerHTML = cells.join("");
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

function saturdayBlocked() {
  return state.selected && isSaturday(state.selected.date) && state.guestCount < PRICING_PAGE.venue.saturdayMinimumGuests;
}

function selectDate(item) {
  state.selected = item;
  if (!isWeekday(item) && state.menu === "outside") state.menu = null;
  document.getElementById("price-reveal").hidden = false;
  document.getElementById("selected-date-label").textContent = `${item.weekday}, ${item.date}`;
  document.getElementById("venue-price").textContent = money(venueRateForISO(item.date));
  document.getElementById("venue-copy").textContent = "Venue rental only. Plates and table settings are included only if you use our catering. Rental options are available.";
  document.getElementById("hold-note").hidden = item.state !== "hold";
  document.getElementById("saturday-note").hidden = !saturdayBlocked();
  const blocked = saturdayBlocked();
  document.getElementById("to-catering").disabled = blocked;
  document.getElementById("venue-only").disabled = blocked;
  renderCalendar();
  renderSummary();
}

function renderCatering() {
  document.getElementById("catering-lead").textContent = PRICING_PAGE.catering.lead;
  const outsideNote = document.getElementById("outside-catering-note");
  outsideNote.textContent = isWeekday(state.selected)
    ? "On this weekday, you can bring an outside caterer for a $1,000 outside catering fee. No kitchen use is allowed. Plates and table settings are included only if you use our catering. Rental options are available."
    : "The $1,000 outside catering fee is for weekday dates. No kitchen use is allowed. Plates and table settings are included only if you use our catering. Rental options are available.";
  document.getElementById("menu-grid").innerHTML = PRICING_PAGE.catering.proteins.map((protein) => `
    <button type="button" class="photo-card${state.protein === protein.id && state.menu !== "outside" && state.menu !== "cocktail" ? " selected" : ""}" data-protein="${protein.id}">
      <img src="${protein.image}" alt="${protein.name}">
      <div class="photo-card-body">
        <div class="photo-card-name">${protein.name}</div>
        <div class="photo-card-price">${protein.priceLabel}<span>per guest</span></div>
        <div class="photo-card-sub">${protein.description}</div>
        <ul class="photo-card-includes">${protein.includes.map((item) => `<li>${item}</li>`).join("")}</ul>
      </div>
    </button>
  `).join("");
  const styleRow = document.getElementById("style-row");
  if (styleRow) {
    styleRow.innerHTML = PRICING_PAGE.catering.styles.map((style) => (
      `<button type="button" class="choice${state.style === style.id ? " selected" : ""}" data-style="${style.id}">${style.name}</button>`
    )).join("");
  }
  const cocktail = document.getElementById("cocktail-choice");
  if (cocktail) cocktail.classList.toggle("selected", state.menu === "cocktail");
  const outsideRow = document.getElementById("outside-row");
  outsideRow.hidden = !isWeekday(state.selected);
  document.getElementById("outside-choice").classList.toggle("selected", state.menu === "outside");
}

function renderBar() {
  document.getElementById("bar-lead").textContent = PRICING_PAGE.beverages.lead;
  document.getElementById("bar-grid").innerHTML = PRICING_PAGE.beverages.packages.map((pkg) => `
    <button type="button" class="photo-card${state.beverage === pkg.id ? " selected" : ""}" data-bar="${pkg.id}">
      ${pkg.badge ? `<div class="photo-card-badge">${pkg.badge}</div>` : ""}
      <img src="${pkg.image}" alt="${pkg.name}">
      <div class="photo-card-body">
        <div class="photo-card-name">${pkg.name}</div>
        <div class="photo-card-price">${money(pkg.pricePerPerson)}<span>/guest</span></div>
        <div class="photo-card-sub">${pkg.description}</div>
        <ul class="photo-card-includes">${pkg.includes.map((item) => `<li>${item}</li>`).join("")}</ul>
      </div>
    </button>
  `).join("");
}

function renderReview() {
  const quote = currentQuote();
  if (!quote) return;
  const lines = [
    `${state.selected.weekday}, ${state.selected.date}`,
    `${state.guestCount} guests`,
    `Venue ${money(quote.venue.cost)}`,
  ];
  if (quote.catering.total) lines.push(`${quote.catering.name} ${money(quote.catering.total)}${quote.catering.priceFrom ? ` · ${money(quote.catering.priceFrom)}/guest` : ""}`);
  if (quote.beverages.total) lines.push(`${quote.beverages.name} ${money(quote.beverages.total)}`);
  if (quote.penthouse) lines.push(`Penthouse overnight ${money(quote.penthouse)}`);
  if (quote.serviceFee) lines.push(`Service fee ${money(quote.serviceFee)}`);
  if (quote.salesTax) lines.push(`Sales tax ${money(quote.salesTax)}`);
  lines.push(`Estimated total ${money(quote.totals.grandTotal)}`);
  lines.push("Contract deposit: 50% of the contract total, due after signing");
  document.getElementById("review-list").innerHTML = lines.map((line) => `<div>${line}</div>`).join("");
}

grid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-date]");
  if (!button || button.disabled) return;
  const item = state.dates.get(button.dataset.date);
  if (item) selectDate(item);
});

function setGuestCount(value) {
  const next = Math.min(300, Math.max(20, Math.round(Number(value) || 20)));
  state.guestCount = next;
  document.getElementById("guest-count").value = String(next);
  document.getElementById("guest-count-input").value = String(next);
  document.getElementById("guest-count-label").textContent = String(next);
  if (state.selected) selectDate(state.selected);
  else renderSummary();
}

document.getElementById("guest-count").addEventListener("input", (event) => {
  setGuestCount(event.target.value);
});
document.getElementById("guest-count-input").addEventListener("input", (event) => {
  setGuestCount(event.target.value);
});

document.getElementById("menu-grid").addEventListener("click", (event) => {
  const card = event.target.closest("[data-protein]");
  if (!card) return;
  state.protein = state.protein === card.dataset.protein ? null : card.dataset.protein;
  state.menu = null;
  if (state.protein && !state.style) state.style = "familyStyle";
  renderCatering();
  renderSummary();
});

document.getElementById("style-row")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-style]");
  if (!button) return;
  state.style = button.dataset.style;
  if (state.menu === "cocktail" || state.menu === "outside") state.menu = null;
  renderCatering();
  renderSummary();
});

document.getElementById("cocktail-choice")?.addEventListener("click", () => {
  state.menu = state.menu === "cocktail" ? null : "cocktail";
  if (state.menu === "cocktail") state.protein = null;
  renderCatering();
  renderSummary();
});

document.getElementById("outside-choice").addEventListener("click", () => {
  state.menu = state.menu === "outside" ? null : "outside";
  if (state.menu === "outside") state.protein = null;
  renderCatering();
  renderSummary();
});

document.getElementById("bar-grid").addEventListener("click", (event) => {
  const card = event.target.closest("[data-bar]");
  if (!card) return;
  state.beverage = state.beverage === card.dataset.bar ? null : card.dataset.bar;
  renderBar();
  renderSummary();
});

document.getElementById("penthouse-card").addEventListener("click", () => {
  state.penthouse = !state.penthouse;
  document.getElementById("penthouse-card").classList.toggle("selected", state.penthouse);
  renderSummary();
});

document.getElementById("to-catering").addEventListener("click", () => showStep(2));
document.getElementById("venue-only").addEventListener("click", () => {
  state.menu = null;
  state.protein = null;
  state.style = null;
  state.beverage = null;
  state.penthouse = false;
  document.getElementById("penthouse-card").classList.remove("selected");
  showStep(5);
});
document.getElementById("skip-catering").addEventListener("click", () => {
  state.menu = null;
  state.protein = null;
  state.style = null;
  renderSummary();
  showStep(3);
});
document.querySelectorAll("[data-next]").forEach((button) => {
  button.addEventListener("click", () => showStep(Number(button.dataset.next)));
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

let contractToken = "";

function showPayment(url) {
  const panel = document.getElementById("payment-panel");
  const link = document.getElementById("payment-link");
  if (!url) return;
  link.href = url;
  panel.hidden = false;
}

function showContract(data) {
  contractToken = data.contractToken || "";
  document.getElementById("checkout-form").hidden = true;
  document.getElementById("contract-panel").hidden = false;
  document.getElementById("contract-body").textContent = data.contractBody || "";
  document.getElementById("contract-deposit").textContent = data.deposit
    ? `Deposit due after signing: ${money(data.deposit)}`
    : "";
  document.getElementById("sign-form").hidden = data.contractStatus === "signed";
  if (data.paymentPortalUrl) showPayment(data.paymentPortalUrl);
}

document.getElementById("checkout-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const kind = event.submitter?.dataset.kind === "quote" ? "quote" : "checkout";
  const status = document.getElementById("checkout-status");
  setStatus(status, kind === "checkout" ? "Opening the contract…" : "Sending quote…");
  try {
    const response = await fetch(kind === "checkout" ? "/api/wedding/checkout" : "/api/wedding/quote", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        cart: cartPayload(),
        contact: {
          name: form.name.value.trim(),
          email: form.email.value.trim(),
          phone: form.phone.value.trim(),
          message: form.message.value.trim(),
        },
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not send that request.");
    if (kind === "checkout") {
      showContract(data);
      setStatus(status, data.message || "");
      return;
    }
    form.hidden = true;
    document.getElementById("success").hidden = false;
    document.getElementById("success-title").textContent = "Quote request received";
    document.getElementById("success-copy").textContent = data.message || "The date is not reserved.";
    document.getElementById("quote-reference").textContent = data.quoteNumber || "";
    setStatus(status, "");
  } catch (error) {
    setStatus(status, error.message, true);
  }
});

document.getElementById("sign-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const status = document.getElementById("sign-status");
  setStatus(status, "Signing…");
  try {
    const response = await fetch("/api/wedding/sign", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contractToken,
        signatureName: form.signatureName.value.trim(),
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not sign that contract.");
    form.hidden = true;
    showPayment(data.paymentPortalUrl);
    setStatus(status, data.message || "Contract signed.");
    if (data.paymentPortalUrl) window.location.assign(data.paymentPortalUrl);
  } catch (error) {
    setStatus(status, error.message, true);
  }
});

const pacific = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
}).format(new Date());
state.year = Number(pacific.slice(0, 4));
state.month = Number(pacific.slice(5, 7)) - 1;

renderSteps();
renderCatering();
renderBar();
renderSummary();
loadMonth().catch((error) => setStatus(calStatus, error.message, true));

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const state = {
  year: 0,
  month: 0,
  today: "",
  dates: new Map(),
  selected: "",
};

const grid = document.getElementById("bd-grid");
const monthLabel = document.getElementById("bd-month");
const calStatus = document.getElementById("bd-cal-status");
const empty = document.getElementById("bd-empty");
const form = document.getElementById("bd-form");
const confirmBox = document.getElementById("bd-confirm");
const formStatus = document.getElementById("bd-form-status");

function money(amount) {
  return `$${Number(amount).toLocaleString("en-US")}`;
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

async function loadMonth() {
  const { from, to } = monthBounds(state.year, state.month);
  setStatus(calStatus, "Loading dates…");
  const response = await fetch(`/api/availability?from=${from}&to=${to}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Could not load availability.");
  state.today = data.today || state.today;
  state.dates = new Map((data.dates || []).map((item) => [item.date, item]));
  renderCalendar();
  setStatus(calStatus, "");
}

function dayLabel(item) {
  const when = `${item.weekday}, ${MONTHS[state.month]} ${Number(item.date.slice(8))} , ${state.year}`.replace(" ,", ",");
  if (item.state === "available") {
    return `${when}, available, ${money(item.price)}`;
  }
  if (item.state === "booked") return `${when}, booked`;
  if (item.state === "hold") return `${when}, hold`;
  if (item.state === "weekend") return `${when}, weekend, not bookable`;
  return `${when}, past`;
}

function renderCalendar() {
  monthLabel.textContent = `${MONTHS[state.month]} ${state.year}`;
  const { last } = monthBounds(state.year, state.month);
  const firstWeekday = new Date(Date.UTC(state.year, state.month, 1)).getUTCDay();
  grid.innerHTML = "";
  for (let i = 0; i < firstWeekday; i += 1) {
    const blank = document.createElement("div");
    blank.className = "bd-blank";
    grid.appendChild(blank);
  }
  for (let day = 1; day <= last; day += 1) {
    const iso = `${state.year}-${String(state.month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const item = state.dates.get(iso) || { date: iso, state: "past", bookable: false, weekday: "" };
    const button = document.createElement("button");
    button.type = "button";
    const friday = item.state === "available" && item.weekday === "Friday" ? " is-friday" : "";
    button.className = `bd-day is-${item.state}${friday}${state.selected === iso ? " is-selected" : ""}`;
    button.dataset.date = iso;
    button.setAttribute("aria-label", dayLabel(item));
    button.disabled = !item.bookable;
    const price = item.state === "available"
      ? `<span class="bd-price-line">${money(item.price)}</span>`
      : `<span class="bd-tag">${item.state === "booked" ? "Booked" : item.state === "hold" ? "Hold" : item.state === "weekend" ? "Weekend" : "Past"}</span>`;
    button.innerHTML = `<span class="bd-num">${day}</span>${price}`;
    if (item.bookable) {
      button.addEventListener("click", () => selectDate(item));
    }
    grid.appendChild(button);
  }
}

function selectDate(item) {
  state.selected = item.date;
  confirmBox.hidden = true;
  empty.hidden = true;
  form.hidden = false;
  document.getElementById("bd-selected").textContent = `${item.weekday}, ${item.date}`;
  const priceNode = document.getElementById("bd-price");
  priceNode.textContent = item.weekday === "Friday"
    ? `Friday price ${money(item.price)}`
    : `Weekday price ${money(item.price)}`;
  setStatus(formStatus, "");
  renderCalendar();
}

function showEmpty() {
  state.selected = "";
  form.hidden = true;
  empty.hidden = false;
}

document.getElementById("bd-prev").addEventListener("click", async () => {
  const previous = new Date(Date.UTC(state.year, state.month - 1, 1));
  const todayMonth = state.today.slice(0, 7);
  const target = `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, "0")}`;
  if (target < todayMonth) return;
  state.year = previous.getUTCFullYear();
  state.month = previous.getUTCMonth();
  showEmpty();
  try {
    await loadMonth();
  } catch (error) {
    setStatus(calStatus, error.message, true);
  }
});

document.getElementById("bd-next").addEventListener("click", async () => {
  const next = new Date(Date.UTC(state.year, state.month + 1, 1));
  state.year = next.getUTCFullYear();
  state.month = next.getUTCMonth();
  showEmpty();
  try {
    await loadMonth();
  } catch (error) {
    setStatus(calStatus, error.message, true);
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = document.getElementById("bd-submit");
  submit.disabled = true;
  setStatus(formStatus, "Saving booking…");
  try {
    const response = await fetch("/api/bookings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        date: state.selected,
        name: document.getElementById("bd-name").value,
        email: document.getElementById("bd-email").value,
        phone: document.getElementById("bd-phone").value,
        eventType: document.getElementById("bd-type").value,
        guestCount: Number(document.getElementById("bd-guests").value),
        notes: document.getElementById("bd-notes").value,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = data.errors ? Object.values(data.errors)[0] : data.error;
      throw new Error(detail || "Could not save that booking.");
    }
    form.hidden = true;
    confirmBox.hidden = false;
    setStatus(formStatus, "");
    const priceCopy = data.price === 6500
      ? `Friday price ${money(data.price)}`
      : `Weekday price ${money(data.price)}`;
    document.getElementById("bd-confirm-copy").textContent =
      `${data.date} is now booked for ${data.name}. ${priceCopy}. A confirmation was recorded for ${data.email}.`;
    state.selected = "";
    await loadMonth();
  } catch (error) {
    setStatus(formStatus, error.message, true);
    if (/already booked|Weekends|passed/i.test(error.message)) {
      await loadMonth().catch(() => {});
    }
  } finally {
    submit.disabled = false;
  }
});

const now = new Date();
const pacific = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
}).format(now);
state.year = Number(pacific.slice(0, 4));
state.month = Number(pacific.slice(5, 7)) - 1;
loadMonth().catch((error) => setStatus(calStatus, error.message, true));

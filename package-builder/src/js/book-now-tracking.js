/** Book Now measurement.
 *  Pushes funnel events into the GTM data layer on the live site only.
 *  A saved proposal or a checkout is the lead. Signing and the deposit are later steps,
 *  and the signed-contract purchase stays a server upload.
 */

const LEAD_KEY = "sh_book_now_lead";

export function productionHost(hostname = globalThis.location?.hostname) {
  const host = String(hostname || "").toLowerCase();
  return host === "stonehouse.io" || host === "www.stonehouse.io";
}

function dataLayer() {
  const root = globalThis;
  root.dataLayer = root.dataLayer || [];
  return root.dataLayer;
}

function clean(params) {
  const out = {};
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === "") continue;
    out[key] = Array.isArray(value) ? value.join(", ") : value;
  }
  return out;
}

export function trackBookNow(event, params = {}) {
  if (!productionHost() || !event) return false;
  dataLayer().push({ event, ...clean(params) });
  return true;
}

export function quoteParams(quote, extra = {}) {
  if (!quote) return clean(extra);
  return clean({
    value: quote.totals?.grandTotal,
    deposit: quote.deposit,
    currency: "USD",
    guest_count: quote.guestCount,
    event_date: extra.event_date,
    ...extra,
  });
}

function savedLeadId() {
  try {
    return sessionStorage.getItem(LEAD_KEY) || "";
  } catch {
    return "";
  }
}

function rememberLeadId(eventId) {
  try {
    sessionStorage.setItem(LEAD_KEY, eventId);
  } catch {
    // The lead still fires once for this page if storage is blocked.
  }
}

/** One lead per browser session, after the proposal is saved or checkout opens the contract. */
export function trackBookNowLead(form, { formType, source, email, quote, eventDate }) {
  if (!productionHost() || !form) return "";
  const existing = savedLeadId();
  if (existing) return existing;
  const eventId = crypto.randomUUID();
  rememberLeadId(eventId);
  // The live container reads the lead form from the page, and its lead tag
  // listens for the inquiry form. Book Now replaced that form.
  form.setAttribute("data-lead-tracked", eventId);
  form.setAttribute("data-lead-form", "inquiry");
  form.setAttribute("data-lead-source", source);
  dataLayer().push({
    event: "generate_lead",
    event_id: eventId,
    form_type: formType,
    form_source: source,
    ...quoteParams(quote, { event_date: eventDate }),
    ...(email ? { user_data: { email } } : {}),
  });
  try {
    if (typeof globalThis.fbq === "function") {
      globalThis.fbq("track", "Lead", { content_name: source, lead_type: formType }, { eventID: eventId });
    }
  } catch {
    // A blocked pixel must not stop the booking.
  }
  return eventId;
}

export function choiceParams(state) {
  return clean({
    event_date: state.selected?.date,
    date_state: state.selected?.state,
    weekday: state.selected?.weekday,
    start_hour: state.start,
    end_hour: state.end,
    guest_count: state.guestCount,
    catering_menu: state.menu || (state.proteins.length ? "plated" : "none"),
    proteins: state.proteins,
    service_style: state.menu ? "" : state.style,
    sides: state.sides,
    appetizers: state.appetizers,
    dessert: state.dessert ? "yes" : "no",
    bar_package: state.beverage || "none",
  });
}

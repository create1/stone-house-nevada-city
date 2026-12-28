/**
 * Turns a website form into the Command Center lead-intake body.
 * The browser posts here (same origin). This server posts to the CRM.
 * The CRM writes the lead, then pushes that website lead to TripleSeat.
 */

const CRM_URL = process.env.CRM_LEAD_INTAKE_URL || "https://crm.stonehouse.io/api/webhooks/lead-intake";

const FORM_NAMES = {
  pamphlet_wedding: "Wedding pricing pamphlet form",
  pamphlet_other: "Private events pamphlet form",
  contact: "Contact form",
  inquiry: "Inquiry form",
};

const TRACKING_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "utm_id",
  "campaign_id",
  "fbclid",
];

/** Keep the ad click on the lead. Other query values, such as a pamphlet token, stay off the notes. */
export function trackingQuery(pageUrl) {
  try {
    const query = new URL(String(pageUrl || "")).searchParams;
    const kept = new URLSearchParams();
    for (const key of TRACKING_KEYS) {
      const limit = key === "fbclid" ? 500 : 180;
      const value = String(query.get(key) || "").trim().slice(0, limit);
      if (value) kept.set(key, value);
    }
    return kept.toString();
  } catch {
    return "";
  }
}

function pageNote(pageUrl) {
  const page = String(pageUrl || "").trim();
  if (!page) return "";
  const path = page.split("?")[0];
  const tracking = trackingQuery(page);
  return tracking ? `Page: ${path}?${tracking}` : `Page: ${path}`;
}

export function fromFacebookLead({ pageUrl, fbc, source }) {
  let utm = "";
  let fbclid = "";
  const page = String(pageUrl || "");
  try {
    const query = new URL(page).searchParams;
    utm = String(query.get("utm_source") || "").toLowerCase();
    fbclid = query.get("fbclid") || "";
  } catch {
    /* page_url is not always absolute */
  }
  if (/facebook|^fb(_ad)?$|^meta$|instagram|^ig$/.test(utm)) return true;
  if (!utm && (fbc || fbclid)) return true;
  if (/facebook-(wedding|events)/i.test(page)) return true;
  return /\b(facebook|instagram)\b|\bFB\b/.test(String(source || ""));
}

/** Instagram link-in-bio and DM clicks. Instagram adds fbclid too, so this must be checked before Facebook. */
export function fromInstagram({ pageUrl, source }) {
  let utm = "";
  try {
    utm = String(new URL(String(pageUrl || "")).searchParams.get("utm_source") || "").toLowerCase();
  } catch {
    /* page_url is not always absolute */
  }
  if (utm) return /^(ig|instagram)$/.test(utm);
  return /\binstagram\b/i.test(String(source || ""));
}

export function crmFormKey({ formType, eventType, facebook }) {
  if (facebook) return "facebookWedding";
  const kind = String(formType || "").toLowerCase();
  if (kind === "pamphlet_wedding") return "weddingPamphlet";
  if (kind === "pamphlet_other") return "event";
  if (kind === "contact") return "general";
  const wedding = !eventType || /wedding|reception|elop/i.test(String(eventType));
  if (kind === "inquiry") return wedding ? "weddingInquiry" : "event";
  return wedding ? "weddingInquiry" : "general";
}

export function buildCrmIntake(body) {
  const formType = String(body.form_type || body.formType || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const phone = String(body.phone || "").trim();
  const name = String(body.name || "").trim();
  const eventType = String(body.occasion || body.eventType || body.event_type || "").trim();
  const eventDate = String(body.preferredDate || body.eventDate || body.event_date || "").trim();
  const pageUrl = String(body.page_url || "").trim();
  const sourceLabel = String(body.source || "").trim();
  const facebook = fromFacebookLead({ pageUrl, fbc: body.fbc, source: sourceLabel });
  const form = crmFormKey({ formType, eventType, facebook });
  const formName = FORM_NAMES[formType] || formType || form;
  const notes = [
    formName,
    sourceLabel ? `Website source: ${sourceLabel}` : "",
    pageNote(pageUrl),
    body.pamphlet_url ? `Pamphlet: ${body.pamphlet_url}` : "",
    body.call_url ? `Call: ${body.call_url}` : "",
    body.tour_url ? `Tour: ${body.tour_url}` : "",
    body.notes || body.message || "",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 4000);

  const leadSource = fromInstagram({ pageUrl, source: sourceLabel }) ? "Instagram" : facebook ? "Facebook Ads" : "Website";
  const payload = {
    name: name || email || "Unknown",
    email,
    phone,
    first_name: body.first_name || "",
    last_name: body.last_name || "",
    eventType: eventType || (form === "weddingPamphlet" || form === "facebookWedding" ? "Wedding" : form === "event" ? "Private event" : ""),
    eventDate: /^\d{4}-\d{2}-\d{2}$/.test(eventDate) ? eventDate : "",
    guestCount: body.guestCount || body.guest_count || "",
    budget: body.budget || "",
    source: leadSource,
    notes,
    form,
    formType,
    attributionSource: "website-form",
    attributionId: `${form}:${email || phone || name}:${eventDate || "nodate"}`,
  };
  return payload;
}

export async function postCrmIntake(body) {
  const payload = buildCrmIntake(body);
  const headers = { "Content-Type": "application/json", Accept: "application/json" };
  const secret = process.env.CRM_LEAD_INTAKE_SECRET || process.env.LEAD_INTAKE_SECRET;
  if (secret) headers.Authorization = `Bearer ${secret}`;

  const response = await fetch(CRM_URL, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12000),
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok || !data || data.success !== true) {
    const message = (data && (data.error || data.message)) || `CRM returned ${response.status}`;
    return { crm: `error: ${message}`, tripleseat: "skipped" };
  }
  const tripleseat = data.tripleseat === "ok"
    ? "ok"
    : data.tripleseat
      ? String(data.tripleseat)
      : "skipped";
  return { crm: "ok", tripleseat, leadId: data.lead && data.lead.id ? String(data.lead.id) : "" };
}

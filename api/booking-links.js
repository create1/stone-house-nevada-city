// Live Google appointment pages. The same two addresses are in lead-forms.js.
export const CALL_URL =
  "https://calendar.google.com/calendar/appointments/schedules/AcZssZ1K2koMgdAlGvNUPMGVEuxD6PS-a9wBPd7lmfz5pkyDuP-VUDh-hlI39Y0gHko0G_-HgJO0udsL";
export const TOUR_URL =
  "https://calendar.google.com/calendar/appointments/schedules/AcZssZ1hlWtyqdPilSrP1nshTen3vieADnQSbm-V9OMZP4G-wDATPK7rWNJ0uNoRwUocwd8UbsxMeLk4";
export const EVENTS_PAMPHLET_URL = "https://services.msgsndr.com/urls/l/NltM0ui95a";

function button(href, label, filled) {
  const background = filled ? "#9a7d42" : "transparent";
  const color = filled ? "#ffffff" : "#9a7d42";
  const border = "1px solid #9a7d42";
  return `<a href="${href}" style="display:inline-block;background:${background};color:${color};border:${border};text-decoration:none;padding:14px 22px;border-radius:4px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:13px;letter-spacing:0.12em;text-transform:uppercase;margin:6px;">${label}</a>`;
}

export function accessActionsHtml(pricingUrl, pricingLabel) {
  return `<p style="text-align:center;margin:28px 0 8px;">${button(pricingUrl, pricingLabel, true)}</p>
    <p style="text-align:center;margin:8px 0 0;">${button(CALL_URL, "Schedule a call", false)}${button(TOUR_URL, "Book a tour", false)}</p>`;
}

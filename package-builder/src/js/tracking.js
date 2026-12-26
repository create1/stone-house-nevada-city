/**
 * Sends the Book Now funnel to Google Analytics: each step reached, how far down it they scroll, and
 * what they click. The step and choice are part of the event name so they show in standard reports.
 * Nothing a visitor types is sent.
 */

const GA_ID = "G-6H210CVEHL";
const DEPTHS = [25, 50, 75, 100];
const STEPS = { 1: "date", 2: "catering", 3: "bar", 4: "addons", 5: "checkout" };
const $ = (id) => document.getElementById(id);

const slug = (value) => String(value).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

/** The Google tag that Tag Manager loads reads commands in this form; a plain object push would not reach Analytics. */
export function track(name, params = {}) {
  window.dataLayer = window.dataLayer || [];
  (function gtag() { window.dataLayer.push(arguments); })("event", name.slice(0, 40), {
    ...params,
    // Private links carry a token or contact details after the "#", which must stay out of Analytics.
    page_location: location.origin + location.pathname,
    send_to: GA_ID,
  });
}

function currentStep() {
  if (!$("signing").hidden) {
    if (!$("details-form").hidden) return "paid";
    if (!$("sign-done").hidden) return "signed";
    return $("sign-form").hidden ? "date_taken" : "contract";
  }
  return STEPS[document.querySelector(".panel.active")?.dataset.step] || "date";
}

function clickName(target) {
  if (target.dataset.pick) return `pick_${slug(target.dataset.pick)}`;
  if (target.matches("[data-book]")) return "book_now";
  if (target.matches("[data-hold]")) return "hold_your_date";
  if (target.matches("[data-save]")) return "save_proposal";
  if (target.matches("[data-print]")) return "print";
  if (target.type === "checkbox") return `check_${slug(target.name)}`;
  return slug(target.id || target.textContent);
}

export function startTracking() {
  let step = "";
  let proposalSaved = false;
  const seen = new Set();

  const once = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    track(name);
  };

  const checkStep = () => {
    const next = currentStep();
    if (next !== step) {
      step = next;
      track(`bn_step_${step}`);
    }
    const saved = $("save-fields").hidden;
    if (saved && !proposalSaved) track("bn_proposal_saved");
    proposalSaved = saved;
  };
  new MutationObserver(checkStep).observe(document.querySelector("main"), { subtree: true, attributes: true, attributeFilter: ["class", "hidden"] });
  checkStep();

  window.addEventListener("scroll", () => {
    if (window.scrollY <= 0) return;
    const reached = ((window.scrollY + window.innerHeight) / document.documentElement.scrollHeight) * 100;
    for (const depth of DEPTHS) {
      if (reached >= depth - 1) once(`bn_scroll_${step}_${depth}`);
    }
  }, { passive: true });

  $("paper-terms").addEventListener("scroll", ({ target }) => {
    if (target.scrollTop + target.clientHeight >= target.scrollHeight - 8) once("bn_scroll_terms_end");
  }, { passive: true });

  // Captured before the page's own handlers run, which can redraw the button that was clicked.
  document.addEventListener("click", ({ target }) => {
    const hit = target.closest("button, a, summary, input[type=checkbox]");
    // Calendar days are counted as date_picked, and the site menu is already tracked by Tag Manager.
    if (!hit || !hit.closest("main, .summary") || hit.matches(".cal-day")) return;
    const name = clickName(hit);
    if (name) track(`bn_click_${name}`, { bn_step: step });
  }, true);

  document.addEventListener("change", ({ target }) => {
    if (["guest-count", "guest-count-input"].includes(target.id)) track("bn_change_guests");
    if (["start-time", "end-time"].includes(target.id)) track(`bn_change_${slug(target.id)}`);
  });
}

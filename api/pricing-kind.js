export function isWeddingEvent(eventType) {
  const value = String(eventType || "").trim();
  return !value || /wedding|reception|elop/i.test(value);
}

/** Which direct pricing page a form should open. Contact stays off this list. */
export function pricingKind(formType, eventType) {
  if (formType === "pamphlet_other") return "event";
  if (formType === "inquiry" && !isWeddingEvent(eventType)) return "event";
  if (formType === "pamphlet_wedding" || formType === "inquiry") return "wedding";
  return "";
}

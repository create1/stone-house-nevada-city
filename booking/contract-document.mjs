/**
 * Stone House contract body, filled the same way Venue Marketing fills it.
 * Terms come from the Venue Marketing TripleSeat contract.
 */

import { CONTRACT_TERMS } from "../package-builder/src/js/contract-terms.js";
import { CHANGE_RULES } from "../package-builder/src/js/pricing-page-data.js";

export const CONTRACT_SERVICE_FEE_RATE = 22;
export const CONTRACT_SALES_TAX_RATE = 8.875;

function lineCents(quantity, unitPrice) {
  return Math.round(quantity * unitPrice * 100);
}

function percentOrZero(value) {
  if (!Number.isFinite(value) || value < 0 || value > 100) return 0;
  return value;
}

/** Venue Marketing quoteTotals. A line is charged the fee and tax unless its flag is false. */
export function quoteTotals(lines, serviceFeePercent, salesTaxPercent) {
  const feeRate = percentOrZero(serviceFeePercent);
  const taxRate = percentOrZero(salesTaxPercent);
  let subtotalCents = 0;
  let feeBaseCents = 0;
  let taxableGoodsCents = 0;
  let taxableFeeBaseCents = 0;
  for (const line of lines) {
    const amount = lineCents(line.quantity, line.unitPrice);
    const feeOn = line.serviceFee !== false;
    const taxOn = line.taxable !== false;
    subtotalCents += amount;
    if (feeOn) feeBaseCents += amount;
    if (taxOn) taxableGoodsCents += amount;
    if (taxOn && feeOn) taxableFeeBaseCents += amount;
  }
  const serviceFeeCents = Math.round(feeBaseCents * feeRate / 100);
  const taxableFeeCents = Math.round(taxableFeeBaseCents * feeRate / 100);
  const salesTaxCents = Math.round((taxableGoodsCents + taxableFeeCents) * taxRate / 100);
  return {
    subtotalCents,
    serviceFeeCents,
    salesTaxCents,
    totalCents: subtotalCents + serviceFeeCents + salesTaxCents,
  };
}

function dollars(cents) {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function clock(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function longDay(value) {
  if (!value) return "";
  const date = new Date(value.length <= 10 ? `${value}T12:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function rate(value) {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

/** The terms promise both with the full venue, so a by-the-hour contract has to say it gets neither. */
export const HOURLY_CONTRACT_NOTICE = "NOT INCLUDED IN THIS BOOKING: This by-the-hour booking does not include a day-of coordinator or a sound and lighting (AV) technician. Each is an additional fee, confirmed in writing. This controls over anything below that says either is included.";

/** Fills the Venue Marketing contract layout. The deposit is half the quote before sales and hotel tax. */
export function buildVenueContract(input) {
  const priced = input.lines.filter((line) => line.quantity != null && line.unitPrice != null);
  const totals = quoteTotals(
    priced.map((line) => ({
      quantity: line.quantity || 0,
      unitPrice: line.unitPrice || 0,
      serviceFee: line.serviceFee,
      taxable: line.taxable,
    })),
    rate(input.serviceFeeRate),
    rate(input.salesTaxRate),
  );
  const hotelBase = input.lines
    .filter((line) => line.hotelTax && line.quantity != null && line.unitPrice != null)
    .reduce((sum, line) => sum + lineCents(line.quantity || 0, line.unitPrice || 0), 0);
  const hotelTax = Math.round(hotelBase * rate(input.hotelTaxRate) / 100);
  const grand = totals.totalCents + hotelTax;
  const deposit = Math.round((totals.subtotalCents + totals.serviceFeeCents) / 2);
  const groups = new Map();
  for (const line of input.lines) {
    const name = String(line.section || "").trim() || "Packages";
    const list = groups.get(name) || [];
    list.push(line);
    groups.set(name, list);
  }
  const sections = [...groups.entries()].flatMap(([name, lines]) => {
    const rows = lines.map((line) => {
      const qty = line.quantity == null ? "" : String(line.quantity);
      const price = line.unitPrice == null ? "" : dollars(lineCents(1, line.unitPrice));
      const total = line.quantity == null || line.unitPrice == null ? "" : dollars(lineCents(line.quantity, line.unitPrice));
      return [qty, line.description, price, total].filter(Boolean).join("  ");
    });
    return ["", name.toUpperCase(), "Qty  Description  Price  Total", ...rows];
  });
  const time = [clock(input.startsAt), clock(input.endsAt)].filter(Boolean).join(" – ");
  const lines = [
    "EVENT CONTRACT",
    input.eventName,
    longDay(input.eventDate || input.startsAt),
    "",
    "ACCOUNT",
    input.clientName,
    input.email ? `Email: ${input.email}` : "",
    input.phone ? `Phone: ${input.phone}` : "",
    "",
    "EVENT SUMMARY",
    `Date: ${longDay(input.eventDate || input.startsAt)}`,
    time ? `Time: ${time}` : "",
    `Location: ${input.venue}`,
    input.areas ? `Areas: ${input.areas}` : "",
    `Event type: ${input.eventType}`,
    input.guests ? `Guests: ${input.guests}` : "",
    ...(input.notice ? ["", input.notice] : []),
    ...sections,
    "",
    "ESTIMATED BILLING",
    `Subtotal: ${dollars(totals.subtotalCents)}`,
    `Service charge ${rate(input.serviceFeeRate)}%: ${dollars(totals.serviceFeeCents)}`,
    `Sales tax ${rate(input.salesTaxRate)}%: ${dollars(totals.salesTaxCents)}`,
    rate(input.hotelTaxRate) ? `Hotel tax ${rate(input.hotelTaxRate)}%: ${dollars(hotelTax)}` : "",
    `Grand total: ${dollars(grand)}`,
    `Deposit (50% before tax): ${dollars(deposit)}`,
    `Estimated amount due: ${dollars(grand)}`,
    "",
    "WHAT YOU CAN CHANGE AFTER SIGNING",
    ...CHANGE_RULES.map(([title, rule]) => `- ${title}: ${rule}`),
    "These rules are set out in Sections 3, 3A, 3B, and 17, which control if anything here differs.",
    "",
    input.terms || CONTRACT_TERMS,
  ];
  return {
    body: lines.join("\n").replace(/\n{3,}/g, "\n\n"),
    depositCents: deposit,
    grandCents: grand,
  };
}

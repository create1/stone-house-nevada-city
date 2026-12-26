/**
 * A saved proposal travels inside its emailed link, so nothing is stored.
 * The link holds only the client's choices. Prices are worked out again when it opens.
 */

import { addOnCount } from "./pricing-page-data.js";

const text = (value, max) => String(value ?? "").trim().slice(0, max);
const list = (value) => (Array.isArray(value) ? value : []).slice(0, 12).map((item) => text(item, 60));

function choices(cart) {
  const catering = cart?.catering || {};
  const addOns = cart?.addOns || {};
  return {
    package: text(cart?.package, 30) || null,
    guestCount: Number(cart?.guestCount) || 0,
    venue: { date: text(cart?.venue?.date, 10), start: Number(cart?.venue?.start) || 0, end: Number(cart?.venue?.end) || 0 },
    catering: {
      menu: text(catering.menu, 20) || null,
      cocktailOption: text(catering.cocktailOption, 20) || null,
      grazing: catering.grazing === true,
      proteins: list(catering.proteins),
      style: text(catering.style, 30),
      sides: addOnCount(catering.sides, 12),
      appetizers: addOnCount(catering.appetizers, 12),
      dessert: catering.dessert === true,
    },
    beverages: { package: text(cart?.beverages?.package, 30) || null },
    addOns: Object.fromEntries(Object.entries(addOns).slice(0, 12).map(([key, value]) => [
      text(key, 30),
      typeof value === "string" ? text(value, 30) : value === true,
    ])),
  };
}

export function proposalHash({ cart, contact }) {
  const json = JSON.stringify({ cart: choices(cart), name: text(contact?.name, 120), email: text(contact?.email, 200) });
  const binary = String.fromCharCode(...new TextEncoder().encode(json));
  return `proposal=${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

/** Returns null for a link that was cut off or changed. */
export function readProposal(hash) {
  const encoded = String(hash || "").match(/^#?proposal=([A-Za-z0-9_-]{1,6000})$/)?.[1];
  if (!encoded) return null;
  try {
    const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0))));
    const cart = choices(data.cart);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cart.venue.date)) return null;
    return { cart, name: text(data.name, 120), email: text(data.email, 200) };
  } catch {
    return null;
  }
}

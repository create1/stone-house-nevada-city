import { validateEvent } from "./events.mjs";

/** What is still missing before a draft can be published, in plain sentences. */
export function publishReadiness(event, allEvents = []) {
  const result = validateEvent(event, { mode: "publish", existing: allEvents });
  const seen = new Set();
  const items = [];
  for (const error of result.errors) {
    const ticket = /^ticketTypes\.(\d+)\./.exec(error.field ?? "");
    const text = ticket ? `Ticket ${Number(ticket[1]) + 1}: ${error.message}` : error.message;
    if (!seen.has(text)) {
      seen.add(text);
      items.push(text);
    }
  }
  return items;
}

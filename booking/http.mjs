import { availabilityApiAllowed, bookingApiAllowed } from "./availability.mjs";
import { readAvailability, writeBooking } from "./venue-db.mjs";

function json(status, body) {
  return {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
    body: JSON.stringify(body),
  };
}

export async function handleAvailability({ host, from, to }) {
  if (!availabilityApiAllowed(host)) {
    return json(404, { error: "Not found." });
  }
  try {
    const feed = await readAvailability({ from, to });
    return json(200, feed);
  } catch (error) {
    const status = error.status || 500;
    return json(status, { error: status === 503 ? error.message : "Could not load availability." });
  }
}

export async function handleBookingWrite({ host, body }) {
  if (!bookingApiAllowed(host)) {
    return json(404, { error: "Not found." });
  }
  let input = {};
  try {
    input = body ? JSON.parse(body) : {};
  } catch {
    return json(400, { error: "Send the booking as JSON." });
  }
  try {
    const result = await writeBooking(input);
    if (!result.ok) return json(result.status, { error: "That booking could not be saved.", errors: result.errors });
    return json(201, result.booking);
  } catch (error) {
    const status = error.status || 500;
    return json(status, { error: status === 503 ? error.message : "Could not save that booking." });
  }
}

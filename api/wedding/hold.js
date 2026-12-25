/** Opens the private link in a hold email. */
import { bookingApiAllowed } from "../../booking/availability.mjs";
import { contractHandler } from "../../booking/contract-http.mjs";
import { holdByToken, loadLine } from "../../booking/hold-line.mjs";
import { getPool } from "../../booking/venue-db.mjs";

function gone(message) {
  return Object.assign(new Error(message), { status: 404 });
}

export default contractHandler(bookingApiAllowed, "Could not open that hold.", async ({ holdToken }) => {
  const hold = await holdByToken(getPool(), holdToken);
  if (!hold) throw gone("Hold not found.");
  if (hold.status !== "hold") throw gone(hold.status === "confirmed" ? "This date is already booked for you." : "Your hold on this date has ended.");
  const party = (await loadLine(getPool(), hold.date)).parties.find((item) => item.eventIds.includes(hold.event_id));
  return {
    date: hold.date,
    name: hold.name || "",
    email: hold.email || "",
    deadline: party?.deadline ? party.deadline.toISOString() : "",
    contractToken: party?.signed?.contractToken || party?.contractToken || "",
  };
});

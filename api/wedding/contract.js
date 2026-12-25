/** Reopens a contract from its private link. The token is posted so it stays out of request logs. */
import { bookingApiAllowed } from "../../booking/availability.mjs";
import { loadBookNowContract, publicContract } from "../../booking/contract-db.mjs";
import { contractHandler } from "../../booking/contract-http.mjs";

export default contractHandler(bookingApiAllowed, "Could not load that contract.", async ({ contractToken }) => (
  publicContract(await loadBookNowContract(contractToken))
));

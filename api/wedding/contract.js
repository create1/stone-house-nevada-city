/** Reopens a contract from its private link. The token is posted so it stays out of request logs. */
import { bookingApiAllowed } from "../../booking/availability.mjs";
import { loadBookNowContract, prepareCard, publicContract } from "../../booking/contract-db.mjs";
import { contractHandler } from "../../booking/contract-http.mjs";
import { advanceDate, contractUrl, sendPaidOnce } from "../../booking/hold-line.mjs";

export default contractHandler(bookingApiAllowed, "Could not load that contract.", async ({ contractToken }, host) => {
  const contract = await loadBookNowContract(contractToken);
  if (contract.depositPaid) {
    await sendPaidOnce(contract, host);
    return publicContract(contract);
  }
  if (contract.contractStatus !== "signed" || contract.eventStatus !== "hold") {
    await prepareCard(contract, contractUrl(host, contractToken));
    return publicContract(contract);
  }
  // Settles the date now if the hold ahead has ended, without waiting for the scheduled run.
  await advanceDate(contract.date, host);
  const latest = await loadBookNowContract(contractToken);
  await prepareCard(latest, contractUrl(host, contractToken));
  return publicContract(latest);
});

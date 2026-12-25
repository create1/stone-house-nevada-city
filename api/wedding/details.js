/** Saves the event details a client fills in after paying the deposit. */
import { bookingApiAllowed } from "../../booking/availability.mjs";
import { publicContract, saveBookNowDetails } from "../../booking/contract-db.mjs";
import { contractHandler } from "../../booking/contract-http.mjs";
import { sendDetails } from "../../booking/contract-mail.mjs";
import { contractUrl } from "../../booking/hold-line.mjs";
import { recordLead } from "../../booking/lead-record.mjs";

export default contractHandler(bookingApiAllowed, "Could not save your details.", async ({ contractToken, details }, host) => {
  const { contract, summary } = await saveBookNowDetails(contractToken, details);
  await recordLead({ ...contract, note: `Book Now: details from the client\n${summary}` });
  await sendDetails({ ...contract, summary, url: contractUrl(host, contract.contractToken) });
  return publicContract(contract);
});

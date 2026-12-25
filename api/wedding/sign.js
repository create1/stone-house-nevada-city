import { bookingApiAllowed } from "../../booking/availability.mjs";
import { publicContract, signBookNowContract } from "../../booking/contract-db.mjs";
import { contractHandler, contractUrl } from "../../booking/contract-http.mjs";
import { sendSignedCopies } from "../../booking/contract-mail.mjs";

export default contractHandler(bookingApiAllowed, "Could not sign that contract.", async (body, host) => {
  const signed = await signBookNowContract(String(body.contractToken || ""), body);
  const emailed = await sendSignedCopies(signed, contractUrl(host, signed.contractToken));
  return { ...publicContract(signed), emailedTo: emailed ? signed.email : "" };
});

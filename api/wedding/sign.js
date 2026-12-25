import { bookingApiAllowed } from "../../booking/availability.mjs";
import { loadBookNowContract, publicContract, signBookNowContract } from "../../booking/contract-db.mjs";
import { contractHandler } from "../../booking/contract-http.mjs";
import { sendSignedCopies } from "../../booking/contract-mail.mjs";
import { advanceDate, contractUrl } from "../../booking/hold-line.mjs";
import { recordLead } from "../../booking/lead-record.mjs";

export default contractHandler(bookingApiAllowed, "Could not sign that contract.", async (body, host) => {
  const token = String(body.contractToken || "");
  let signed = await signBookNowContract(token, body);
  await recordLead({ ...signed, note: `Book Now: contract signed\nSigned by: ${signed.signedByName}\nEvent date: ${signed.date}` });
  // The signature is saved by now, so trouble with the line must not look like a failed signature.
  let ahead = [];
  try {
    ahead = await advanceDate(signed.date, host);
    signed = await loadBookNowContract(token);
  } catch (error) {
    console.error("Hold rules failed after signing:", error.message);
  }
  const emailed = await sendSignedCopies(signed, contractUrl(host, token), ahead);
  return { ...publicContract(signed), emailedTo: emailed ? signed.email : "" };
});

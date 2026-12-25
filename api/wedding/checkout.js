/**
 * Book Now checkout puts the date on hold and opens the contract.
 * The date is reserved once the contract is signed and the deposit is paid.
 * Card payment happens on the Command Center payment portal, in Stripe test mode.
 */

import { bookingApiAllowed } from "../../booking/availability.mjs";
import { openBookNowContract, publicContract } from "../../booking/contract-db.mjs";
import { contractHandler } from "../../booking/contract-http.mjs";
import { sendContractLink, sendContractOpened } from "../../booking/contract-mail.mjs";
import { contractUrl, sendOwnHoldLink, sendRules } from "../../booking/hold-line.mjs";
import { bookNowNote, recordLead } from "../../booking/lead-record.mjs";

const ASK = "Email bookings@stonehouse.io for your private link.";

export default contractHandler(bookingApiAllowed, "Could not open the contract. Please contact bookings@stonehouse.io", async ({ cart, contact, contractToken, holdToken }, host) => {
  const opened = await openBookNowContract({ cart, contact, contractToken, holdToken });
  await recordLead({ eventId: opened.contract?.eventId, ...bookNowNote("went to checkout", { cart, contact }) });
  if (opened.emailLinkTo) {
    const { email, date, contractToken: token } = opened.emailLinkTo;
    const sent = await sendContractLink({ email, date, url: contractUrl(host, token) });
    const started = "A contract for this date and email is already started.";
    return { existing: true, message: sent ? `${started} We emailed a private link to ${email}. Open it to continue.` : `${started} ${ASK}` };
  }
  if (opened.emailHoldTo) {
    const { party, date } = opened.emailHoldTo;
    const sent = await sendOwnHoldLink(party, date, host);
    const held = "You already have a hold on this date, so you’re first to sign.";
    return { existing: true, message: sent ? `${held} We emailed you a private link. Open it to continue.` : `${held} ${ASK}` };
  }
  const { contract, started } = opened;
  if (started) {
    const party = { eventId: contract.eventId, email: contract.email, name: contract.name, contractToken: contract.contractToken };
    await Promise.all([
      sendRules(party, contract.date, host, { ahead: contract.dateOnHold }),
      sendContractOpened({ contact, date: contract.date, deposit: contract.deposit, ahead: contract.dateOnHold }),
    ]);
  }
  return publicContract(contract);
});

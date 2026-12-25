/**
 * Book Now checkout opens the Venue Marketing contract.
 * The date stays a hold until the contract is signed and the deposit is paid.
 * Card payment happens on the Command Center payment portal, in Stripe test mode.
 */

import { bookingApiAllowed } from "../../booking/availability.mjs";
import { openBookNowContract, publicContract } from "../../booking/contract-db.mjs";
import { contractHandler, contractUrl } from "../../booking/contract-http.mjs";
import { sendContractLink, sendContractOpened } from "../../booking/contract-mail.mjs";

export default contractHandler(bookingApiAllowed, "Could not open the contract. Please contact bookings@stonehouse.io", async ({ cart, contact, contractToken }, host) => {
  const opened = await openBookNowContract({ cart, contact, contractToken });
  if (opened.emailLinkTo) {
    const { email, date, contractToken: token } = opened.emailLinkTo;
    const sent = await sendContractLink({ email, date, url: contractUrl(host, token) });
    return {
      existing: true,
      message: sent
        ? `A contract for this date and email is already started. We emailed a private link to ${email}. Open it to continue.`
        : "A contract for this date and email is already started. Email bookings@stonehouse.io for your private link.",
    };
  }
  if (opened.contractStatus !== "signed") {
    await sendContractOpened({ contact, date: opened.date, guestCount: cart.guestCount, deposit: opened.deposit, dateOnHold: opened.dateOnHold });
  }
  return publicContract(opened);
});

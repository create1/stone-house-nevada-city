import { contractFacts, contractHTML } from "./contract-view.js";

const TOKEN_KEY = "stonehouse-contract";
const TITLES = {
  sign: "Sign your <em>contract</em>",
  signed: "Your contract is <em>signed</em>",
  paid: "Your deposit is <em>paid</em>",
  taken: "This date is <em>booked</em>",
};

const $ = (id) => document.getElementById(id);
const form = $("sign-form");
let current = null;
let openedFromLink = false;

export function savedContractToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return current?.contractToken || "";
  }
}

function saveToken(token) {
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Storage can be blocked. The contract still works until the page is closed.
  }
}

async function post(path, payload) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

function pacific(value, options) {
  return new Date(value).toLocaleString("en-US", { timeZone: "America/Los_Angeles", ...options });
}

const DAY_TIME = { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" };

function phaseOf(contract) {
  if (contract.dateTaken) return "taken";
  if (contract.depositPaid) return "paid";
  return contract.contractStatus === "signed" ? "signed" : "sign";
}

function leadFor(contract, phase) {
  if (phase === "taken") return "Another party has booked this date, so nothing is due. Email bookings@stonehouse.io to choose another date.";
  if (phase === "paid") return "Your date is reserved. Tell us about your day when you’re ready.";
  if (contract.cardReserved) return "Your card is reserved, not charged. We’ll charge it only if the date is yours.";
  if (phase === "signed" && contract.reserveCard) return "One step left. Reserve the deposit on your card. It is not charged unless the date is yours.";
  if (contract.mustPay) return "Someone else is waiting for this date. Sign and pay the deposit to keep it.";
  if (contract.dateOnHold && contract.cardHolds) return "Read it, then sign at the bottom. Your card is held, not charged, until your date is confirmed.";
  if (phase === "signed") return contract.dateOnHold ? "You don’t pay anything until your date is confirmed." : "One step left. Pay the deposit to reserve your date.";
  return contract.dateOnHold ? "Read it, then sign at the bottom. You don’t pay anything today." : "Read it, then sign at the bottom. The deposit comes after you sign.";
}

function status(message, isError = false) {
  $("sign-status").textContent = message;
  $("sign-status").classList.toggle("is-error", isError);
}

function render() {
  const contract = current;
  const phase = phaseOf(contract);
  const facts = contractFacts(contract.contractBody);
  const doc = contractHTML(contract.contractBody);
  const isSigned = contract.contractStatus === "signed";

  const step = { sign: 1, signed: 2, paid: 3, taken: 0 }[phase];
  $("sign-steps").innerHTML = ["Read and sign", contract.dateOnHold ? (contract.cardHolds ? "Reserve your card" : "Date confirmed") : "Pay the deposit", "Date reserved"]
    .map((label, index) => `<li class="${index + 1 < step || phase === "paid" ? "done" : index + 1 === step ? "active" : ""}"${index + 1 === step ? ' aria-current="step"' : ""}>${label}</li>`)
    .join("");
  $("sign-steps").hidden = phase === "taken";
  $("sign-title").innerHTML = TITLES[phase];
  $("sign-lead").textContent = leadFor(contract, phase);

  $("contract-facts").replaceChildren(...[
    ["Date", facts.date], ["Time", facts.time], ["Guests", /^to be/i.test(facts.guests || "") ? (/Saturday/.test(facts.guests) ? "Add later (80 minimum)" : "Add later") : facts.guests], ["Total", facts.total], ["Deposit", facts.deposit],
  ].filter(([, value]) => value).map(([label, value]) => {
    const item = document.createElement("div");
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = label;
    detail.textContent = value;
    item.append(term, detail);
    return item;
  }));

  const hold = $("sign-hold");
  hold.hidden = !contract.dateOnHold && !contract.mustPay;
  const theirs = contract.cardHolds ? "sign and pay" : "sign their contract";
  const clock = contract.cardHolds ? "After you sign and reserve your card" : "After you sign";
  hold.textContent = contract.mustPay
    ? `Sign and pay the deposit ${contract.payDeadline ? `by ${pacific(contract.payDeadline, DAY_TIME)} Pacific` : "within 24 hours"} to keep this date.`
    : contract.holdDeadline
    ? `Another party has a hold on this date. They have until ${pacific(contract.holdDeadline, DAY_TIME)} Pacific to ${theirs}. If they don’t, the date is yours.`
    : contract.contractStatus === "signed"
      ? `Another party has a hold on this date. ${contract.reserveCard ? "Once your card is reserved and we reach them" : "Once we reach them"}, they have 24 hours to ${theirs}. If they don’t, the date is yours.`
      : `Another party has a hold on this date. ${clock}, they have 24 hours to ${contract.cardHolds ? "sign and pay" : "sign theirs"}. If they don’t, the date is yours.`;

  $("paper-summary").innerHTML = doc.summary;
  $("paper-terms").innerHTML = doc.terms;
  $("paper-added").innerHTML = doc.added;

  form.hidden = phase !== "sign";
  $("sign-back").hidden = openedFromLink;
  $("sign-done").hidden = !isSigned;
  if (isSigned) {
    $("done-signature").textContent = contract.signedByName;
    $("done-meta").textContent = `Signed${contract.signedAt ? ` ${pacific(contract.signedAt, { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })} Pacific` : ""}.${contract.emailedTo ? ` We emailed a copy to ${contract.emailedTo}.` : ""}`;
    const next = $("done-next");
    next.replaceChildren();
    if (phase === "signed") {
      const note = document.createElement("p");
      note.textContent = contract.cardReserved
        ? `Your ${facts.deposit} deposit is reserved on your card. We’ll email you as soon as the date is decided.`
        : contract.reserveCard
          ? `Reserve your ${facts.deposit} deposit to start the other party’s 24 hours. Cards only. It is not charged unless the date is yours.`
          : contract.dateOnHold
        ? `We’ll email you as soon as the date is yours. Your ${facts.deposit} deposit is due then.`
        : `Your ${facts.deposit} deposit is due within 72 hours. The date is not reserved until we receive it. After you pay, come back to this page to tell us about your day.`;
      next.append(note);
    }
  }
  const pay = $("payment-link");
  pay.hidden = !contract.paymentPortalUrl || (contract.reserveCard && contract.contractStatus !== "signed");
  if (contract.paymentPortalUrl) {
    pay.href = contract.paymentPortalUrl;
    pay.textContent = contract.reserveCard ? `Reserve ${facts.deposit} on your card` : `Pay the ${facts.deposit} deposit`;
  }
  renderDetails();
}

const detailsForm = $("details-form");

function renderDetails() {
  const open = phaseOf(current) === "paid";
  if (open && detailsForm.hidden) {
    for (const [key, value] of Object.entries(current.details || {})) {
      if (detailsForm.elements[key]) detailsForm.elements[key].value = value;
    }
  }
  detailsForm.hidden = !open;
}

function detailsStatus(message, isError = false) {
  $("details-status").textContent = message;
  $("details-status").classList.toggle("is-error", isError);
}

/** Payment happens in another tab, so this checks for it when the client comes back. */
let checking = false;
async function checkForPayment() {
  if (checking || document.hidden || !current || phaseOf(current) !== "signed") return;
  checking = true;
  try {
    const latest = await post("/api/wedding/contract", { contractToken: current.contractToken });
    const changed = phaseOf(latest) !== phaseOf(current) || latest.dateOnHold !== current.dateOnHold;
    current = { ...latest, emailedTo: current.emailedTo };
    if (changed) {
      render();
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  } catch {
    // The next check tries again.
  } finally {
    checking = false;
  }
}

document.addEventListener("visibilitychange", checkForPayment);
window.addEventListener("focus", checkForPayment);
setInterval(checkForPayment, 15000);

detailsForm.addEventListener("input", () => detailsStatus(""));
detailsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (detailsForm.phone.value.replace(/\D/g, "").length < 10) {
    detailsStatus("Enter a phone number.", true);
    detailsForm.phone.focus();
    return;
  }
  $("save-details").disabled = true;
  detailsStatus("Saving…");
  try {
    current = await post("/api/wedding/details", {
      contractToken: current.contractToken,
      details: Object.fromEntries(new FormData(detailsForm)),
    });
    detailsStatus("Saved. You can come back and change this any time.");
  } catch (error) {
    detailsStatus(error.message, true);
  } finally {
    $("save-details").disabled = false;
  }
});

/** Shows the contract by itself, without the booking steps and estimate around it. */
export function showSigning(contract) {
  current = contract;
  saveToken(contract.contractToken);
  document.body.classList.add("is-signing");
  $("signing").hidden = false;
  form.reset();
  $("signature-preview").textContent = "";
  $("sign-date").textContent = pacific(Date.now(), { month: "long", day: "numeric", year: "numeric" });
  status("");
  render();
  window.scrollTo({ top: 0, behavior: "instant" });
  $("sign-title").focus({ preventScroll: true });
}

function leaveSigning() {
  document.body.classList.remove("is-signing");
  $("signing").hidden = true;
  window.scrollTo({ top: 0, behavior: "instant" });
}

export async function openContractFromLink() {
  const token = location.hash.match(/^#contract=([a-f0-9]{32,64})$/i)?.[1];
  if (!token) return false;
  history.replaceState(null, "", location.pathname + location.search);
  openedFromLink = true;
  const note = $("cal-status");
  try {
    showSigning(await post("/api/wedding/contract", { contractToken: token }));
    return true;
  } catch (error) {
    openedFromLink = false;
    note.textContent = `${error.message} Email bookings@stonehouse.io for help with your contract.`;
    note.classList.add("is-error");
    return true;
  }
}

/** Opens the link in a hold email: their contract if they have one, or their date ready to book. */
export async function openHoldFromLink() {
  const holdToken = location.hash.match(/^#hold=([a-f0-9]{32,64})$/i)?.[1];
  if (!holdToken) return null;
  history.replaceState(null, "", location.pathname + location.search);
  const hold = await post("/api/wedding/hold", { holdToken });
  if (!hold.contractToken) return { ...hold, holdToken };
  openedFromLink = true;
  showSigning(await post("/api/wedding/contract", { contractToken: hold.contractToken }));
  return null;
}

/** Runs only right after signing, so reopening the contract never bounces the client away again. */
function goToPayment({ contractToken, paymentPortalUrl }) {
  const note = document.createElement("p");
  note.setAttribute("role", "status");
  note.textContent = "Taking you to your deposit payment…";
  $("done-next").append(note);
  setTimeout(() => {
    // Back from the payment page then reopens this signed contract.
    history.replaceState(null, "", `#contract=${contractToken}`);
    location.assign(paymentPortalUrl);
  }, 3000);
}

form.addEventListener("input", () => status(""));

form.signatureName.addEventListener("input", () => {
  $("signature-preview").textContent = form.signatureName.value.trim();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = form.signatureName.value.trim();
  if (!form.agreed.checked) {
    status("Check the box to agree to the contract.", true);
    form.agreed.focus();
    return;
  }
  if (!/\S+\s+\S+/.test(name)) {
    status("Type your first and last name to sign.", true);
    form.signatureName.focus();
    return;
  }
  const button = $("submit-sign");
  button.disabled = true;
  status("Signing…");
  try {
    const signed = await post("/api/wedding/sign", {
      contractToken: current.contractToken,
      signatureName: name,
      agreed: true,
    });
    showSigning(signed);
    if (signed.paymentPortalUrl) goToPayment(signed);
  } catch (error) {
    status(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("sign-back").addEventListener("click", leaveSigning);
document.querySelectorAll("[data-print]").forEach((button) => button.addEventListener("click", () => window.print()));

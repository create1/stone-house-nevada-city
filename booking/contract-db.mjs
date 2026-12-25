import { randomBytes } from "node:crypto";
import { buildEstimate, isSaturday, PRICING_PAGE } from "../package-builder/src/js/pricing-page-data.js";
import { isISODate, occupancyFromEvents, pacificToday } from "./availability.mjs";
import {
  buildVenueContract,
  CONTRACT_SALES_TAX_RATE,
  CONTRACT_SERVICE_FEE_RATE,
} from "./contract-document.mjs";
import { getPool, loadBlockingEvents, LOCK_KEY } from "./venue-db.mjs";

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function splitName(name) {
  const parts = name.trim().split(/\s+/);
  return { first: parts[0] || "", last: parts.slice(1).join(" ") };
}

function weekdayIndex(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function contractLines(quote) {
  return quote.lines.map((line) => ({
    section: line.section,
    name: line.name,
    description: line.name,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    taxable: line.foodAndBeverage,
    serviceFee: line.foodAndBeverage,
    hotelTax: false,
  }));
}

function portalOrigin() {
  return (process.env.CRM_PORTAL_ORIGIN || "https://crm.stonehouse.io").replace(/\/$/, "");
}

export function paymentPortalUrl(token) {
  return `${portalOrigin()}/portal/${token}`;
}

/** True when someone else has a hold on the date. Their hold comes first, so no deposit is taken yet. */
export async function heldByAnotherParty(client, date, ownEventId = null) {
  const events = await loadBlockingEvents(client, date, date, ownEventId);
  return occupancyFromEvents(events.filter((event) => event.status === "hold")).holdDates.has(date);
}

/** Added to the contract before it is signed, so the signed copy carries the written notice Section 28 asks for. */
export const MEDIA_OPT_OUT = "PHOTO AND VIDEO OPT-OUT: Licensee does not consent to the use of Event Media described in Section 28. This is Licensee's written notice at the time of signing.";
const HOLD_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Everything the signing page needs. The deposit link is left out until the client may pay it. */
export async function loadBookNowContract(token) {
  if (!/^[a-f0-9]{32,64}$/i.test(String(token || ""))) throw fail("Contract not found.", 404);
  const pool = getPool();
  const found = await pool.query(
    `select c.event_id, c.status, c.body, c.portal_token, c.signed_at, c.signed_by_name,
            to_char(c.event_date, 'YYYY-MM-DD') as event_day,
            lp.email, i.total as deposit, i.status as invoice_status, i.portal_token as invoice_token
       from contracts c
       join events e on e.id = c.event_id and e.archived_at is null and e.status <> 'cancelled'
       left join lead_profiles lp on lp.id = e.lead_id
       left join invoices i on i.proposal_id = c.estimate_id and i.kind = 'deposit' and i.status <> 'void'
      where c.portal_token = $1
      order by i.id desc
      limit 1`,
    [token],
  );
  const row = found.rows[0];
  if (!row) throw fail("Contract not found.", 404);
  const signed = row.status === "signed";
  const depositPaid = row.invoice_status === "paid";
  const dateTaken = !depositPaid && await confirmedOnDate(pool, row.event_day, row.event_id);
  const dateOnHold = !depositPaid && !dateTaken && await heldByAnotherParty(pool, row.event_day, row.event_id);
  const payable = signed && !depositPaid && !dateTaken && !dateOnHold && row.invoice_token;
  return {
    contractToken: row.portal_token,
    contractBody: row.body,
    contractStatus: signed ? "signed" : "draft",
    signedByName: row.signed_by_name || "",
    signedAt: row.signed_at ? new Date(row.signed_at).toISOString() : "",
    date: row.event_day,
    email: row.email || "",
    eventId: row.event_id,
    deposit: Number(row.deposit) || 0,
    depositPaid,
    dateTaken,
    dateOnHold,
    holdDeadline: signed && dateOnHold && row.signed_at
      ? new Date(new Date(row.signed_at).getTime() + HOLD_WINDOW_MS).toISOString()
      : "",
    mediaOptOut: String(row.body).includes(MEDIA_OPT_OUT),
    paymentPortalUrl: payable ? paymentPortalUrl(row.invoice_token) : "",
  };
}

/** What the browser may see. */
export function publicContract({ email, eventId, ...contract }) {
  return contract;
}

export async function signBookNowContract(token, { signatureName, agreed, mediaOptOut } = {}) {
  const name = String(signatureName || "").trim().replace(/\s+/g, " ").slice(0, 120);
  const contract = await loadBookNowContract(token);
  if (contract.contractStatus === "signed") throw fail("This contract is already signed.", 409);
  if (contract.dateTaken) throw fail("That date is already booked.", 409);
  if (agreed !== true) throw fail("Check the box to agree to the contract.");
  if (!/\S+\s+\S+/.test(name)) throw fail("Type your first and last name to sign.");

  const body = contract.contractBody.replace(`\n\n${MEDIA_OPT_OUT}`, "") + (mediaOptOut === true ? `\n\n${MEDIA_OPT_OUT}` : "");
  if (body !== contract.contractBody) {
    await getPool().query(`update contracts set body = $2 where portal_token = $1 and status <> 'signed'`, [token, body]);
  }
  const response = await fetch(`${portalOrigin()}/api/portal/${token}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ action: "sign", signatureName: name }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw fail(data.error || "The contract could not be signed.", response.status);
  if (contract.dateOnHold) {
    // Command Center confirms an event as soon as its contract is signed, which would shut out
    // the party with the hold. Keep this one a hold until their 24 hours are up.
    await getPool().query(`update events set status = 'hold' where id = $1 and status = 'confirmed'`, [contract.eventId]);
  }
  return loadBookNowContract(token);
}

async function confirmedOnDate(client, date, ownEventId = null) {
  const found = await client.query(
    `select id
       from events
      where archived_at is null
        and status = 'confirmed'
        and ($2::text is null or id::text <> $2::text)
        and starts_at is not null
        and (starts_at at time zone 'America/Los_Angeles')::date <= $1::date
        and (coalesce(ends_at, starts_at) at time zone 'America/Los_Angeles')::date >= $1::date
      limit 1`,
    [date, ownEventId == null ? null : String(ownEventId)],
  );
  return Boolean(found.rows[0]);
}

async function existingContract(client, email, date) {
  const found = await client.query(
    `select c.id, c.status, c.body, c.portal_token, c.event_id, c.estimate_id,
            i.portal_token as invoice_token, i.status as invoice_status, i.total as deposit_total
       from lead_profiles lp
       join events e on e.lead_id = lp.id and e.archived_at is null and e.status <> 'cancelled'
       join contracts c on c.event_id = e.id
       left join invoices i on i.proposal_id = c.estimate_id and i.kind = 'deposit' and i.status <> 'void'
      where lower(lp.email) = lower($1)
        and lp.event_date = $2::date
      order by c.id desc
      limit 1`,
    [email, date],
  );
  return found.rows[0] || null;
}

/** The client changed their date or email, so the hold from their first unsigned contract is let go. */
async function releaseUnsignedHold(client, token) {
  await client.query(
    `update events e
        set status = 'cancelled'
       from contracts c
      where c.portal_token = $1
        and c.event_id = e.id
        and c.status <> 'signed'
        and e.status = 'hold'
        and e.staff_note like 'Book Now hold.%'`,
    [String(token)],
  );
}

function moneyFromCents(cents) {
  return (cents / 100).toFixed(2);
}

async function replaceProposalLines(client, proposalId, lines) {
  await client.query(`delete from proposal_lines where proposal_id = $1`, [proposalId]);
  for (const line of lines) {
    await client.query(
      `insert into proposal_lines (
         proposal_id, name, description, quantity, unit_price, taxable, service_fee, hotel_tax
       ) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [proposalId, line.name, line.description, line.quantity, line.unitPrice, line.taxable, line.serviceFee, line.hotelTax],
    );
  }
}

/**
 * Starts a contract, or updates the client's own unsigned one. Knowing someone's email and date is not
 * enough to open their contract: without its token, `emailLinkTo` is returned for the caller to email.
 */
export async function openBookNowContract({ cart, contact, contractToken: ownToken }) {
  const quote = buildEstimate(cart);
  if (!quote) throw fail("Choose a date first.");
  const date = String(cart?.venue?.date || "").slice(0, 10);
  const name = String(contact?.name || "").trim();
  const email = String(contact?.email || "").trim();
  const phone = String(contact?.phone || "").trim();
  const message = String(contact?.message || "").trim().slice(0, 1000);
  if (!isISODate(date)) throw fail("Choose a date first.");
  if (date < pacificToday()) throw fail("That date has already passed.");
  if (name.length < 2) throw fail("Enter your name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail("Enter a valid email.");
  if (phone.replace(/\D/g, "").length < 10) throw fail("Enter a phone number.");
  if (!Number.isInteger(quote.guestCount) || quote.guestCount < 20 || quote.guestCount > 300) {
    throw fail("Guest count must be from 20 to 300.");
  }
  if (isSaturday(date) && quote.guestCount < PRICING_PAGE.venue.saturdayMinimumGuests) {
    throw fail("Saturday needs at least 80 guests.");
  }
  const weekday = weekdayIndex(date);
  if (quote.catering.menu === "outside" && (weekday === 0 || weekday === 6)) {
    throw fail("Outside catering is a weekday option.");
  }

  const lines = contractLines(quote);
  const client = await getPool().connect();
  let contractToken = "";
  let invoiceToken = "";
  let depositTotal = "";
  let body = "";
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [LOCK_KEY]);
    const existing = await existingContract(client, email, date);
    if (existing && existing.portal_token && existing.portal_token !== ownToken) {
      await client.query("commit");
      return { emailLinkTo: { email, date, contractToken: existing.portal_token } };
    }
    if (existing?.status === "signed") {
      await client.query("commit");
      return loadBookNowContract(existing.portal_token);
    }
    if (await confirmedOnDate(client, date, existing?.event_id)) throw fail("That date is already booked.", 409);
    if (ownToken && existing?.portal_token !== ownToken) await releaseUnsignedHold(client, ownToken);

    const starts = await client.query(
      `select ($1::date + time '11:00') at time zone 'America/Los_Angeles' as starts_at,
              ($1::date + time '23:00') at time zone 'America/Los_Angeles' as ends_at`,
      [date],
    );
    const startsAt = starts.rows[0].starts_at;
    const endsAt = starts.rows[0].ends_at;
    const built = buildVenueContract({
      eventName: name,
      clientName: name,
      email,
      phone,
      eventDate: date,
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(endsAt).toISOString(),
      venue: "Stone House",
      areas: "",
      eventType: "Wedding",
      guests: String(quote.guestCount),
      lines,
      serviceFeeRate: CONTRACT_SERVICE_FEE_RATE,
      salesTaxRate: CONTRACT_SALES_TAX_RATE,
      hotelTaxRate: 0,
    });
    body = built.body;
    depositTotal = moneyFromCents(built.depositCents);

    let eventId = existing?.event_id;
    let proposalId = existing?.estimate_id;
    let inquiryId = null;
    if (existing) {
      const event = await client.query(`select inquiry_id from events where id = $1`, [eventId]);
      inquiryId = event.rows[0]?.inquiry_id;
      await client.query(
        `update events set headcount = $2, status = 'hold', contract_signed = false where id = $1 and status <> 'confirmed'`,
        [eventId, quote.guestCount],
      );
      await client.query(
        `update proposals
            set client_name = $2, event_date = $3::date, venue = 'Stone House',
                starts_at = $4, ends_at = $5, event_type = 'Wedding',
                service_fee_rate = $6, sales_tax_rate = $7, hotel_tax_rate = 0, charges_custom = true
          where id = $1`,
        [proposalId, name, date, startsAt, endsAt, CONTRACT_SERVICE_FEE_RATE, CONTRACT_SALES_TAX_RATE],
      );
      await replaceProposalLines(client, proposalId, lines);
      contractToken = existing.portal_token || randomBytes(18).toString("hex");
      await client.query(
        `update contracts
            set client_name = $2, event_date = $3::date, venue = 'Stone House',
                starts_at = $4, ends_at = $5, event_type = 'Wedding', body = $6, portal_token = $7
          where id = $1 and status <> 'signed'`,
        [existing.id, name, date, startsAt, endsAt, body, contractToken],
      );
      invoiceToken = existing.invoice_token || randomBytes(18).toString("hex");
      if (existing.invoice_status !== "paid") {
        const invoice = await client.query(
          `update invoices
              set status = 'issued', subtotal = $2, tax = 0, total = $2, portal_token = $3
            where proposal_id = $1 and kind = 'deposit' and status <> 'paid'
            returning id`,
          [proposalId, depositTotal, invoiceToken],
        );
        if (invoice.rows[0]) {
          await client.query(`delete from invoice_lines where invoice_id = $1`, [invoice.rows[0].id]);
          await client.query(
            `insert into invoice_lines (invoice_id, name, quantity, unit_price, taxable, amount)
             values ($1, 'Deposit', 1, $2, false, $2)`,
            [invoice.rows[0].id, depositTotal],
          );
        }
      }
    } else {
      const names = splitName(name);
      const person = await client.query(
        `insert into people (display_name, first_name, last_name, booking_role)
         values ($1, $2, $3, 'client') returning id`,
        [name, names.first, names.last],
      );
      await client.query(`insert into person_emails (person_id, email) values ($1, $2)`, [person.rows[0].id, email]);
      await client.query(`insert into person_phones (person_id, phone) values ($1, $2)`, [person.rows[0].id, phone]);
      const contactRow = await client.query(
        `insert into client_profiles (display_name, first_name, last_name, email, phone, role, kind)
         values ($1, $2, $3, $4, $5, 'client', 'client') returning id`,
        [name, names.first, names.last, email, phone],
      );
      const lead = await client.query(
        `insert into lead_profiles (
           name, email, phone, event_date, event_type, guest_count, stage, lead_source,
           lane, contract_signed, notes, primary_contact_id
         ) values ($1, $2, $3, $4::date, 'Wedding', $5, 'New Inquiry', 'Website Book Now',
           'wedding', false, $6, $7)
         returning id`,
        [name, email, phone, date, quote.guestCount, message || "Book Now contract started. Date is on hold until the contract is signed.", contactRow.rows[0].id],
      );
      const inquiry = await client.query(
        `insert into inquiries (
           primary_person_id, event_date, event_type, guest_count, source, stage, lane, contract_signed
         ) values ($1, $2::date, 'Wedding', $3, 'Website Book Now', 'New Inquiry', 'wedding', false)
         returning id`,
        [person.rows[0].id, date, quote.guestCount],
      );
      inquiryId = inquiry.rows[0].id;
      const room = await client.query(
        `select id from rooms where name = 'Unassigned' and layout = 'open' order by id limit 1`,
      );
      if (!room.rows[0]) throw fail("The Unassigned room is missing.", 500);
      const event = await client.query(
        `insert into events (
           inquiry_id, room_id, layout, starts_at, ends_at, headcount, status,
           name, venue, contact_name, lead_id, client_id, contract_signed, stage,
           staff_note, description, all_day, booking_confidence, availability
         ) values (
           $1, $2, 'open', $3, $4, $5, 'hold',
           $6, 'Stone House', $7, $8, $9, false, 'New Inquiry',
           'Book Now hold. The date is not reserved until the deposit is received.',
           'Book Now contract hold.', true, 'SOFT', 'busy'
         ) returning id`,
        [inquiryId, room.rows[0].id, startsAt, endsAt, quote.guestCount, `${name} Book Now`.slice(0, 100), name, lead.rows[0].id, contactRow.rows[0].id],
      );
      eventId = event.rows[0].id;
      const proposal = await client.query(
        `insert into proposals (
           inquiry_id, event_id, status, client_name, event_date, venue, starts_at, ends_at, event_type,
           service_fee_rate, sales_tax_rate, hotel_tax_rate, charges_custom
         ) values ($1, $2, 'draft', $3, $4::date, 'Stone House', $5, $6, 'Wedding', $7, $8, 0, true)
         returning id`,
        [inquiryId, eventId, name, date, startsAt, endsAt, CONTRACT_SERVICE_FEE_RATE, CONTRACT_SALES_TAX_RATE],
      );
      proposalId = proposal.rows[0].id;
      await replaceProposalLines(client, proposalId, lines);
      contractToken = randomBytes(18).toString("hex");
      await client.query(
        `insert into contracts (
           estimate_id, inquiry_id, event_id, status, client_name, event_date, venue,
           starts_at, ends_at, event_type, body, portal_token
         ) values ($1, $2, $3, 'draft', $4, $5::date, 'Stone House', $6, $7, 'Wedding', $8, $9)`,
        [proposalId, inquiryId, eventId, name, date, startsAt, endsAt, body, contractToken],
      );
      invoiceToken = randomBytes(18).toString("hex");
      const invoice = await client.query(
        `insert into invoices (
           proposal_id, inquiry_id, event_id, kind, status, subtotal, tax, total, issued_on, portal_token
         ) values ($1, $2, $3, 'deposit', 'issued', $4, 0, $4, current_date, $5)
         returning id`,
        [proposalId, inquiryId, eventId, depositTotal, invoiceToken],
      );
      await client.query(
        `insert into invoice_lines (invoice_id, name, quantity, unit_price, taxable, amount)
         values ($1, 'Deposit', 1, $2, false, $2)`,
        [invoice.rows[0].id, depositTotal],
      );
    }

    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }

  return loadBookNowContract(contractToken);
}

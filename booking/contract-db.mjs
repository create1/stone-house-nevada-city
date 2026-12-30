import { randomBytes } from "node:crypto";
import { buildEstimate, isSaturday, PRICING_PAGE, smallPackageProblem } from "../package-builder/src/js/pricing-page-data.js";
import { isISODate, pacificToday } from "./availability.mjs";
import {
  buildVenueContract,
  HOURLY_CONTRACT_NOTICE,
  CONTRACT_SALES_TAX_RATE,
  CONTRACT_SERVICE_FEE_RATE,
} from "./contract-document.mjs";
import { holdByToken, loadLine, standing } from "./hold-line.mjs";
import { publicShowOn } from "./public-events.mjs";
import { getPool, LOCK_KEY } from "./venue-db.mjs";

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

/** The template shared with Command Center, if its table is there. The site's own copy covers the rest. */
async function sharedTerms(db) {
  const table = await db.query(`select to_regclass('public.contract_templates') as name`);
  if (!table.rows[0]?.name) return "";
  const latest = await db.query(`select body from public.contract_templates order by id desc limit 1`);
  return latest.rows[0]?.body || "";
}

/** Lines carry a taxed or untaxed flag, so a half-taxed venue rental is written as two lines. */
export function contractLines(quote) {
  return quote.lines.flatMap((line) => {
    const row = {
      section: line.section,
      name: line.name,
      description: line.name,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      taxable: line.foodAndBeverage,
      serviceFee: line.foodAndBeverage,
      hotelTax: false,
    };
    if (line.section !== "Venue" || !quote.taxableVenue) return [row];
    const half = (label, taxable) => {
      const name = `${line.name} (${label})`;
      return { ...row, name, description: name, unitPrice: line.unitPrice / 2, taxable };
    };
    return [half("half, sales tax applies", true), half("half, not taxed", false)];
  });
}

/** Food and drink are priced per guest. Without them, the guest count can wait until after booking. */
export function pricedPerGuest(quote) {
  return quote.lines.some((line) => line.foodAndBeverage);
}

function portalOrigin() {
  return (process.env.CRM_PORTAL_ORIGIN || "https://crm.stonehouse.io").replace(/\/$/, "");
}

export function paymentPortalUrl(token) {
  return `${portalOrigin()}/portal/${token}`;
}

/** Everything the signing page needs. The deposit link is left out until the client may pay it. */
export async function loadBookNowContract(token) {
  if (!/^[a-f0-9]{32,64}$/i.test(String(token || ""))) throw fail("Contract not found.", 404);
  const pool = getPool();
  const found = await pool.query(
    `select c.event_id, c.status, c.body, c.portal_token, c.signed_at, c.signed_by_name,
            to_char(c.event_date, 'YYYY-MM-DD') as event_day, e.status as event_status, e.lead_id,
            lp.email, lp.name, lp.phone, i.total as deposit, i.status as invoice_status, i.portal_token as invoice_token,
            d.details
       from contracts c
       join events e on e.id = c.event_id and e.archived_at is null and e.status <> 'cancelled'
       left join lead_profiles lp on lp.id = e.lead_id
       left join invoices i on i.proposal_id = c.estimate_id and i.kind = 'deposit' and i.status <> 'void'
       left join booking_details d on d.event_id = e.id
      where c.portal_token = $1
      order by i.id desc
      limit 1`,
    [token],
  );
  const row = found.rows[0];
  if (!row) throw fail("Contract not found. If you had a hold on this date, it has ended.", 404);
  const signed = row.status === "signed";
  const depositPaid = row.invoice_status === "paid";
  const place = depositPaid || row.event_status === "confirmed"
    ? { taken: false, ahead: [], deadline: "" }
    : standing(await loadLine(pool, row.event_day), row.event_id, row.lead_id);
  if (!depositPaid && row.event_status !== "confirmed" && await publicShowOn(row.event_day)) place.taken = true;
  const dateOnHold = !place.taken && place.ahead.length > 0;
  const payable = signed && !depositPaid && !place.taken && !dateOnHold && row.invoice_token;
  return {
    contractToken: row.portal_token,
    contractBody: row.body,
    contractStatus: signed ? "signed" : "draft",
    signedByName: row.signed_by_name || "",
    signedAt: row.signed_at ? new Date(row.signed_at).toISOString() : "",
    date: row.event_day,
    email: row.email || "",
    name: row.name || "",
    phone: row.phone || "",
    eventId: String(row.event_id),
    eventStatus: row.event_status,
    deposit: Number(row.deposit) || 0,
    depositPaid,
    details: depositPaid ? row.details || {} : null,
    dateTaken: place.taken,
    dateOnHold,
    holdDeadline: signed && dateOnHold ? place.deadline : "",
    paymentPortalUrl: payable ? paymentPortalUrl(row.invoice_token) : "",
  };
}

/** What the browser may see. */
export function publicContract({ email, name, eventId, eventStatus, phone, ...contract }) {
  // A contract can sit on a lead matched by email alone, so its phone number stays private until the deposit is paid.
  return contract.depositPaid ? { ...contract, phone } : contract;
}

/**
 * Signs behind someone else's hold. Command Center books an event as soon as its contract is signed there,
 * which would shut out the party ahead, so this signature is saved directly and the event stays a hold.
 */
async function signWhileWaiting(contract, name) {
  const signedWhen = new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "long", timeStyle: "short" });
  const saved = await getPool().query(
    `update contracts
        set status = 'signed', signed_at = now(), signed_by_name = $2,
            body = rtrim(body, E' \\n') || E'\\n\\n' || $3
      where portal_token = $1 and status <> 'signed'
      returning id`,
    [contract.contractToken, name, `Signed by: ${name}\nSigned: ${signedWhen} PT`],
  );
  if (!saved.rows[0]) throw fail("This contract is already signed.", 409);
  await getPool().query(`update events set contract_signed = true where id = $1 and status = 'hold'`, [contract.eventId]);
}

async function signInCommandCenter(token, name) {
  const response = await fetch(`${portalOrigin()}/api/portal/${token}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ action: "sign", signatureName: name }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw fail(data.error || "The contract could not be signed.", response.status);
}

export async function signBookNowContract(token, { signatureName, agreed } = {}) {
  const name = String(signatureName || "").trim().replace(/\s+/g, " ").slice(0, 120);
  const contract = await loadBookNowContract(token);
  if (contract.contractStatus === "signed") throw fail("This contract is already signed.", 409);
  if (contract.dateTaken) throw fail("That date is already booked.", 409);
  if (agreed !== true) throw fail("Check the box to agree to the contract.");
  if (!/\S+\s+\S+/.test(name)) throw fail("Type your first and last name to sign.");

  if (contract.dateOnHold) await signWhileWaiting(contract, name);
  else await signInCommandCenter(token, name);
  return loadBookNowContract(token);
}

async function existingContract(client, email, date, leadId) {
  const found = await client.query(
    `select c.id, c.status, c.portal_token, c.event_id, c.estimate_id, e.inquiry_id, e.lead_id::text as lead_id,
            e.staff_note like 'Book Now hold.%' as book_now,
            i.portal_token as invoice_token, i.status as invoice_status
       from lead_profiles lp
       join events e on e.lead_id = lp.id and e.archived_at is null and e.status <> 'cancelled'
       join contracts c on c.event_id = e.id and c.portal_token is not null
       left join invoices i on i.proposal_id = c.estimate_id and i.kind = 'deposit' and i.status <> 'void'
      where (lower(lp.email) = lower($1) or lp.id::text = $3)
        and c.event_date = $2::date
      order by c.id desc
      limit 1`,
    [email, date, leadId || ""],
  );
  return found.rows[0] || null;
}

/** Command Center keeps one open wedding lead per email within two days, so that lead is used again. */
async function nearbyLead(client, email, date) {
  const found = await client.query(
    `select id::text as id, primary_contact_id
       from lead_profiles
      where archived_at is null and lower(email) = lower($1) and lower(event_type) = 'wedding'
        and event_date is not null and abs(event_date - $2::date) <= 2
      order by abs(event_date - $2::date), id
      limit 1`,
    [email, date],
  );
  return found.rows[0] || null;
}

/** The client changed their date, so the hold from their first unsigned contract is let go. */
async function releaseUnsignedHold(client, token) {
  await client.query(
    `select booking_release_hold(c.event_id)
       from contracts c join events e on e.id = c.event_id
      where c.portal_token = $1 and c.status <> 'signed' and e.staff_note like 'Book Now hold.%'`,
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

const HOLD_NOTE = "Book Now hold. The date is not reserved until the deposit is received.";
const HOLD_DESCRIPTION = "Book Now contract hold.";
const SAVED_NOTE = "Book Now saved. The date is not held.";
const SAVED_DESCRIPTION = "Book Now saved proposal.";

/** The project made when this client saved a proposal and has not checked out yet. */
async function savedProject(client, email, date) {
  const found = await client.query(
    `select e.id::text as event_id, e.inquiry_id, e.lead_id::text as lead_id, p.id as proposal_id
       from lead_profiles lp
       join events e on e.lead_id = lp.id and e.archived_at is null and e.status = 'hold' and not e.contract_signed
       join proposals p on p.event_id = e.id and p.status = 'draft'
      where lp.archived_at is null and lower(lp.email) = lower($1) and e.staff_note like 'Book Now saved.%'
        and not exists (select 1 from contracts c where c.event_id = e.id)
      order by (p.event_date = $2::date) desc nulls last, e.id desc
      limit 1`,
    [email, date],
  );
  return found.rows[0] || null;
}

/** A returning client keeps their lead, even for a new date. */
async function leadByEmail(client, email) {
  const found = await client.query(
    `select id::text as id, primary_contact_id
       from lead_profiles
      where archived_at is null and lower(email) = lower($1) and stage not in ('Lost', 'Canceled')
      order by id desc
      limit 1`,
    [email],
  );
  return found.rows[0] || null;
}

async function unassignedRoom(client) {
  const room = await client.query(`select id from rooms where name = 'Unassigned' and layout = 'open' order by id limit 1`);
  if (!room.rows[0]) throw fail("The Unassigned room is missing.", 500);
  return room.rows[0].id;
}

/** Two events cannot share the room for the same hours, so one behind another hold has no end time yet. */
async function roomTaken(client, roomId, startsAt, endsAt, exceptEventId = null) {
  const found = await client.query(
    `select 1 from events
      where room_id = $1 and status <> 'cancelled' and starts_at is not null and ends_at is not null
        and ($4::bigint is null or id <> $4::bigint)
        and tstzrange(starts_at, ends_at, '[)') && tstzrange($2, $3, '[)')
      limit 1`,
    [roomId, startsAt, endsAt, exceptEventId],
  );
  return Boolean(found.rows[0]);
}

/**
 * Adds the lead (unless there is one), the project, and its draft proposal in Files.
 * A saved proposal passes no start time, so it holds nothing on the calendar.
 */
async function createProject(client, { name, email, phone, date, guests, lead, startsAt = null, endsAt = null, starts, ends }) {
  const saving = !startsAt;
  const names = splitName(name);
  let personId = (await client.query(
    `select person_id as id from person_emails where lower(email) = lower($1) order by id limit 1`,
    [email],
  )).rows[0]?.id;
  if (!personId) {
    const person = await client.query(
      `insert into people (display_name, first_name, last_name, booking_role)
       values ($1, $2, $3, 'client') returning id`,
      [name, names.first, names.last],
    );
    personId = person.rows[0].id;
    await client.query(`insert into person_emails (person_id, email) values ($1, $2)`, [personId, email]);
  }
  if (phone) {
    const known = await client.query(`select 1 from person_phones where person_id = $1 and phone = $2 limit 1`, [personId, phone]);
    if (!known.rows[0]) await client.query(`insert into person_phones (person_id, phone) values ($1, $2)`, [personId, phone]);
  }
  let own = lead;
  if (!own) {
    // Command Center allows one active client profile per email, so a returning client keeps theirs.
    let contactRow = await client.query(
      `select id from client_profiles where archived_at is null and lower(email) = lower($1) limit 1`,
      [email],
    );
    if (!contactRow.rows[0]) {
      contactRow = await client.query(
        `insert into client_profiles (display_name, first_name, last_name, email, phone, role, kind)
         values ($1, $2, $3, $4, $5, 'client', 'client') returning id`,
        [name, names.first, names.last, email, phone],
      );
    }
    const added = await client.query(
      `insert into lead_profiles (
         name, email, phone, event_date, event_type, guest_count, stage, lead_source,
         lane, contract_signed, notes, primary_contact_id
       ) values ($1, $2, $3, $4::date, 'Wedding', $5, 'New Inquiry', 'Website Book Now',
         'wedding', false, $6, $7)
       returning id::text as id, primary_contact_id`,
      [name, email, phone, date, guests,
        saving ? "Book Now proposal saved. The date is not held." : "Book Now contract started. Date is on hold until the contract is signed.",
        contactRow.rows[0].id],
    );
    own = added.rows[0];
  }
  const inquiry = await client.query(
    `insert into inquiries (
       primary_person_id, event_date, event_type, guest_count, source, stage, lane, contract_signed
     ) values ($1, $2::date, 'Wedding', $3, 'Website Book Now', 'New Inquiry', 'wedding', false)
     returning id`,
    [personId, date, guests],
  );
  const inquiryId = inquiry.rows[0].id;
  const roomId = await unassignedRoom(client);
  const taken = !saving && await roomTaken(client, roomId, startsAt, endsAt);
  const event = await client.query(
    `insert into events (
       inquiry_id, room_id, layout, starts_at, ends_at, headcount, status,
       name, venue, contact_name, lead_id, client_id, contract_signed, stage,
       staff_note, description, all_day, booking_confidence, availability
     ) values (
       $1, $2, 'open', $3, $4, $5, 'hold',
       $6, 'Stone House', $7, $8, $9, false, 'New Inquiry',
       $10, $11, true, 'SOFT', 'busy'
     ) returning id`,
    [inquiryId, roomId, startsAt, taken ? null : endsAt, guests || 0, `${name} Book Now`.slice(0, 100), name, own.id, own.primary_contact_id,
      saving ? SAVED_NOTE : HOLD_NOTE, saving ? SAVED_DESCRIPTION : HOLD_DESCRIPTION],
  );
  const eventId = event.rows[0].id;
  const proposal = await client.query(
    `insert into proposals (
       inquiry_id, event_id, status, client_name, event_date, venue, starts_at, ends_at, event_type,
       service_fee_rate, sales_tax_rate, hotel_tax_rate, charges_custom, filed_at
     ) values ($1, $2, 'draft', $3, $4::date, 'Stone House', $5, $6, 'Wedding', $7, $8, 0, true, now())
     returning id`,
    [inquiryId, eventId, name, date, starts, ends, CONTRACT_SERVICE_FEE_RATE, CONTRACT_SALES_TAX_RATE],
  );
  return { eventId, inquiryId, proposalId: proposal.rows[0].id };
}

async function updateProposal(client, proposalId, { name, date, startsAt, endsAt, lines }) {
  await client.query(
    `update proposals
        set client_name = $2, event_date = $3::date, venue = 'Stone House',
            starts_at = $4, ends_at = $5, event_type = 'Wedding',
            service_fee_rate = $6, sales_tax_rate = $7, hotel_tax_rate = 0, charges_custom = true,
            filed_at = coalesce(filed_at, now())
      where id = $1`,
    [proposalId, name, date, startsAt, endsAt, CONTRACT_SERVICE_FEE_RATE, CONTRACT_SALES_TAX_RATE],
  );
  await replaceProposalLines(client, proposalId, lines);
}

/** Checkout turns the saved project into the date hold, so the client has one project. */
async function holdSavedProject(client, saved, { name, guests, startsAt, endsAt }) {
  const roomId = await unassignedRoom(client);
  const taken = await roomTaken(client, roomId, startsAt, endsAt, saved.event_id);
  await client.query(
    `update events
        set starts_at = $2, ends_at = $3, headcount = $4, contact_name = $5, name = $6,
            staff_note = $7, description = $8
      where id = $1 and status = 'hold'`,
    [saved.event_id, startsAt, taken ? null : endsAt, guests || 0, name, `${name} Book Now`.slice(0, 100), HOLD_NOTE, HOLD_DESCRIPTION],
  );
}

/** Takes a replaced saved project off the lists. */
async function retireSavedProject(client, eventId) {
  const note = "Replaced by the project made at Book Now checkout.";
  await client.query("savepoint retire");
  try {
    await client.query(
      `update events set archived_at = now(), staff_note = staff_note || E'\\n' || $2 where id = $1 and status = 'hold'`,
      [eventId, note],
    );
  } catch {
    // Archiving a lead's last project can try to close the lead, which this database role may not do.
    await client.query("rollback to savepoint retire");
    await client.query(
      `update events set status = 'cancelled', staff_note = staff_note || E'\\n' || $2 where id = $1 and status = 'hold'`,
      [eventId, note],
    );
  }
}

/** A lead with a booked project keeps that date. */
async function syncLeadDate(client, eventId) {
  const booked = await client.query(
    `select 1 from events own
       join events other on other.lead_id = own.lead_id and other.id <> own.id
      where own.id = $1 and other.status = 'confirmed' and other.archived_at is null
      limit 1`,
    [eventId],
  );
  if (!booked.rows[0]) await client.query(`select booking_sync_lead_date($1)`, [eventId]);
}

async function eventTimes(client, date, hours) {
  // A midnight end is saved as 11:59 PM so the event does not spill onto the next day's calendar.
  const toMidnight = hours.end === 24;
  const { rows } = await client.query(
    `select ($1::date + make_interval(hours => $2)) at time zone 'America/Los_Angeles' as starts_at,
            ($1::date + make_interval(mins => $3)) at time zone 'America/Los_Angeles' as ends_at`,
    [date, hours.start, hours.end * 60 - (toMidnight ? 1 : 0)],
  );
  return { startsAt: rows[0].starts_at, endsAt: rows[0].ends_at, toMidnight };
}

/**
 * A saved proposal becomes a project with a draft proposal in Files. Saving again updates that project.
 * It holds no date. A project already on that date is left as it is.
 */
export async function saveBookNowProposal({ cart, contact }) {
  const quote = buildEstimate(cart);
  const date = String(cart?.venue?.date || "").slice(0, 10);
  const name = String(contact?.name || "").trim().slice(0, 120);
  const email = String(contact?.email || "").trim().slice(0, 180);
  const phone = String(contact?.phone || "").trim().slice(0, 40);
  if (!quote || !isISODate(date) || date < pacificToday() || name.length < 2 || !email) return { eventId: null };
  const guests = quote.package || quote.hourly || pricedPerGuest(quote) ? quote.guestCount : null;
  const lines = contractLines(quote);
  const client = await getPool().connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [LOCK_KEY]);
    const onDate = await client.query(
      `select e.id::text as id
         from lead_profiles lp
         join events e on e.lead_id = lp.id and e.archived_at is null and e.status <> 'cancelled'
         left join proposals p on p.event_id = e.id
        where lp.archived_at is null and lower(lp.email) = lower($1) and e.staff_note not like 'Book Now saved.%'
          and coalesce((e.starts_at at time zone 'America/Los_Angeles')::date, p.event_date, lp.event_date) = $2::date
        order by e.id desc
        limit 1`,
      [email, date],
    );
    let eventId = onDate.rows[0]?.id || null;
    if (!eventId) {
      const { startsAt, endsAt } = await eventTimes(client, date, quote.hours);
      const saved = await savedProject(client, email, date);
      if (saved) {
        eventId = saved.event_id;
        await client.query(
          `update events set headcount = $2, contact_name = $3, name = $4 where id = $1 and status = 'hold'`,
          [eventId, guests || 0, name, `${name} Book Now`.slice(0, 100)],
        );
        await updateProposal(client, saved.proposal_id, { name, date, startsAt, endsAt, lines });
      } else {
        const lead = (await nearbyLead(client, email, date)) || (await leadByEmail(client, email));
        const project = await createProject(client, { name, email, phone, date, guests, lead, starts: startsAt, ends: endsAt });
        eventId = project.eventId;
        await replaceProposalLines(client, project.proposalId, lines);
      }
    }
    await client.query("commit");
    return { eventId: String(eventId) };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Hold Your Date saves the proposal and holds nothing. The date is held only after the call.
 * A booked date is refused. A date someone else has asked about can still be requested.
 */
export async function requestHoldDate({ cart, contact }) {
  const quote = buildEstimate(cart);
  if (!quote) throw fail("Choose a date first.");
  const date = String(cart?.venue?.date || "").slice(0, 10);
  const name = String(contact?.name || "").trim();
  const email = String(contact?.email || "").trim();
  const phone = String(contact?.phone || "").trim();
  if (!isISODate(date)) throw fail("Choose a date first.");
  if (date < pacificToday()) throw fail("That date has already passed.");
  if (name.length < 2) throw fail("Enter your name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail("Enter a valid email.");
  if (phone.replace(/\D/g, "").length < 10) throw fail("Enter a phone number.");
  const line = await loadLine(getPool(), date);
  if (line.bookedBy || await publicShowOn(date)) throw fail("That date is already booked.", 409);
  const saved = await saveBookNowProposal({ cart, contact });
  if (!saved.eventId) throw fail("Could not save your date.");
  return { eventId: saved.eventId, date, name, email, phone };
}

/**
 * Starts a contract, or updates the client's own unsigned one. Knowing someone's email and date is not
 * enough to open their contract or take their place in line: without a private token, `emailLinkTo` or
 * `emailHoldTo` is returned for the caller to email. A name, an email, and a phone number are what a client has to give.
 */
export async function openBookNowContract({ cart, contact, contractToken: ownToken, holdToken }) {
  const quote = buildEstimate(cart);
  if (!quote) throw fail("Choose a date first.");
  const date = String(cart?.venue?.date || "").slice(0, 10);
  const name = String(contact?.name || "").trim().slice(0, 120);
  const email = String(contact?.email || "").trim().slice(0, 180);
  const phone = String(contact?.phone || "").trim().slice(0, 40);
  if (!isISODate(date)) throw fail("Choose a date first.");
  if (date < pacificToday()) throw fail("That date has already passed.");
  if (name.length < 2) throw fail("Enter your name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail("Enter a valid email.");
  if (phone.replace(/\D/g, "").length < 10) throw fail("Enter a phone number.");
  const packageProblem = smallPackageProblem(cart, pacificToday());
  if (packageProblem) throw fail(packageProblem);
  const guests = quote.package || quote.hourly ? quote.guestCount : pricedPerGuest(quote) ? quote.guestCount : null;
  if (!quote.package && guests !== null) {
    // The by-the-hour options set their own guest range, which smallPackageProblem has checked.
    if (!Number.isInteger(guests) || (!quote.hourly && guests < 20) || guests > PRICING_PAGE.venue.maximumGuests) throw fail("Guest count must be from 20 to 300.");
    if (guests > quote.maximumGuests) throw fail(`Seated meals are limited to ${quote.maximumGuests} guests.`);
    if (isSaturday(date) && guests < PRICING_PAGE.venue.saturdayMinimumGuests) throw fail("Saturday needs at least 80 guests.");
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
  let started = false;
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [LOCK_KEY]);
    const held = await holdByToken(client, holdToken);
    const ownHold = held?.status === "hold" && held.date === date ? held : null;
    const existing = await existingContract(client, email, date, ownHold?.lead_id);
    const proven = existing && (existing.portal_token === ownToken || (ownHold && existing.lead_id === ownHold.lead_id));
    if (existing && !proven) {
      await client.query("commit");
      return { emailLinkTo: { email, date, contractToken: existing.portal_token } };
    }
    if (existing && (existing.status === "signed" || !existing.book_now)) {
      await client.query("commit");
      return { contract: await loadBookNowContract(existing.portal_token), started };
    }
    const line = await loadLine(client, date);
    if (line.bookedBy || await publicShowOn(date)) throw fail("That date is already booked.", 409);
    if (ownToken && existing?.portal_token !== ownToken) await releaseUnsignedHold(client, ownToken);

    let lead = null;
    let saved = null;
    if (!existing) {
      if (ownHold?.lead_id) {
        lead = (await client.query(`select id::text as id, primary_contact_id from lead_profiles where id = $1`, [ownHold.lead_id])).rows[0];
      } else {
        lead = await nearbyLead(client, email, date);
        saved = await savedProject(client, email, date);
        if (!lead && saved) {
          lead = (await client.query(`select id::text as id, primary_contact_id from lead_profiles where id = $1`, [saved.lead_id])).rows[0];
        }
        lead ||= await leadByEmail(client, email);
      }
      const theirs = lead && !ownHold && (await loadLine(client, date)).parties.find((party) => party.leadId === lead.id);
      if (theirs) {
        await client.query("commit");
        return { emailHoldTo: { party: theirs, date } };
      }
    }

    const { startsAt, endsAt, toMidnight } = await eventTimes(client, date, quote.hours);
    const built = buildVenueContract({
      eventName: name,
      clientName: name,
      email,
      phone,
      eventDate: date,
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(new Date(endsAt).getTime() + (toMidnight ? 60000 : 0)).toISOString(),
      venue: "Stone House",
      areas: "",
      eventType: "Wedding",
      guests: guests !== null ? String(guests) : isSaturday(date)
        ? `To be confirmed after booking (Saturday minimum ${PRICING_PAGE.venue.saturdayMinimumGuests})`
        : "To be confirmed after booking",
      lines,
      serviceFeeRate: CONTRACT_SERVICE_FEE_RATE,
      salesTaxRate: CONTRACT_SALES_TAX_RATE,
      hotelTaxRate: 0,
      terms: await sharedTerms(client),
      notice: quote.hourly ? HOURLY_CONTRACT_NOTICE : "",
    });
    body = built.body;
    depositTotal = moneyFromCents(built.depositCents);

    let eventId = existing?.event_id;
    let proposalId = existing?.estimate_id;
    let inquiryId = existing?.inquiry_id;
    if (existing) {
      await client.query(
        `update events
            set headcount = $2, starts_at = $3, ends_at = case when ends_at is null then null else $4::timestamptz end
          where id = $1 and status = 'hold'`,
        [eventId, guests || 0, startsAt, endsAt],
      );
      await updateProposal(client, proposalId, { name, date, startsAt, endsAt, lines });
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
      // Holds wait in the order their projects were made, so a saved project cannot pass someone already holding the date.
      const inPlace = saved && saved.lead_id === lead?.id && !line.parties.length;
      if (inPlace) {
        ({ event_id: eventId, inquiry_id: inquiryId, proposal_id: proposalId } = saved);
        await holdSavedProject(client, saved, { name, guests, startsAt, endsAt });
        await updateProposal(client, proposalId, { name, date, startsAt, endsAt, lines });
      } else {
        ({ eventId, inquiryId, proposalId } = await createProject(client, {
          name, email, phone, date, guests, lead, startsAt, endsAt, starts: startsAt, ends: endsAt,
        }));
        await replaceProposalLines(client, proposalId, lines);
        if (saved) await retireSavedProject(client, saved.event_id);
      }
      started = true;
      await syncLeadDate(client, eventId);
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

  return { contract: await loadBookNowContract(contractToken), started };
}

const DETAIL_FIELDS = {
  phone: ["Phone", 40],
  partnerName: ["Second contact", 120],
  partnerPhone: ["Second contact phone", 40],
  address: ["Mailing address", 240],
  eventType: ["Event type", 60],
  guestCount: ["Guest count", 3],
  ceremonyTime: ["Ceremony or start time", 60],
  catering: ["Catering plan", 80],
  bar: ["Bar plan", 80],
  menuNotes: ["Menu choices and allergies", 1500],
  coordinator: ["Event planner", 160],
  coordinatorContact: ["Planner phone or email", 160],
  vendors: ["Vendors", 1000],
  notes: ["Anything else", 1500],
};

/** Keeps the known fields the client filled in, and the plain-text version staff read. */
export function cleanDetails(input, date) {
  const details = {};
  for (const [key, [, limit]] of Object.entries(DETAIL_FIELDS)) {
    const value = String(input?.[key] ?? "").replace(/\r/g, "").trim().slice(0, limit);
    if (value) details[key] = value;
  }
  if (!details.phone || details.phone.replace(/\D/g, "").length < 10) throw fail("Enter a phone number.");
  if (details.guestCount && !(/^\d+$/.test(details.guestCount) && Number(details.guestCount) >= 1 && Number(details.guestCount) <= 300)) {
    throw fail("Guest count must be from 1 to 300.");
  }
  const minimum = PRICING_PAGE.venue.saturdayMinimumGuests;
  if (details.guestCount && date && isSaturday(date) && Number(details.guestCount) < minimum) {
    throw fail(`Saturday needs at least ${minimum} guests.`);
  }
  const summary = Object.entries(details).map(([key, value]) => `${DETAIL_FIELDS[key][0]}: ${value}`).join("\n");
  return { details, summary };
}

export async function saveBookNowDetails(token, input) {
  const contract = await loadBookNowContract(token);
  if (!contract.depositPaid) throw fail("You can fill this in once your deposit is paid.", 409);
  const { details, summary } = cleanDetails(input, contract.date);
  const saved = await getPool().query(
    `select booking_save_details($1, $2::jsonb, $3) as ok`,
    [token, JSON.stringify(details), `Book Now details from the client:\n${summary}`],
  );
  if (!saved.rows[0]?.ok) throw fail("Your details could not be saved. Email bookings@stonehouse.io.", 409);
  return { contract: await loadBookNowContract(token), summary };
}

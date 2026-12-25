import { randomBytes } from "node:crypto";
import { buildEstimate, isSaturday, PRICING_PAGE } from "../package-builder/src/js/pricing-page-data.js";
import { isISODate, pacificToday } from "./availability.mjs";
import {
  buildVenueContract,
  CONTRACT_SALES_TAX_RATE,
  CONTRACT_SERVICE_FEE_RATE,
} from "./contract-document.mjs";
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

function contractLines(cart, quote) {
  const lines = [{
    section: "Venue",
    name: PRICING_PAGE.venue.name,
    description: PRICING_PAGE.venue.name,
    quantity: 1,
    unitPrice: quote.venue.cost,
    taxable: false,
    serviceFee: false,
    hotelTax: false,
  }];
  if (quote.catering.total) {
    lines.push({
      section: "Catering",
      name: quote.catering.name,
      description: quote.catering.name,
      quantity: quote.catering.menu === "outside" ? 1 : quote.guestCount,
      unitPrice: quote.catering.menu === "outside" ? quote.catering.total : quote.catering.priceFrom,
      taxable: quote.catering.menu !== "outside",
      serviceFee: quote.catering.menu !== "outside",
      hotelTax: false,
    });
  }
  if (quote.beverages.total) {
    const bar = PRICING_PAGE.beverages.packages.find((item) => item.id === quote.beverages.package);
    lines.push({
      section: "Beverage",
      name: quote.beverages.name,
      description: quote.beverages.name,
      quantity: quote.guestCount,
      unitPrice: bar.pricePerPerson,
      taxable: true,
      serviceFee: true,
      hotelTax: false,
    });
  }
  if (quote.penthouse) {
    lines.push({
      section: "Add-ons",
      name: PRICING_PAGE.venue.penthouse.name,
      description: PRICING_PAGE.venue.penthouse.name,
      quantity: 1,
      unitPrice: quote.penthouse,
      taxable: false,
      serviceFee: false,
      hotelTax: false,
    });
  }
  return lines;
}

function portalOrigin() {
  return (process.env.CRM_PORTAL_ORIGIN || "https://crm.stonehouse.io").replace(/\/$/, "");
}

export function paymentPortalUrl(token) {
  return `${portalOrigin()}/portal/${token}`;
}

async function readPortal(token) {
  const response = await fetch(`${portalOrigin()}/api/portal/${token}`, {
    headers: { accept: "application/json" },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw fail(data.error || "The contract portal could not load this contract.", response.status === 404 ? 502 : 502);
  }
  return data;
}

export async function signBookNowContract(token, signatureName) {
  if (!/^[a-f0-9]{32,64}$/i.test(token)) throw fail("Contract not found.", 404);
  const name = String(signatureName || "").trim();
  if (name.length < 2) throw fail("Type your name to sign.");
  const response = await fetch(`${portalOrigin()}/api/portal/${token}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ action: "sign", signatureName: name }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw fail(data.error || "The contract could not be signed.", response.status);
  const invoiceToken = data.invoicePortalToken || "";
  return {
    status: "signed",
    signedByName: data.signedByName || name,
    invoicePortalToken: invoiceToken,
    paymentPortalUrl: invoiceToken ? paymentPortalUrl(invoiceToken) : "",
  };
}

async function confirmedOnDate(client, date) {
  const found = await client.query(
    `select id
       from events
      where archived_at is null
        and status = 'confirmed'
        and starts_at is not null
        and (starts_at at time zone 'America/Los_Angeles')::date <= $1::date
        and (coalesce(ends_at, starts_at) at time zone 'America/Los_Angeles')::date >= $1::date
      limit 1`,
    [date],
  );
  return Boolean(found.rows[0]);
}

async function existingContract(client, email, date) {
  const found = await client.query(
    `select c.id, c.status, c.body, c.portal_token, c.event_id, c.estimate_id,
            i.portal_token as invoice_token, i.status as invoice_status, i.total as deposit_total
       from lead_profiles lp
       join events e on e.lead_id = lp.id and e.archived_at is null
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

export async function openBookNowContract({ cart, contact }) {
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

  const lines = contractLines(cart, quote);
  const client = await getPool().connect();
  let contractToken = "";
  let invoiceToken = "";
  let status = "draft";
  let depositTotal = "";
  let body = "";
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [LOCK_KEY]);
    if (await confirmedOnDate(client, date)) throw fail("That date is already booked.", 409);

    const existing = await existingContract(client, email, date);
    if (existing && existing.status === "signed") {
      await client.query("commit");
      const portal = await readPortal(existing.portal_token);
      return {
        contractToken: existing.portal_token,
        contractBody: portal.contract?.body || existing.body,
        contractStatus: "signed",
        signedByName: portal.contract?.signedByName || "",
        deposit: existing.deposit_total,
        invoicePortalToken: existing.invoice_token || "",
        paymentPortalUrl: existing.invoice_token ? paymentPortalUrl(existing.invoice_token) : "",
        contractPortalUrl: paymentPortalUrl(existing.portal_token),
      };
    }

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
      status = existing.status || "draft";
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

  const portal = await readPortal(contractToken);
  return {
    contractToken,
    contractBody: portal.contract?.body || body,
    contractStatus: portal.contract?.status || status,
    signedByName: portal.contract?.signedByName || "",
    deposit: portal.invoice?.total || depositTotal,
    invoicePortalToken: portal.invoice?.portalToken || invoiceToken,
    paymentPortalUrl: "",
    contractPortalUrl: paymentPortalUrl(contractToken),
  };
}

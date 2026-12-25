import pg from "pg";
import {
  addDays,
  occupancyFromEvents,
  buildAvailabilityFeed,
  isISODate,
  pacificToday,
  validateBooking,
} from "./availability.mjs";
import { loadPublicShows } from "./public-events.mjs";

export const LOCK_KEY = 87236401;
let pool;

export function venueDatabaseUrl() {
  return (
    process.env.VENUE_MARKETING_DATABASE_URL ||
    process.env.CRM_DATABASE_URL ||
    ""
  ).trim();
}

export function getPool() {
  const connectionString = venueDatabaseUrl();
  if (!connectionString) {
    const error = new Error("Venue Marketing database is not configured.");
    error.status = 503;
    throw error;
  }
  if (!pool) {
    pool = new pg.Pool({
      connectionString,
      ssl: /supabase\.(co|com)|neon\.tech/.test(connectionString) ? { rejectUnauthorized: false } : undefined,
      max: 3,
    });
  }
  return pool;
}

function rangeOrDefault(from, to) {
  const today = pacificToday();
  const start = isISODate(from) ? from : today;
  const end = isISODate(to) ? to : addDays(start, 62);
  if (end < start) {
    const error = new Error("The end date must be on or after the start date.");
    error.status = 400;
    throw error;
  }
  if (eachSpan(start, end) > 120) {
    const error = new Error("Ask for 120 days or fewer.");
    error.status = 400;
    throw error;
  }
  return { from: start, to: end, today };
}

function eachSpan(from, to) {
  let count = 0;
  for (let day = from; day <= to; day = addDays(day, 1)) count += 1;
  return count;
}

export async function loadBlockingEvents(client, from, to, exceptEventId = null) {
  const { rows } = await client.query(
    `select
       status,
       to_char(starts_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD') as start_day,
       to_char(coalesce(ends_at, starts_at) at time zone 'America/Los_Angeles', 'YYYY-MM-DD') as end_day,
       extra_dates
     from events
     where archived_at is null
       and status in ('hold', 'confirmed')
       and ($3::text is null or id::text <> $3::text)
       and (
         (
           starts_at is not null
           and (starts_at at time zone 'America/Los_Angeles')::date <= $2::date
           and (coalesce(ends_at, starts_at) at time zone 'America/Los_Angeles')::date >= $1::date
         )
         or extra_dates <> '[]'::jsonb
       )`,
    [from, to, exceptEventId == null ? null : String(exceptEventId)],
  );
  const shows = (await loadPublicShows()).filter((show) => show.date >= from && show.date <= to);
  return [
    ...rows.map((row) => ({
      status: row.status,
      startDay: row.start_day || "",
      endDay: row.end_day || "",
      extraDates: row.extra_dates,
    })),
    ...shows.map((show) => ({ status: "confirmed", startDay: show.date, endDay: show.date, show: show.name })),
  ];
}

export async function readAvailability({ from, to } = {}) {
  const range = rangeOrDefault(from, to);
  const client = await getPool().connect();
  try {
    const events = await loadBlockingEvents(client, range.from, range.to);
    return buildAvailabilityFeed({
      from: range.from,
      to: range.to,
      events,
      todayISO: range.today,
    });
  } finally {
    client.release();
  }
}

function splitName(name) {
  const parts = name.trim().split(/\s+/);
  return { first: parts[0] || "", last: parts.slice(1).join(" ") };
}

function laneFor(eventType) {
  return eventType === "Wedding" ? "wedding" : "corporate_private";
}

export async function writeBooking(input) {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [LOCK_KEY]);

    const today = pacificToday();
    const date = String(input?.date || "").trim();
    const windowStart = isISODate(date) ? date : today;
    const events = await loadBlockingEvents(client, windowStart, windowStart);
    const occupancy = occupancyFromEvents(events);
    const checked = validateBooking(input, { ...occupancy, todayISO: today });
    if (!checked.ok) {
      await client.query("rollback");
      return { ok: false, status: 400, errors: checked.errors };
    }

    const booking = checked.booking;
    const names = splitName(booking.name);
    const lane = laneFor(booking.eventType);
    const projectName = `${booking.name} self-booking`.slice(0, 100);

    const existingPerson = await client.query(
      `select person_id as id
         from person_emails
        where lower(email) = lower($1)
        order by id
        limit 1`,
      [booking.email],
    );
    let personId = existingPerson.rows[0]?.id;
    if (!personId) {
      const person = await client.query(
        `insert into people (display_name, first_name, last_name, booking_role)
         values ($1, $2, $3, 'client')
         returning id`,
        [booking.name, names.first, names.last],
      );
      personId = person.rows[0].id;
      await client.query(`insert into person_emails (person_id, email) values ($1, $2)`, [personId, booking.email]);
    }
    const existingPhone = await client.query(
      `select 1 from person_phones where person_id = $1 and phone = $2 limit 1`,
      [personId, booking.phone],
    );
    if (!existingPhone.rows[0]) {
      await client.query(`insert into person_phones (person_id, phone) values ($1, $2)`, [personId, booking.phone]);
    }

    const existingClient = await client.query(
      `select id
         from client_profiles
        where archived_at is null
          and email is not null
          and email <> ''
          and lower(email) = lower($1)
        limit 1`,
      [booking.email],
    );
    let clientId = existingClient.rows[0]?.id;
    if (!clientId) {
      const contact = await client.query(
        `insert into client_profiles (display_name, first_name, last_name, email, phone, role, kind)
         values ($1, $2, $3, $4, $5, 'client', 'client')
         returning id`,
        [booking.name, names.first, names.last, booking.email, booking.phone],
      );
      clientId = contact.rows[0].id;
    }

    const lead = await client.query(
      `insert into lead_profiles (
         name, email, phone, event_date, event_type, guest_count, stage, lead_source,
         lane, contract_signed, budget, notes, primary_contact_id
       ) values (
         $1, $2, $3, $4::date, $5, $6, 'New Inquiry', 'Website self-booking',
         $7, false, $8, $9, $10
       )
       returning id`,
      [
        booking.name,
        booking.email,
        booking.phone,
        booking.date,
        booking.eventType,
        booking.guestCount,
        lane,
        booking.price,
        booking.notes,
        clientId,
      ],
    );
    const leadId = lead.rows[0].id;

    const inquiry = await client.query(
      `insert into inquiries (
         primary_person_id, event_date, event_type, guest_count, source, stage, lane, contract_signed
       ) values ($1, $2::date, $3, $4, 'Website self-booking', 'New Inquiry', $5, false)
       returning id`,
      [personId, booking.date, booking.eventType, booking.guestCount, lane],
    );

    const room = await client.query(
      `select id from rooms where name = 'Unassigned' and layout = 'open' order by id limit 1`,
    );
    if (!room.rows[0]) {
      throw new Error("The Unassigned room is missing.");
    }

    const event = await client.query(
      `insert into events (
         inquiry_id, room_id, layout, starts_at, ends_at, headcount, status,
         name, venue, contact_name, lead_id, client_id, contract_signed, stage,
         staff_note, description, budget, all_day, booking_confidence, availability, sold_on
       ) values (
         $1, $2, 'open',
         ($3::date + time '11:00') at time zone 'America/Los_Angeles',
         ($3::date + time '23:00') at time zone 'America/Los_Angeles',
         $4, 'confirmed',
         $5, 'Stone House', $6, $7, $8, false, 'New Inquiry',
         $9, $10, $11, true, 'SELF', 'busy', $12::date
       )
       returning id`,
      [
        inquiry.rows[0].id,
        room.rows[0].id,
        booking.date,
        booking.guestCount,
        projectName,
        booking.name,
        leadId,
        clientId,
        `Self-service booking. ${booking.priceLabel}: $${booking.price}.`,
        booking.notes || "Weekday self-booking from the public calendar.",
        booking.price,
        today,
      ],
    );

    await client.query("commit");
    return {
      ok: true,
      status: 201,
      booking: {
        eventId: String(event.rows[0].id),
        date: booking.date,
        price: booking.price,
        regularPrice: booking.regularPrice,
        special: booking.special,
        priceLabel: booking.priceLabel,
        name: booking.name,
        email: booking.email,
      },
    };
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      /* connection may already be closed */
    }
    if (error && error.code === "23P01") {
      return { ok: false, status: 409, errors: { date: "That date is already booked." } };
    }
    throw error;
  } finally {
    client.release();
  }
}

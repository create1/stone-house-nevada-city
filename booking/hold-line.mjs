/**
 * The line for a date. Parties wait in the order their holds were made.
 * When someone behind them signs, every unsigned party ahead is emailed and has 24 hours to sign.
 * Whoever is first in line and signed gets the date.
 */

import { randomBytes } from "node:crypto";
import { occupancyFromEvents } from "./availability.mjs";
import { cardHolds, decideCard, settleCards } from "./card-holds.mjs";
import { publicShowOn } from "./public-events.mjs";
import {
  sendCardFailed, sendDateLost, sendDateWon, sendHoldDeadline, sendHoldEnded, sendHoldRules, sendPaid,
} from "./contract-mail.mjs";
import { getPool, LOCK_KEY } from "./venue-db.mjs";

const RULES_PER_RUN = 20;

/**
 * Until this is on, leads who did not use Book Now are never emailed and their holds are never ended.
 * Previews share the live Command Center database, so this keeps testing away from real clients.
 */
export function holdRulesLive() {
  return process.env.HOLD_RULES_LIVE === "true";
}

export function siteUrl(host, hash) {
  return `${/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https"}://${host}/book-now#${hash}`;
}

export function contractUrl(host, token) {
  return siteUrl(host, `contract=${token}`);
}

/** Groups a day's events into parties, first in line first. A client can have more than one hold on a day. */
export function lineFor(rows, date) {
  const parties = new Map();
  let bookedBy = null;
  for (const row of rows) {
    const event = { status: row.status, startDay: row.start_day, endDay: row.end_day, extraDates: row.extra_dates };
    const { bookedDates, holdDates } = occupancyFromEvents([event]);
    if (bookedDates.has(date)) bookedBy ||= { eventId: row.id, leadId: row.lead_id };
    if (!holdDates.has(date)) continue;
    const key = row.lead_id || `event-${row.id}`;
    const party = parties.get(key) || {
      eventId: row.id, leadId: row.lead_id, eventIds: [], email: row.email, name: row.name,
      bookNow: true, onlyThisDay: true, signed: null, contractToken: "", deadline: null,
    };
    party.eventIds.push(row.id);
    party.bookNow &&= row.book_now;
    party.onlyThisDay &&= row.start_day === date;
    if (row.contract_status === "signed") {
      party.signed ||= {
        eventId: row.id, contractToken: row.contract_token, at: row.signed_at, bookNow: row.book_now,
        paid: Boolean(row.paid), card: row.card_state || "",
      };
    } else {
      party.contractToken ||= row.contract_token || "";
    }
    if (row.sent_at && row.deadline) party.deadline ||= new Date(row.deadline);
    parties.set(key, party);
  }
  return { bookedBy, parties: [...parties.values()] };
}

export async function loadLine(client, date) {
  const money = cardHolds()
    ? `left join lateral (
         select i.status = 'paid' as paid, h.state as card_state
           from contracts k
           join invoices i on i.proposal_id = k.estimate_id and i.kind = 'deposit' and i.status <> 'void'
           left join booking_card_holds h on h.invoice_id = i.id
          where k.event_id = e.id order by i.id desc limit 1
       ) m on true`
    : "";
  const { rows } = await client.query(
    `select e.id::text as id, e.status, e.lead_id::text as lead_id, e.extra_dates,
            to_char(e.starts_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD') as start_day,
            to_char(coalesce(e.ends_at, e.starts_at) at time zone 'America/Los_Angeles', 'YYYY-MM-DD') as end_day,
            e.staff_note like 'Book Now hold.%' as book_now,
            coalesce(nullif(btrim(lp.email), ''), nullif(btrim(cp.email), ''), '') as email,
            coalesce(nullif(btrim(lp.name), ''), nullif(btrim(cp.display_name), ''), '') as name,
            c.status as contract_status, c.signed_at, c.portal_token as contract_token,
            n.sent_at, n.deadline${money ? ", m.paid, m.card_state" : ""}
       from events e
       left join lead_profiles lp on lp.id = e.lead_id
       left join client_profiles cp on cp.id = e.client_id
       left join lateral (
         select status, signed_at, portal_token from contracts where event_id = e.id order by id desc limit 1
       ) c on true
       left join booking_hold_notices n on n.event_id = e.id and n.kind = 'deadline'
       ${money}
      where e.archived_at is null
        and e.status in ('hold', 'confirmed')
        and (
          (e.starts_at is not null
            and (e.starts_at at time zone 'America/Los_Angeles')::date <= $1::date
            and (coalesce(e.ends_at, e.starts_at) at time zone 'America/Los_Angeles')::date >= $1::date)
          or e.extra_dates <> '[]'::jsonb
        )
      order by e.id`,
    [date],
  );
  return lineFor(rows, date);
}

/** Where one event stands: whether the day is booked, and which parties are ahead of it. */
export function standing(line, eventId, leadId = null) {
  const own = line.parties.findIndex((party) => party.eventIds.includes(String(eventId)));
  const booked = line.bookedBy;
  const ahead = own < 0 ? line.parties : line.parties.slice(0, own);
  const waiting = ahead.filter((party) => !leadId || party.leadId !== String(leadId));
  const known = waiting.length > 0 && waiting.every((party) => party.signed || party.deadline);
  const last = Math.max(0, ...waiting.map((party) => party.deadline?.getTime() || 0));
  return {
    taken: Boolean(booked && booked.eventId !== String(eventId)),
    ahead: waiting,
    deadline: known && last ? new Date(last).toISOString() : "",
  };
}

/** A signature behind someone else counts once the money is in or reserved, when card holds are on. */
export function committed(party) {
  if (!party.signed) return false;
  return !cardHolds() || party.signed.paid || ["reserved", "capture", "captured"].includes(party.signed.card);
}

/** Whether the site may email this party and end their hold by itself. Otherwise bookings does it. */
export function canRunClock(party, live = holdRulesLive()) {
  return Boolean(party.email && party.onlyThisDay && (live || party.bookNow));
}

export function expired(party, now = Date.now()) {
  return Boolean(party.deadline && party.deadline.getTime() <= now);
}

/** Saves the notice once and returns its private token. */
async function noticeToken(client, eventId, kind) {
  await client.query(
    `insert into booking_hold_notices (event_id, kind, token) values ($1, $2, $3) on conflict (event_id, kind) do nothing`,
    [eventId, kind, randomBytes(18).toString("hex")],
  );
  const { rows } = await client.query(`select token from booking_hold_notices where event_id = $1 and kind = $2`, [eventId, kind]);
  return rows[0].token;
}

/** Sends a notice once. A failed send is released so the next run tries again. */
export async function notifyOnce(eventId, kind, email, send) {
  const pool = getPool();
  const token = await noticeToken(pool, eventId, kind);
  const claimed = await pool.query(
    `update booking_hold_notices
        set sent_at = now(), sent_to = $3,
            deadline = case when kind = 'deadline' then now() + interval '24 hours' end
      where event_id = $1 and kind = $2 and sent_at is null
      returning deadline`,
    [eventId, kind, email],
  );
  if (!claimed.rows[0]) return true;
  const deadline = claimed.rows[0].deadline ? new Date(claimed.rows[0].deadline).toISOString() : "";
  if (await send({ token, deadline })) return true;
  await pool.query(
    `update booking_hold_notices set sent_at = null, deadline = null, sent_to = '' where event_id = $1 and kind = $2`,
    [eventId, kind],
  );
  return false;
}

/** Ends holds whose 24 hours are up and books the date for whoever is first in line and signed. */
async function settle(date) {
  const client = await getPool().connect();
  const ended = [];
  let winner = null;
  let lost = [];
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [LOCK_KEY]);
    const line = await loadLine(client, date);
    const queue = [...line.parties];
    while (!line.bookedBy && queue.length && !winner) {
      const first = queue[0];
      const challenged = queue.slice(1).some(committed);
      if (first.signed && !(cardHolds() && challenged && !committed(first))) {
        if (!first.signed.bookNow) break;
        const { rows } = await client.query(`select booking_confirm_hold($1) as ok`, [first.signed.eventId]);
        if (!rows[0].ok) break;
        winner = queue.shift();
      } else {
        if (!challenged || !expired(first) || !canRunClock(first)) break;
        for (const id of first.eventIds) {
          const release = first.signed?.eventId === id ? "booking_release_unpaid_hold" : "booking_release_hold";
          const { rows } = await client.query(`select ${release}($1) as ok`, [id]);
          if (!rows[0].ok) throw new Error(`Hold ${id} could not be ended.`);
        }
        ended.push(queue.shift());
      }
    }
    if (line.bookedBy || winner) {
      const ownerLead = winner?.leadId || line.bookedBy?.leadId;
      lost = queue.filter((party) => party.signed?.bookNow && party.leadId !== ownerLead);
      for (const party of [winner, ...queue].filter((item) => item && item.leadId === ownerLead)) {
        for (const id of party.eventIds.filter((eventId) => eventId !== party.signed?.eventId)) {
          await client.query(`select booking_release_hold($1)`, [id]);
        }
      }
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  return { ended, winner, lost };
}

/**
 * Moves a date along: settles what is due, then starts the 24 hours for anyone ahead of a signed party.
 * Safe to call at any time. Returns the parties still ahead, for the bookings email.
 */
export async function advanceDate(date, host) {
  // A show has the building, so no hold on this date can win it. Bookings sorts these out by hand.
  if (await publicShowOn(date)) return [];
  const { ended, winner, lost } = await settle(date);
  if (cardHolds()) {
    if (winner) await decideCard(winner.signed.eventId, "capture");
    for (const party of [...lost, ...ended].filter((item) => item.signed)) await decideCard(party.signed.eventId, "release");
    await settleCards(async (row) => {
      await notifyOnce(row.eventId, "paid", "bookings", () => sendCardFailed({ eventId: row.eventId, date }));
    });
  }
  for (const party of ended) {
    await notifyOnce(party.eventId, "ended", party.email, () => sendHoldEnded({ ...party, date }));
  }
  if (winner) {
    await notifyOnce(winner.signed.eventId, "won", winner.email, () => (
      sendDateWon({ ...winner, date, afterHold: ended.length > 0, charged: winner.signed.card === "reserved", paid: Boolean(winner.signed.paid), url: contractUrl(host, winner.signed.contractToken) })
    ));
  }
  for (const party of lost) {
    await notifyOnce(party.signed.eventId, "lost", party.email, () => sendDateLost({ ...party, date }));
  }

  const { bookedBy, parties } = await loadLine(getPool(), date);
  const signedAt = parties.findIndex((party) => party.signed?.bookNow && committed(party));
  if (bookedBy || signedAt < 1) return [];
  const ahead = [];
  for (const party of parties.slice(0, signedAt)) {
    const automatic = canRunClock(party);
    const sent = automatic && (Boolean(party.deadline) || await notifyOnce(party.eventId, "deadline", party.email, ({ token, deadline }) => (
      sendHoldDeadline({ ...party, date, deadline, url: party.contractToken ? contractUrl(host, party.contractToken) : siteUrl(host, `hold=${token}`) })
    )));
    ahead.push({ name: party.name, email: party.email, sent, live: holdRulesLive() || party.bookNow });
  }
  return ahead;
}

/** The rules email a party gets when their hold is made. */
export function sendRules(party, date, host, { ahead = false } = {}) {
  return notifyOnce(party.eventId, "rules", party.email, ({ token }) => sendHoldRules({
    ...party, date, ahead,
    url: party.contractToken ? contractUrl(host, party.contractToken) : siteUrl(host, `hold=${token}`),
  }));
}

/** Emails a client the private link to the hold they already have. */
export async function sendOwnHoldLink(party, date, host) {
  const token = await noticeToken(getPool(), party.eventId, "rules");
  return sendHoldRules({ ...party, date, url: siteUrl(host, `hold=${token}`) });
}

/** The hold behind a private link. */
export async function holdByToken(client, token) {
  if (!/^[a-f0-9]{32,64}$/i.test(String(token || ""))) return null;
  const { rows } = await client.query(
    `select e.id::text as event_id, e.lead_id::text as lead_id, e.status, lp.name, lp.email,
            to_char(e.starts_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD') as date
       from booking_hold_notices n
       join events e on e.id = n.event_id and e.archived_at is null
       left join lead_profiles lp on lp.id = e.lead_id
      where n.token = $1 and n.kind in ('rules', 'deadline')`,
    [token],
  );
  return rows[0] || null;
}

/** Thanks the client once their deposit is in, with the link to fill in the rest. */
export async function sendPaidOnce({ eventId, email, name, date, contractToken }, host) {
  return email ? notifyOnce(eventId, "paid", email, () => sendPaid({ email, name, date, url: contractUrl(host, contractToken) })) : false;
}

/** The scheduled run on the live site. */
export async function runHoldRules(host) {
  if (!holdRulesLive()) return { live: false };
  const pool = getPool();

  const waiting = await pool.query(
    `select distinct to_char(e.starts_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD') as date
       from events e join contracts c on c.event_id = e.id and c.status = 'signed'
      where e.status = 'hold' and e.archived_at is null and e.starts_at > now()
        and e.staff_note like 'Book Now hold.%'`,
  );
  for (const { date } of waiting.rows) {
    await advanceDate(date, host).catch((error) => console.error(`Hold rules failed for ${date}:`, error.message));
  }

  const paid = await pool.query(
    `select e.id::text as "eventId", c.portal_token as "contractToken", lp.email, lp.name,
            to_char(e.starts_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD') as date
       from events e
       join contracts c on c.event_id = e.id
       join invoices i on i.proposal_id = c.estimate_id and i.kind = 'deposit' and i.status = 'paid'
       join lead_profiles lp on lp.id = e.lead_id
       left join booking_hold_notices n on n.event_id = e.id and n.kind = 'paid'
      where e.archived_at is null and e.staff_note like 'Book Now hold.%' and e.starts_at > now() and n.sent_at is null`,
  );
  for (const booking of paid.rows) await sendPaidOnce(booking, host);

  // Holds that were already on the calendar when the rules went live are not emailed all at once.
  const baseline = await pool.query(`select event_id from booking_hold_notices where kind = 'baseline' limit 1`);
  if (!baseline.rows[0]) {
    await pool.query(
      `insert into booking_hold_notices (event_id, kind, token)
       select max(id), 'baseline', $1 from events having max(id) is not null`,
      [randomBytes(18).toString("hex")],
    );
    return { live: true, dates: waiting.rows.length, rules: 0 };
  }
  const fresh = await pool.query(
    `select e.id::text as "eventId", lp.email, lp.name,
            to_char(e.starts_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD') as date,
            coalesce(c.portal_token, '') as "contractToken"
       from events e
       join lead_profiles lp on lp.id = e.lead_id and lp.archived_at is null and not lp.opt_out
       left join contracts c on c.event_id = e.id and c.status <> 'signed'
       left join booking_hold_notices n on n.event_id = e.id and n.kind = 'rules'
      where e.id > $1 and e.status = 'hold' and e.archived_at is null and e.starts_at > now()
        and e.tripleseat_event_id is null and not e.contract_signed
        and btrim(coalesce(lp.email, '')) <> '' and n.sent_at is null
      order by e.id limit ${RULES_PER_RUN}`,
    [baseline.rows[0].event_id],
  );
  for (const party of fresh.rows) await sendRules(party, party.date, host);
  return { live: true, dates: waiting.rows.length, rules: fresh.rows.length };
}

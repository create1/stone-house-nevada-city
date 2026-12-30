/**
 * Saved proposals, hold requests, and checkout requests.
 * Emails the client and bookings via Resend. None of these reserve the date.
 * A hold is confirmed on a call after the draft is sent.
 */

import { Resend } from 'resend';
import { availabilityApiAllowed } from '../../booking/availability.mjs';
import { escapeHtml, senderAddress } from '../../booking/contract-mail.mjs';
import { pricedPerGuest, saveBookNowProposal } from '../../booking/contract-db.mjs';
import { siteUrl } from '../../booking/hold-line.mjs';
import { CALL_URL } from '../booking-links.js';
import { bookNowNote, recordLead } from '../../booking/lead-record.mjs';
import { buildEstimate, CHANGE_RULES, formatUSD, HOURLY_NOT_INCLUDED, isSaturday, PRICING_PAGE, smallPackageProblem } from '../../package-builder/src/js/pricing-page-data.js';
import { pacificToday } from '../../booking/availability.mjs';
import { proposalHash } from '../../package-builder/src/js/proposal-link.js';

function formatEventDate(value) {
  const iso = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return 'Not selected';
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
  });
}

function money(amount) {
  return formatUSD(amount);
}

function row(label, value, sub) {
  return `<tr>
    <td style="padding:7px 12px 7px 0;color:#444;vertical-align:top;line-height:1.5;">
      ${label}${sub ? `<br><span style="font-size:0.78rem;color:#999;">${sub}</span>` : ''}
    </td>
    <td style="padding:7px 0;text-align:right;font-weight:600;color:#222;vertical-align:top;white-space:nowrap;">${value || ''}</td>
  </tr>`;
}

export function buildRequestEmail({ cart, contact, quoteNumber, kind, link }) {
  const quote = buildEstimate(cart);
  const eventDate = formatEventDate(cart?.venue?.date);
  const checkout = kind === 'checkout';
  const hold = kind === 'hold';
  const rows = [
    row('Name', escapeHtml(contact.name)),
    row('Email', escapeHtml(contact.email)),
    contact.phone ? row('Phone', escapeHtml(contact.phone)) : '',
    row('Event date', eventDate),
    row('Rental time', quote.hours.label),
    row('Guest count', quote.hourly || pricedPerGuest(quote) ? `${quote.guestCount} guests` : 'To be confirmed after booking'),
    isSaturday(cart?.venue?.date) ? row('Saturday minimum', `${PRICING_PAGE.venue.saturdayMinimumGuests} guests`) : '',
    ...quote.lines.map((line) => row(
      line.name,
      money(line.total),
      line.unit ? `${line.quantity} × ${money(line.unitPrice)} per ${line.unit}`
        : line.quantity > 1 ? `${line.quantity} guests at ${money(line.unitPrice)} per guest` : '',
    )),
    quote.catering.name ? '' : row('Catering', 'None selected'),
    quote.catering.menu === 'outside'
      ? row('Outside catering terms', '', 'No use of our kitchen, plates, flatware, or napkins.')
      : '',
    quote.serviceFee ? row('22% service fee', money(quote.serviceFee), 'Food and beverage. Not a tip.') : '',
    quote.salesTax ? row('Sales tax 8.875%', money(quote.salesTax), quote.taxableVenue
      ? `Food, beverage, the service fee, and half the venue rental (${money(quote.taxableVenue)}), because food or beverage is served there.`
      : 'Food, beverage, and the service fee.') : '',
    quote.hourly ? row('Not included', '', HOURLY_NOT_INCLUDED) : '',
    row('Estimated total', money(quote.totals.grandTotal)),
    checkout ? row('Deposit', money(quote.deposit), '50% of the quote before sales tax. The date is secured when the deposit is paid.') : '',
  ].join('');

  const title = `${checkout ? 'Checkout request' : hold ? 'Hold request' : 'Saved proposal'} — ${escapeHtml(contact.name)}`;
  const intro = checkout
    ? 'This checkout request does not reserve the date. Card payment is not connected yet. A 50% deposit secures the date once it is paid.'
    : hold
      ? 'This date is not held yet. A hold is confirmed on a call, after this draft is sent.'
      : 'Saving a proposal does not reserve the date.';
  const greeting = hold && link
    ? `<p>Hi ${escapeHtml(contact.name)},</p><p><br></p>`
    : '';

  return `<!DOCTYPE html>
<html><body style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;padding:20px;color:#333;background:#f5f5f5;">
  <div style="background:#1a1714;padding:28px;border-radius:8px 8px 0 0;text-align:center;">
    <h1 style="color:#faf7f2;margin:0 0 8px;font-size:1.4rem;">${title}</h1>
    <p style="color:#c9a86a;margin:0;">${quoteNumber} · ${eventDate}</p>
  </div>
  <div style="background:#fff;border:1px solid #ddd;border-top:none;padding:28px;border-radius:0 0 8px 8px;">
    ${greeting}<p>${intro}</p>
    ${link && !hold ? `<p><strong>To hold and finalize your date, schedule a call with our team.</strong></p>
    <p><a href="${CALL_URL}" style="display:inline-block;background:#8a6a2c;color:#fff;padding:12px 20px;text-decoration:none">Schedule a call</a></p>
    <p><a href="${escapeHtml(link)}" style="color:#8a6a2c">Open your proposal</a></p>
    <p>This link is private to you, so please don’t forward it.</p>` : ''}
    ${hold && link ? `<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#8a6a2c;color:#fff;padding:12px 20px;text-decoration:none">Open your proposal</a></p>
    <p>This link is private to you, so please don’t forward it.</p>
    <p><strong>You have to confirm the hold with a call.</strong> Schedule a call with our team. The date is not held until we confirm it.</p>
    <p><a href="${CALL_URL}" style="display:inline-block;background:#1a1714;color:#fff;padding:12px 20px;text-decoration:none">Schedule a Call</a></p>` : ''}
    <table width="100%" cellpadding="0" cellspacing="0">${rows}</table>
    <h2 style="font-size:1.05rem;margin:28px 0 8px;">What you can change after you book</h2>
    <ul style="padding-left:18px;line-height:1.55;">${CHANGE_RULES.map(([title, rule]) => `<li style="margin-bottom:6px;"><strong>${title}:</strong> ${rule}</li>`).join('')}</ul>
    <p style="color:#888;font-size:0.78rem;margin-top:24px;">Stone House · 107 Sacramento Street, Nevada City, CA 95959<br>bookings@stonehouse.io</p>
  </div>
</body></html>`;
}

export async function handleWeddingRequest(req, res, kind) {
  const host = req.headers.host || '';
  if (!availabilityApiAllowed(host)) {
    return res.status(404).json({ error: 'Not found.' });
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { cart, contact, intent } = req.body || {};
    const emailKind = kind === 'quote' && intent === 'hold' ? 'hold' : kind;
    if (!cart?.venue?.date || !contact?.name || !contact?.email) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(contact.email)) {
      return res.status(400).json({ error: 'Invalid email format' });
    }
    if (emailKind === 'hold' && String(contact.phone || '').replace(/\D/g, '').length < 10) {
      return res.status(400).json({ error: 'Enter a phone number.' });
    }
    const quote = buildEstimate(cart);
    if (!quote) return res.status(400).json({ error: 'Choose a date first.' });
    const packageProblem = smallPackageProblem(cart, pacificToday());
    if (packageProblem) return res.status(400).json({ error: packageProblem });
    if (pricedPerGuest(quote) && quote.guestCount > quote.maximumGuests) {
      return res.status(400).json({ error: `Seated meals are limited to ${quote.maximumGuests} guests.` });
    }

    const title = kind === 'checkout'
      ? 'checkout requested'
      : emailKind === 'hold'
        ? 'hold requested (awaiting call)'
        : 'proposal saved (date not reserved)';
    const proposal = kind === 'checkout' ? '' : siteUrl(host, proposalHash({ cart, contact }));
    let eventId = null;
    if (kind !== 'checkout') {
      try {
        ({ eventId } = await saveBookNowProposal({ cart, contact }));
      } catch (error) {
        console.error('Saved proposal was not added to a project:', error.message);
      }
    }
    await recordLead({ eventId, ...bookNowNote(title, { cart, contact, link: proposal }) });

    if (!process.env.RESEND_API_KEY) {
      console.error('RESEND_API_KEY is not set');
      return res.status(500).json({ error: 'Email service not configured.' });
    }

    const quoteNumber = `${kind === 'checkout' ? 'WC' : emailKind === 'hold' ? 'HR' : 'SP'}-${Date.now().toString(36).toUpperCase()}`;
    const eventDate = formatEventDate(cart.venue.date);
    const resend = new Resend(process.env.RESEND_API_KEY);
    const fromAddress = senderAddress();
    const adminEmails = process.env.ADMIN_EMAILS
      ? process.env.ADMIN_EMAILS.split(',').map((email) => email.trim())
      : ['bookings@stonehouse.io'];
    const html = buildRequestEmail({ cart, contact, quoteNumber, kind: emailKind });
    const subject = kind === 'checkout'
      ? `Checkout request: ${contact.name} — ${money(quote.deposit)} deposit — ${eventDate}`
      : emailKind === 'hold'
        ? `Hold request (awaiting call): ${contact.name} — ${money(quote.totals.grandTotal)} — ${eventDate}`
        : `Proposal saved: ${contact.name} — ${money(quote.totals.grandTotal)} — ${eventDate}`;

    const adminResult = await resend.emails.send({
      from: fromAddress,
      to: adminEmails,
      reply_to: contact.email,
      subject,
      html,
    });
    if (adminResult.error) {
      console.error('Admin email error:', JSON.stringify(adminResult.error));
      return res.status(500).json({ error: `Email failed: ${adminResult.error.message || JSON.stringify(adminResult.error)}` });
    }

    const link = kind === 'checkout' ? '' : siteUrl(host, proposalHash({ cart, contact }));
    const clientResult = await resend.emails.send({
      from: fromAddress,
      to: contact.email,
      reply_to: adminEmails[0],
      subject: kind === 'checkout'
        ? `Your Stone House checkout request ${quoteNumber}`
        : emailKind === 'hold'
          ? `Schedule your call to hold ${eventDate}`
          : `Your saved Stone House proposal for ${eventDate}`,
      html: buildRequestEmail({ cart, contact, quoteNumber, kind: emailKind, link }),
    });
    if (clientResult.error) {
      console.error('Customer email error:', clientResult.error.message);
      return res.status(500).json({ error: 'We could not email your link. Check the address and try again.' });
    }

    return res.status(200).json({
      success: true,
      quoteNumber,
      deposit: quote.deposit,
      reserved: false,
      message: kind === 'checkout'
        ? 'Checkout request received. The date is not reserved until the deposit is paid.'
        : emailKind === 'hold'
          ? `Draft sent. We emailed a copy to ${contact.email}.`
          : `Proposal saved. We emailed a link to ${contact.email}.`,
    });
  } catch (error) {
    console.error('Wedding request error:', error.message, error);
    return res.status(500).json({ error: error.message || 'Failed to send that request. Please contact bookings@stonehouse.io' });
  }
}

export default async function handler(req, res) {
  return handleWeddingRequest(req, res, 'quote');
}

/**
 * Wedding quote and checkout requests.
 * Emails bookings via Resend. Neither request reserves the date.
 */

import { Resend } from 'resend';
import { availabilityApiAllowed } from '../../booking/availability.mjs';
import { buildEstimate, formatUSD } from '../../package-builder/src/js/pricing-page-data.js';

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

export function buildRequestEmail({ cart, contact, quoteNumber, kind }) {
  const quote = buildEstimate(cart);
  const eventDate = formatEventDate(cart?.venue?.date);
  const checkout = kind === 'checkout';
  const cateringNote = quote.catering.menu === 'outside'
    ? 'Weekday outside catering fee. No kitchen use is allowed. Plates and table settings are included only with Stone House catering. Rental options are available.'
    : quote.catering.priceFrom
      ? `${money(quote.catering.priceFrom)} per guest, before tax and the 22% service fee.`
      : 'No Stone House catering selected.';
  const rows = [
    row('Name', contact.name),
    row('Email', contact.email),
    row('Phone', contact.phone),
    contact.message ? row('Message', contact.message) : '',
    row('Event date', eventDate),
    row('Guest count', `${quote.guestCount} guests`),
    row('Venue rental', money(quote.venue.cost), '12-hour full building. Venue rental is not taxed.'),
    quote.penthouse ? row('Penthouse overnight', money(quote.penthouse), '24-hour rental, on top of the venue price.') : '',
    row(quote.catering.name || 'Catering', money(quote.catering.total), cateringNote),
    quote.beverages.name ? row(quote.beverages.name, money(quote.beverages.total), 'Four hours of service.') : '',
    quote.serviceFee ? row('22% service fee', money(quote.serviceFee), 'Food and beverage. Not a tip.') : '',
    quote.salesTax ? row('Sales tax 8.875%', money(quote.salesTax), 'Food, beverage, and the service fee.') : '',
    row('Estimated total', money(quote.totals.grandTotal)),
    checkout ? row('Venue deposit', money(quote.deposit), '50% of the venue hire. The date is secured when the deposit is paid.') : '',
  ].join('');

  const title = checkout ? `Checkout request — ${contact.name}` : `Quote request — ${contact.name}`;
  const intro = checkout
    ? 'This checkout request does not reserve the date. Card payment is not connected yet. A 50% venue deposit secures the date once it is paid.'
    : 'This quote request does not reserve the date.';

  return `<!DOCTYPE html>
<html><body style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;padding:20px;color:#333;background:#f5f5f5;">
  <div style="background:#1a1714;padding:28px;border-radius:8px 8px 0 0;text-align:center;">
    <h1 style="color:#faf7f2;margin:0 0 8px;font-size:1.4rem;">${title}</h1>
    <p style="color:#c9a86a;margin:0;">${quoteNumber} · ${eventDate}</p>
  </div>
  <div style="background:#fff;border:1px solid #ddd;border-top:none;padding:28px;border-radius:0 0 8px 8px;">
    <p>${intro}</p>
    <table width="100%" cellpadding="0" cellspacing="0">${rows}</table>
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
    const { cart, contact } = req.body || {};
    if (!cart?.venue?.date || !contact?.name || !contact?.email || !contact?.phone) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(contact.email)) {
      return res.status(400).json({ error: 'Invalid email format' });
    }
    const quote = buildEstimate(cart);
    if (!quote) return res.status(400).json({ error: 'Choose a date first.' });

    if (!process.env.RESEND_API_KEY) {
      console.error('RESEND_API_KEY is not set');
      return res.status(500).json({ error: 'Email service not configured.' });
    }

    const quoteNumber = `${kind === 'checkout' ? 'WC' : 'WQ'}-${Date.now().toString(36).toUpperCase()}`;
    const eventDate = formatEventDate(cart.venue.date);
    const resend = new Resend(process.env.RESEND_API_KEY);
    const fromAddress = process.env.FROM_EMAIL
      ? `Stone House Events <${process.env.FROM_EMAIL}>`
      : 'Stone House Events <onboarding@resend.dev>';
    const adminEmails = process.env.ADMIN_EMAILS
      ? process.env.ADMIN_EMAILS.split(',').map((email) => email.trim())
      : ['bookings@stonehouse.io'];
    const html = buildRequestEmail({ cart, contact, quoteNumber, kind });
    const subject = kind === 'checkout'
      ? `Checkout request: ${contact.name} — ${money(quote.deposit)} deposit — ${eventDate}`
      : `Quote request: ${contact.name} — ${money(quote.totals.grandTotal)} — ${eventDate}`;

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

    await resend.emails.send({
      from: fromAddress,
      to: contact.email,
      subject: kind === 'checkout'
        ? `Your Stone House checkout request ${quoteNumber}`
        : `Your Stone House quote request ${quoteNumber}`,
      html,
    }).catch((err) => console.error('Customer email error:', err));

    return res.status(200).json({
      success: true,
      quoteNumber,
      deposit: quote.deposit,
      reserved: false,
      message: kind === 'checkout'
        ? 'Checkout request received. The date is not reserved until the deposit is paid.'
        : 'Quote request received. The date is not reserved.',
    });
  } catch (error) {
    console.error('Wedding request error:', error.message, error);
    return res.status(500).json({ error: error.message || 'Failed to send that request. Please contact bookings@stonehouse.io' });
  }
}

export default async function handler(req, res) {
  return handleWeddingRequest(req, res, 'quote');
}

import { Resend } from "resend";
import { newClientLink } from "./pricing-pass.js";
import { EVENTS_PAMPHLET_URL, accessActionsHtml } from "./booking-links.js";
import { pricingKind } from "./pricing-kind.js";

const resend = new Resend(process.env.RESEND_API_KEY);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_LIMIT = 5;
const rateMap = new Map();

const ALLOWED_ORIGINS = [
  "https://stonehouse.io",
  "https://www.stonehouse.io",
  "https://stone-house-nevada-city.vercel.app",
];

function allowedOrigin(req) {
  const origin = req.headers.origin || "";
  if (ALLOWED_ORIGINS.includes(origin)) return origin;
  if (/^https:\/\/stone-house-nevada-city[a-z0-9-]*\.vercel\.app$/.test(origin)) return origin;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return origin;
  return null;
}

function setCors(req, res) {
  const origin = allowedOrigin(req);
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function isRateLimited(ip) {
  const now = Date.now();
  const entry = rateMap.get(ip);
  if (!entry || now - entry.windowStart > RATE_WINDOW_MS) {
    rateMap.set(ip, { windowStart: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_LIMIT;
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

function pricingFor(formType, eventType) {
  const kind = pricingKind(formType, eventType);
  if (kind === "event") {
    return { url: EVENTS_PAMPHLET_URL, label: "Open event pricing", subject: "Your Stone House event pricing" };
  }
  if (kind === "wedding") {
    const url = newClientLink("https://www.stonehouse.io");
    if (!url) return null;
    return { url, label: "Open wedding pricing", subject: "Your Stone House wedding pricing" };
  }
  return null;
}

export default async function handler(req, res) {
  setCors(req, res);
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket?.remoteAddress || "unknown";
  if (isRateLimited(ip)) return res.status(429).json({ error: "Too many requests. Please try again later." });

  const body = req.body || {};
  if (body.website) return res.status(200).json({ ok: true });

  const email = String(body.email || "").trim().slice(0, 254);
  const firstName = escapeHtml(String(body.first_name || "").trim().slice(0, 80) || "there");
  const formType = String(body.form_type || "").trim();
  const eventType = String(body.event_type || body.eventType || "").trim();
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Valid email required" });

  const pricing = pricingFor(formType, eventType);
  if (!pricing) return res.status(400).json({ error: "Unknown form" });

  let emailed = false;
  if (process.env.RESEND_API_KEY) {
    try {
      const sent = await resend.emails.send({
        from: process.env.RESEND_FROM_EMAIL || "Stone House <admin@stonehouse.io>",
        to: email,
        subject: pricing.subject,
        html: `<div style="font-family:Georgia,'Times New Roman',serif;max-width:600px;margin:0 auto;color:#1a1714;background:#faf7f2;padding:0;">
          <div style="background:#1a1714;padding:28px 32px;text-align:center;">
            <p style="margin:0;font-size:11px;letter-spacing:0.28em;text-transform:uppercase;color:#c9a86a;">Stone House</p>
            <p style="margin:8px 0 0;font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:rgba(245,240,232,0.65);">Nevada City · Est. 1857</p>
          </div>
          <div style="padding:36px 32px 28px;">
            <p style="font-size:16px;line-height:1.6;color:#1a1714;margin:0 0 16px;">Hi ${firstName.slice(0, 60)},</p>
            <p style="font-size:16px;line-height:1.6;color:#5a5347;">Your pricing page is ready. Open it with the button below. The same note has a time to schedule a call or book a tour.</p>
            ${accessActionsHtml(pricing.url, pricing.label)}
            <p style="margin-top:28px;font-size:15px;line-height:1.6;color:#1a1714;">Warm regards,<br><strong>The Stone House Team</strong><br>107 Sacramento Street, Nevada City<br><a href="tel:+15302655050" style="color:#9a7d42;text-decoration:none;">(530) 265-5050</a></p>
          </div>
        </div>`,
      });
      if (sent?.error) throw new Error(sent.error.message || "Pricing email was not accepted");
      emailed = true;
    } catch (err) {
      console.error("Pricing email failed:", err.message);
    }
  }

  return res.status(200).json({ ok: true, url: pricing.url, emailed });
}

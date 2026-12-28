import assert from "node:assert/strict";
import test from "node:test";
import { buildCrmIntake, crmFormKey, fromFacebookLead } from "../api/crm-lead.js";

test("wedding pamphlet maps to the TripleSeat wedding pamphlet form", () => {
  assert.equal(crmFormKey({ formType: "pamphlet_wedding", eventType: "", facebook: false }), "weddingPamphlet");
});

test("a facebook page maps to the facebook wedding form", () => {
  const facebook = fromFacebookLead({
    pageUrl: "https://stonehouse.io/facebook-events",
    fbc: "",
    source: "Private Events Pamphlet FB",
  });
  assert.equal(facebook, true);
  assert.equal(crmFormKey({ formType: "pamphlet_other", eventType: "", facebook }), "facebookWedding");
});

test("contact and date-check forms keep their own TripleSeat forms", () => {
  assert.equal(crmFormKey({ formType: "contact", eventType: "", facebook: false }), "general");
  assert.equal(crmFormKey({ formType: "inquiry", eventType: "", facebook: false }), "weddingInquiry");
  assert.equal(crmFormKey({ formType: "inquiry", eventType: "Corporate", facebook: false }), "event");
});

test("the CRM body is marked as a direct website form", () => {
  const body = buildCrmIntake({
    directCrm: true,
    form_type: "pamphlet_wedding",
    name: "Ada Lovelace",
    first_name: "Ada",
    last_name: "Lovelace",
    email: "ada@example.com",
    phone: "5305550100",
    source: "Wedding Pamphlet",
    preferredDate: "2026-06-01",
    guestCount: "80",
    page_url: "https://stonehouse.io/wedding-pricing",
    pamphlet_url: "https://stonehouse.io/wedding-pamphlet",
    call_url: "https://stonehouse.io/call",
    tour_url: "https://stonehouse.io/tour",
  });
  assert.equal(body.attributionSource, "website-form");
  assert.equal(body.form, "weddingPamphlet");
  assert.equal(body.source, "Website");
  assert.equal(body.eventDate, "2026-06-01");
  assert.match(body.notes, /Wedding pricing pamphlet form/);
  assert.match(body.notes, /Pamphlet: https:\/\/stonehouse.io\/wedding-pamphlet/);
  assert.equal(body.attributionId, "weddingPamphlet:ada@example.com:2026-06-01");
});

test("an ad click stays on the lead so the tour can be tied to that ad", () => {
  const body = buildCrmIntake({
    form_type: "pamphlet_wedding",
    name: "Ada Lovelace",
    email: "ada@example.com",
    phone: "5305550100",
    source: "Wedding Pamphlet",
    page_url: "https://stonehouse.io/facebook-wedding?utm_source=fb_ad&utm_medium=open&utm_campaign=wedding&utm_content=12-17-26+%2F+OPEN+%2F+Reno+%2B+Tahoe&campaign_id=123&fbclid=abc123&p=secret-token",
  });
  assert.equal(body.source, "Facebook Ads");
  assert.match(body.notes, /Page: https:\/\/stonehouse\.io\/facebook-wedding\?/);
  assert.match(body.notes, /utm_content=12-17-26/);
  assert.match(body.notes, /fbclid=abc123/);
  assert.doesNotMatch(body.notes, /secret-token/);
  assert.doesNotMatch(body.notes, /[?&]p=/);
});

test("an Instagram link-in-bio click is Instagram, not Facebook Ads", () => {
  const body = buildCrmIntake({
    form_type: "pamphlet_wedding",
    name: "Ada Lovelace",
    email: "ada@example.com",
    source: "Wedding Pamphlet",
    page_url: "https://www.stonehouse.io/wedding-pricing?utm_source=ig&utm_medium=social&utm_content=link_in_bio&fbclid=abc123",
    fbc: "fb.1.1766000000000.abc123",
  });
  assert.equal(body.source, "Instagram");
  assert.match(body.notes, /utm_source=ig/);
});

test("a ManyChat Instagram DM link is Instagram", () => {
  const body = buildCrmIntake({
    form_type: "pamphlet_wedding",
    email: "ada@example.com",
    page_url: "https://www.stonehouse.io/wedding-pricing?utm_source=instagram&utm_medium=messenger&utm_campaign=manychat_wedding",
  });
  assert.equal(body.source, "Instagram");
});

test("a paid ad tagged fb_ad is Facebook Ads on any landing page", () => {
  const body = buildCrmIntake({
    form_type: "pamphlet_wedding",
    email: "ada@example.com",
    source: "Wedding Pamphlet",
    page_url: "https://www.stonehouse.io/wedding-pricing?utm_source=fb_ad&fbclid=abc123",
  });
  assert.equal(body.source, "Facebook Ads");
});

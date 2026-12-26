(function () {
  'use strict';

  // "tour" or "call", from <body data-booking>. Each matches the Cal.com event of the same name.
  var KIND = document.body.getAttribute('data-booking');
  var CAL_LINK = 'team/stonehouse/' + KIND;
  // lead-forms.js writes this after a lead is saved.
  var PREFILL_KEY = 'sh_tour_prefill';
  var PREFILL_MAX_AGE_MS = 24 * 60 * 60 * 1000;
  var GA_ID = 'G-6H210CVEHL';

  function savedVisitor() {
    try {
      var data = JSON.parse(localStorage.getItem(PREFILL_KEY) || 'null');
      if (data && Date.now() - data.at < PREFILL_MAX_AGE_MS) return data;
      localStorage.removeItem(PREFILL_KEY);
    } catch (e) {}
    return null;
  }

  function e164(phone) {
    var digits = String(phone || '').replace(/\D/g, '');
    if (String(phone).trim().charAt(0) === '+') return '+' + digits;
    if (digits.length === 10) return '+1' + digits;
    if (digits.length === 11 && digits.charAt(0) === '1') return '+' + digits;
    return '';
  }

  // The keys are the question identifiers on the Cal.com events.
  function calConfig() {
    // Times are always shown in the venue's zone.
    var config = { layout: 'month_view', theme: 'light', 'cal.tz': 'America/Los_Angeles' };
    var v = savedVisitor();
    if (!v) return config;
    var fields = {
      name: v.name,
      email: v.email,
      attendeePhoneNumber: e164(v.phone),
      'Event-date': v.event_date,
      'Event-type': v.event_type,
      'Estimated-guest-count': v.guest_count,
      'Rough-budget-for-venue-and-catering--a-range-is-fine': v.budget
    };
    Object.keys(fields).forEach(function (key) {
      if (fields[key]) config[key] = String(fields[key]);
    });
    // The call event collects the number to ring as its location.
    if (KIND === 'call' && e164(v.phone)) config.location = JSON.stringify({ value: 'phone', optionValue: e164(v.phone) });
    return config;
  }

  // Tag Manager's Google tag only reads commands in gtag's argument form. Nothing typed is sent.
  function track(name) {
    var host = location.hostname;
    if (host !== 'stonehouse.io' && host !== 'www.stonehouse.io') return;
    window.dataLayer = window.dataLayer || [];
    (function gtag() { window.dataLayer.push(arguments); })('event', name, {
      page_location: location.origin + location.pathname,
      send_to: GA_ID
    });
  }

  /* Cal.com's embed loader, from their inline embed snippet. */
  (function (C, A, L) { var p = function (a, ar) { a.q.push(ar); }; var d = C.document; C.Cal = C.Cal || function () { var cal = C.Cal; var ar = arguments; if (!cal.loaded) { cal.ns = {}; cal.q = cal.q || []; d.head.appendChild(d.createElement('script')).src = A; cal.loaded = true; } if (ar[0] === L) { var api = function () { p(api, arguments); }; var namespace = ar[1]; api.q = api.q || []; if (typeof namespace === 'string') { cal.ns[namespace] = cal.ns[namespace] || api; p(cal.ns[namespace], ar); p(cal, ['initNamespace', namespace]); } else p(cal, ar); return; } p(cal, ar); }; })(window, 'https://app.cal.com/embed/embed.js', 'init');

  window.Cal('init', KIND, { origin: 'https://app.cal.com' });
  window.Cal.ns[KIND]('inline', { elementOrSelector: '#booking-calendar', calLink: CAL_LINK, config: calConfig() });
  window.Cal.ns[KIND]('ui', { theme: 'light', layout: 'month_view', hideEventTypeDetails: true, cssVarsPerTheme: { light: { 'cal-brand': '#7d6433' } } });
  window.Cal.ns[KIND]('on', { action: 'bookingSuccessfulV2', callback: function () { track(KIND + '_booked'); } });

  track(KIND + '_page_view');
})();

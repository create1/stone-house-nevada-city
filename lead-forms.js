/* Website lead forms.
   Every submit is posted to the Command Center CRM (/api/lead forwards it).
   The CRM saves the lead and pushes it to TripleSeat.
   The site also keeps its own copy. If the CRM is down, that copy still counts
   and the visitor is not blocked. */
(function () {
  'use strict';

  var TIMEOUT_MS = 10000;
  var LEAD_TIMEOUT_MS = 20000;
  var ERROR_MSG = 'Something went wrong — please email bookings@stonehouse.io or call 530-265-5050.';
  var DEFAULT_THANKS = 'Thank you! Check your email — we’ve just sent you a reply.';
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  // Same booking pages as api/booking-links.js. Keep the two files in sync.
  var TOUR_URL = 'https://www.stonehouse.io/tour';
  // On-page buttons stay on the current host so previews open their own tour page.
  var TOUR_PATH = '/tour';
  var TOUR_PREFILL_KEY = 'sh_tour_prefill';
  var CALL_URL = 'https://calendar.google.com/calendar/appointments/schedules/AcZssZ1K2koMgdAlGvNUPMGVEuxD6PS-a9wBPd7lmfz5pkyDuP-VUDh-hlI39Y0gHko0G_-HgJO0udsL';
  // The web pamphlet (api/wedding-pamphlet.js) only opens once this cookie is set; it must
  // match COOKIE_MAX_AGE there. Other events use the private-events pamphlet link.
  var PAMPHLET_URL = '/wedding-pamphlet';
  var EVENTS_PAMPHLET_URL = 'https://services.msgsndr.com/urls/l/NltM0ui95a';
  var PAMPHLET_COOKIE = 'sh_pamphlet_wedding';
  var PAMPHLET_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

  var AD_CLICK_KEY = 'sh_ad_click';
  var AD_CLICK_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id', 'campaign_id', 'fbclid'];
  var AD_CLICK_MAX_AGE = 30 * 24 * 60 * 60 * 1000;

  function adClickFromSearch(search) {
    var params;
    try { params = new URLSearchParams(search || ''); }
    catch (e) { return ''; }
    var kept = new URLSearchParams();
    AD_CLICK_KEYS.forEach(function (key) {
      var value = params.get(key);
      if (value) kept.set(key, value);
    });
    return kept.toString();
  }

  function rememberAdClick() {
    var packed = adClickFromSearch(window.location.search);
    if (!packed) return;
    try { localStorage.setItem(AD_CLICK_KEY, JSON.stringify({ q: packed, at: Date.now() })); }
    catch (e) {}
  }

  function savedAdClick() {
    try {
      var raw = localStorage.getItem(AD_CLICK_KEY);
      if (!raw) return '';
      var saved = JSON.parse(raw);
      if (!saved || !saved.q || !saved.at || Date.now() - saved.at > AD_CLICK_MAX_AGE) return '';
      return String(saved.q);
    } catch (e) { return ''; }
  }

  function pageUrlWithAdClick() {
    rememberAdClick();
    var href = window.location.href;
    try {
      var url = new URL(href);
      if (url.searchParams.get('utm_content')) return href;
      var saved = savedAdClick();
      if (!saved) return href;
      var extra = new URLSearchParams(saved);
      extra.forEach(function (value, key) {
        if (!url.searchParams.get(key)) url.searchParams.set(key, value);
      });
      return url.toString();
    } catch (e) {
      return href;
    }
  }

  rememberAdClick();

  var forms = document.querySelectorAll('form[data-lead-form]');
  if (!forms.length) return;

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  var now = new Date();
  var today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());

  function control(form, name) {
    var el = form.elements.namedItem(name);
    return el && typeof el.value === 'string' ? el : null;
  }

  function value(form, name) {
    var el = control(form, name);
    return el ? el.value.trim() : '';
  }

  function digitCount(s) { return s.replace(/\D/g, '').length; }

  function setStatus(form, kind, msg) {
    var el = form.querySelector('[data-lead-status]');
    if (!el) return;
    el.textContent = msg || '';
    el.classList.remove('is-error', 'is-success');
    if (kind) el.classList.add(kind === 'error' ? 'is-error' : 'is-success');
  }

  function problemFor(el) {
    var v = el.value.trim();
    var bad = el.validity && el.validity.badInput;
    if (el.type === 'tel' && (bad || !v || digitCount(v) < 10 || digitCount(v) > 15)) return 'Please enter a valid phone number.';
    if (el.required && !v && !bad) return 'Please fill in the required fields.';
    if (el.type === 'email' && v && !EMAIL_RE.test(v)) return 'Please enter a valid email address.';
    if (el.type === 'date' && (bad || (v && v < today))) return 'Please choose a valid upcoming date.';
    if (el.type === 'number' && (bad || (v && !(parseInt(v, 10) >= 1)))) return 'Please enter the number of guests.';
    return '';
  }

  function validate(form) {
    var problems = [];
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name || el.name === 'website' || typeof el.value !== 'string') return;
      el.classList.remove('is-invalid');
      var msg = problemFor(el);
      if (msg) {
        el.classList.add('is-invalid');
        problems.push({ el: el, msg: msg });
      }
    });
    var backup = control(form, 'backup_date');
    if (backup && backup.value && backup.value === value(form, 'event_date')) {
      backup.classList.add('is-invalid');
      problems.push({ el: backup, msg: 'Choose a different backup date from your preferred date.' });
    }
    return problems;
  }

  function buildPayload(form) {
    var first = value(form, 'first_name');
    var last = value(form, 'last_name');
    var fullName = value(form, 'full_name');
    if (fullName && !first && !last) {
      var parts = fullName.split(/\s+/);
      first = parts.shift();
      last = parts.join(' ');
    }

    var notes = [];
    if (form.getAttribute('data-lead-note')) notes.push(form.getAttribute('data-lead-note'));
    if (value(form, 'backup_date')) notes.push('Backup date: ' + value(form, 'backup_date'));
    var message = value(form, 'message');
    if (notes.length) message = notes.join('. ') + (message ? '\n\n' + message : '');

    var guests = parseInt(value(form, 'guest_count'), 10);

    return {
      form_type: form.getAttribute('data-lead-form'),
      first_name: first,
      last_name: last,
      partner_name: value(form, 'partner_name'),
      email: value(form, 'email'),
      phone: value(form, 'phone'),
      sms_consent: smsConsent(form),
      event_type: value(form, 'event_type'),
      event_date: value(form, 'event_date'),
      guest_count: guests >= 1 ? guests : '',
      budget: value(form, 'budget'),
      wedding_planner: value(form, 'wedding_planner'),
      message: message,
      event_id: newEventId(),
      fbp: cookieValue('_fbp'),
      fbc: fbcValue(),
      page_url: pageUrlWithAdClick(),
      source: form.getAttribute('data-lead-source') || form.getAttribute('data-lead-form') || '',
      tour_url: TOUR_URL,
      call_url: CALL_URL
    };
  }

  function newEventId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  function smsConsent(form) {
    var box = form.querySelector('input[name="sms_consent"]');
    return !!(box && box.checked);
  }

  function cookieValue(name) {
    var parts = ('; ' + document.cookie).split('; ' + name + '=');
    if (parts.length < 2) return '';
    try { return decodeURIComponent(parts.pop().split(';').shift() || ''); }
    catch (e) { return ''; }
  }

  function fbcValue() {
    var existing = cookieValue('_fbc');
    if (existing) return existing;
    var fbclid = '';
    try { fbclid = new URLSearchParams(window.location.search).get('fbclid') || ''; }
    catch (e) { fbclid = ''; }
    if (!fbclid) return '';
    return 'fb.1.' + Date.now() + '.' + fbclid;
  }

  function isPamphletForm(payload) {
    return payload.form_type === 'pamphlet_wedding' || payload.form_type === 'pamphlet_other';
  }

  function mintPricingLink(payload) {
    if (!isPamphletForm(payload)) return Promise.resolve(null);
    return postJson('/api/pricing-link', {
      form_type: payload.form_type,
      email: payload.email,
      first_name: payload.first_name,
      website: payload.website || ''
    }, TIMEOUT_MS).then(function (data) {
      if (data && data.emailed) payload.email_sent = true;
      return data && data.url ? data.url : null;
    }).catch(function () { return null; });
  }

  function postJson(url, body, timeoutMs) {
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer;
    var timeout = new Promise(function (_, reject) {
      timer = setTimeout(function () {
        if (ctrl) ctrl.abort();
        reject(new Error('timeout'));
      }, timeoutMs);
    });
    var request = fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: url.indexOf('http') === 0 ? 'omit' : 'same-origin',
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        if (text) {
          try { data = JSON.parse(text); } catch (e) { data = null; }
        }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return data;
      });
    });
    return Promise.race([request, timeout]).then(
      function (data) { clearTimeout(timer); return data; },
      function (err) { clearTimeout(timer); throw err; }
    );
  }

  function siteLeadBody(payload) {
    var name = [payload.first_name, payload.last_name].filter(Boolean).join(' ').trim();
    var notes = [];
    if (payload.partner_name) notes.push('Partner: ' + payload.partner_name);
    if (payload.budget) notes.push('Budget: ' + payload.budget);
    if (payload.wedding_planner) notes.push('Wedding planner: ' + payload.wedding_planner);
    if (payload.sms_consent) notes.push('SMS consent: yes');
    if (payload.message) notes.push(payload.message);
    return {
      name: name,
      phone: payload.phone,
      email: payload.email,
      source: payload.source || payload.form_type || 'Website',
      preferredDate: payload.event_date || '',
      guestCount: payload.guest_count === '' || payload.guest_count == null ? '' : String(payload.guest_count),
      occasion: payload.event_type || '',
      notes: notes.join('\n').slice(0, 1200),
      first_name: payload.first_name,
      last_name: payload.last_name,
      partner_name: payload.partner_name,
      budget: payload.budget,
      wedding_planner: payload.wedding_planner,
      sms_consent: payload.sms_consent,
      form_type: payload.form_type,
      page_url: payload.page_url,
      fbc: payload.fbc,
      pamphlet_url: payload.pamphlet_url || '',
      call_url: payload.call_url,
      tour_url: payload.tour_url,
      directCrm: true,
      skipAutoReply: !!payload.email_sent
    };
  }

  function savedOnSite(data) {
    if (!data || data.ok !== true || !data.results) return false;
    var notion = String(data.results.notion || '');
    return notion.indexOf('ok') === 0 || data.results.notifyEmail === 'ok' || data.results.crm === 'ok';
  }

  function deliver(payload) {
    return postJson('/api/lead', siteLeadBody(payload), LEAD_TIMEOUT_MS).then(function (data) {
      if (data && data.results && data.results.autoReply === 'ok') payload.email_sent = true;
      if (data && data.downloadUrl && !payload.pamphlet_url) payload.pamphlet_url = data.downloadUrl;
      if (savedOnSite(data)) return;
      throw new Error('lead not saved');
    });
  }

  var LEAD_CONTENT_NAMES = {
    pamphlet_wedding: 'Wedding pricing pamphlet form',
    pamphlet_other: 'Private and corporate events pricing form',
    contact: 'Contact form',
    inquiry: 'Inquiry form'
  };

  function track(form, eventId) {
    if (!eventId || form.getAttribute('data-lead-tracked') === eventId) return;
    form.setAttribute('data-lead-tracked', eventId);
    var formType = form.getAttribute('data-lead-form') || '';
    var contentName = LEAD_CONTENT_NAMES[formType] || form.getAttribute('data-lead-source') || formType;
    try {
      if (typeof window.fbq === 'function') {
        window.fbq('track', 'Lead',
          { content_name: contentName, lead_type: formType },
          { eventID: eventId });
      }
    } catch (e) {}
    try {
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'generate_lead', { event_category: 'Lead', event_label: contentName });
      }
    } catch (e) {}
  }

  function showSuccess(form, btn, payload) {
    form.removeAttribute('data-lead-state');
    form.removeAttribute('aria-busy');
    Array.prototype.forEach.call(form.elements, function (el) { el.disabled = true; });
    if (btn) {
      btn.textContent = form.getAttribute('data-lead-done') || '✓ Sent';
      btn.classList.add('is-success');
    }
    var thanks = form.getAttribute('data-lead-thanks') || DEFAULT_THANKS;
    if (payload && isPamphletForm(payload) && !payload.email_sent) {
      thanks = 'You’re all set. Your pricing page is ready below — we couldn’t email it just now, so use that link.';
    }
    setStatus(form, 'success', thanks);
  }

  function make(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }

  function isWeddingLead(payload) {
    return payload.form_type === 'pamphlet_wedding' || payload.event_type === 'Wedding';
  }

  function popupCopy(payload) {
    var hi = payload.first_name ? 'Hi ' + payload.first_name + ' — ' : 'Hi — ';
    var followUp = 'A member of our team will follow up personally, usually within one business day';
    switch (payload.form_type) {
      case 'contact':
        return { eyebrow: 'Message received', intro: hi + 'we’ve received your message, and a reply is on its way to your inbox. ' + followUp + ', to answer your questions.' };
      case 'pamphlet_wedding':
        return payload.email_sent
          ? { eyebrow: 'Request received', intro: hi + 'we’ve received your request, and the pricing pamphlet is on its way to your inbox. ' + followUp + '.' }
          : { eyebrow: 'Request received', intro: hi + 'we’ve received your request. Your pricing page is ready below. ' + followUp + '.' };
      case 'pamphlet_other':
        return { eyebrow: 'Request received', intro: hi + 'we’ve received your request, and a reply is on its way to your inbox. ' + followUp + ', to answer your questions.' };
      default:
        return { eyebrow: 'Inquiry received', intro: hi + 'we’ve received your inquiry, and a reply is on its way to your inbox. ' + followUp + ', to confirm availability for your date and answer your questions.' };
    }
  }

  function pricingStep(payload) {
    if (payload.form_type === 'pamphlet_other') {
      return {
        key: 'pamphlet',
        label: 'Open event pricing',
        href: payload.pamphlet_url || EVENTS_PAMPHLET_URL,
        text: payload.email_sent
          ? 'Your event pricing is ready. The same link is in your email.'
          : 'Your event pricing is ready. Open it here.'
      };
    }
    if (payload.form_type === 'pamphlet_wedding') {
      return {
        key: 'pamphlet',
        label: 'Open wedding pricing',
        href: payload.pamphlet_url || PAMPHLET_URL,
        text: payload.email_sent
          ? 'Your wedding pricing page is ready. The same link is in your email.'
          : 'Your wedding pricing page is ready. Open it here.'
      };
    }
    if (isWeddingLead(payload)) {
      return {
        key: 'pamphlet',
        label: 'Open wedding pricing',
        href: payload.pamphlet_url || PAMPHLET_URL,
        text: 'In the meantime, the wedding pricing page is a helpful place to start.'
      };
    }
    return null;
  }

  function popupSteps(payload) {
    var steps = [
      { key: 'tour', text: 'The best way to get a feel for the space is to see it in person.', label: 'Book a tour', href: TOUR_PATH },
      { key: 'call', text: 'Prefer to talk it through first? Schedule a 30-minute call.', label: 'Schedule a call', href: CALL_URL }
    ];
    var pricing = pricingStep(payload);
    if (!pricing) return steps;
    if (payload.form_type === 'pamphlet_wedding' || payload.form_type === 'pamphlet_other') steps.unshift(pricing);
    else steps.push(pricing);
    return steps;
  }

  function trackStep(key, formType) {
    try {
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'lead_popup_click', { link_type: key, form_type: formType });
      } else if (window.dataLayer && typeof window.dataLayer.push === 'function') {
        window.dataLayer.push({ event: 'lead_popup_click', link_type: key, form_type: formType });
      }
    } catch (e) {}
  }

  var popup = null;

  function closePopup() {
    if (!popup) return;
    var current = popup;
    popup = null;
    current.root.classList.remove('is-open');
    document.body.style.overflow = current.overflow;
    setTimeout(function () {
      if (current.root.parentNode) current.root.parentNode.removeChild(current.root);
    }, 250);
    if (current.returnTo) {
      current.returnTo.setAttribute('tabindex', '-1');
      current.returnTo.focus();
    }
  }

  // Lets /tour fill in what was just typed, without putting it in a URL.
  function rememberForTour(payload) {
    try {
      localStorage.setItem(TOUR_PREFILL_KEY, JSON.stringify({
        name: [payload.first_name, payload.last_name].filter(Boolean).join(' '),
        email: payload.email,
        phone: payload.phone,
        event_type: payload.event_type,
        event_date: payload.event_date,
        guest_count: payload.guest_count,
        budget: payload.budget,
        at: Date.now()
      }));
    } catch (e) {}
  }

  function openPopup(form, payload) {
    closePopup();
    rememberForTour(payload);
    if (isWeddingLead(payload)) {
      document.cookie = PAMPHLET_COOKIE + '=1; Path=/; Max-Age=' + PAMPHLET_COOKIE_MAX_AGE + '; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
    }
    var copy = popupCopy(payload);
    var root = make('div', 'lf-pop');
    var panel = make('div', 'lf-pop-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'lf-pop-title');
    panel.setAttribute('aria-describedby', 'lf-pop-intro');
    panel.tabIndex = -1;

    var x = make('button', 'lf-pop-x', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    panel.appendChild(x);
    panel.appendChild(make('p', 'lf-pop-eyebrow', copy.eyebrow));
    var title = make('h2', 'lf-pop-title', 'Thanks for reaching out to Stone House!');
    title.id = 'lf-pop-title';
    panel.appendChild(title);
    var intro = make('p', 'lf-pop-intro', copy.intro);
    intro.id = 'lf-pop-intro';
    panel.appendChild(intro);

    var list = make('div', 'lf-pop-steps');
    popupSteps(payload).forEach(function (step, i) {
      var row = make('div', 'lf-pop-step');
      row.appendChild(make('p', 'lf-pop-step-text', step.text));
      var link = make('a', 'lf-pop-btn' + (i === 0 ? ' is-primary' : ''), step.label);
      link.href = step.href;
      link.target = '_blank';
      link.rel = 'noopener';
      link.setAttribute('data-step', step.key);
      link.addEventListener('click', function () { trackStep(step.key, payload.form_type); });
      row.appendChild(link);
      if (step.key === 'pamphlet' && /^https?:\/\//.test(step.href)) {
        var shown = make('a', 'lf-pop-url', step.href);
        shown.href = step.href;
        shown.target = '_blank';
        shown.rel = 'noopener';
        row.appendChild(shown);
      }
      list.appendChild(row);
    });
    panel.appendChild(list);

    var foot = make('p', 'lf-pop-foot', 'Questions? Email ');
    var mail = make('a', '', 'bookings@stonehouse.io');
    mail.href = 'mailto:bookings@stonehouse.io';
    var tel = make('a', '', '(530) 265-5050');
    tel.href = 'tel:+15302655050';
    foot.appendChild(mail);
    foot.appendChild(document.createTextNode(' or call '));
    foot.appendChild(tel);
    foot.appendChild(document.createTextNode('.'));
    panel.appendChild(foot);

    var done = make('button', 'lf-pop-close', 'Close');
    done.type = 'button';
    panel.appendChild(done);
    root.appendChild(panel);

    popup = { root: root, overflow: document.body.style.overflow, returnTo: form.querySelector('[data-lead-status]') };
    document.body.appendChild(root);
    document.body.style.overflow = 'hidden';

    x.addEventListener('click', closePopup);
    done.addEventListener('click', closePopup);
    var pressedBackdrop = false;
    root.addEventListener('mousedown', function (e) { pressedBackdrop = e.target === root; });
    root.addEventListener('click', function (e) {
      if (pressedBackdrop && e.target === root) closePopup();
    });
    // Handled on the overlay so Escape doesn't also reach page-level handlers (e.g. the pricing modal).
    root.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closePopup();
        return;
      }
      if (e.key !== 'Tab') return;
      var items = panel.querySelectorAll('a[href], button');
      var first = items[0];
      var last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });

    requestAnimationFrame(function () { root.classList.add('is-open'); });
    panel.focus();
  }

  function onSubmit(e) {
    e.preventDefault();
    var form = e.currentTarget;
    if (form.getAttribute('data-lead-state') === 'sending' || form.getAttribute('data-lead-tracked')) return;
    var btn = form.querySelector('[type="submit"]');
    setStatus(form, '', '');

    if (value(form, 'website')) {
      showSuccess(form, btn, null);
      return;
    }

    var problems = validate(form);
    if (problems.length) {
      setStatus(form, 'error', problems[0].msg);
      problems[0].el.focus();
      return;
    }

    var payload = buildPayload(form);
    form.setAttribute('data-lead-state', 'sending');
    form.setAttribute('aria-busy', 'true');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Sending…';
    }

    mintPricingLink(payload).then(function (url) {
      if (url) payload.pamphlet_url = url;
      return deliver(payload);
    }).then(
      function () {
        showSuccess(form, btn, payload);
        track(form, payload.event_id);
        openPopup(form, payload);
      },
      function () {
        form.removeAttribute('data-lead-state');
        form.removeAttribute('aria-busy');
        if (btn) {
          btn.disabled = false;
          btn.textContent = btn.getAttribute('data-label');
        }
        setStatus(form, 'error', ERROR_MSG);
      }
    );
  }

  Array.prototype.forEach.call(forms, function (form) {
    form.setAttribute('novalidate', '');
    var btn = form.querySelector('[type="submit"]');
    if (btn && !btn.hasAttribute('data-label')) btn.setAttribute('data-label', btn.textContent);
    Array.prototype.forEach.call(form.querySelectorAll('input[type="date"]'), function (el) {
      if (!el.min) el.min = today;
    });
    Array.prototype.forEach.call(form.querySelectorAll('input[type="tel"]'), function (el) {
      el.required = true;
    });
    Array.prototype.forEach.call(form.elements, function (el) {
      el.addEventListener('input', function () { el.classList.remove('is-invalid'); });
    });
    form.addEventListener('submit', onSubmit);
    addBookingActions(form);
  });

  function addBookingActions(form) {
    if (!form.parentNode || form.parentNode.querySelector('[data-booking-actions]')) return;
    var wrap = make('div', 'lf-next');
    wrap.setAttribute('data-booking-actions', '');
    wrap.appendChild(make('p', 'lf-next-note', 'Want to talk it through? Schedule a call or book a tour.'));
    var row = make('div', 'lf-next-row');
    [
      { href: CALL_URL, label: 'Schedule a call' },
      { href: TOUR_PATH, label: 'Book a tour' }
    ].forEach(function (item) {
      var a = make('a', 'lf-next-btn', item.label);
      a.href = item.href;
      a.target = '_blank';
      a.rel = 'noopener';
      row.appendChild(a);
    });
    wrap.appendChild(row);
    form.insertAdjacentElement('afterend', wrap);
  }
})();

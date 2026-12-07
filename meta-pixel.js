/* Meta pixel for stonehouse.io.
   One pixel, one PageView, and Lead only when lead-forms.js calls it with an eventID.
   Loaded before Google Tag Manager so the container cannot init a second pixel.
   The pixel ID is this constant. The build does not replace it. */
(function () {
  'use strict';

  var META_PIXEL_ID = "314527259200604";
  var BLOCKED_PIXEL_IDS = {
    "2053358914954544": true,
    "648439675612621": true,
    "990574910164214": true
  };
  var BLOCKED_EVENTS = {
    PamphletDownloadReady: true,
    linkClick: true,
    OrderOnline: true,
    Contact: true
  };

  function productionHost() {
    var host = String(window.location.hostname || "").toLowerCase();
    return host === "stonehouse.io" || host === "www.stonehouse.io";
  }

  var enabled = productionHost();
  var inited = false;
  var pageViewQueued = false;
  var pageViewSent = false;
  var approvedLead = Object.create(null);
  var queuedLead = Object.create(null);
  var sentLead = Object.create(null);

  function list(args) {
    return Array.prototype.slice.call(args);
  }

  function leadOptions(args) {
    var cmd = args[0];
    if (cmd === "track" || cmd === "trackCustom") return args[3] || null;
    if (cmd === "trackSingle" || cmd === "trackSingleCustom") return args[4] || null;
    return null;
  }

  function eventName(args) {
    var cmd = args[0];
    if (cmd === "track" || cmd === "trackCustom") return args[1];
    if (cmd === "trackSingle" || cmd === "trackSingleCustom") return args[2];
    return "";
  }

  function allowCall(args) {
    if (!enabled) return false;
    var cmd = args[0];
    if (cmd === "set" || cmd === "consent") return true;
    if (cmd === "init") {
      if (String(args[1] || "") !== META_PIXEL_ID || inited) return false;
      inited = true;
      return true;
    }
    if (cmd === "trackCustom" || cmd === "trackSingleCustom") return false;
    if (cmd !== "track" && cmd !== "trackSingle") return false;
    var name = String(eventName(args) || "").trim();
    if (!name || BLOCKED_EVENTS[name] || name.indexOf("WebVital_") === 0) return false;
    if (name === "PageView") {
      if (pageViewQueued) return false;
      pageViewQueued = true;
      return true;
    }
    if (name === "Lead") {
      var opts = leadOptions(args);
      var eventID = opts && opts.eventID ? String(opts.eventID) : "";
      if (!eventID || queuedLead[eventID]) return false;
      queuedLead[eventID] = true;
      approvedLead[eventID] = true;
      return true;
    }
    return false;
  }

  function fbq() {
    if (!allowCall(arguments)) return;
    if (typeof fbq.callMethod === "function") fbq.callMethod.apply(fbq, arguments);
    else fbq.queue.push(list(arguments));
  }
  fbq.queue = [];
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = "2.0";
  var guarded = fbq;
  try {
    Object.defineProperty(window, "fbq", {
      configurable: true,
      enumerable: true,
      get: function () { return guarded; },
      set: function (next) {
        if (!next || next === guarded) return;
        var adopted = next;
        guarded = function () {
          if (!allowCall(arguments)) return;
          return adopted.apply(guarded, arguments);
        };
        guarded.queue = adopted.queue || [];
        guarded.push = guarded;
        guarded.loaded = true;
        guarded.version = adopted.version || "2.0";
        if (typeof adopted.callMethod === "function") guarded.callMethod = adopted.callMethod.bind(adopted);
        Object.keys(adopted).forEach(function (key) {
          if (!Object.prototype.hasOwnProperty.call(guarded, key)) guarded[key] = adopted[key];
        });
      }
    });
  } catch (e) {
    window.fbq = fbq;
  }
  if (!window._fbq) window._fbq = guarded;

  function formEntries(body) {
    if (!body || typeof body.forEach !== "function") return null;
    var tag = Object.prototype.toString.call(body);
    if (tag !== "[object FormData]" && !(typeof FormData !== "undefined" && body instanceof FormData)) return null;
    var entries = [];
    body.forEach(function (value, key) { entries.push([String(key), String(value)]); });
    return entries;
  }

  function textOf(url, body) {
    var parts = [String(url || "")];
    if (typeof body === "string") parts.push(body);
    else if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) parts.push(body.toString());
    else {
      var entries = formEntries(body);
      if (entries) entries.forEach(function (pair) { parts.push(pair[0] + "=" + pair[1]); });
    }
    return parts.join("&");
  }

  function queryValue(text, key) {
    var match = text.match(new RegExp("(?:^|[?&#])" + key + "=([^&#]*)"));
    if (!match) return "";
    try { return decodeURIComponent(match[1].replace(/\+/g, " ")); }
    catch (e) { return match[1]; }
  }

  function isFacebook(text) {
    return /facebook\.com\/tr|fbevents\.js|facebook\.net\/signals\/config\//i.test(text);
  }

  function decision(url, body) {
    try { return decideText(textOf(url, body), body); }
    catch (e) { return "pass"; }
  }

  function decideText(text, body) {
    if (!isFacebook(text)) return "pass";
    if (!enabled) return "block";
    if (/2053358914954544|648439675612621|990574910164214/.test(text)) return "block";
    var configId = text.match(/signals\/config\/(\d+)/);
    if (configId) return configId[1] === META_PIXEL_ID ? "pass" : "block";
    if (/fbevents\.js/i.test(text)) return "pass";
    if (!/facebook\.com\/tr/i.test(text)) return "pass";

    var id = queryValue(text, "id");
    if (id && (id !== META_PIXEL_ID || BLOCKED_PIXEL_IDS[id])) return "block";
    if (!id && text.indexOf(META_PIXEL_ID) === -1) return "block";

    var ev = queryValue(text, "ev");
    if (!ev || BLOCKED_EVENTS[ev] || ev.indexOf("WebVital_") === 0) return "block";
    if (ev === "PageView") {
      if (pageViewSent) return "block";
      pageViewSent = true;
      return "pass";
    }
    if (ev === "Lead") {
      var eid = queryValue(text, "eid") || queryValue(text, "eventID") || queryValue(text, "event_id");
      if (!eid || !approvedLead[eid] || sentLead[eid]) return "block";
      sentLead[eid] = true;
      return "pass";
    }
    return "block";
  }

  function blocked(url, body) {
    return decision(url, body) === "block";
  }

  try {
    var origFetch = window.fetch;
    if (typeof origFetch === "function") {
      window.fetch = function (input, init) {
        var url = typeof input === "string" ? input : (input && input.url);
        var body = init && init.body;
        if (blocked(url, body)) return Promise.resolve(new Response("", { status: 204 }));
        return origFetch.apply(this, arguments);
      };
    }
  } catch (e) {}

  try {
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this._metaPixelUrl = url;
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function (body) {
      if (blocked(this._metaPixelUrl, body)) return;
      return origSend.apply(this, arguments);
    };
  } catch (e) {}

  try {
    if (typeof navigator.sendBeacon === "function") {
      var origBeacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = function (url, data) {
        if (blocked(url, data)) return true;
        return origBeacon(url, data);
      };
    }
  } catch (e) {}

  try {
    var imgSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    if (imgSrc && imgSrc.set && imgSrc.get) {
      Object.defineProperty(HTMLImageElement.prototype, "src", {
        configurable: true,
        enumerable: true,
        get: function () { return imgSrc.get.call(this); },
        set: function (value) {
          if (blocked(value)) return;
          imgSrc.set.call(this, value);
        }
      });
    }
  } catch (e) {}

  try {
    var scriptSrc = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, "src");
    if (scriptSrc && scriptSrc.set && scriptSrc.get) {
      Object.defineProperty(HTMLScriptElement.prototype, "src", {
        configurable: true,
        enumerable: true,
        get: function () { return scriptSrc.get.call(this); },
        set: function (value) {
          if (blocked(value)) return;
          scriptSrc.set.call(this, value);
        }
      });
    }
  } catch (e) {}

  try {
    var origSetAttribute = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
      if (String(name).toLowerCase() === "src" && blocked(value)) return;
      return origSetAttribute.apply(this, arguments);
    };
  } catch (e) {}

  if (!enabled) return;

  var script = document.createElement("script");
  script.async = true;
  script.src = "https://connect.facebook.net/en_US/fbevents.js";
  var first = document.getElementsByTagName("script")[0];
  first.parentNode.insertBefore(script, first);
  fbq("set", "autoConfig", false, META_PIXEL_ID);
  fbq("init", META_PIXEL_ID);
  fbq("track", "PageView");
})();

import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";
import {
  renderDashboard,
  renderEditor,
  renderLogin,
  renderMfaSetup,
  renderMfaVerify,
  renderNotFound,
  renderSetup,
  renderUnavailable,
} from "./admin-pages.mjs";
import {
  authenticatorSecretFor,
  checkMfaCode,
  checkPassword,
  confirmMfaEnrollment,
  createFirstOwner,
  recordSignIn,
} from "./auth/accounts.mjs";
import { AuthNotConfigured, authConfigured } from "./auth/keys.mjs";
import {
  PENDING_COOKIE,
  SESSION_COOKIE,
  expireCookie,
  issuePending,
  issueSession,
  parseCookies,
  readPending,
  readSession,
  sessionNeedsRefresh,
  setCookie,
} from "./auth/session.mjs";
import { otpauthUri } from "./auth/totp.mjs";
import { validateEvent } from "./events.mjs";
import { bodyToParams, eventToFormValues, parseEventForm } from "./form.mjs";
import { renderCalendar, renderCheckout, renderEvent } from "./pages.mjs";
import { can, canChangeAdBudget } from "./permissions.mjs";
import { publishReadiness } from "./readiness.mjs";
import {
  StorageNotConfigured,
  appendAudit,
  countStaff,
  findStaffById,
  listEvents,
  saveEvent,
  storageStatus,
} from "./store.mjs";
import { validateTicketType } from "./tickets.mjs";

const HTML = { "content-type": "text/html; charset=utf-8" };

const PRIVATE_HEADERS = {
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow",
  "x-frame-options": "DENY",
  "referrer-policy": "same-origin",
};

function html(status, body, extra = {}) {
  return { status, headers: { ...HTML, ...extra }, body };
}

function privatePage(status, body, cookies = []) {
  const headers = { ...HTML, ...PRIVATE_HEADERS };
  if (cookies.length) headers["set-cookie"] = cookies;
  return { status, headers, body };
}

function redirect(location, cookies = []) {
  const headers = { location, ...PRIVATE_HEADERS };
  if (cookies.length) headers["set-cookie"] = cookies;
  return { status: 303, headers, body: "" };
}

/* ───────────── public calendar ───────────── */

export async function handleCalendar({ host, slug = "", past = false, checkout = false }) {
  const events = await listEvents();
  if (!slug) {
    return html(200, renderCalendar({ host, events, past }), {
      "x-robots-tag": hostAllowsIndex(host) ? "index, follow" : "noindex, nofollow",
    });
  }
  const event = events.find((item) => item.slug === slug && item.status !== "draft");
  if (!event) {
    return html(404, "<!doctype html><title>Event not found</title><p>That event is not public.</p><p><a href=\"/calendar\">Calendar</a></p>");
  }
  const body = checkout ? renderCheckout({ host, event }) : renderEvent({ host, event });
  return html(200, body);
}

/* ───────────── staff area ───────────── */

function sameOrigin(headers, host) {
  const source = headers.origin || headers.referer;
  if (!source) return false;
  try {
    return new URL(source).host === host;
  } catch {
    return false;
  }
}

function tokenMatches(given, expected) {
  const left = createHash("sha256").update(String(given ?? "")).digest();
  const right = createHash("sha256").update(String(expected ?? "")).digest();
  return timingSafeEqual(left, right);
}

function setupEnabled() {
  return String(process.env.SETUP_TOKEN ?? "").length >= 24;
}

async function currentUser(headers, now, secure) {
  const cookies = parseCookies(headers.cookie);
  const payload = readSession(cookies[SESSION_COOKIE], now);
  if (!payload) return { user: null, cookies: [] };
  const user = await findStaffById(payload.uid);
  if (!user || user.disabled || user.sessionVersion !== payload.sv) {
    return { user: null, cookies: [expireCookie(SESSION_COOKIE, secure)] };
  }
  const refreshed = [];
  if (sessionNeedsRefresh(payload, now)) {
    const session = issueSession(user, now, payload.iat);
    refreshed.push(setCookie(SESSION_COOKIE, session.token, { maxAge: session.maxAge, secure }));
  }
  return { user, cookies: refreshed };
}

async function pendingUser(headers, now) {
  const payload = readPending(parseCookies(headers.cookie)[PENDING_COOKIE], now);
  if (!payload) return null;
  const user = await findStaffById(payload.uid);
  if (!user || user.disabled || user.sessionVersion !== payload.sv) return null;
  return user;
}

function startSession(user, now, secure) {
  const session = issueSession(user, now);
  return [
    setCookie(SESSION_COOKIE, session.token, { maxAge: session.maxAge, secure }),
    expireCookie(PENDING_COOKIE, secure),
  ];
}

const SIGN_IN_FAILED = "That email and password did not work. After several tries the account pauses for 15 minutes.";

/**
 * One entry point for everything under /admin. path is the part after /admin.
 * Returns { status, headers, body }.
 */
export async function handleAdminRequest({ method, host, path = "", query = {}, body = "", headers = {}, now = Date.now() }) {
  const route = String(path ?? "").replace(/^\/+|\/+$/g, "");
  const secure = !isLocalHost(host);

  try {
    if (!authConfigured()) {
      return privatePage(503, renderUnavailable("Staff sign-in is not set up on this site yet."));
    }
    if (storageStatus() === "none") {
      return privatePage(503, renderUnavailable("Staff sign-in needs a database, and none is connected to this site yet."));
    }
    if (method !== "GET" && method !== "POST") {
      return privatePage(405, renderUnavailable("That request is not supported."));
    }
    if (method === "POST" && !sameOrigin(headers, host)) {
      return privatePage(403, renderUnavailable("That request did not come from this site. Reload the page and try again."));
    }

    const params = method === "POST" ? bodyToParams(body) : new URLSearchParams();

    if (route === "setup") return await setupRoute({ method, params, headers, secure });
    if (route === "login") return await loginRoute({ method, params, headers, now, secure });
    if (route === "mfa") return await mfaRoute({ method, params, headers, now, secure });
    if (route === "mfa/setup") return await mfaSetupRoute({ method, params, headers, now, secure });

    const { user, cookies } = await currentUser(headers, now, secure);
    if (!user) return redirect("/admin/login", cookies);

    if (route === "logout") {
      if (method !== "POST") return redirect("/admin", cookies);
      return redirect("/admin/login", [expireCookie(SESSION_COOKIE, secure), expireCookie(PENDING_COOKIE, secure)]);
    }
    if (route === "") {
      const events = await listEvents();
      return privatePage(200, renderDashboard({ user, events }), cookies);
    }
    if (route === "events") return await eventsRoute({ method, params, query, user, cookies });
    return privatePage(404, renderNotFound(), cookies);
  } catch (error) {
    if (error instanceof AuthNotConfigured) {
      return privatePage(503, renderUnavailable("Staff sign-in is not set up on this site yet."));
    }
    if (error instanceof StorageNotConfigured) {
      return privatePage(503, renderUnavailable("Staff sign-in needs a database, and none is connected to this site yet."));
    }
    console.error("admin request failed", error);
    return privatePage(500, renderUnavailable("Something went wrong. Try again in a moment."));
  }
}

async function setupRoute({ method, params }) {
  if ((await countStaff()) > 0) return redirect("/admin/login");
  if (!setupEnabled()) {
    return privatePage(503, renderUnavailable("First-time setup is not enabled on this site yet."));
  }
  if (method === "GET") return privatePage(200, renderSetup({}));
  if (method !== "POST") return privatePage(405, renderUnavailable("That request is not supported."));

  const values = { name: params.get("name") ?? "", email: params.get("email") ?? "" };
  if (!tokenMatches(params.get("token"), process.env.SETUP_TOKEN)) {
    return privatePage(403, renderSetup({ values, errors: ["The setup key is not correct."] }));
  }
  if (params.get("password") !== params.get("confirm")) {
    return privatePage(422, renderSetup({ values, errors: ["The two passwords do not match."] }));
  }
  const result = await createFirstOwner({
    name: values.name,
    email: values.email,
    password: params.get("password") ?? "",
  });
  if (!result.ok) return privatePage(422, renderSetup({ values, errors: result.errors }));
  return redirect("/admin/login");
}

async function loginRoute({ method, params, headers, now, secure }) {
  const { user } = await currentUser(headers, now, secure);
  if (user) return redirect("/admin");
  if (method === "GET") return privatePage(200, renderLogin({}));

  const email = String(params.get("email") ?? "").trim();
  const result = await checkPassword(email, params.get("password") ?? "", now);
  if (result.status !== "ok") {
    return privatePage(401, renderLogin({ email, errors: [SIGN_IN_FAILED] }));
  }
  const pending = issuePending(result.user, now);
  const cookie = setCookie(PENDING_COOKIE, pending.token, { maxAge: pending.maxAge, secure });
  return redirect(result.user.mfaEnabledAt ? "/admin/mfa" : "/admin/mfa/setup", [cookie]);
}

async function mfaRoute({ method, params, headers, now, secure }) {
  const user = await pendingUser(headers, now);
  if (!user) return redirect("/admin/login");
  if (!user.mfaEnabledAt) return redirect("/admin/mfa/setup");
  if (method === "GET") return privatePage(200, renderMfaVerify({}));

  const result = await checkMfaCode(user, params.get("code") ?? "", now);
  if (result.status !== "ok") {
    return privatePage(401, renderMfaVerify({ errors: ["That code did not work. Wait for a new one and try again."] }));
  }
  await recordSignIn(result.user, now);
  return redirect("/admin", startSession(result.user, now, secure));
}

async function mfaSetupRoute({ method, params, headers, now, secure }) {
  const user = await pendingUser(headers, now);
  if (!user) return redirect("/admin/login");
  if (user.mfaEnabledAt) return redirect("/admin/mfa");

  const renderSetupPage = async (errors = []) => {
    const secret = await authenticatorSecretFor(user);
    const uri = otpauthUri({ secret, email: user.email });
    const qrSvg = await QRCode.toString(uri, {
      type: "svg",
      margin: 1,
      width: 220,
      color: { dark: "#1a1714", light: "#d0ccc6" },
    });
    return privatePage(errors.length ? 401 : 200, renderMfaSetup({ qrSvg, secret, uri, errors }));
  };

  if (method === "GET") return renderSetupPage();

  const result = await confirmMfaEnrollment(user, params.get("code") ?? "", now);
  if (result.status !== "ok") {
    return renderSetupPage(["That code did not work. Check the key in your app and try the next code."]);
  }
  await recordSignIn(result.user, now);
  return redirect("/admin", startSession(result.user, now, secure));
}

function summarize(event) {
  return {
    status: event.status,
    adSpendBudgetCents: event.adSpendBudgetCents,
    ticketPrices: (event.ticketTypes ?? []).map((ticket) => ({ name: ticket.name, priceCents: ticket.priceCents })),
  };
}

async function eventsRoute({ method, params, query, user, cookies }) {
  const events = await listEvents();
  const canEdit = can(user.role, "create_event");
  const canPublish = can(user.role, "publish_page");

  if (!canEdit) {
    return privatePage(403, renderUnavailable("Your role does not include event planning."), cookies);
  }

  const view = (values, extra = {}, status = 200, existing = null) =>
    privatePage(
      status,
      renderEditor({
        user,
        values,
        canPublish,
        readiness: existing && existing.status === "draft" ? publishReadiness(existing, events) : [],
        budgetLocked: Boolean(existing) && !can(user.role, "raise_ad_budget"),
        ...extra,
      }),
      cookies,
    );

  if (method === "GET") {
    const current = events.find((event) => event.id === query.id);
    const values = eventToFormValues(current || null);
    if (!current) values.ownerName = user.name;
    return view(values, { notice: query.saved ? "Saved." : "" }, 200, current || null);
  }

  const intent = ["publish", "unpublish", "save"].includes(params.get("intent")) ? params.get("intent") : "draft";
  const parsed = parseEventForm(params);
  const existing = events.find((event) => event.id && event.id === parsed.input.id) || null;
  if (parsed.input.id && !existing) {
    return view({ ...parsed.values, id: "" }, { errors: [{ message: "That event no longer exists. Save it again to create a new one." }] }, 404);
  }
  const keepValues = { ...parsed.values, status: existing?.status || "draft" };

  if ((intent === "publish" || intent === "unpublish") && !canPublish) {
    return view(keepValues, { errors: [{ message: "Your role cannot publish or unpublish pages." }] }, 403, existing);
  }
  if (existing && !canChangeAdBudget(user.role, existing.adSpendBudgetCents, parsed.input.adSpendBudgetCents)) {
    return view(keepValues, { errors: [{ message: "Only the owner can raise an approved ad budget." }] }, 403, existing);
  }
  if (intent === "unpublish" && existing?.status !== "published") {
    return view(keepValues, { errors: [{ message: "Only a public event can be unpublished." }] }, 422, existing);
  }

  const nextStatus =
    intent === "publish" ? "published" : intent === "unpublish" ? "draft" : (existing?.status ?? "draft");
  const result = validateEvent(parsed.input, {
    mode: nextStatus === "draft" ? "draft" : "publish",
    existing: events,
  });
  const draftTicketErrors = [];
  if (nextStatus === "draft") {
    parsed.input.ticketTypes.forEach((ticket, index) => {
      for (const error of validateTicketType(ticket, "draft").errors) {
        draftTicketErrors.push({ ...error, field: `ticketTypes.${index}.${error.field}` });
      }
    });
  }
  const errors = [...parsed.errors, ...result.errors, ...draftTicketErrors];
  if (errors.length) return view(keepValues, { errors }, 422, existing);

  const now = new Date().toISOString();
  const saved = {
    ...result.event,
    id: existing?.id || randomUUID(),
    status: nextStatus,
    ownerName: parsed.values.ownerName,
    createdAt: existing?.createdAt || now,
    createdBy: existing?.createdBy || user.id,
    updatedAt: now,
    updatedBy: user.id,
  };
  await saveEvent(saved);

  try {
    const before = existing ? summarize(existing) : null;
    const after = summarize(saved);
    const base = { actorId: user.id, objectType: "event", objectId: saved.id };
    if (!existing) await appendAudit({ ...base, action: "event_created", after });
    else if (before.status !== after.status) {
      await appendAudit({ ...base, action: nextStatus === "published" ? "event_published" : "event_unpublished", before, after });
    }
    if (!existing && nextStatus === "published") await appendAudit({ ...base, action: "event_published", after });
    if (existing && before.adSpendBudgetCents !== after.adSpendBudgetCents) {
      await appendAudit({ ...base, action: "ad_budget_changed", before, after });
    }
    if (existing && JSON.stringify(before.ticketPrices) !== JSON.stringify(after.ticketPrices)) {
      await appendAudit({ ...base, action: "ticket_prices_changed", before, after });
    }
  } catch (error) {
    console.error("audit write failed", error);
  }

  return redirect(`/admin/events?id=${saved.id}&saved=1`, cookies);
}

function hostAllowsIndex(host) {
  const name = String(host ?? "").split(":")[0];
  return name === "stonehouse.io" || name === "www.stonehouse.io";
}

export function isLocalHost(host) {
  const name = String(host ?? "").split(":")[0];
  return name === "localhost" || name === "127.0.0.1";
}

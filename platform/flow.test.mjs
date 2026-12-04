import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { hashPassword } from "./auth/password.mjs";
import { base32Decode, encryptSecret, generateSecret, hotp, timeStep } from "./auth/totp.mjs";
import { handleAdminRequest, handleCalendar } from "./http.mjs";
import { createStaff, listAudit, listEvents, updateStaff } from "./store.mjs";

const HOST = "127.0.0.1:8787";
const PASSWORD = "correct horse battery staple";

const ready = {
  title: "Night Owl",
  startsAt: "2026-12-11T20:00",
  endsAt: "2026-12-11T23:00",
  doorsAt: "2026-12-11T19:00",
  description: "Live music in the showroom.",
  performers: "Night Owl",
  ageRule: "All ages",
  accessibilityNotes: "Step-free entrance from the courtyard.",
  parkingNotes: "Street parking on Commercial Street.",
  refundPolicy: "All sales are final unless Stone House cancels or changes the date.",
  primaryAudience: "Nevada City music fans",
  marketingGoal: "Sell the room",
  adSpendBudget: "200.00",
  adEndsAt: "2026-12-11T19:00",
  heroImageUrl: "/assets/stone-house-logo.png",
  rightsConfirmed: "yes",
  ownerName: "Jordan",
  ticketName: "General admission",
  ticketPrice: "35.00",
  ticketFood: "no",
  ticketAlcohol: "no",
  ticketCapacity: "80",
  ticketSaleStart: "2026-11-01T09:00",
  ticketSaleEnd: "2026-12-11T19:00",
};

async function withSite(run) {
  const file = path.join(os.tmpdir(), `stone-house-site-${randomUUID()}.json`);
  const saved = { ...process.env };
  process.env.PLATFORM_DATA_FILE = file;
  process.env.AUTH_SECRET = "flow-test-secret-".padEnd(48, "x");
  process.env.SETUP_TOKEN = "setup-token-".padEnd(32, "y");
  delete process.env.DATABASE_URL;
  delete process.env.VERCEL;
  try {
    await run();
  } finally {
    for (const key of ["PLATFORM_DATA_FILE", "AUTH_SECRET", "SETUP_TOKEN", "DATABASE_URL", "VERCEL"]) {
      if (key in saved) process.env[key] = saved[key];
      else delete process.env[key];
    }
    await fs.rm(file, { force: true });
  }
}

function browser() {
  const jar = new Map();
  async function request(method, target, form, { now, origin = `http://${HOST}` } = {}) {
    const url = new URL(target, `http://${HOST}`);
    const headers = { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; ") };
    if (method === "POST" && origin) headers.origin = origin;
    const result = await handleAdminRequest({
      method,
      host: HOST,
      path: url.pathname.replace(/^\/admin/, ""),
      query: Object.fromEntries(url.searchParams),
      body: form ? new URLSearchParams(form).toString() : "",
      headers,
      now,
    });
    for (const line of [].concat(result.headers["set-cookie"] ?? [])) {
      const [pair, ...attributes] = line.split("; ");
      const index = pair.indexOf("=");
      if (attributes.includes("Max-Age=0")) jar.delete(pair.slice(0, index));
      else jar.set(pair.slice(0, index), pair.slice(index + 1));
    }
    return result;
  }
  return {
    jar,
    get: (target, options) => request("GET", target, null, options),
    post: (target, form, options) => request("POST", target, form, options),
  };
}

async function addStaff({ role, email, name = "Test Person" }) {
  const secret = generateSecret();
  const user = await createStaff({
    id: randomUUID(),
    email,
    name,
    role,
    passwordHash: await hashPassword(PASSWORD),
    mfaSecretEnc: encryptSecret(secret),
    mfaEnabledAt: new Date().toISOString(),
  });
  return { user, secret };
}

function codeFor(secret, now) {
  return hotp(base32Decode(secret), timeStep(now));
}

async function signIn(page, { email, secret, now = Date.now() }) {
  const first = await page.post("/admin/login", { email, password: PASSWORD }, { now });
  assert.equal(first.status, 303, first.body);
  assert.equal(first.headers.location, "/admin/mfa");
  const second = await page.post("/admin/mfa", { code: codeFor(secret, now) }, { now });
  assert.equal(second.status, 303, second.body);
  assert.equal(second.headers.location, "/admin");
  assert.ok(page.jar.has("sh_admin"), "a session cookie was issued");
}

test("first-time setup, authenticator enrollment, sign-in, and sign-out", async () => {
  await withSite(async () => {
    const page = browser();

    const gate = await page.get("/admin");
    assert.equal(gate.status, 303);
    assert.equal(gate.headers.location, "/admin/login");

    const form = await page.get("/admin/setup");
    assert.equal(form.status, 200);
    assert.match(form.body, /Create the owner account/);

    const owner = { name: "Jordan", email: "Jordan@Example.com", password: PASSWORD, confirm: PASSWORD };
    const wrongKey = await page.post("/admin/setup", { ...owner, token: "nope" });
    assert.equal(wrongKey.status, 403);
    const mismatch = await page.post("/admin/setup", { ...owner, token: process.env.SETUP_TOKEN, confirm: "different" });
    assert.equal(mismatch.status, 422);
    const weak = await page.post("/admin/setup", { ...owner, token: process.env.SETUP_TOKEN, password: "short", confirm: "short" });
    assert.equal(weak.status, 422);
    assert.match(weak.body, /at least 12/);

    const created = await page.post("/admin/setup", { ...owner, token: process.env.SETUP_TOKEN });
    assert.equal(created.status, 303);
    const closed = await page.get("/admin/setup");
    assert.equal(closed.status, 303, "setup closes after the owner exists");
    const again = await page.post("/admin/setup", { ...owner, email: "second@example.com", token: process.env.SETUP_TOKEN });
    assert.equal(again.status, 303);
    assert.equal(again.headers.location, "/admin/login");

    const wrong = await page.post("/admin/login", { email: "jordan@example.com", password: "wrong wrong wrong" });
    assert.equal(wrong.status, 401);
    assert.match(wrong.body, /did not work/);
    const stranger = await page.post("/admin/login", { email: "nobody@example.com", password: PASSWORD });
    assert.equal(stranger.status, 401);
    assert.equal(stranger.body.replace(/value="[^"]*"/g, ""), wrong.body.replace(/value="[^"]*"/g, ""), "unknown accounts look the same");

    const login = await page.post("/admin/login", { email: "JORDAN@example.com", password: PASSWORD });
    assert.equal(login.status, 303);
    assert.equal(login.headers.location, "/admin/mfa/setup");
    assert.ok(page.jar.has("sh_admin_pending"));
    assert.ok(!page.jar.has("sh_admin"), "a password alone does not sign you in");
    assert.equal((await page.get("/admin")).status, 303);

    const setup = await page.get("/admin/mfa/setup");
    assert.equal(setup.status, 200);
    assert.match(setup.body, /<svg/);
    const key = /<code id="mfa-key">([^<]+)<\/code>/.exec(setup.body)[1].replace(/\s/g, "");
    const reload = await page.get("/admin/mfa/setup");
    assert.match(reload.body, new RegExp(key.match(/.{1,4}/g).join(" ")), "reloading shows the same key");

    const now = Date.now();
    const bad = await page.post("/admin/mfa/setup", { code: "000000" }, { now });
    assert.equal(bad.status, 401);
    const good = await page.post("/admin/mfa/setup", { code: codeFor(key, now) }, { now });
    assert.equal(good.status, 303);
    assert.equal(good.headers.location, "/admin");
    assert.ok(page.jar.has("sh_admin"));
    assert.match(good.headers["set-cookie"].find((line) => line.startsWith("sh_admin=")), /HttpOnly; SameSite=Lax/);

    const dashboard = await page.get("/admin", { now });
    assert.equal(dashboard.status, 200);
    assert.match(dashboard.body, /Plan your first event/);
    assert.match(dashboard.body, /Jordan · Owner/);

    const out = await page.post("/admin/logout", {}, { now });
    assert.equal(out.status, 303);
    assert.ok(!page.jar.has("sh_admin"));
    assert.equal((await page.get("/admin", { now })).status, 303);

    const later = now + 31_000;
    const second = await page.post("/admin/login", { email: "jordan@example.com", password: PASSWORD }, { now: later });
    assert.equal(second.headers.location, "/admin/mfa", "an enrolled account is asked for a code, not enrolled again");
    assert.equal((await page.get("/admin/mfa/setup", { now: later })).headers.location, "/admin/mfa");
    const replay = await page.post("/admin/mfa", { code: codeFor(key, now) }, { now: later });
    assert.equal(replay.status, 401, "a code that was already used is refused");
    const next = await page.post("/admin/mfa", { code: codeFor(key, later) }, { now: later });
    assert.equal(next.status, 303);
    assert.equal((await page.get("/admin", { now: later })).status, 200);

    const actions = (await listAudit(100)).map((entry) => entry.action);
    for (const action of ["owner_created", "login_failed", "mfa_enrolled", "login_success"]) {
      assert.ok(actions.includes(action), `${action} was recorded`);
    }
  });
});

test("five wrong passwords pause the account, even for the right password", async () => {
  await withSite(async () => {
    const { secret } = await addStaff({ role: "owner", email: "owner@example.com" });
    const page = browser();
    const now = Date.now();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const result = await page.post("/admin/login", { email: "owner@example.com", password: "wrong wrong wrong" }, { now });
      assert.equal(result.status, 401);
    }
    const locked = await page.post("/admin/login", { email: "owner@example.com", password: PASSWORD }, { now });
    assert.equal(locked.status, 401);
    await signIn(browser(), { email: "owner@example.com", secret, now: now + 16 * 60 * 1000 });
  });
});

test("wrong authenticator codes count toward the pause", async () => {
  await withSite(async () => {
    await addStaff({ role: "owner", email: "owner@example.com" });
    const now = Date.now();
    const page = browser();
    await page.post("/admin/login", { email: "owner@example.com", password: PASSWORD }, { now });
    for (let attempt = 0; attempt < 5; attempt += 1) {
      assert.equal((await page.post("/admin/mfa", { code: "000000" }, { now })).status, 401);
    }
    const second = browser();
    const retry = await second.post("/admin/login", { email: "owner@example.com", password: PASSWORD }, { now });
    assert.equal(retry.status, 401, "the account is paused");
  });
});

test("forms from other sites are refused", async () => {
  await withSite(async () => {
    await addStaff({ role: "owner", email: "owner@example.com" });
    const page = browser();
    const foreign = await page.post("/admin/login", { email: "owner@example.com", password: PASSWORD }, { origin: "https://evil.example" });
    assert.equal(foreign.status, 403);
    const missing = await page.post("/admin/login", { email: "owner@example.com", password: PASSWORD }, { origin: "" });
    assert.equal(missing.status, 403);
    assert.ok(!page.jar.has("sh_admin_pending"));
  });
});

test("planning an event: draft, checklist, publish, public page, unpublish", async () => {
  await withSite(async () => {
    const { secret } = await addStaff({ role: "owner", email: "owner@example.com", name: "Jordan" });
    const page = browser();
    await signIn(page, { email: "owner@example.com", secret });

    const blank = await page.get("/admin/events");
    assert.match(blank.body, /value="Jordan"/, "the owner field starts as the signed-in person");

    const draft = await page.post("/admin/events", { title: "Night Owl", adSpendBudget: "0", intent: "draft" });
    assert.equal(draft.status, 303, draft.body);
    const id = new URL(draft.headers.location, `http://${HOST}`).searchParams.get("id");

    const dashboard = await page.get("/admin");
    assert.match(dashboard.body, /Night Owl/);
    assert.match(dashboard.body, /things left before it can publish/);
    assert.equal((await handleCalendar({ host: HOST })).body.includes("Night Owl"), false);

    const edit = await page.get(`/admin/events?id=${id}&saved=1`);
    assert.match(edit.body, /Before this can publish/);
    assert.match(edit.body, /Add at least one ticket type/);
    assert.match(edit.body, /Saved\./);

    const early = await page.post("/admin/events", { ...ready, id, slug: "night-owl", heroImageUrl: "", intent: "publish" });
    assert.equal(early.status, 422);
    assert.match(early.body, /approved hero image/);
    assert.equal((await handleCalendar({ host: HOST })).body.includes("Night Owl"), false);

    const publish = await page.post("/admin/events", { ...ready, id, slug: "night-owl", intent: "publish" });
    assert.equal(publish.status, 303, publish.body);
    assert.match((await handleCalendar({ host: HOST })).body, /From \$35\.00/);
    assert.match((await handleCalendar({ host: HOST, slug: "night-owl" })).body, /"price":"35.00"/);
    assert.match((await page.get("/admin")).body, /View public page/);

    const raised = await page.post("/admin/events", { ...ready, id, slug: "night-owl", adSpendBudget: "500.00", ticketPrice: "40.00", intent: "save" });
    assert.equal(raised.status, 303, "the owner can raise the budget and change the price");

    const unpublish = await page.post("/admin/events", { ...ready, id, slug: "night-owl", adSpendBudget: "500.00", ticketPrice: "40.00", intent: "unpublish" });
    assert.equal(unpublish.status, 303);
    assert.equal((await handleCalendar({ host: HOST, slug: "night-owl" })).status, 404);
    assert.equal((await listEvents()).find((event) => event.id === id).status, "draft");

    const actions = (await listAudit(100)).map((entry) => entry.action);
    for (const action of ["event_created", "event_published", "ad_budget_changed", "ticket_prices_changed", "event_unpublished"]) {
      assert.ok(actions.includes(action), `${action} was recorded`);
    }
  });
});

test("roles: only the owner raises a budget; finance and door staff do not plan events", async () => {
  await withSite(async () => {
    const owner = await addStaff({ role: "owner", email: "owner@example.com" });
    const manager = await addStaff({ role: "event_manager", email: "manager@example.com", name: "Mo" });
    const finance = await addStaff({ role: "finance", email: "finance@example.com", name: "Fin" });
    const door = await addStaff({ role: "door", email: "door@example.com", name: "Dee" });

    const ownerPage = browser();
    await signIn(ownerPage, { email: "owner@example.com", secret: owner.secret });
    const draft = await ownerPage.post("/admin/events", { ...ready, intent: "draft" });
    const id = new URL(draft.headers.location, `http://${HOST}`).searchParams.get("id");

    const managerPage = browser();
    await signIn(managerPage, { email: "manager@example.com", secret: manager.secret });
    const edit = await managerPage.get(`/admin/events?id=${id}`);
    assert.match(edit.body, /Only the owner can raise an approved ad budget/);
    assert.match(edit.body, /name="adSpendBudget"[^>]*readonly/);
    const raise = await managerPage.post("/admin/events", { ...ready, id, slug: "night-owl", adSpendBudget: "900.00", intent: "draft" });
    assert.equal(raise.status, 403);
    assert.equal((await listEvents()).find((event) => event.id === id).adSpendBudgetCents, 20000);
    const lower = await managerPage.post("/admin/events", { ...ready, id, slug: "night-owl", adSpendBudget: "100.00", intent: "draft" });
    assert.equal(lower.status, 303, "lowering a budget needs no owner");
    const publish = await managerPage.post("/admin/events", { ...ready, id, slug: "night-owl", adSpendBudget: "100.00", intent: "publish" });
    assert.equal(publish.status, 303, "an event manager can publish");

    for (const person of [finance, door]) {
      const page = browser();
      await signIn(page, { email: person.user.email, secret: person.secret });
      const home = await page.get("/admin");
      assert.equal(home.status, 200);
      assert.doesNotMatch(home.body, /Plan a new event/);
      assert.equal((await page.get("/admin/events")).status, 403);
      assert.equal((await page.post("/admin/events", { ...ready, intent: "draft" })).status, 403);
    }
  });
});

test("a disabled account loses its session; a changed session version signs everyone out", async () => {
  await withSite(async () => {
    const { user, secret } = await addStaff({ role: "owner", email: "owner@example.com" });
    const page = browser();
    await signIn(page, { email: "owner@example.com", secret });
    assert.equal((await page.get("/admin")).status, 200);
    await updateStaff(user.id, { disabled: true });
    assert.equal((await page.get("/admin")).status, 303);

    await updateStaff(user.id, { disabled: false });
    const other = browser();
    await signIn(other, { email: "owner@example.com", secret, now: Date.now() + 31_000 });
    assert.equal((await other.get("/admin")).status, 200);
    await updateStaff(user.id, { sessionVersion: 2 });
    assert.equal((await other.get("/admin")).status, 303);
  });
});

test("hosted without a database or secret: staff pages say so and the public calendar still works", async () => {
  await withSite(async () => {
    delete process.env.PLATFORM_DATA_FILE;
    process.env.VERCEL = "1";
    const noDatabase = await handleAdminRequest({ method: "GET", host: "preview.vercel.app", path: "login", headers: {} });
    assert.equal(noDatabase.status, 503);
    assert.match(noDatabase.body, /needs a database/);
    assert.match(noDatabase.headers["cache-control"], /no-store/);

    const calendar = await handleCalendar({ host: "preview.vercel.app" });
    assert.equal(calendar.status, 200);
    assert.match(calendar.body, /No public music events/);

    delete process.env.AUTH_SECRET;
    const noSecret = await handleAdminRequest({ method: "GET", host: "preview.vercel.app", path: "", headers: {} });
    assert.equal(noSecret.status, 503);
    assert.match(noSecret.body, /not set up/);
  });
});

import crypto from "node:crypto";

// Links emailed by staff (f = 1) open the page and include one link for one other person.
// That second link (f = 0) opens the page and does not include another link to pass on.
const YEAR_MS = 1000 * 60 * 60 * 24 * 365;

function secret() {
  return process.env.PAMPHLET_DOWNLOAD_KEY || "";
}

function sign(payload) {
  const key = secret();
  if (!key) return null;
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", key).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function read(token, kind) {
  const key = secret();
  if (!key || typeof token !== "string") return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac("sha256", key).update(body).digest("base64url");
  const got = Buffer.from(sig);
  const want = Buffer.from(expected);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload || payload.kind !== kind) return null;
    if (typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function newForwardLink(origin) {
  const exp = Date.now() + YEAR_MS;
  const token = sign({
    kind: "link",
    n: crypto.randomBytes(16).toString("base64url"),
    f: 0,
    exp,
  });
  return token ? `${origin}/pricing?p=${encodeURIComponent(token)}` : null;
}

export function newClientLink(origin) {
  const exp = Date.now() + YEAR_MS;
  const token = sign({
    kind: "link",
    n: crypto.randomBytes(16).toString("base64url"),
    f: 1,
    exp,
  });
  return token ? `${origin}/pricing?p=${encodeURIComponent(token)}` : null;
}

export function childLink(origin, grant, exp) {
  if (!grant || typeof exp !== "number") return null;
  const token = sign({ kind: "link", n: grant, f: 0, exp });
  return token ? `${origin}/pricing?p=${encodeURIComponent(token)}` : null;
}

export function verifyLink(token) {
  const payload = read(token, "link");
  if (!payload) return null;
  if (payload.f !== 0 && payload.f !== 1) return null;
  if (typeof payload.n !== "string" || payload.n.length < 8 || payload.n.length > 80) return null;
  return payload;
}

export function staffAccessToken() {
  return sign({ kind: "access", role: "staff", n: "", exp: Date.now() + YEAR_MS });
}

export function clientAccessToken(grant, exp) {
  return sign({ kind: "access", role: "client", n: grant, exp });
}

export function verifyAccess(token) {
  const payload = read(token, "access");
  if (!payload) return null;
  if (payload.role !== "staff" && payload.role !== "client") return null;
  if (payload.role === "client" && (typeof payload.n !== "string" || !payload.n)) return null;
  return payload;
}

export function requestOrigin(req) {
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers.host || "www.stonehouse.io";
  return `${proto}://${host}`;
}

export function readCookie(req, name) {
  const raw = req.headers.cookie || "";
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    if (trimmed.slice(0, eq) !== name) continue;
    try {
      return decodeURIComponent(trimmed.slice(eq + 1));
    } catch {
      return "";
    }
  }
  return "";
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]
  ));
}

export function shareBar(origin) {
  const page = `${origin}/pricing-share`;
  const forward = newForwardLink(origin);
  const style = `
    .pricing-pass{position:fixed;top:var(--nav-h,72px);left:0;right:0;z-index:150;display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;padding:12px 18px;background:#1c1914;color:#f4efe6;font-family:Jost,sans-serif;font-size:14px;line-height:1.4;box-shadow:0 8px 24px rgba(0,0,0,.18)}
    .pricing-pass .pricing-pass-row{display:flex;flex:1 1 280px;gap:8px;min-width:0;align-items:center}
    .pricing-pass span{white-space:nowrap}
    .pricing-pass input{flex:1;min-width:0;border:1px solid rgba(244,239,230,.35);background:#2a261f;color:#f4efe6;border-radius:4px;padding:8px 10px;font:inherit}
    .pricing-pass button{border:0;background:#9a7d42;color:#fff;border-radius:4px;padding:8px 14px;font:inherit;letter-spacing:.06em;text-transform:uppercase;cursor:pointer;white-space:nowrap}
  `;
  const forwardRow = forward
    ? `<div class="pricing-pass-row"><span>One other person</span><input readonly value="${escapeHtml(forward)}" aria-label="Address for one other person"><button type="button">Copy</button></div>`
    : "";
  return `<aside class="pricing-pass" role="note"><style>${style}</style><div class="pricing-pass-row"><span>Send this address</span><input readonly value="${escapeHtml(page)}" aria-label="Address to send"><button type="button">Copy</button></div>${forwardRow}<script>(function(){document.querySelectorAll(".pricing-pass button").forEach(function(button){button.addEventListener("click",function(){var input=button.parentNode.querySelector("input");input.focus();input.select();navigator.clipboard.writeText(input.value).then(function(){button.textContent="Copied";}).catch(function(){button.textContent="Copy";});});});})();</script></aside>`;
}

export function passBar(access, origin) {
  if (!access) return "";
  const style = `
    .pricing-pass{position:fixed;top:var(--nav-h,72px);left:0;right:0;z-index:150;display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;justify-content:space-between;padding:12px 18px;background:#1c1914;color:#f4efe6;font-family:Jost,sans-serif;font-size:14px;line-height:1.4;box-shadow:0 8px 24px rgba(0,0,0,.18)}
    .pricing-pass p{margin:0;max-width:46rem}
    .pricing-pass form,.pricing-pass .pricing-pass-row{display:flex;flex:1 1 260px;gap:8px;min-width:0}
    .pricing-pass input{flex:1;min-width:0;border:1px solid rgba(244,239,230,.35);background:#2a261f;color:#f4efe6;border-radius:4px;padding:8px 10px;font:inherit}
    .pricing-pass button{border:0;background:#9a7d42;color:#fff;border-radius:4px;padding:8px 14px;font:inherit;letter-spacing:.06em;text-transform:uppercase;cursor:pointer;white-space:nowrap}
  `;
  if (access.role === "staff") {
    return `<aside class="pricing-pass" role="note"><style>${style}</style><p>Copy a link for the person you are emailing. They can send the page to one other person.</p><div class="pricing-pass-row"><input id="pricing-pass-url" readonly placeholder="Your link will appear here" aria-label="Pricing link to email"><button type="button" id="pricing-pass-copy">Copy link</button></div><script>(function(){var input=document.getElementById("pricing-pass-url");var button=document.getElementById("pricing-pass-copy");button.addEventListener("click",function(){button.disabled=true;fetch("/api/pricing-forward",{method:"POST",credentials:"same-origin"}).then(function(res){return res.json();}).then(function(data){if(!data.url)throw new Error("no link");input.value=data.url;input.focus();input.select();return navigator.clipboard.writeText(data.url);}).then(function(){button.textContent="Copied";}).catch(function(){button.textContent="Copy the link";if(input.value){input.focus();input.select();}}).finally(function(){button.disabled=false;});});})();</script></aside>`;
  }
  const url = childLink(origin, access.n, access.exp);
  if (!url) return "";
  const safe = escapeHtml(url);
  return `<aside class="pricing-pass" role="note"><style>${style}</style><p>Send this link to one other person. It opens the page for them and does not include a link they can pass on.</p><div class="pricing-pass-row"><input id="pricing-pass-url" readonly value="${safe}" aria-label="Link for one other person"><button type="button" id="pricing-pass-copy">Copy link</button></div><script>(function(){var input=document.getElementById("pricing-pass-url");document.getElementById("pricing-pass-copy").addEventListener("click",function(){input.focus();input.select();var button=this;navigator.clipboard.writeText(input.value).then(function(){button.textContent="Copied";}).catch(function(){button.textContent="Copy the link";});});})();</script></aside>`;
}

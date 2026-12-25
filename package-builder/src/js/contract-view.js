/**
 * Lays out the plain-text contract for reading. Every word of the contract is shown;
 * this only decides how each line looks.
 */

const TABLE_HEADER = "Qty  Description  Price  Total";
const TERMS_START = "TERMS AND CONDITIONS";

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function isHeading(line) {
  return /^\d+[A-Z]?\. \S/.test(line) && line.length < 90 || /^[A-Z][A-Z &'’-]{3,60}$/.test(line);
}

function pairRow(line) {
  const [, label, value] = line.match(/^([^:]{1,40}):\s+(.+)$/) || [];
  return label ? `<div class="doc-row"><dt>${escapeHtml(label)}:</dt> <dd>${escapeHtml(value)}</dd></div>` : "";
}

function tableRow(line) {
  const cells = line.split(/ {2,}/);
  const [qty, name, price, total] = cells;
  if (cells.length !== 4) return `<tr><td colspan="4">${escapeHtml(line)}</td></tr>`;
  return `<tr><td>${escapeHtml(qty)}</td> <td>${escapeHtml(name)}</td> <td>${escapeHtml(price)}</td> <td>${escapeHtml(total)}</td></tr>`;
}

function blocks(lines, { pairs }) {
  const html = [];
  let open = "";
  const use = (tag) => {
    if (open === tag) return;
    if (open) html.push(`</${open.split(" ")[0]}>`);
    if (tag) html.push(`<${tag}>`);
    open = tag;
  };
  let inTable = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (inTable) html.push("</tbody></table>");
      inTable = false;
      use("");
    } else if (line === TABLE_HEADER) {
      use("");
      inTable = true;
      html.push(`<table><thead><tr>${TABLE_HEADER.split("  ").map((name) => `<th scope="col">${name}</th>`).join(" ")}</tr></thead><tbody>`);
    } else if (inTable) {
      html.push(tableRow(line));
    } else if (isHeading(line)) {
      use("");
      html.push(`<h3>${escapeHtml(line)}</h3>`);
    } else if (line.startsWith("- ")) {
      use("ul");
      html.push(`<li>${escapeHtml(line.slice(2))}</li>`);
    } else if (pairs && pairRow(line)) {
      use("dl");
      html.push(pairRow(line));
    } else {
      use("");
      html.push(`<p>${escapeHtml(line)}</p>`);
    }
  }
  if (inTable) html.push("</tbody></table>");
  use("");
  return html.join("\n");
}

/** Splits the contract into the event summary, the terms, and anything added when it is signed. */
export function contractHTML(body) {
  const lines = String(body || "").split("\n");
  const start = lines.findIndex((line) => line.trim() === TERMS_START);
  const termsFrom = start < 0 ? lines.length : start;
  const added = lines.findIndex((line, index) => index > termsFrom && /^(PHOTO AND VIDEO OPT-OUT|Signed by): /.test(line));
  const termsTo = added < 0 ? lines.length : added;
  const [title = "", ...summary] = lines.slice(0, termsFrom);
  return {
    summary: `<h2>${escapeHtml(title)}</h2>\n${blocks(summary, { pairs: true })}`,
    terms: blocks(lines.slice(termsFrom, termsTo), { pairs: false }),
    added: blocks(lines.slice(termsTo), { pairs: true }),
  };
}

export function contractFacts(body) {
  const value = (label) => String(body || "").match(new RegExp(`^${label}: (.+)$`, "m"))?.[1] || "";
  return {
    date: value("Date"),
    time: value("Time"),
    guests: value("Guests"),
    total: value("Grand total"),
    deposit: value("Deposit \\(50% before tax\\)"),
  };
}

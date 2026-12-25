/**
 * Shows on the public ticket calendar take the building, so Book Now treats their dates as booked.
 * The ticket system has no feed, so this reads its calendar page. It only ever reads.
 */

const CALENDAR_URL = "https://culture.stonehouse.io/calendar";
const FRESH_MS = 5 * 60 * 1000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

let cache = null;

function text(html) {
  return String(html)
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code) => {
      if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? match;
      return String.fromCodePoint(Number(`0${code.slice(1)}`));
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** Throws on a page it cannot fully read, so a redesign never looks like an empty calendar. */
export function parsePublicCalendar(html) {
  const page = String(html);
  if (!page.includes('class="cal-wrap"')) throw new Error("The public calendar page was not recognized.");
  const cards = page.match(/<article\b[\s\S]*?<\/article>/g) || [];
  if (!cards.length && /href="\/calendar\/(?!past")[^"]+"/.test(page)) {
    throw new Error("The public calendar lists shows that could not be read.");
  }
  return cards.map((card) => {
    const name = text(card.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)?.[1] || "");
    const when = card.match(new RegExp(`<p\\b[^>]*>[^<]*?(${MONTHS.join("|")}) (\\d{1,2}), (\\d{4})`));
    if (!name || !when) throw new Error("A show on the public calendar could not be read.");
    const [, month, day, year] = when;
    return { date: `${year}-${String(MONTHS.indexOf(month) + 1).padStart(2, "0")}-${day.padStart(2, "0")}`, name };
  });
}

/** The last good list is kept through an outage. With none at all, no date can be called free. */
export async function loadPublicShows({ fetcher = fetch, now = Date.now() } = {}) {
  if (cache && now - cache.at < FRESH_MS) return cache.shows;
  try {
    const response = await fetcher(process.env.PUBLIC_CALENDAR_URL || CALENDAR_URL, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`The public calendar answered ${response.status}.`);
    cache = { at: now, shows: parsePublicCalendar(await response.text()) };
  } catch (error) {
    console.error("Public calendar:", error.message);
    if (!cache) {
      throw Object.assign(new Error("Dates could not be checked right now. Please try again in a few minutes."), { status: 503 });
    }
  }
  return cache.shows;
}

export async function publicShowOn(date) {
  return (await loadPublicShows()).find((show) => show.date === date) || null;
}

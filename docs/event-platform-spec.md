# Stone House Event Platform Spec

Working copy for the `event-platform` branch. The source PDF is `Stone House Event Marketing Platform Spec.pdf` (Nov 3, 2026). Use this file with `CURSOR_BUILD_BRIEF.md`.

Build this inside the existing stonehouse.io site on Vercel. Private buyouts stay on `/events`. Public music events use `/calendar`.

## Version 1

One public music event playbook. Staff enter the event once. The app creates the public page, direct Stripe checkout, QR tickets, Mailchimp drafts, WhatsApp drafts, and paused Meta ads. People approve anything public, sent, or paid.

Stonehouse LLC, doing business as Stone House, owns ticket sales and receives Stripe payouts. Ticket prices include Stone House fees. All sales are final unless Stone House cancels or changes the date.

## Routes

| URL | Purpose |
| --- | --- |
| `/calendar` | Upcoming events |
| `/calendar/{event-slug}` | Event page and ticket selector |
| `/calendar/{event-slug}/checkout` | Embedded Stripe Checkout |
| `/tickets/{order-token}` | Buyer order and QR tickets |
| `/calendar/past` | Completed events |

On `stonehouse.io`, `/calendar`, `/calendar/*`, and `/admin/events` temporarily redirect to `/events` (the first three entries in `vercel.json` redirects, gated by host). Preview deployments serve the real calendar. Remove those three redirects when the calendar is ready to go live. The homepage says private buyouts only and no shared events. Change that copy before public ticket sales launch.

## Roles

| Action | Owner | Marketing | Event manager | Finance | Door |
| --- | --- | --- | --- | --- | --- |
| Create and edit events | Yes | Yes | Yes | No | No |
| Publish pages | Yes | Yes | Yes | No | No |
| Approve campaigns | Yes | Yes | Yes | No | No |
| Activate paid ads or raise the ad budget | Yes | No | No | No | No |
| Issue refunds | Yes | No | No | Yes | No |
| Check in guests | Yes | Yes | Yes | No | Yes |
| Manage integrations | Yes | No | No | No | No |

## Ticketing rules

- Hold inventory for 30 minutes inside a database transaction.
- Sold tickets plus active holds never exceed capacity.
- Mark an order paid only after a verified `checkout.session.completed` webhook. Process each webhook once.
- `checkout.session.expired` releases the hold.
- One QR token per ticket. One scan admits one ticket.
- Show one fee-inclusive price. Do not add a service fee.
- Food and beverage toggle requires included items plus separate admission and food and beverage amounts that add up to the ticket price. Checkout shows both.
- Includes alcohol keeps Meta ads at 21+.
- A ticket cannot publish until its tax profile is set: `admission`, or `split` when food and beverage is included.
- Cancellation refunds every ticket in full and notifies buyers. A date change keeps tickets valid and gives buyers 10 days from the notice to request a full refund, ending no later than the new start.

## Phase 1 in this repo

Phase 1 is the database, staff roles, event form, ticket setup, public calendar pages, and event structured data. Later phases add checkout, campaigns, WhatsApp, and Meta ads.

The checked-in code so far is the rule layer those screens will use:

- `platform/permissions.mjs`
- `platform/slug.mjs`
- `platform/tickets.mjs`
- `platform/events.mjs`
- `platform/structured-data.mjs`
- `platform/schema.sql`

## Staff sign-in

Staff reach the planning screens at `/admin`. Each person has their own account, a password, and a 6-digit authenticator code (the second step the spec requires).

| Screen | URL |
| --- | --- |
| Sign in | `/admin/login` then `/admin/mfa` |
| First-time owner setup (once) | `/admin/setup` |
| Event dashboard | `/admin` |
| Event editor | `/admin/events` |

How it works:

- Passwords are hashed with scrypt. Sessions are signed, HttpOnly cookies limited to `/admin`, 12 hours from last activity and 7 days at most.
- Five wrong passwords or codes pause the account for 15 minutes. A code can be used only once.
- Every form post must come from the same site. Staff pages are never cached or indexed.
- Roles come from `platform/permissions.mjs`. Finance and door staff can sign in but cannot plan events. Only the owner can raise an approved ad budget.
- Publishing, unpublishing, price changes, budget changes, sign-ins, and lockouts are written to the audit log.

Environment variables (real values go in Vercel, never in git):

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. The app creates its own tables on first use. |
| `AUTH_SECRET` | 32+ random characters. Signs sessions and encrypts authenticator secrets. |
| `SETUP_TOKEN` | 24+ random characters. Lets you create the first owner once. Remove it afterwards. |

Without `DATABASE_URL`, a hosted site refuses to sign anyone in instead of losing data. Locally, `npm run dev:platform` keeps accounts and events in `platform/data/` (ignored by git) and reads `.env.local`.

Adding people and recovering access (until Settings has a screen for it):

```bash
STAFF_PASSWORD='a long passphrase' npm run staff -- add jane@example.com "Jane Doe" event_manager
npm run staff -- list
npm run staff -- reset-mfa jane@example.com     # lost phone; they enroll again at next sign-in
npm run staff -- disable jane@example.com
```

## Storage right now

Postgres is the system of record. Events are stored as one document per event in `event_docs` for Phase 1, next to `staff_users` and `audit_log`. Phase 2 moves events into the full tables in `platform/schema.sql` when ticket inventory needs them.

Preview locally without touching the live site:

```bash
npm run dev:platform
```

Open `http://127.0.0.1:8787/admin`. Drafts stay off `http://127.0.0.1:8787/calendar`. On `stonehouse.io`, `/admin` redirects to `/events` until the branch is merged and that gate is removed.

The WhatsApp business number can wait until ticketing works.

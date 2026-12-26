# Architecture

Three Cloudflare Workers and one D1 database, all on the free plan.

- **relay**: ingest (`POST /in/:token`), one Durable Object per destination that does the delivering, a cron sweeper, and a private `Api` for replay.
- **web**: the SvelteKit UI. Reads D1, calls relay over a service binding to replay.
- **mock**: the playground's two fake apps, reached over real HTTP like any customer app.

## An event's path

```
Stripe / Shopify / GitHub
        │  POST /in/:token
        ▼
relay ingest ── one D1 transaction: events row + one deliveries row per subscribed app
        │       commit fails → 503 + Retry-After (sender retries, nothing half-stored)
        │       commit ok    → 200  (duplicate sender id → 200, nothing new)
        │
        ├─ waitUntil: kick each app's Durable Object ──────────┐
        │                                                       │ lost kick?
        ▼                                                       │ cron sweeper finds
Destination DO (one per app, own alarm)  ◄──────────────────────┘ overdue rows each minute
        │  claim up to 5 due deliveries (lease + claim token + attempt row, one batch)
        │  POST to the app: original headers + body, plus webhook-id / -timestamp / -signature
        ▼
   2xx ─► delivered                     5th failure in a row ─► circuit open, incident opened
   429/503 ─► retry after Retry-After   (deliveries wait, one health check at 10 s … 5 min)
   other ─► retry 10 s … 1 h backoff    health check 2xx ─► drain backlog oldest first, incident closed
   410 ─► app disabled, its waiting deliveries → needs_attention
   retry window spent (24 h, playground 10 min) ─► needs_attention ─► Replay
```

## Data model (D1)

| Table           | Holds                                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------------------- |
| `sources`       | Stripe/Shopify/GitHub, each with a secret ingest token                                                         |
| `destinations`  | URL, signing secret, timeout, concurrency cap, retry window, circuit state, disabled_at                        |
| `subscriptions` | which source goes to which destination, optional event-type filter                                             |
| `events`        | raw body (byte for byte, base64 if not UTF-8), all headers, type, sender's id (unique per source), customer    |
| `deliveries`    | one per event × destination: state, attempts, next_attempt_at, lease, claim token, last error                  |
| `attempts`      | every try: trigger (automatic, health check, replay, bulk replay), status, latency, first 4 KB of the response |
| `incidents`     | one row per time a destination's circuit opened; impact is derived from deliveries at read time                |

Delivery state lives only in D1. The Durable Object stores nothing but which destination it serves, so there is one source of truth and cross-app queries (inbox, search, bulk replay) are plain SQL.

## If the app crashes in the middle of a delivery

- The attempt row is written when the delivery is claimed, so a crash leaves "started, no result" on screen.
- The lease runs out (timeout + 15 s). The next lane run (Durable Object alarm retry, or the sweeper within a minute) marks that attempt "interrupted" and sends again with the same `webhook-id`.
- A run whose lease was taken over cannot overwrite the newer result: the finish write is fenced with `WHERE claim = <token>`.
- A crash during ingest before commit means no 200, so the sender retries. A crash after commit but before the kick is picked up by the sweeper.

## Can an app receive the same event twice?

Yes. Delivery is at least once: a crash after the app answered but before we recorded it, a timeout on a slow app that did finish, or a replay all resend. Exactly once across a network is not achievable, so the app should:

- Store the `webhook-id` of each event it processes and skip ones it has seen (a unique index is enough). It is the same on every retry and replay.
- Verify `webhook-signature` (Standard Webhooks, HMAC with its destination's secret) rather than the sender's signature. Stripe's SDK rejects signatures older than 5 minutes, so a replayed Stripe event fails Stripe's check but passes ours.

## How one slow app can't delay the others

- Each destination has its own Durable Object: its own alarm, at most 5 requests in flight, 10 s timeout. A slow app only fills its own lane.
- Ingest never waits on delivery, and replays go through the same lane, so a bulk replay can't flood an app or jump ahead of the other apps.
- A down app trips its own circuit: one health check at a time instead of retries burning attempts.

Alternatives rejected: one shared queue (a slow app blocks the consumer for everyone), a queue per destination (needs a deploy per new app, 24 h retention on free), cron-only polling (one invocation's 50-request budget shared across apps), a Workflow per delivery (no shared state, so no circuit breaker or concurrency cap).

## What breaks first at 100× traffic

1. **D1 write budget.** About 20 rows written per event with two apps; the free plan's 100k rows/day is roughly 5k events. Paid D1 moves that, but then:
2. **D1 is single-writer.** Every lane claims and finishes against one database, so lanes are isolated in scheduling but share storage. Next step: keep delivery state in each destination's own Durable Object SQLite and write a summary to D1 for the UI, so storage is isolated per app too.
3. **Search** is a `LIKE` scan over bodies: move to FTS5 and index customer and order ids at ingest.
4. **Bodies in rows** (1 MB cap): move large payloads to R2, add a retention purge.

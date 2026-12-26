# Architecture

Three Cloudflare Workers and one D1 database, all on the free plan.

- **relay**: ingest (`POST /in/:token`), one Durable Object per destination that does the delivering, a cron sweeper, and a private `Api` for replay.
- **web**: the SvelteKit UI. It reads D1 and calls relay over a service binding to replay.
- **mock**: the playground's two fake apps. Relay reaches them over real HTTP, same as any customer app.

I split it this way because adapter-cloudflare can't host Durable Object classes, and the delivery side shouldn't share a deploy with the UI anyway.

## An event's path

```
Stripe / Shopify / GitHub
        │  POST /in/:token
        ▼
relay ingest ── one D1 batch: events row + one deliveries row per subscribed app
        │       commit fails -> 503 + Retry-After (sender retries, nothing half stored)
        │       commit ok    -> 200 (sender's id seen before -> 200, nothing new)
        │
        ├─ waitUntil: kick each app's Durable Object ──────────┐
        │                                                       │ kick lost?
        ▼                                                       │ cron sweeper picks up
Destination DO (one per app, own alarm)  ◄──────────────────────┘ overdue rows every minute
        │  claim up to 5 due deliveries (lease + claim token + attempt row, one batch)
        │  POST to the app: original headers + body, plus webhook-id / -timestamp / -signature
        ▼
   2xx     -> delivered
   429/503 -> retry after Retry-After
   other   -> retry with backoff, 10 s up to 1 h
   5 failures in a row -> circuit open, incident opened, one health check at 10 s up to 5 min
   health check 2xx    -> drain the backlog oldest first, incident closed
   410     -> app disabled, its waiting deliveries -> needs_attention
   retry window spent (24 h, 10 min for playground apps) -> needs_attention -> Replay
```

## Data model (D1)

| Table           | Holds                                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------------------- |
| `sources`       | Stripe, Shopify, GitHub, each with a secret ingest token                                                       |
| `destinations`  | URL, signing secret, timeout, concurrency cap, retry window, circuit state, `disabled_at`                      |
| `subscriptions` | which source goes to which destination, optional event type filter                                             |
| `events`        | raw body (byte for byte, base64 if not UTF-8), all headers, type, sender's id (unique per source), customer    |
| `deliveries`    | one per event and destination: state, attempts, `next_attempt_at`, lease, claim token, last error              |
| `attempts`      | every try: trigger (automatic, health check, replay, bulk replay), status, latency, first 4 KB of the response |
| `incidents`     | one row each time a destination's circuit opened. Impact is worked out from deliveries at read time            |

Delivery state lives only in D1. The Durable Object stores nothing except which destination it serves. So there is one source of truth, and the cross-app stuff (needs-you list, search, bulk replay) is plain SQL.

## If the app crashes in the middle of a delivery

- The attempt row is written when the delivery is claimed. A crash leaves "started, no result" on screen, not a gap.
- The lease runs out after timeout + 15 s. The next lane run (the Durable Object's alarm retry, or the sweeper within a minute) marks that attempt "interrupted" and sends again with the same `webhook-id`.
- A run whose lease was taken over can't overwrite the newer result. The finish write is fenced with `WHERE claim = <token>`.
- A crash during ingest before the commit means no 200, so the sender retries. A crash after the commit but before the kick gets picked up by the sweeper.

## Can an app receive the same event twice?

Yes. Delivery is at least once. A crash after the app answered but before I recorded it, a timeout on a slow app that did finish, or a replay will all send it again. Exactly once over a network isn't possible, so the app's developer should:

- Store the `webhook-id` of each event they process and skip ones they've already seen. A unique index is enough. It stays the same on every retry and replay.
- Verify `webhook-signature` (Standard Webhooks, HMAC with that destination's secret), not the sender's signature. Stripe's SDK rejects signatures older than 5 minutes, so a replayed Stripe event fails Stripe's check but passes Relay's.

## How one slow app can't delay the others

- Each destination has its own Durable Object: its own alarm, at most 5 requests in flight, 10 s timeout. A slow app only fills up its own lane.
- Ingest never waits on delivery. Replays go through the same lane, so a bulk replay can't flood an app or jump ahead of the others.
- A down app trips its own circuit. Then it's one health check at a time, instead of retries burning through attempts.

What I rejected:

- One shared queue. A slow app blocks the consumer for everyone.
- A queue per destination. That needs a deploy for every new app, and the free plan keeps messages for 24 h.
- Cron-only polling. One invocation's 50-request budget gets shared across all apps.
- A Workflow per delivery. No shared state, so no circuit breaker or concurrency cap.

## What breaks first at 100x traffic

1. **D1's write budget.** It's about 20 rows written per event with two apps. The free plan's 100k rows a day is roughly 5k events. Paid D1 moves that limit, but then:
2. **D1 is single writer.** Every lane claims and finishes against the same database, so lanes are isolated in scheduling but share storage. The next step is keeping delivery state in each destination's own Durable Object SQLite and writing a summary to D1 for the UI. Then storage is isolated per app too.
3. **Search** is a `LIKE` scan over bodies. I'd move it to FTS5 and index customer and order ids at ingest.
4. **Bodies live in rows** (1 MB cap). Large payloads should go to R2, with a retention purge.

# Relay

A webhook inbox for a small store. Stripe, Shopify and GitHub send to Relay instead of the app. Relay stores every event before answering, delivers it to each app in its own lane, retries on its own and shows exactly what happened.

- **Live:** https://relay-web.try-recast.workers.dev (password `quiet-pager-41`)
- **Try it:** open **Playground**, send a few events, set "Orders app" to Down, watch Overview, then set it back to Healthy.
- Product thinking: [PRODUCT.md](PRODUCT.md) · System design: [ARCHITECTURE.md](ARCHITECTURE.md) · AI notes: [ai/PROMPTS.md](ai/PROMPTS.md)

## Layout

```
apps/relay   ingest, per-destination Durable Object, cron sweeper, replay Api   (wrangler.jsonc)
apps/web     SvelteKit UI                                                     (cloudflare.config.ts)
apps/mock    playground's fake receiving apps                                  (wrangler.jsonc)
packages/shared  sender classification, sample events, RPC contracts
```

## Setup

Needs Node 22+, pnpm and a Cloudflare account (free plan is enough).

```sh
pnpm install
npx wrangler login

# Create the two databases, then put their ids in apps/relay/wrangler.jsonc,
# apps/mock/wrangler.jsonc and apps/web/cloudflare.config.ts.
npx wrangler d1 create relay
npx wrangler d1 create mock

# Schema plus demo sources (Stripe, Shopify, GitHub with random tokens) and fake apps.
pnpm --filter relay migrate:remote
pnpm --filter mock migrate:remote

# Deploy in this order: web binds to relay's Api and mock's Control entrypoints.
pnpm --filter relay deploy
pnpm --filter mock deploy
npx wrangler secret put DEMO_PASSWORD --name relay-web
pnpm --filter web deploy
```

Then add the two playground destinations on **Destinations** (`https://relay-mock.<you>.workers.dev/r/orders` and `/r/analytics`) and update `RELAY_URL` / `MOCK_URL` in `apps/web/cloudflare.config.ts` to your workers.dev subdomain.

## Environment

| Name                     | Where        | What                                                       |
| ------------------------ | ------------ | ---------------------------------------------------------- |
| `DB`                     | relay, web   | D1 `relay`: events, deliveries, attempts                   |
| `DB`                     | mock         | D1 `mock`: fake apps' modes and what they received         |
| `DESTINATION`            | relay        | Durable Object namespace, one per destination              |
| `RELAY` / `MOCK`         | web          | service bindings to relay `Api` and mock `Control`         |
| `RELAY_URL` / `MOCK_URL` | web          | public URLs, for ingest links and matching playground apps |
| `DEMO_PASSWORD`          | web (secret) | the single shared login                                    |

## Checks

```sh
pnpm test                 # relay (workerd + D1), shared, web unit tests
pnpm check                # svelte-check and tsc
pnpm lint && pnpm format:check && pnpm check-comments
```

The relay tests cover what would hurt most: the 2xx-only-after-commit rule, sender dedupe, retry schedule and give-up, circuit breaker and drain, a hung app not delaying a healthy one, 410, crash and lease reclaim, and replay guards.

## Known problems

- **Sender signatures aren't verified at ingest.** The secret token in the URL is the only check. Next on the list.
- **Replayed Stripe events fail Stripe's own signature check** (5-minute tolerance). Apps should verify Relay's `webhook-signature` instead.
- **Bodies over 1 MB get 413** (D1 row limit). GitHub can send up to 25 MB.
- **Free D1 allows 100k rows written a day**, about 5k events with two apps. It resets at 00:00 UTC.
- **A lost kick costs up to a minute**, because the sweeper runs on a one-minute cron.
- **Alerts are in-app only.** There's no email or Slack yet.
- **Search is a `LIKE` scan**, which is fine at demo size.
- **Ingest allows any origin (CORS)** so the playground burst can run from the browser. The token is still required.
- **Customers are counted from known fields only** (Stripe receipt or customer email, Shopify email). GitHub events have none.
- **Playground signatures are placeholders.** The events are made up.
- **No retention purge**, and the "Reset demo data" button deletes everything.

## Assumptions

- One team, one Cloudflare account. No billing, roles or multiple workspaces, as the brief allows.
- "Short outage" means under the retry window (24 h; 10 min for playground apps so it can be shown in a demo).

Hours spent: _fill in_

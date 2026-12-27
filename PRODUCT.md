# Product

## Riya's real problem

Her server going down for 20 minutes isn't really the problem. It will go down again, that's just how it is.

The problem is that her server is the only place these events ever land. And every sender decides on its own what happens when it fails: Stripe retries for 3 days, Shopify tries 8 times over about 4 hours and then deletes the subscription, GitHub doesn't retry at all. So after an outage she can't answer the support email. Which events did I miss, which customers, and is it sorted now?

So the most important thing she needs: **every event accepted somewhere that isn't her server, and an answer to "was this customer affected, and is it fixed?" in under a minute.**

## How people solve it today, and what I do differently

- **A queue inside her own app.** That helps with slow handlers, not with a down server. If the app is down, nothing reaches the queue.
- **Hookdeck, Svix Ingest, Convoy.** They sit in front, same as Relay. For a team of three they get a few things wrong. Hookdeck alerts on the first failed attempt by default. They all talk in events and attempts, not customers. Cheap tiers keep 3 to 7 days of history. And Convoy has an open issue where it returns 201 while its store is down, which is silent loss.

What Relay does differently:

- **It answers the sender only after the event is committed.** If storage fails, it returns 503 and the sender retries. Nothing is acknowledged and then lost.
- **It stays quiet until it can't fix things on its own.** A short outage becomes one line: "Orders app down for 4 min, 47 events held, 31 customers, all delivered by 02:31". The red band only shows up when retries ran out or an app answered 410.
- **It talks in customers and orders.** You search with the order number or email from the ticket, and an outage shows how many customers were held.
- **Every app gets its own lane.** Each has its own lane and circuit breaker, so when the second app comes next month it gets the same events and can't slow down the first.

## What I added that you didn't ask for

**The outage story on the home screen, with customer impact.** The brief literally says she "doesn't know how many customers are affected". So after an outage the home screen says when it started, how many events were held, how many different customers, and whether everything got delivered. That's the screen she opens when the support email comes in.

I picked it over two other ideas because it's the actual moment in the brief:

- Search by payload value. I built it anyway, since it's part of "see what happened".
- Backfill a new destination from history. Real, but that's next month's problem, not this morning's.

Rejected:

- Reconciling against the Stripe and Shopify APIs. It needs real keys, and the brief asks for made-up data.
- Alerting on every failure. That just trains her to ignore alerts.
- Transformations and ordering guarantees. Not her problem.
- Email and Slack alerts. In-app only for now, since email on the free plan needs a domain and verified recipients.

## Look and feel

Dense and calm, IBM Plex Sans and Mono. She opens it at a bad moment, often on her phone, so it should get to the point.

I started with my own dark palette ("Night shift", lime accent). Later I moved to Baby UI's standard light and dark tokens so the colours match the component library, and added a light/dark switch that follows the system by default. The compact sizing stayed.

Colour only marks trouble. Amber means held (not failing, just waiting), red means it needs you, and anything delivered stays plain.

What I changed from the AI's first version:

- The design tool seeded an indigo palette with a "wellness" font pair. That's the purple default the brief bans, so I dropped it.
- All-caps status labels became sentence case.
- "3m ago" on every row of a burst became clock time, with relative time on hover.
- The event id column was just noise, so it became delivery status.
- The primary button was invisible because the theme fed a bare colour into a gradient slot.
- The mode switcher on the playground wrapped into its own hint text, so it became plain pressed buttons.

## What I'd build next, and how I'd know it worked

1. **Verify each sender's signature at ingest.** Today the secret token in the URL is the only check. It worked if forged requests get rejected and real ones never do.
2. **Email or Slack when something needs her.** It worked if every red-band item reaches her within a minute, and an outage that healed on its own sends nothing.
3. **Per-app storage** before traffic grows (more in ARCHITECTURE.md).

How I'd know the whole thing works: after the next outage, the time from support email to "yes, that customer's order went through at 02:31" is under a minute. And a 100-event burst test still loses zero events.

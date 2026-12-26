# Product

## Riya's real problem

Her server being down for 20 minutes isn't the problem; it will go down again. The problem is that whatever reaches her server is the only record, and each sender decides on its own what happens on failure: Stripe retries for 3 days, Shopify 8 times over 4 hours (then deletes the subscription), GitHub never. So after an outage she can't answer the support email: which events did I miss, which customers, and are they sorted now?

The most important thing she needs is **to accept every event somewhere that isn't her server, and to answer "was this customer affected, and is it fixed?" in under a minute.**

## How people solve it today, and what this does differently

- **A queue inside her app** handles slow handlers, not a down server: if the app is down nothing reaches the queue.
- **Hookdeck / Svix Ingest / Convoy** sit in front, as this does. What they get wrong for a team of three: they alert on the first failed attempt (Hookdeck's default), speak only in events and attempts, keep 3 to 7 days of history on cheap tiers, and Convoy has an open issue where it returns 201 when its store is down, which is silent loss.

Relay:

- **Answers the sender only after the event is committed.** If storage fails, 503 so the sender retries. Nothing is acknowledged and then lost.
- **Stays quiet until it can't fix things.** A short outage becomes one line ("Orders app down for 4 min, 47 events held, 31 customers, all delivered by 02:31"). The red band only appears when retries ran out or an app answered 410.
- **Talks in customers and orders.** Search by order number or email from a ticket; outages show how many customers were held.
- **Isolates apps.** Each app has its own lane and circuit breaker, so the second app next month gets the same events without being able to slow the first.

## What I added that you didn't ask for

**The outage story on the home screen, with customer impact.** The brief's own sentence is "doesn't know how many customers are affected". After an outage the home screen says when it started, how many events were held, how many distinct customers, and whether everything was delivered. This is the screen Riya opens when the support email arrives. I chose it over the other two candidates because it is the moment of the brief:

- _Search by payload value_: built anyway, as part of "see what happened".
- _Backfill a new destination from history_: real, but that's next month's problem, not this morning's.

Rejected:

- Reconciling against the Stripe/Shopify APIs: needs real keys, and the brief requires made-up data.
- Alerting on every failure: that trains her to ignore alerts.
- Transformations and ordering guarantees: not her problem.
- Email/Slack alerts: in-app only for now, since email on the free plan needs a domain and verified recipients.

## Look and feel

"Night shift": dark, dense, IBM Plex Sans and Mono, because she opens it at a bad moment, often on a phone. Colour only marks trouble: amber means held (not failing, just waiting), red means it needs you, everything delivered stays plain ink. Lime is the single accent, for the primary action.

Changed from the AI's first version:

- The design tool seeded an indigo palette with a "wellness" font pair. Rejected as the purple default the brief bans.
- All-caps status labels became sentence case.
- "3m ago" on every row of a burst became clock time, with relative time on hover.
- The event id column was noise and was replaced with delivery status.
- The primary button was invisible because the theme fed a bare colour to a gradient slot.
- The mode switcher wrapped into its hint text and became plain pressed buttons.

## What I'd build next, and how I'd know it worked

1. **Verify each sender's signature at ingest** (today the secret URL token is the only check). Worked if forged requests are rejected and real ones never are.
2. **Email or Slack when something needs her.** Worked if every red-band item reaches her within a minute, and outages that healed send nothing.
3. **Per-app storage** (see ARCHITECTURE.md) before traffic grows.

Overall success: after the next outage, the time from support email to "yes, that customer's order went through at 02:31" is under a minute, and the count of events lost stays at zero in a 100-event burst test.

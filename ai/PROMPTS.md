# How I worked with AI

Tools: Claude Code (CLI) on Claude Opus 5.5, with the Baby UI MCP server for components and Diffusion Studio for the demo video. The raw sessions are in `/ai/sessions`.

## The prompt that shaped the product most

The kickoff prompt. The full text is in the first session, this is the part that mattered:

> ## How we work
>
> - Research, plan, then build in phases (use the structured-rpi skill). Stop at every CHECKPOINT and wait for me.
> - I am graded on how I direct you. For product and architecture questions give me options with a recommendation; never decide silently. Push back when I am wrong.
> - Keep `.local/decisions.md` as a running log: decisions and why, times you were wrong and how it was caught, suggestions I rejected, prompts that failed. I mine it for `/ai/PROMPTS.md`.
> - Verify facts (sender retry behaviour, host limits, library APIs) against current docs, not memory. Cite the URL in the log.
>
> ## Phase 0: Research (CHECKPOINT)
>
> - How senders behave on failure today: Stripe, Shopify, GitHub (retry schedule, how long, manual redelivery, what happens after they give up).
> - Existing products: Hookdeck, Svix, Convoy, Hook0, plus the DIY path (queue + retries in her own app). What each gets wrong for a 3-person team like Riya's.

It made research come before any plan. And the research is where "sit in front of her server, not behind it" came from. GitHub never retries, so for GitHub events Relay is pretty much the only thing that saves them.

## A time the AI was wrong, how I noticed, what I did

It planned one SvelteKit Worker that also hosts the delivery Durable Object. A docs check before any code found that adapter-cloudflare doesn't support Durable Object classes. So I split it into relay, web and mock, which turned out better anyway: the delivery side doesn't redeploy every time the UI changes.

Others from the log, all caught the same way (a check, not trust):

- It read bindings from `platform.env` out of habit. The first live screenshot showed our own 500 page, since adapter 10 never passes `platform`.
- A healed outage said "6 events held" when 8 were. Caught by comparing the live screen with the playground log. A successful attempt clears `first_failed_at`, so the impact query was dropping events.

## A prompt that failed, and how I rewrote it

My first direction was too loose, I was juggling other work at the time. So the AI filled the gaps with its own reading, and when I checked the code it wasn't what I expected. I rewrote it as my own end to end plan and asked for a review:

> okay, So I have checked the code it is not what I expected to be and my bad that I cou;dn't have proper intruction as I was juggling with multiple tasks so, Now I am giving you my solution to this problems statement. you can push back as senior software engineer and or point of flaws and misses in my plan and with the current code..
>
> ... So we needed to have it like multiple servers and behind load balancer that traffic gets distributed among the others if one server fails with a health check or whatever ... all the things that fail this in this kind of state they would go to a dead letter queue so after like certain time they would get retried ...

It pushed back on the main point. My plan hardened the server (load balancer, replicas) instead of putting something in front of it, and a down server can't record requests that never reach it. The rest of the plan (retries, circuit breaker, idempotency, tracing by id) held up, and that review became the build list for slices 4 to 7.

## A decision I made against the AI's suggestion

It suggested a light "Morning paper" look. I went with "Night shift" instead: dark and dense. Riya opens this when something broke, usually late and on her phone, so I wanted it calm and to the point, with colour only where there's trouble. Later I swapped the custom palette for Baby UI's standard light and dark tokens, but kept the density and the "colour only for trouble" rule.

Same with auth: it said no login, I wanted a shared demo password, since the playground can reset data and send 100 events.

## Rules files, skills, agent setup

- **Global `CLAUDE.md`:** push back before doing something wrong, never start a dev server, no em dashes, minimal text, and strict comment rules with a gate (`scripts/check-comments.mjs`) that runs before anything counts as done.
- **Skills:** structured-rpi for research, plan, implement with checkpoints. pixel-sense for colour contrast and layout. workers-best-practices for the Workers code.
- **Parallel research agents** for senders, existing products and host limits. I spot checked their three load bearing claims myself, and one disagreement between agents (Shopify deleting subscriptions) got caught on a cross read.
- **Mutation testing** whenever tests passed on the first run: break the guarded line, confirm exactly one test goes red, restore it.

## Paxel

_One thing in the report I disagree with:_

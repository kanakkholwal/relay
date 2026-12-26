# How I worked with AI

Tools: Claude Code (CLI) on Claude Opus 5.5, with the Baby UI MCP server for components. The raw sessions are in `/ai/sessions`.

## The prompt that shaped the product most

The kickoff prompt (full text in the first session): brief is the source of truth, research before planning, options with a recommendation at every checkpoint, a running decisions log, facts checked against current docs.

> _paste the "How we work" and Phase 0 part of the kickoff here_

_Your 2-3 sentences:_ it made research come first, and the research is where "sit in front, not behind" came from. GitHub never retries, so for GitHub events Relay is the only thing that saves them.

## A time the AI was wrong, how I noticed, what I did

Pick one (all logged with how they were caught):

- It planned one SvelteKit Worker hosting the delivery Durable Object. A doc check before any code found that adapter-cloudflare doesn't support DO classes, which forced the relay/web/mock split.
- It read bindings from `platform.env` out of habit. The first live screenshot showed our own 500 page; adapter 10 never passes `platform`.
- The primary button was invisible from slice 1. It was only caught when the slice 2 screenshot finally had a button on it.
- A healed outage said "6 events held" when 8 were. Caught by comparing the live screenshot with the playground log: a successful attempt clears `first_failed_at`, so the impact query dropped events.

## A prompt that failed, and how I rewrote it

> _paste your message from session 2 where you said the code "is not what I expected" and gave your own plan_

_Your 2-3 sentences:_ the first direction was too loose while I was juggling other work, so the AI filled the gaps with its own reading. I rewrote it as my own end-to-end plan and asked for a senior-engineer review. It pushed back: the plan hardened my server (load balancer, replicas) instead of putting something in front of it, and a server that's down can't record the requests that never reach it. That review became the build list for slices 4 to 7.

## A decision I made against the AI's suggestion

- Night shift (dark, dense) over its "Morning paper" light direction.
- A shared demo password over its "no auth".
- Cloudflare email over its Slack/Discord recommendation (later cut to in-app only when the domain requirement surfaced).

_Pick one and say why._

## Rules files, skills, agent setup

- **Global `CLAUDE.md`:** push back before doing something wrong; never start a dev server; no em dashes; minimal text; strict comment discipline with a gate (`scripts/check-comments.mjs`) run before anything counts as done.
- **Skills:** structured-rpi (research, plan, implement with checkpoints), pixel-sense (colour contrast audit), workers-best-practices.
- **Parallel research agents** for senders, existing products and host limits. I spot-checked their three load-bearing claims myself, and one agent disagreement (Shopify deleting subscriptions) was caught on cross-read.
- **Mutation testing** whenever tests passed on the first run: break the guarded line, confirm exactly one test goes red, restore.

## Paxel

_One thing in the report I disagree with:_

#!/usr/bin/env node
// Brief's test: send 100 events within 10 seconds, then check every accepted one is recorded.
// Usage: node scripts/burst.mjs <ingest-url> [--count 100] [--seconds 10] [--verify local|remote]
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const url = args.find((a) => a.startsWith('http'));
const opt = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	return i >= 0 ? args[i + 1] : fallback;
};
const count = Number(opt('count', 100));
const seconds = Number(opt('seconds', 10));
const verify = opt('verify', null);
if (!url) {
	console.error('Usage: node scripts/burst.mjs <ingest-url> [--count 100] [--seconds 10] [--verify local|remote]');
	process.exit(2);
}

const run = Date.now().toString(36);
const gap = (seconds * 1000) / count;
const started = Date.now();

const sends = Array.from({ length: count }, async (_, i) => {
	await new Promise((r) => setTimeout(r, i * gap));
	const body = JSON.stringify({
		id: `evt_burst_${run}_${i}`,
		object: 'event',
		type: 'payment_intent.succeeded',
		created: Math.floor(Date.now() / 1000),
		data: {
			object: {
				id: `pi_burst_${run}_${i}`,
				amount: 1999 + i,
				currency: 'inr',
				receipt_email: `buyer${i}@example.test`,
			},
		},
	});
	try {
		const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
		const json = res.ok ? await res.json() : null;
		return { i, status: res.status, id: json?.id ?? null };
	} catch (err) {
		return { i, status: 0, id: null, error: String(err) };
	}
});

const results = await Promise.all(sends);
const elapsed = ((Date.now() - started) / 1000).toFixed(1);
const accepted = results.filter((r) => r.status >= 200 && r.status < 300);
const byStatus = Object.groupBy(results, (r) => r.status);

console.log(`Sent ${count} events in ${elapsed}s.`);
for (const [status, rs] of Object.entries(byStatus)) console.log(`  HTTP ${status}: ${rs.length}`);

if (!verify) {
	console.log('Add --verify local|remote to check D1 has every accepted event.');
	process.exit(accepted.length === count ? 0 : 1);
}

const ids = accepted.map((r) => `'${r.id}'`).join(',');
// Run wrangler's JS entry with node directly: no shell, so the SQL argument is never split.
const relayDir = new URL('../apps/relay/', import.meta.url);
const wrangler = fileURLToPath(new URL('node_modules/wrangler/bin/wrangler.js', relayDir));
const sql = `SELECT COUNT(*) AS n FROM events WHERE id IN (${ids})`;
const out = execFileSync(
	process.execPath,
	[wrangler, 'd1', 'execute', 'relay', `--${verify}`, '--json', '--command', sql],
	{
		cwd: relayDir,
		encoding: 'utf8',
		env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
	},
);
const recorded = JSON.parse(out.slice(out.search(/^\[/m)))[0].results[0].n;
console.log(`Accepted ${accepted.length}, recorded in D1 ${recorded}.`);
process.exit(recorded === accepted.length && accepted.length === count ? 0 : 1);

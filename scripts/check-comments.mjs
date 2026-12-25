import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOTS = ['apps/web/src', 'apps/relay/src', 'apps/mock/src', 'packages/shared/src', 'scripts'].filter((r) =>
	existsSync(r),
);
// Vendored baby-ui source keeps its upstream comments.
const SKIP = [/components[\\/]ui[\\/]/, /node_modules/, /src[\\/]lib[\\/](cn|control|shortcut-keys|utils)\.ts$/];
const EXT = /\.(ts|js|mjs|svelte)$/;
const MAX_LINES = 5;
const DASH = /[\u2013\u2014]/;
const DIRECTIVE = /^\s*(\/\/\/ <reference|\/\/ @ts-|\/\/ eslint-|\/\/ biome-ignore|#!)/;

function* walk(p) {
	if (statSync(p).isDirectory()) for (const f of readdirSync(p)) yield* walk(join(p, f));
	else if (EXT.test(p) && !SKIP.some((r) => r.test(p))) yield p;
}

const problems = [];
let files = 0;
for (const root of ROOTS) {
	for (const file of walk(root)) {
		files++;
		const lines = readFileSync(file, 'utf8').split(/\r?\n/);
		const rel = relative('.', file);
		const firstCode = lines.findIndex((l) => l.trim() !== '' && !/^<script/.test(l.trim()));
		const first = lines[firstCode]?.trim() ?? '';
		// A doc comment sitting directly on the first export documents that symbol, not the file.
		const nextCode = lines.slice(firstCode).find((l) => !/^\s*(\/\/|\/\*|\*)/.test(l)) ?? '';
		const isDoc = first.startsWith('/**') && /^\s*export /.test(nextCode);
		if ((first.startsWith('//') || first.startsWith('/*')) && !DIRECTIVE.test(first) && !isDoc)
			problems.push(`${rel}:${firstCode + 1} file-header comment`);

		let start = -1;
		let inBlock = false;
		lines.forEach((line, i) => {
			const t = line.trim();
			if (DASH.test(line)) problems.push(`${rel}:${i + 1} em or en dash`);
			const isLine = t.startsWith('//') && !DIRECTIVE.test(t);
			const opens = t.startsWith('/*') || t.startsWith('<!--');
			if (!inBlock && (isLine || opens)) {
				if (start < 0) start = i;
				if (opens && !/\*\/|-->/.test(t)) inBlock = true;
				return;
			}
			if (inBlock) {
				if (/\*\/|-->/.test(t)) inBlock = false;
				return;
			}
			if (start >= 0 && i - start > MAX_LINES)
				problems.push(`${rel}:${start + 1} comment block of ${i - start} lines (max ${MAX_LINES})`);
			start = -1;
		});
	}
}

for (const p of problems) console.log(p);
console.log(`${files} files checked, ${problems.length} problem(s)`);
process.exit(problems.length ? 1 : 0);

import { defineConfig } from 'vitest/config';

// Plain Node for pure modules; the SvelteKit and Cloudflare plugins are not needed to test them.
export default defineConfig({ test: { include: ['src/**/*.test.ts'] } });

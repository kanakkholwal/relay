import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'relay-web',
		compatibilityDate: '2026-12-01',
		env: {
			DB: bindings.d1({ id: 'e77ae9d1-e1d7-4eb0-be5d-0ab21470897f', name: 'relay' }),
			RELAY_URL: bindings.text('https://relay.try-recast.workers.dev'),
			DEMO_PASSWORD: bindings.secret(),
		},
	},
});

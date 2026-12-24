import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'relay-web',
		compatibilityDate: '2026-12-01',
		env: {
			DB: bindings.d1({ id: '00000000-0000-0000-0000-000000000000', name: 'relay' }),
			RELAY_URL: bindings.text('https://relay.example.workers.dev'),
		},
	},
});

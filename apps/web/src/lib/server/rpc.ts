import type { MockControl, RelayApi } from '@relay/shared';
import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';

// Bindings to Workers named by string are untyped Fetchers; the contracts live in @relay/shared.
export function relay(): RelayApi {
	if (!env.RELAY) error(500, 'The app is running without its relay binding (RELAY). Check cloudflare.config.ts.');
	return env.RELAY as unknown as RelayApi;
}

export function mock(): MockControl {
	if (!env.MOCK) error(500, 'The app is running without its playground binding (MOCK). Check cloudflare.config.ts.');
	return env.MOCK as unknown as MockControl;
}

export const mockUrl = () => env.MOCK_URL;

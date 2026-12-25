declare global {
	namespace App {
		interface Locals {
			/** The viewer's IANA time zone from the `tz` cookie, UTC until the browser has set it. */
			tz: string;
		}
	}
}

export {};

declare global {
	namespace App {
		interface Platform {
			env: {
				DB: D1Database;
				RELAY_URL: string;
			};
			ctx: ExecutionContext;
		}
	}
}

export {};

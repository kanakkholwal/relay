export function text(status: number, message: string, headers: HeadersInit = {}): Response {
	return new Response(`${message}\n`, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...headers } });
}

export function json(status: number, body: unknown): Response {
	return Response.json(body, { status });
}
